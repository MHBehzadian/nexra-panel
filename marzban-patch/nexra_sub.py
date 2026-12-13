"""Nexra subscription customization, inside Marzban.

Installed next to Marzban's own code (see install.sh). Marzban's
subscription code calls three functions from here; everything else in
Marzban is untouched. The rule throughout: whatever goes wrong in here,
Marzban serves the subscription exactly as it would without this file.

- profile_title(user): the name the VPN app shows above the configs. The
  subscription's own username, for every user.
- remark_template(user, template): the host remark a config is named from.
  For an on-hold user whose admin renamed that host in Nexra, the new name.
- customize_links(user, links, variables): the final v2ray link list. On
  hold: the admin's message lines first, then the real links. Out of traffic
  or expired: the message lines only.

What each admin set is pushed here by Nexra (PUT /api/nexra/sub-customization,
sudo admins only) and kept in STORE_PATH, so it survives restarts and Nexra
being unreachable. Nothing here ever calls out to Nexra.
"""

from __future__ import annotations

import json
import os
import tempfile
import threading
from urllib.parse import quote

STORE_PATH = os.environ.get("NEXRA_SUB_STORE", "/var/lib/marzban/nexra_sub.json")
PATCH_VERSION = 1

# A config that connects nowhere: the app lists it, by its name, and that is
# all it is for. 127.0.0.1:1 so that even a tap on it only fails locally.
_MESSAGE_LINK = (
    "vless://00000000-0000-0000-0000-000000000000@127.0.0.1:1"
    "?encryption=none&security=none&type=tcp#{name}"
)

_ON_HOLD = "on_hold"
_ENDED = ("limited", "expired")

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


class _SafeDict(dict):
    """Leaves an unknown {NAME} as it was written instead of failing."""

    def __missing__(self, key):
        return "{" + key + "}"


def _fill(text: str, variables: dict) -> str:
    try:
        return str(text).format_map(_SafeDict(variables or {}))
    except Exception:
        return str(text)


# ----------------------------------------------------------------- api ----

def profile_title(user, default: str) -> str:
    try:
        return str(_get(user, "username") or default)
    except Exception:
        return default


def remark_template(user, template: str) -> str:
    try:
        if _status(user) != _ON_HOLD:
            return template
        renames = (_settings_for(user).get(_ON_HOLD) or {}).get("renames") or {}
        new = renames.get(template)
        return new if isinstance(new, str) and new.strip() else template
    except Exception:
        return template


def customize_links(user, links: list[str], variables: dict | None = None) -> list[str]:
    try:
        state = _status(user)
        settings = _settings_for(user)
        if state == _ON_HOLD:
            key = _ON_HOLD
        elif state in _ENDED:
            key = "ended"
        else:
            return links
        messages = [m for m in ((settings.get(key) or {}).get("messages") or []) if isinstance(m, str) and m.strip()]
        if not messages:
            return links
        fake = [_MESSAGE_LINK.format(name=quote(_fill(m, variables), safe="")) for m in messages]
        return fake + list(links) if key == _ON_HOLD else fake
    except Exception:
        return links
