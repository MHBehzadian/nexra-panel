from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel


class ResponseModel(BaseModel):
    success: bool
    message: str
    data: Optional[Any] = None


class AdminOutput(BaseModel):
    id: int
    username: str
    is_active: bool
    panel: str
    inbound_id: Optional[str]
    traffic: float
    initial_traffic: float = 0
    update_return_traffic: bool
    delete_return_traffic: bool
    expiry_date: Optional[datetime]
    telegram_id: Optional[int] = None
    suspended_reason: Optional[str] = None
    white_label: bool = False
    parent_id: Optional[int] = None
    can_create_subpanels: bool = False
    # Read by the edit form. Without them it opened with no inbound ticked and
    # no flow, and saving wiped both — leaving an admin whose new users had no
    # configuration.
    marzban_inbounds: Optional[str] = None
    inbound_flow: Optional[str] = None

    class Config:
        from_attributes = True


class AdminCredentialsOutput(BaseModel):
    """Deliberately minimal — separate from AdminOutput so the Marzban password
    never leaks into any response except this one dedicated bulk-export call."""

    username: str
    telegram_id: Optional[int] = None
    marzban_password: Optional[str] = None

    class Config:
        from_attributes = True


class PanelOutput(BaseModel):
    id: int
    panel_type: str
    name: str
    url: str
    is_active: bool

    class Config:
        from_attributes = True


class ServerOutput(BaseModel):
    id: int
    name: str
    status: str  # 'connected' | 'connecting' | 'disconnected'
    last_seen_at: Optional[datetime] = None
    cpu_percent: Optional[float] = None
    cpu_cores: Optional[int] = None
    ram_used: Optional[int] = None
    ram_total: Optional[int] = None
    swap_used: Optional[int] = None
    swap_total: Optional[int] = None
    disk_used: Optional[int] = None
    disk_total: Optional[int] = None


class ServerCreatedOutput(BaseModel):
    """Returned once, right after creation - the token isn't shown again."""

    id: int
    name: str
    token: str


class ClientsOutput(BaseModel):
    id: int | str = 0
    uuid: str = 0
    username: str
    email: Optional[str] = None
    status: bool = True
    is_online: bool = False
    online_at: Optional[str] = None
    data_limit: int
    used_data: int
    expiry_date: Optional[datetime] = None
    expiry_date_unix: Optional[int]
    sub_id: Optional[str] = None
    flow: Optional[str] = None
    # Marzban only: "" when the user has none. None means the panel type has
    # no notes, and the UI hides the field.
    note: Optional[str] = None
    # Marzban only: waiting for its first connection to start its days.
    on_hold: bool = False
    on_hold_days: Optional[int] = None

    class Config:
        from_attributes = True


class TelegramBotOutput(BaseModel):
    """Never carries the API keys, only whether they are set."""

    id: int
    name: str
    url: Optional[str] = None
    admin_id: Optional[int] = None
    admin_username: Optional[str] = None
    bot_username: Optional[str] = None
    is_active: bool = True
    created_at: Optional[datetime] = None
    # When its next monthly server-fee invoice goes out (bot assigned to an
    # admin and active), else None.
    next_fee_at: Optional[datetime] = None
