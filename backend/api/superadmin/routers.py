from fastapi import APIRouter, Depends, status, UploadFile, File, Form
from fastapi.responses import JSONResponse, FileResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
import os

from backend.schema.output import (
    ResponseModel,
    AdminOutput,
    PanelOutput,
    ServerOutput,
    ServerCreatedOutput,
)
from backend.schema._input import (
    AdminInput,
    AdminUpdateInput,
    PanelInput,
    ServerInput,
    ServerReorderInput,
    SettingsInput,
    NodeNamesInput,
)
from backend.db import crud
from backend.db.engin import get_db
from backend.services import create_new_panel, update_a_panel
from backend.services.marzban.api import APIService as MarzbanAPI
from backend.utils.logger import logger, get_10_logs
from backend.utils.backup import restore_database
from backend.auth.auth import get_current_superadmin
from backend.utils.system import get_system_info
from backend.utils.marzban_overview import (
    PERIODS,
    build_marzban_overview,
)
from backend.utils.settings_store import (
    get_settings,
    update_settings,
    save_logo,
    get_node_names,
    set_panel_node_names,
    parse_festival_end,
    save_festival_banner,
    delete_festival_banner,
)
from backend.utils.banners import save_banner, delete_banner, get_banner_path
from backend.utils.telegram import send_backup_to_telegram
from backend.utils.servers import server_status
from backend.utils.business import build_report

router = APIRouter(prefix="/superadmin", tags=["superadmin"])


@router.get("/admins", description="Get all admins")
async def get_admins(
    db: Session = Depends(get_db), current_admin: dict = Depends(get_current_superadmin)
):
    all_admins = crud.get_all_admins(db)
    return ResponseModel(
        success=True,
        message="Admins retrieved successfully",
        data=[AdminOutput.from_orm(admin) for admin in all_admins],
    )


@router.post("/admin", description="create a new admin", response_model=ResponseModel)
async def create_admin(
    admin_input: AdminInput,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    if crud.get_admin_by_username(db, admin_input.username):
        logger.warning(
            f"Attempt to create admin with duplicate username: {admin_input.username}"
        )
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={
                "success": False,
                "message": "Admin with this username already exists",
            },
        )

    crud.add_admin(db, admin_input)
    logger.info(f"New admin created: {admin_input.username}")
    return ResponseModel(
        success=True,
        message="Admin created successfully",
    )


@router.put("/admin/{admin_id}", response_model=ResponseModel)
async def update_admin(
    admin_id: int,
    admin_input: AdminUpdateInput,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    if not crud.get_admin_by_username(db, admin_input.username):
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={
                "success": False,
                "message": "Admin not found",
            },
        )
    update_admin = crud.update_admin_values(db, admin_id, admin_input)
    if update_admin:
        return ResponseModel(
            success=True,
            message="Admin updated successfully",
        )


@router.delete("/admin/{admin_id}", response_model=ResponseModel)
async def delete_admin(
    admin_id: int,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    remove_admin = crud.remove_admin(db, admin_id)
    if not remove_admin:
        logger.warning(f"Attempt to delete non-existent admin with id: {admin_id}")
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={
                "success": False,
                "message": "Admin not found",
            },
        )
    logger.info(f"Admin deleted with id: {admin_id}")
    return ResponseModel(
        success=True,
        message="Admin deleted successfully",
    )


@router.patch("/admin/{admin_id}/status", response_model=ResponseModel)
async def toggle_admin_status(
    admin_id: int,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    status_changed = crud.change_admin_status(db, admin_id)
    if not status_changed:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={
                "success": False,
                "message": "Admin not found",
            },
        )
    return ResponseModel(
        success=True,
        message="Admin status changed successfully",
    )


@router.get("/panels", description="Get all panels")
async def get_panels(
    db: Session = Depends(get_db), current_admin: dict = Depends(get_current_superadmin)
):
    all_panels = crud.get_all_panels(db)
    return ResponseModel(
        success=True,
        message="Panels retrieved successfully",
        data=[PanelOutput.from_orm(panel) for panel in all_panels],
    )


@router.post("/panel", description="add a new panel", response_model=ResponseModel)
async def create_panel(
    panel_input: PanelInput,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    if crud.get_panel_by_name(db, panel_input.name):
        logger.warning(
            f"Attempt to create panel with duplicate name: {panel_input.name}"
        )
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={
                "success": False,
                "message": "Panel with this name already exists",
            },
        )

    connection = await create_new_panel(db, panel_input)
    if not connection:
        logger.error(
            f"Failed to connect to panel: {panel_input.name} at {panel_input.url}"
        )
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "success": False,
                "message": "Failed to connect to the panel with provided credentials",
            },
        )

    crud.add_panel(db, panel_input)
    logger.info(f"New panel created: {panel_input.name}")
    return ResponseModel(
        success=True,
        message="Panel created successfully",
    )


@router.put("/panel/{panel_id}", response_model=ResponseModel)
async def update_panel(
    panel_id: int,
    panel_input: PanelInput,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    if not crud.get_panel_by_id(db, panel_id):
        logger.warning(f"Attempt to update non-existent panel with id: {panel_id}")
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={
                "success": False,
                "message": "Panel not found",
            },
        )
    connection = await update_a_panel(db, panel_input)
    if not connection:
        logger.error(
            f"Failed to connect to panel: {panel_input.name} at {panel_input.url} during update"
        )
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "success": False,
                "message": "Failed to connect to the panel with provided credentials",
            },
        )

    crud.update_panel_values(db, panel_id, panel_input)
    logger.info(f"Panel updated with id: {panel_id} ({panel_input.name})")
    return ResponseModel(
        success=True,
        message="Panel updated successfully",
    )


@router.delete("/panel/{panel_id}", response_model=ResponseModel)
async def delete_panel(
    panel_id: int,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    remove_panel = crud.remove_panel(db, panel_id)
    if not remove_panel:
        logger.warning(f"Attempt to delete non-existent panel with id: {panel_id}")
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={
                "success": False,
                "message": "Panel not found",
            },
        )
    logger.info(f"Panel deleted with id: {panel_id}")
    return ResponseModel(
        success=True,
        message="Panel deleted successfully",
    )


@router.patch("/panel/{panel_id}/status", response_model=ResponseModel)
async def toggle_panel_status(
    panel_id: int,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    status_changed = crud.change_panel_status(db, panel_id)
    if not status_changed:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={
                "success": False,
                "message": "Panel not found",
            },
        )
    return ResponseModel(
        success=True,
        message="Panel status changed successfully",
    )


@router.get("/panel/{panel_name}/inbounds")
async def get_panel_inbounds(
    panel_name: str,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    """Get available inbounds for a Marzban panel"""
    panel = crud.get_panel_by_name(db, panel_name)
    if not panel:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={
                "success": False,
                "message": "Panel not found",
            },
        )

    if panel.panel_type != "marzban":
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "success": False,
                "message": "Only Marzban panels support inbound selection",
            },
        )

    try:
        api_service = MarzbanAPI(
            url=panel.url,
            username=panel.username,
            password=panel.password,
        )
        inbounds = await api_service.get_inbounds()
        return ResponseModel(
            success=True, message="Inbounds retrieved successfully", data=inbounds
        )
    except Exception as e:
        logger.error(f"Failed to fetch inbounds from panel {panel_name}: {str(e)}")
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "success": False,
                "message": f"Failed to fetch inbounds: {str(e)}",
            },
        )


@router.get("/backup", description="Download database backup")
async def download_backup(admin: dict = Depends(get_current_superadmin)):
    """Download the current database as a backup file"""
    db_path = "/app/data/walpanel.db"
    if not os.path.exists(db_path):
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={
                "success": False,
                "message": "Database file not found",
            },
        )

    return FileResponse(
        path=db_path,
        filename="walpanel.db",
        media_type="application/octet-stream",
    )


@router.post(
    "/restore",
    description="Restore database from uploaded file",
    response_model=ResponseModel,
)
async def restore_backup(
    file: UploadFile = File(...), admin: dict = Depends(get_current_superadmin)
):
    """Restore database from an uploaded backup file"""
    if not file.filename.endswith(".db"):
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "success": False,
                "message": "Only .db files are allowed",
            },
        )

    db_path = "/app/data/walpanel.db"
    try:
        restore_database(db_path, file)
        return ResponseModel(
            success=True,
            message="Database restored successfully. Please restart the container to apply changes.",
        )

    except Exception as e:
        logger.error(f"Restore failed: {str(e)}")
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "success": False,
                "message": f"Failed to restore database: {str(e)}",
            },
        )


@router.get("/logs", description="Get application logs")
async def get_logs(admin: dict = Depends(get_current_superadmin)):
    """Get the last 10 application logs"""
    try:
        logs = get_10_logs()
        return ResponseModel(
            success=True,
            message="Logs retrieved successfully",
            data=logs,
        )
    except Exception as e:
        logger.error(f"Failed to retrieve logs: {str(e)}")
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "success": False,
                "message": f"Failed to retrieve logs: {str(e)}",
            },
        )


@router.get("/news", description="Get news")
async def get_news(
    db: Session = Depends(get_db), admin: dict = Depends(get_current_superadmin)
):
    """Get the news"""
    try:
        news = crud.get_news(db)
        return ResponseModel(
            success=True,
            message="News retrieved successfully",
            data=list(
                map(
                    lambda x: {
                        "id": x.id,
                        "message": x.message,
                        "created_at": x.created_at,
                        "has_banner": get_banner_path(x.id) is not None,
                    },
                    news,
                )
            ),
        )
    except Exception as e:
        logger.error(f"Failed to retrieve news: {str(e)}")
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "success": False,
                "message": f"Failed to retrieve news: {str(e)}",
            },
        )


@router.post("/news", description="Add news", response_model=ResponseModel)
async def add_news(
    message: str | None = Form(None, max_length=250),
    image: UploadFile | None = File(None),
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    """Add news: a message, a banner image, or both - at least one is required."""
    text = (message or "").strip() or None

    image_bytes: bytes | None = None
    if image is not None and image.filename:
        image_bytes = await image.read()
        if image_bytes and not (image.content_type or "").startswith("image/"):
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={"success": False, "message": "Only image files are allowed"},
            )

    if not text and not image_bytes:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "success": False,
                "message": "Add a message, a banner image, or both",
            },
        )

    try:
        news = crud.add_news(db, text)
        if image_bytes:
            save_banner(news.id, image_bytes)
        return ResponseModel(
            success=True,
            message="News added successfully",
        )
    except Exception as e:
        logger.error(f"Failed to add news: {str(e)}")
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "success": False,
                "message": f"Failed to add news: {str(e)}",
            },
        )


@router.delete(
    "/news/{news_id}", description="Delete news", response_model=ResponseModel
)
async def delete_news(
    news_id: int,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    """Delete news by ID"""
    try:
        news = db.query(crud.News).filter(crud.News.id == news_id).first()
        if not news:
            return JSONResponse(
                status_code=status.HTTP_404_NOT_FOUND,
                content={
                    "success": False,
                    "message": "News not found",
                },
            )
        db.delete(news)
        db.commit()
        delete_banner(news_id)
        return ResponseModel(
            success=True,
            message="News deleted successfully",
        )
    except Exception as e:
        logger.error(f"Failed to delete news: {str(e)}")
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "success": False,
                "message": f"Failed to delete news: {str(e)}",
            },
        )


@router.get("/system", description="Get system information")
async def get_system_info_endpoint(
    db: Session = Depends(get_db), current_admin: dict = Depends(get_current_superadmin)
):

    system_info = get_system_info()
    return JSONResponse(content={"success": True, "data": system_info})


@router.get("/marzban/overview", description="Aggregated Marzban stats for the dashboard")
async def get_marzban_overview(
    period: str = "1d",
    refresh: bool = False,
    # The admin ratio costs an extra Marzban API call, so the frontend only
    # asks for it on page load / manual refresh - not on the silent 30s poll.
    include_admins: bool = False,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_superadmin),
):
    """User counts, lifetime traffic, host CPU/RAM and per-node usage for the
    first active Marzban panel. Failures degrade to an empty payload rather
    than an error so one unreachable panel never blanks the dashboard."""
    if period not in PERIODS:
        period = "1d"

    panel = next(
        (
            p
            for p in crud.get_all_panels(db)
            if p.panel_type == "marzban" and p.is_active
        ),
        None,
    )

    if not panel:
        return ResponseModel(
            success=True,
            message="No active Marzban panel configured",
            data=None,
        )

    try:
        api_service = MarzbanAPI(
            url=panel.url,
            username=panel.username,
            password=panel.password,
        )
        data = await build_marzban_overview(
            api_service, panel.name, period, force=refresh
        )

        # Ratio of admins who have a Nexra Panel account vs. admins that only
        # exist in Marzban itself (created directly, never onboarded here).
        # Left out of the payload entirely (not even null) when not asked
        # for, so the frontend knows to keep showing its last-known value
        # instead of reading an absent ratio as "failed".
        if include_admins:
            try:
                marzban_admins = await api_service.get_admins()
                marzban_usernames = {a["username"] for a in marzban_admins if a.get("username")}
                nexra_usernames = {a.username for a in crud.get_all_admins(db)}
                data["admins"] = {
                    "nexra": len(nexra_usernames),
                    "marzban_only": len(marzban_usernames - nexra_usernames),
                }
            except Exception as e:
                logger.warning(f"Failed to compute admin ratio from {panel.name}: {str(e)}")
                data["admins"] = None

        return ResponseModel(
            success=True,
            message="Marzban overview retrieved successfully",
            data=data,
        )
    except Exception as e:
        logger.error(f"Failed to build Marzban overview from {panel.name}: {str(e)}")
        return ResponseModel(
            success=True,
            message=f"Marzban is unreachable: {str(e)}",
            data=None,
        )


def _server_to_output(server) -> ServerOutput:
    return ServerOutput(
        id=server.id,
        name=server.name,
        status=server_status(server),
        last_seen_at=server.last_seen_at,
        cpu_percent=server.cpu_percent,
        cpu_cores=server.cpu_cores,
        ram_used=server.ram_used,
        ram_total=server.ram_total,
        swap_used=server.swap_used,
        swap_total=server.swap_total,
        disk_used=server.disk_used,
        disk_total=server.disk_total,
    )


@router.get("/servers", description="Get all monitored servers")
async def get_servers(
    db: Session = Depends(get_db), current_admin: dict = Depends(get_current_superadmin)
):
    servers = crud.get_all_servers(db)
    return ResponseModel(
        success=True,
        message="Servers retrieved successfully",
        data=[_server_to_output(s) for s in servers],
    )


@router.post("/servers", description="Add a server to monitor")
async def create_server(
    server_input: ServerInput,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    if any(s.name == server_input.name for s in crud.get_all_servers(db)):
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={"success": False, "message": "A server with this name already exists"},
        )

    server = crud.add_server(db, server_input.name)
    logger.info(f"New monitored server added: {server.name}")
    return ResponseModel(
        success=True,
        message="Server added successfully",
        data=ServerCreatedOutput(id=server.id, name=server.name, token=server.token),
    )


@router.put("/servers/reorder", description="Set the display order of monitored servers")
async def reorder_servers(
    reorder_input: ServerReorderInput,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    if not crud.reorder_servers(db, reorder_input.ordered_ids):
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"success": False, "message": "ordered_ids must list every existing server exactly once"},
        )
    return ResponseModel(success=True, message="Server order updated")


@router.put("/servers/{server_id}", description="Rename a monitored server")
async def rename_server(
    server_id: int,
    server_input: ServerInput,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    if not crud.rename_server(db, server_id, server_input.name):
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"success": False, "message": "Server not found"},
        )
    return ResponseModel(success=True, message="Server renamed successfully")


@router.delete("/servers/{server_id}", description="Stop monitoring a server")
async def delete_server(
    server_id: int,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    if not crud.remove_server(db, server_id):
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"success": False, "message": "Server not found"},
        )
    return ResponseModel(success=True, message="Server removed successfully")


@router.post("/servers/{server_id}/reboot", description="Queue a reboot for a server")
async def reboot_server(
    server_id: int,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    if not crud.request_server_reboot(db, server_id):
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"success": False, "message": "Server not found"},
        )
    logger.info(f"Reboot requested for server #{server_id} by {admin.get('username')}")
    return ResponseModel(
        success=True,
        message="Reboot queued - it will run on the server's next check-in",
    )


def _marzban_panels(db: Session):
    return [p for p in crud.get_all_panels(db) if p.panel_type == "marzban"]


@router.get("/node-names", description="Marzban nodes and the names admins see for them")
async def get_marzban_node_names(
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    """Every Marzban panel with its nodes (the main server first) and the
    custom name of each, if any. A panel that can't be read still comes back,
    with the nodes that have a saved name, so they can still be edited."""
    saved = get_node_names()
    result = []
    for panel in _marzban_panels(db):
        names = saved.get(str(panel.id), {})
        nodes = [{"key": "master", "marzban_name": "Master"}]
        reachable = True
        if panel.is_active:
            try:
                api_service = MarzbanAPI(url=panel.url, username=panel.username, password=panel.password)
                for node in await api_service.get_nodes_status():
                    if node.get("id") is not None:
                        nodes.append({"key": str(node["id"]), "marzban_name": node.get("name") or f"Node {node['id']}"})
            except Exception as e:
                reachable = False
                logger.warning(f"Node names: could not read nodes of {panel.name}: {e}")
        else:
            reachable = False
        known = {n["key"] for n in nodes}
        nodes += [{"key": key, "marzban_name": f"Node {key}"} for key in names if key not in known]
        for node in nodes:
            node["name"] = names.get(node["key"], "")
        result.append({"panel_id": panel.id, "panel_name": panel.name, "reachable": reachable, "nodes": nodes})
    return ResponseModel(success=True, message="Node names retrieved successfully", data=result)


@router.put("/node-names/{panel_id}", description="Set the names admins see for a panel's nodes")
async def update_marzban_node_names(
    panel_id: int,
    payload: NodeNamesInput,
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    if not any(p.id == panel_id for p in _marzban_panels(db)):
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"success": False, "message": "Marzban panel not found"},
        )
    names = set_panel_node_names(panel_id, payload.names)
    logger.info(f"Node names updated for panel #{panel_id}")
    return ResponseModel(success=True, message="Node names saved", data=names)


class BusinessPricesInput(BaseModel):
    cost_per_gb: float = Field(ge=0, le=100_000_000)
    sell_per_gb: float = Field(ge=0, le=100_000_000)


@router.get("/business", description="Usage growth, forecast and income for the superadmin")
async def get_business_report(
    db: Session = Depends(get_db),
    admin: dict = Depends(get_current_superadmin),
):
    return ResponseModel(success=True, message="Report built", data=await build_report(db))


@router.put("/business/prices", description="Cost and sale price per GB for the business report")
async def set_business_prices(
    payload: BusinessPricesInput,
    admin: dict = Depends(get_current_superadmin),
):
    update_settings({"price_cost_per_gb": payload.cost_per_gb, "price_sell_per_gb": payload.sell_per_gb})
    logger.info(f"Business prices set: cost {payload.cost_per_gb}, sell {payload.sell_per_gb}")
    return ResponseModel(success=True, message="Prices saved", data=payload.model_dump())


@router.get("/settings", description="Get panel settings")
async def get_panel_settings(admin: dict = Depends(get_current_superadmin)):
    return ResponseModel(
        success=True,
        message="Settings retrieved successfully",
        data=get_settings(),
    )


@router.put("/settings", description="Update panel settings", response_model=ResponseModel)
async def update_panel_settings(
    payload: SettingsInput,
    admin: dict = Depends(get_current_superadmin),
):
    patch = payload.model_dump(exclude_unset=True)
    if patch.get("festival_ends_at") is not None:
        try:
            ends_at = parse_festival_end(patch["festival_ends_at"])
        except ValueError:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={"success": False, "message": "Festival end time is not a valid date"},
            )
        patch["festival_ends_at"] = ends_at.isoformat() if ends_at else ""
    if patch.get("yalda_ends_at") is not None:
        try:
            yalda_ends = parse_festival_end(patch["yalda_ends_at"])
        except ValueError:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={"success": False, "message": "Yalda end time is not a valid date"},
            )
        patch["yalda_ends_at"] = yalda_ends.isoformat() if yalda_ends else ""
    data = update_settings(patch)
    logger.info("Panel settings updated")
    return ResponseModel(
        success=True,
        message="Settings updated successfully",
        data=data,
    )


@router.post(
    "/settings/logo", description="Upload login logo", response_model=ResponseModel
)
async def upload_login_logo(
    file: UploadFile = File(...),
    admin: dict = Depends(get_current_superadmin),
):
    content = await file.read()
    if not content or not (file.content_type or "").startswith("image/"):
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"success": False, "message": "Only image files are allowed"},
        )
    save_logo(content)
    logger.info("Login logo updated")
    return ResponseModel(success=True, message="Logo updated successfully")


@router.post(
    "/settings/festival-banner",
    description="Upload the festival's second dashboard slide",
    response_model=ResponseModel,
)
async def upload_festival_banner(
    file: UploadFile = File(...),
    admin: dict = Depends(get_current_superadmin),
):
    content = await file.read()
    if not content or not (file.content_type or "").startswith("image/"):
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={"success": False, "message": "Only image files are allowed"},
        )
    save_festival_banner(content)
    logger.info("Festival banner updated")
    return ResponseModel(success=True, message="Festival banner updated successfully")


@router.delete(
    "/settings/festival-banner",
    description="Remove the festival's dashboard banner",
    response_model=ResponseModel,
)
async def remove_festival_banner(admin: dict = Depends(get_current_superadmin)):
    delete_festival_banner()
    logger.info("Festival banner removed")
    return ResponseModel(success=True, message="Festival banner removed")


@router.post(
    "/settings/telegram/test",
    description="Send a test backup to Telegram",
    response_model=ResponseModel,
)
async def test_telegram_backup(admin: dict = Depends(get_current_superadmin)):
    ok, message = await send_backup_to_telegram()
    if ok:
        return ResponseModel(success=True, message=message)
    return JSONResponse(
        status_code=status.HTTP_400_BAD_REQUEST,
        content={"success": False, "message": message},
    )
