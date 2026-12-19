from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session


from backend.db import crud
from backend.db.engin import get_db
from backend.auth import get_current_admin
from backend.schema._input import ClientInput, ClientUpdateInput
from backend.services import (
    add_new_user,
    update_a_user,
    delete_a_user,
    get_all_users_from_panel,
    reset_a_user_usage,
)
from backend.schema.output import ResponseModel
from backend.services.marzban import APIService as MarzbanAPI
from backend.services.marzban import sub_customization
from backend.utils import analytics
from backend.utils.logger import logger
from backend.utils.settings_store import get_node_names

router = APIRouter(prefix="/admin", tags=["Admin"])


@router.get("/user", description="Get all users")
async def get_all_users(
    db: Session = Depends(get_db), current_admin: dict = Depends(get_current_admin)
):
    if current_admin["role"] != "admin":
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content={"detail": "Not authorized to access this resource."},
        )

    result = await get_all_users_from_panel(
        admin_username=current_admin["username"], db=db
    )
    return result


@router.post("/user", description="Add a new user")
async def add_user(
    user_input: ClientInput,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    if current_admin["role"] != "admin":
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content={"detail": "Not authorized to access this resource."},
        )

    result = await add_new_user(
        admin_username=current_admin["username"], user_input=user_input, db=db
    )
    return result


@router.put("/user/{uuid}", description="Update an existing user")
async def update_user(
    uuid: str,
    user_input: ClientUpdateInput,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    if current_admin["role"] != "admin":
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content={"detail": "Not authorized to access this resource."},
        )

    result = await update_a_user(
        admin_username=current_admin["username"],
        uuid=uuid,
        user_input=user_input,
        db=db,
    )
    return result


@router.put("/user/{email}/reset", description="Reset user usage statistics")
async def reset_user_usage(
    email: str,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    if current_admin["role"] != "admin":
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content={"detail": "Not authorized to access this resource."},
        )

    result = await reset_a_user_usage(
        admin_username=current_admin["username"], email=email, db=db
    )
    return result


@router.delete("/user/{uuid}", description="Delete a user")
async def delete_user(
    uuid: str,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    if current_admin["role"] != "admin":
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content={"detail": "Not authorized to access this resource."},
        )

    result = await delete_a_user(
        admin_username=current_admin["username"], uuid=uuid, db=db
    )
    return result


@router.get("/analytics", description="Usage, sales forecast and node ranking for the Analytics page")
async def get_analytics(
    period: str = "1d",
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    if current_admin["role"] != "admin":
        return JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content={"detail": "Not authorized to access this resource."},
        )
    admin = crud.get_admin_by_username(db, current_admin["username"])
    if admin is None:
        return JSONResponse(status_code=status.HTTP_404_NOT_FOUND, content={"detail": "Admin not found."})
    if period not in analytics.NODE_PERIODS:
        period = "1d"

    data = analytics.build_admin_analytics(db, admin)

    # The node ranking is the one part read from Marzban itself; when it
    # can't be read, the rest of the page still loads.
    data["nodes"] = {"period": period, "items": None, "total": 0}
    panel = crud.get_panel_by_name(db, admin.panel)
    if panel and panel.panel_type == "marzban" and panel.is_active:
        try:
            api_service = MarzbanAPI(url=panel.url, username=panel.username, password=panel.password)
            items = await analytics.admin_node_usage(api_service, admin, period)
            items = analytics.apply_node_names(items, get_node_names().get(str(panel.id), {}))
            data["nodes"] = {"period": period, "items": items, "total": sum(n["used"] for n in items)}
        except Exception as e:
            logger.warning(f"Analytics: could not read node usage of {admin.username}: {e}")

    return ResponseModel(success=True, message="Analytics retrieved successfully", data=data)


# ------------------------------------------------ subscription customization

def _sub_customization_context(db: Session, current_admin: dict):
    """(admin, panel) for the subscription customization endpoints, or the
    error response to return instead."""
    if current_admin["role"] != "admin":
        return None, None, JSONResponse(
            status_code=status.HTTP_403_FORBIDDEN,
            content={"detail": "Not authorized to access this resource."},
        )
    admin = crud.get_admin_by_username(db, current_admin["username"])
    if admin is None:
        return None, None, JSONResponse(status_code=status.HTTP_404_NOT_FOUND, content={"detail": "Admin not found."})
    panel = crud.get_panel_by_name(db, admin.panel)
    return admin, panel, None


@router.get("/sub-customization", description="Subscription customization settings and a preview of the admin's configs")
async def get_sub_customization(
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    admin, panel, error = _sub_customization_context(db, current_admin)
    if error:
        return error

    data = {
        "settings": sub_customization.load(admin).model_dump(),
        "variables": sub_customization.VARIABLES,
        "limits": {"text": sub_customization.MAX_TEXT},
        "supported": bool(panel and panel.panel_type == "marzban"),
        "preview": None,
        "sync": None,
        # The page catalog; "installed" says which of them this panel's
        # Marzban has (None: unknown, the patch is missing or older).
        "pages": sub_customization.PAGES,
        "installed_pages": None,
    }
    if not data["supported"] or not panel.is_active:
        return ResponseModel(success=True, message="Subscription customization retrieved", data=data)

    try:
        data["preview"] = await sub_customization.build_preview(panel, admin)
    except Exception as e:
        logger.warning(f"Sub customization: preview for {admin.username} failed: {e}")
    # Also catches up a Marzban that missed an earlier save (it was down, or
    # the patch went in after the settings were made).
    data["sync"], data["installed_pages"] = await sub_customization.sync(db, panel)
    return ResponseModel(success=True, message="Subscription customization retrieved", data=data)


@router.put("/sub-customization", description="Save the subscription customization and send it to Marzban")
async def put_sub_customization(
    value: sub_customization.SubCustomization,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    admin, panel, error = _sub_customization_context(db, current_admin)
    if error:
        return error
    if not panel or panel.panel_type != "marzban":
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"detail": "Subscription customization works on Marzban panels only."},
        )

    sub_customization.save(db, admin, value)
    sync_state, _ = await sub_customization.sync(db, panel) if panel.is_active else ("error", None)
    return ResponseModel(
        success=True,
        message="Subscription customization saved",
        data={"settings": sub_customization.load(admin).model_dump(), "sync": sync_state},
    )


@router.get("/sub-customization/page-preview", description="A subscription page rendered by Marzban for one of the admin's users")
async def get_sub_page_preview(
    page: str,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    admin, panel, error = _sub_customization_context(db, current_admin)
    if error:
        return error
    if not panel or panel.panel_type != "marzban" or not panel.is_active:
        return JSONResponse(status_code=status.HTTP_400_BAD_REQUEST, content={"detail": "Marzban panel not available."})
    try:
        code, body = await sub_customization.page_preview(panel, admin, page)
    except Exception as e:
        logger.warning(f"Sub page preview for {admin.username} failed: {e}")
        code, body = 502, "Marzban could not be reached"
    if code != 200:
        return JSONResponse(status_code=status.HTTP_200_OK, content={"success": False, "message": body[:300], "data": None})
    return ResponseModel(success=True, message="Preview rendered", data={"html": body})
