"""What the Nexra edge (edge/, on a server inside Iran in front of the panel)
fetches from the panel while it can reach it, so it can stand in when it
can't: the accounts to sign admins in with, and the built pages.

Locked behind EDGE_SYNC_SECRET, and switched off while that is unset.
"""

from __future__ import annotations

import hashlib
import hmac
import io
import os
import tarfile
import threading
from pathlib import Path

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy.orm import Session

from backend.auth.auth import suspended_message
from backend.auth.hash import hash_password, verify_password
from backend.config import config
from backend.db import crud
from backend.db.engin import get_db

router = APIRouter(prefix="/edge/sync", tags=["Edge"])

DIST = Path(__file__).resolve().parents[3] / "frontend" / "dist"


def verify_edge_secret(x_edge_secret: str = Header(default="")) -> None:
    secret = config.EDGE_SYNC_SECRET
    if not secret or not hmac.compare_digest(x_edge_secret.encode(), secret.encode()):
        # As if there were nothing here.
        raise HTTPException(status_code=404, detail="Not Found")


_superadmin_hash: dict[str, str] = {}


def superadmin_hash() -> str:
    """The superadmin's password lives in .env in the clear; the edge gets a
    bcrypt hash of it, made once per start."""
    password = config.ADMIN_PASSWORD
    cached = _superadmin_hash.get("hash")
    if cached and verify_password(password, cached):
        return cached
    _superadmin_hash["hash"] = hash_password(password)
    return _superadmin_hash["hash"]


@router.get("/ping", dependencies=[Depends(verify_edge_secret)])
async def ping():
    return {"ok": True}


@router.get("/accounts", dependencies=[Depends(verify_edge_secret)])
async def accounts(db: Session = Depends(get_db)):
    out = [
        {
            "username": config.ADMIN_USERNAME,
            "hash": superadmin_hash(),
            "role": "superadmin",
            "panel": "main",
            "white_label": False,
            "active": True,
        }
    ]
    for admin in crud.get_all_admins(db):
        white_label = bool(admin.white_label)
        row = {
            "username": admin.username,
            "hash": admin.hashed_password,
            "role": "admin",
            "panel": admin.panel,
            "white_label": white_label,
            "active": bool(admin.is_active),
        }
        if admin.suspended_reason:
            row["suspended_reason"] = admin.suspended_reason
            row["suspended_message"] = suspended_message(admin.suspended_reason, white_label)
            # A lock replaces the password; the edge lets a locked admin into
            # the chat only, with the password they had before it. Without one
            # on record (locked before this was kept), not at all.
            row["hash"] = admin.previous_hashed_password or ""
        out.append(row)
    return JSONResponse(
        {
            "jwt_secret": config.JWT_SECRET_KEY,
            "jwt_expires": config.JWT_ACCESS_TOKEN_EXPIRES,
            "accounts": out,
        },
        headers={"Cache-Control": "no-store"},
    )


_bundle_lock = threading.Lock()
_bundle_cache: dict[str, object] = {}


def _dist_stamp() -> tuple:
    stamp = []
    for root, _, files in os.walk(DIST):
        for name in files:
            p = os.path.join(root, name)
            st = os.stat(p)
            stamp.append((p, st.st_size, st.st_mtime_ns))
    return tuple(sorted(stamp))


def _build_bundle() -> tuple[bytes, str]:
    """frontend/dist as the panel serves it (URLPATH already filled in by the
    entrypoint), as a tar.gz, rebuilt only when the files change."""
    with _bundle_lock:
        stamp = _dist_stamp()
        if _bundle_cache.get("stamp") == stamp:
            return _bundle_cache["data"], _bundle_cache["etag"]  # type: ignore[return-value]
        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode="w:gz", compresslevel=6) as tar:
            for p, _, _ in stamp:
                rel = os.path.relpath(p, DIST)
                info = tar.gettarinfo(p, arcname=rel)
                info.mtime = 0
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                with open(p, "rb") as f:
                    tar.addfile(info, f)
        data = buf.getvalue()
        etag = '"' + hashlib.sha256(data).hexdigest()[:32] + '"'
        _bundle_cache.update(stamp=stamp, data=data, etag=etag)
        return data, etag


@router.get("/bundle", dependencies=[Depends(verify_edge_secret)])
async def bundle(request: Request):
    if not (DIST / "index.html").exists():
        raise HTTPException(status_code=404, detail="Frontend build not found")
    data, etag = _build_bundle()
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={"ETag": etag})
    return Response(data, media_type="application/gzip", headers={"ETag": etag, "Cache-Control": "no-store"})
