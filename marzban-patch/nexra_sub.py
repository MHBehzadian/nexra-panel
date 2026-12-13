"""Nexra subscription customization, inside Marzban.

Installed next to Marzban's own code (see install.sh). Marzban's
subscription code calls two functions from here; everything else in Marzban
is untouched. The rule throughout: whatever goes wrong in here, Marzban
serves the subscription exactly as it would without this file.

- profile_title(user, default): the name the VPN app shows above the
  configs. The subscription's own username, for every user.
- remark_template(user, template): the host remark a config is named from.
  For a user on hold, or out of traffic or expired, whose admin renamed that
  host in Nexra for that state, the new name. Marzban then fills in its
  variables ({USERNAME}, {DATA_LEFT}, ...) as it does for its own names.

No config is ever added or removed: only names change.

What each admin set is pushed here by Nexra (PUT /api/nexra/sub-customization,
sudo admins only) and kept in STORE_PATH, so it survives restarts and Nexra
being unreachable. Nothing here ever calls out to Nexra.
"""

from __future__ import annotations

import json
import os
import tempfile
import threading

STORE_PATH = os.environ.get("NEXRA_SUB_STORE", "/var/lib/marzban/nexra_sub.json")
PATCH_VERSION = 1

# Marzban user status -> the state the admin customizes in Nexra.
_STATES = {"on_hold": "on_hold", "limited": "ended", "expired": "ended"}

_lock = threading.Lock()
_cache: dict = {"mtime": None, "data": {}}


# ------------------------------------------------------------- storage ----

def _load() -> dict:
    """The stored settings, re-read only when the file changes."""
    try:
        st = os.stat(STORE_PATH)
        mtime = (st.st_mtime_ns, st.st_size)
    except OSError:
        return {}
    if mtime == _cache["mtime"]:
        return _cache["data"]
    with _lock:
        try:
            with open(STORE_PATH, encoding="utf-8") as f:
                data = json.load(f)
            if not isinstance(data, dict):
                data = {}
        except Exception:
            data = {}
        _cache["mtime"], _cache["data"] = mtime, data
        return data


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
    data = _load()
    return {"installed": True, "patch_version": PATCH_VERSION, "revision": data.get("revision")}


# --------------------------------------------------------- user access ----

def _get(obj, name, default=None):
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)


def _status(user) -> str:
    value = _get(user, "status")
    return str(getattr(value, "value", value) or "")


def _admin_username(user) -> str | None:
    admin = _get(user, "admin")
    if admin is None:
        return None
    return _get(admin, "username")


def _settings_for(user) -> dict:
    username = _admin_username(user)
    if not username:
        return {}
    entry = (_load().get("admins") or {}).get(username)
    return entry if isinstance(entry, dict) else {}


# ----------------------------------------------------------------- api ----

def profile_title(user, default: str) -> str:
    try:
        return str(_get(user, "username") or default)
    except Exception:
        return default


def remark_template(user, template: str) -> str:
    try:
        state = _STATES.get(_status(user))
        if not state:
            return template
        renames = (_settings_for(user).get(state) or {}).get("renames") or {}
        new = renames.get(template)
        return new if isinstance(new, str) and new.strip() else template
    except Exception:
        return template
