"""Nexra subscription customization, inside Marzban.

Mounted into the Marzban container as app/subscription/nexra_sub.py, next
to a share.py and a subscription.py that call it (see v0.8.4/ and
install.sh). The rule throughout: whatever goes wrong in here, Marzban
serves the subscription as it would without this file. Every call that
Marzban makes into this module catches its own errors and falls back to
Marzban's value.

What it does:

- title(user, default): the name the VPN app shows above the configs. The
  subscription's own username, for every user.
- remark_template(variables, index, template): the host remark the config
  at this position is named from. For a user on hold, or out of traffic or
  expired, whose admin renamed that host in Nexra for that state, the new
  name; Marzban then fills in {USERNAME}, {DATA_LEFT}, ... as it does for
  its own names. No config is ever added or removed: only names change.

  An out-of-traffic or expired user whose admin set nothing for that state
  gets what this server showed before Nexra's settings existed: the first
  config keeps its name, the rest take turns between a Persian and an
  English "your subscription has ended" line.

What each admin set is pushed here by Nexra (PUT /api/nexra/sub-customization,
sudo admins only, registered by subscription.py) and kept in STORE_PATH, so
it survives restarts and Nexra being unreachable. Nothing here calls out.
"""

from __future__ import annotations

import json
import os
import tempfile
import threading

STORE_PATH = os.environ.get("NEXRA_SUB_STORE", "/var/lib/marzban/nexra_sub.json")
PATCH_VERSION = 2

# Marzban user status -> the state an admin customizes in Nexra.
_STATES = {"on_hold": "on_hold", "limited": "ended", "expired": "ended"}

# What this server showed out-of-traffic and expired users before (the
# "nexra expired-remark patch"), kept for admins who set nothing themselves.
_DEFAULT_ENDED = {
    "limited": (
        "کاربر گرامی حجم اشتراک شما به پایان رسیده است",
        "Dear user, your subscription data has run out",
    ),
    "expired": (
        "کاربر گرامی زمان اشتراک شما به پایان رسیده است",
        "Dear user, your subscription has expired",
    ),
}

# Where attach() leaves the user's status and admin inside Marzban's
# format-variables dict, which is all the config loop gets to see.
_CONTEXT_KEY = "__NEXRA_CONTEXT__"

_lock = threading.Lock()
_cache: dict = {"key": None, "admins": {}, "revision": None}


# ------------------------------------------------------------- storage ----

def _load() -> tuple[dict, str | None]:
    """({lowercased admin username: settings}, revision), re-read only when
    the file changes. Marzban on MySQL matches admin names regardless of
    case, so they are looked up the same way."""
    try:
        st = os.stat(STORE_PATH)
        key = (st.st_mtime_ns, st.st_size)
    except OSError:
        return {}, None
    if key == _cache["key"]:
        return _cache["admins"], _cache["revision"]
    with _lock:
        try:
            with open(STORE_PATH, encoding="utf-8") as f:
                data = json.load(f)
            admins = data.get("admins") if isinstance(data, dict) else None
            admins = {
                str(name).strip().lower(): value
                for name, value in (admins or {}).items()
                if isinstance(value, dict)
            }
            revision = data.get("revision") if isinstance(data, dict) else None
        except Exception:
            admins, revision = {}, None
        _cache.update(key=key, admins=admins, revision=revision)
        return admins, revision


def save(payload: dict) -> None:
    """Replace the stored settings. Written to a temporary file and renamed
    over the old one, so a reader never sees half a file."""
    if not isinstance(payload, dict) or not isinstance(payload.get("admins"), dict):
        raise ValueError("payload must be an object with an 'admins' object")
    directory = os.path.dirname(STORE_PATH) or "."
    fd, tmp = tempfile.mkstemp(dir=directory, prefix=".nexra_sub.", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)
        os.replace(tmp, STORE_PATH)
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def status() -> dict:
    _, revision = _load()
    return {"installed": True, "patch_version": PATCH_VERSION, "revision": revision}


# ------------------------------------------------------------- helpers ----

def _get(obj, name, default=None):
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)


def _plain(value) -> str:
    return str(getattr(value, "value", value) or "")


# ----------------------------------------------------- called by Marzban ----

def title(user, default: str) -> str:
    try:
        return str(_get(user, "username") or default)
    except Exception:
        return default


def attach(format_variables, extra_data) -> None:
    """Remember whose subscription is being built, for remark_template()."""
    try:
        admin = _get(extra_data, "admin")
        format_variables[_CONTEXT_KEY] = {
            "status": _plain(_get(extra_data, "status")),
            "admin": str(_get(admin, "username") or "").strip().lower() if admin is not None else "",
        }
    except Exception:
        pass


def remark_template(format_variables, index: int, template: str) -> str:
    try:
        context = format_variables.get(_CONTEXT_KEY) if hasattr(format_variables, "get") else None
        if not isinstance(context, dict):
            return template
        status_ = context.get("status", "")
        state = _STATES.get(status_)
        if not state:
            return template

        admins, _ = _load()
        settings = (admins.get(context.get("admin") or "") or {}).get(state)
        if isinstance(settings, dict):
            new = (settings.get("renames") or {}).get(template)
            if isinstance(new, str) and new.strip():
                try:
                    # A stray "{" in a name would make Marzban's own
                    # format_map fail and the whole subscription with it.
                    new.format_map(format_variables)
                except Exception:
                    return template
                return new
            return template

        if state == "ended" and index > 0:
            lines = _DEFAULT_ENDED.get(status_)
            if lines:
                return lines[(index - 1) % 2]
        return template
    except Exception:
        return template
