"""Subscription customization: what an admin's users see in their VPN app
before their subscription starts and after it ends.

Two states, each switched on separately by the admin:

- on_hold: the user was made "on hold" and has not connected yet.
- ended: out of traffic or expired.

In both, the admin only renames the configs the user already gets: no
config is added or removed, so an on-hold user can still connect and start
the subscription, and a renewed user gets their configs back under their
own names with the next subscription update.

Nexra only stores this and hands it to Marzban. Marzban applies it while
serving a subscription, through the Nexra patch (marzban-patch/ in this
repository), so a subscription link never changes and is never served by
Nexra. A Marzban without the patch answers 404 to the sync and keeps its own
output; nothing breaks.

Stored on Admins.sub_customization as JSON:

    {"on_hold": {"enabled": bool, "renames": {template: str}},
     "ended":   {"enabled": bool, "renames": {template: str}}}

`renames` is keyed by the Marzban host's remark template (e.g. "🇩🇪 Germany"
or "{USERNAME} {DATA_LEFT}"), which is what stays the same between users.
"""

from __future__ import annotations

import base64
import hashlib
import json
from urllib.parse import parse_qs, unquote, urlsplit

from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from backend.db.model import Admins, Panels
from backend.services.marzban.api import APIService
from backend.utils.logger import logger

MAX_TEXT = 120
MAX_RENAMES = 200

# What an admin may write inside a message or a new name. These are Marzban's
# own names for them, filled in by the patch from the user being served.
VARIABLES = [
    "USERNAME",
    "DATA_LIMIT",
    "DATA_USAGE",
    "DATA_LEFT",
    "DAYS_LEFT",
    "EXPIRE_DATE",
    "JALALI_EXPIRE_DATE",
]

# The payload format the patch reads. Bump only with a matching patch.
PAYLOAD_VERSION = 1


def _clean_text(value: str) -> str:
    # One line each: a newline inside a remark breaks the link list.
    return " ".join(str(value).split())[:MAX_TEXT]


class StateCustomization(BaseModel):
    enabled: bool = False
    renames: dict[str, str] = Field(default_factory=dict)

    @field_validator("renames", mode="before")
    @classmethod
    def _renames(cls, v):
        out: dict[str, str] = {}
        for template, name in (v or {}).items():
            if not isinstance(template, str) or not isinstance(name, str):
                continue
            name = _clean_text(name)
            if template and name and name != template:
                out[template] = name
            if len(out) >= MAX_RENAMES:
                break
        return out


# Subscription pages: what a browser shows for the subscription link. The
# files are installed on Marzban by marzban-patch/install.sh (same slugs,
# pinned there by version and SHA-256); Marzban reports which it has.
DEFAULT_PAGE = "default"
PAGES = [
    {
        "slug": "marzban-sub",
        "name": "Marzban Sub",
        "author": "x0sina",
        "homepage": "https://github.com/x0sina/marzban-sub",
        "description": "شناخته‌شده‌ترین قالب مرزبان: مصرف، انقضا، لینک‌ها با کد QR و راهنمای برنامه‌ها.",
        "loads": "اسکریپت، استایل، آیکون و فونت رو از چند سایت دیگه می‌گیره.",
    },
    {
        "slug": "ashouri-01",
        "name": "Marzban Templates 01",
        "author": "MuhammadAshouri",
        "homepage": "https://github.com/MuhammadAshouri/marzban-templates",
        "description": "قالب ساده و دوزبانه با مصرف، انقضا، کد QR و دانلود برنامه‌ها.",
        "loads": "اسکریپت و استایل رو از سایت‌های دیگه و مخزن سازنده می‌گیره.",
    },
]
PAGE_SLUGS = {p["slug"] for p in PAGES}


class SubCustomization(BaseModel):
    on_hold: StateCustomization = Field(default_factory=StateCustomization)
    ended: StateCustomization = Field(default_factory=StateCustomization)
    page: str = DEFAULT_PAGE

    @field_validator("page", mode="before")
    @classmethod
    def _page(cls, v):
        return v if v in PAGE_SLUGS else DEFAULT_PAGE


def load(admin: Admins) -> SubCustomization:
    try:
        return SubCustomization.model_validate(json.loads(admin.sub_customization or "{}"))
    except Exception:
        return SubCustomization()


def save(db: Session, admin: Admins, value: SubCustomization) -> None:
    # A switched-off state keeps its names, so turning it back on doesn't
    # start from nothing.
    has_anything = (
        value.on_hold.enabled or value.ended.enabled or value.on_hold.renames or value.ended.renames
        or value.page != DEFAULT_PAGE
    )
    admin.sub_customization = value.model_dump_json() if has_anything else None
    db.commit()


# ---------------------------------------------------------------- sync ----

def build_payload(db: Session, panel: Panels) -> dict:
    """Everything the patch on this panel needs: the switched-on states of
    every admin on it, keyed by their Marzban admin username (the same as
    their Nexra username)."""
    admins: dict[str, dict] = {}
    for admin in db.query(Admins).filter(Admins.panel == panel.name).all():
        value = load(admin)
        entry: dict = {}
        for state in ("on_hold", "ended"):
            part: StateCustomization = getattr(value, state)
            if part.enabled and part.renames:
                entry[state] = {"renames": part.renames}
        if value.page != DEFAULT_PAGE:
            entry["page"] = value.page
        if entry:
            admins[admin.username] = entry
    body = {"version": PAYLOAD_VERSION, "admins": admins}
    body["revision"] = hashlib.sha256(
        json.dumps(body, sort_keys=True, ensure_ascii=False).encode()
    ).hexdigest()[:16]
    return body


async def sync(db: Session, panel: Panels, force: bool = False) -> tuple[str, list[str] | None]:
    """Bring the patch on this panel up to date. Returns the state, "synced",
    "not_installed" (Marzban has no patch) or "error" (Marzban unreachable or
    refusing), and the subscription pages Marzban has installed (None when
    it couldn't say: no patch, or one from before pages). Never raises: the
    admin's settings are saved either way and the next sync catches up."""
    api = APIService(url=panel.url, username=panel.username, password=panel.password)
    payload = build_payload(db, panel)
    try:
        code, current = await api.get_sub_customization_status()
        if code in (404, 405):
            return "not_installed", None
        if code != 200:
            return "error", None
        pages = current.get("pages") if isinstance(current.get("pages"), list) else None
        if not force and current.get("revision") == payload["revision"]:
            return "synced", pages
        code = await api.push_sub_customization(payload)
        if code in (404, 405):
            return "not_installed", None
        return ("synced" if code == 200 else "error"), pages
    except Exception as e:
        logger.warning(f"Sub customization: could not sync panel {panel.name}: {e}")
        return "error", None


async def page_preview(panel: Panels, admin: Admins, page: str) -> tuple[int, str]:
    """(status, HTML or error) of one subscription page rendered by Marzban
    for the admin's newest user. 404 when the admin has no user yet."""
    if page != DEFAULT_PAGE and page not in PAGE_SLUGS:
        return 422, "Unknown page"
    api = APIService(url=panel.url, username=panel.username, password=panel.password)
    users, _ = await api.list_newest_users(1, [admin.username])
    if not users:
        return 404, "No user to preview with"
    origin = ""
    if panel.sub_url:
        parts = urlsplit(panel.sub_url)
        if parts.scheme and parts.netloc:
            origin = f"{parts.scheme}://{parts.netloc}"
    return await api.get_sub_page_preview(page, users[0]["username"], origin)


# ------------------------------------------------------------- preview ----

def _parse_link(link: str) -> dict:
    """Name, protocol, transport and security of one share link, as the VPN
    app shows them under each config."""
    out = {"remark": "", "protocol": "", "network": "tcp", "security": ""}
    scheme, _, rest = link.partition("://")
    out["protocol"] = scheme.lower()
    try:
        if out["protocol"] == "vmess":
            raw = rest.split("#", 1)[0]
            raw += "=" * (-len(raw) % 4)
            data = json.loads(base64.b64decode(raw).decode("utf-8", "replace"))
            out["remark"] = str(data.get("ps", ""))
            out["network"] = str(data.get("net") or "tcp")
            out["security"] = str(data.get("tls") or "")
        else:
            parts = urlsplit(link)
            out["remark"] = unquote(parts.fragment or "")
            query = parse_qs(parts.query)
            out["network"] = (query.get("type") or ["tcp"])[0]
            out["security"] = (query.get("security") or [""])[0]
    except Exception:
        pass
    if out["security"] in ("none", "inbound_default"):
        out["security"] = ""
    return out


def _host_entries(hosts: dict, inbounds_detail: dict, user_inbounds: dict | None) -> list[dict]:
    """One entry per config a user with these inbounds gets, in Marzban's
    order: inbound by inbound in the order /api/hosts lists them, host by host."""
    by_tag: dict[str, dict] = {}
    for protocol, items in (inbounds_detail or {}).items():
        for item in items or []:
            by_tag[item.get("tag")] = {**item, "protocol": protocol}

    allowed: set[str] | None = None
    if user_inbounds:
        allowed = {tag for tags in user_inbounds.values() for tag in (tags or [])}

    entries = []
    for tag, tag_hosts in (hosts or {}).items():
        if allowed is not None and tag not in allowed:
            continue
        inbound = by_tag.get(tag, {})
        for host in tag_hosts or []:
            if host.get("is_disabled"):
                continue
            security = host.get("security") or "inbound_default"
            if security == "inbound_default":
                security = inbound.get("tls") or ""
            entries.append({
                "template": host.get("remark") or "",
                "protocol": inbound.get("protocol", ""),
                "network": inbound.get("network") or "tcp",
                "security": "" if security == "none" else security,
            })
    return entries


async def build_preview(panel: Panels, admin: Admins) -> dict:
    """The admin's configs as their users see them now, from one of their
    real users (the newest), each paired with the host template it comes
    from so it can be renamed."""
    api = APIService(url=panel.url, username=panel.username, password=panel.password)
    sample = None
    try:
        users, _ = await api.list_newest_users(1, [admin.username])
        sample = users[0] if users else None
    except Exception as e:
        logger.warning(f"Sub customization: no sample user for {admin.username}: {e}")

    user_inbounds = (sample or {}).get("inbounds")
    if not user_inbounds:
        try:
            user_inbounds = json.loads(admin.marzban_inbounds or "{}") or None
        except (TypeError, ValueError):
            user_inbounds = None

    entries = _host_entries(await api.get_hosts(), await api.get_inbounds_detail(), user_inbounds)
    links = [_parse_link(link) for link in (sample or {}).get("links") or []]

    if links and len(links) == len(entries):
        # The usual case: one link per host, in the same order. Show what the
        # user really sees, keep the template for renaming.
        configs = [
            {**link, "template": entry["template"]}
            for link, entry in zip(links, entries)
        ]
    elif links:
        # Hosts changed since, or Marzban dropped some: show the real list,
        # unrenamable (the template is unknown).
        configs = [{**link, "template": None} for link in links]
    else:
        configs = [{**entry, "remark": entry["template"]} for entry in entries]

    return {
        "sample_user": None if not sample else {
            "username": sample.get("username"),
            "status": sample.get("status"),
            "used_traffic": sample.get("used_traffic") or 0,
            "data_limit": sample.get("data_limit") or 0,
            "expire": sample.get("expire"),
        },
        "configs": configs,
    }
