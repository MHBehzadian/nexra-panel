from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field, field_validator


class AdminInput(BaseModel):
    username: str
    password: str
    is_active: bool = True
    panel: str
    inbound_id: Optional[str] = None
    flow: Optional[str] = None
    marzban_inbounds: Optional[str] = None
    marzban_password: Optional[str] = None
    traffic: float = 0.0
    update_return_traffic: bool = True
    delete_return_traffic: bool = True
    expiry_date: datetime | None
    telegram_id: Optional[int] = None
    white_label: bool = False
    parent_id: Optional[int] = None
    can_create_subpanels: bool = False


class AdminUpdateInput(BaseModel):
    username: str
    password: Optional[str] = None
    is_active: bool
    panel: str
    inbound_id: Optional[str] = None
    flow: Optional[str] = None
    marzban_inbounds: Optional[str] = None
    marzban_password: Optional[str] = None
    traffic: float
    # The traffic the edit form showed when it opened. When sent, only the
    # difference the superadmin typed is applied, so charges made while the
    # form was open (e.g. by the Marzban sync) aren't overwritten.
    traffic_before: Optional[float] = None
    update_return_traffic: bool = False
    delete_return_traffic: bool = False
    expiry_date: datetime | None
    telegram_id: Optional[int] = None
    # None leaves it as it is, so an older form that doesn't send it can't
    # quietly put Nexra's name back on a reseller's white-label panel.
    white_label: Optional[bool] = None
    # None leaves it as it is, like white_label.
    can_create_subpanels: Optional[bool] = None


class PanelInput(BaseModel):
    panel_type: str = "3x-ui"
    name: str
    url: str
    sub_url: str | None = None
    username: Optional[str] = None
    password: Optional[str] = None
    token: Optional[str] = None
    is_active: bool = True


class ClientInput(BaseModel):
    email: str
    id: str  # UUID
    enable: bool = True
    expiry_time: int
    total: float = Field(
        default=0.0, ge=104857600, description="Minimum 0.1 GB (100 MB)"
    )
    sub_id: str
    flow: str = ""
    # Marzban's free-text note on the user. Ignored by the other panel types.
    note: Optional[str] = Field(default=None, max_length=500)
    # Marzban "on hold": the user's days start counting at its first
    # connection rather than now. on_hold_days is that many days.
    on_hold: bool = False
    on_hold_days: Optional[int] = Field(default=None, ge=1, le=3650)


class ClientUpdateInput(BaseModel):
    email: str
    enable: bool = True
    expiry_time: int
    total: float = Field(ge=104857600, description="Minimum 0.1 GB (100 MB)")
    sub_id: str
    flow: str = ""
    # None leaves the note as it is on Marzban; "" clears it.
    note: Optional[str] = Field(default=None, max_length=500)
    # As on ClientInput: keep (or put) the user on hold for on_hold_days.
    on_hold: bool = False
    on_hold_days: Optional[int] = Field(default=None, ge=1, le=3650)


class BotTopupInput(BaseModel):
    telegram_id: int
    added_gb: float = Field(gt=0)
    # Which of this person's panels to credit. Optional for backwards
    # compatibility: when omitted, the call targets their only panel.
    username: Optional[str] = None


class BotChangePasswordInput(BaseModel):
    telegram_id: int
    new_password: str = Field(min_length=1)
    current_password: str = Field(min_length=1)
    username: Optional[str] = None


class BotSuspensionInput(BaseModel):
    telegram_id: int
    username: Optional[str] = None
    # Why the panel is locked; None lifts the lock.
    reason: Optional[str] = None


class BotCreateAdminInput(BaseModel):
    """Superadmin provisioning a new reseller panel from the bot."""

    username: str = Field(min_length=1)
    password: str = Field(min_length=1)
    panel: str
    traffic_gb: float = Field(ge=0)
    expiry_days: Optional[int] = None
    telegram_id: Optional[int] = None


class BotCreateSubAdminInput(BaseModel):
    """A reseller making a panel for a colleague of theirs. The bot sends this
    once the panel's traffic is paid for, through its usual top-up (nothing is
    taken from the reseller's own panels), and first with dry_run to check it
    would work before asking for money. The new panel is theirs too (same
    Telegram account), so the bot's top-ups, warnings and bills for it go to
    them, never to the colleague."""

    telegram_id: int
    # Which of their panels the new one is modelled on (server, inbounds,
    # expiry); optional when they own one.
    source_username: Optional[str] = None
    username: str = Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9_.-]+$")
    password: str = Field(min_length=6, max_length=64)
    white_label: bool = False
    # What was paid for. Required unless dry_run.
    traffic_gb: float = Field(default=0, ge=0)
    # Only check that it would succeed; create nothing.
    dry_run: bool = False

    @field_validator("password")
    @classmethod
    def _strong_enough(cls, value: str) -> str:
        """English letters and digits both, no spaces: a colleague's panel
        must not go out with "123456" or "aaaaaa"."""
        if not all(33 <= ord(c) <= 126 for c in value):
            raise ValueError("password must be English characters with no spaces")
        if not any(c.isascii() and c.isalpha() for c in value) or not any(c.isdigit() for c in value):
            raise ValueError("password must contain both letters and digits")
        return value


class BotSubpanelsInput(BaseModel):
    """Superadmin turning panel-making on or off, from the bot, for every
    panel a Telegram account owns."""

    telegram_id: int
    enabled: bool


class BotGrantInput(BaseModel):
    """Superadmin granting traffic straight to a panel, by username — no
    Telegram link required, so panels nobody has linked yet can still be topped up."""

    username: str
    added_gb: float = Field(gt=0)


class BotDeductInput(BaseModel):
    """Superadmin taking traffic back from a panel, by username."""

    username: str
    removed_gb: float = Field(gt=0)


class ServerInput(BaseModel):
    name: str = Field(min_length=1)


class ServerReorderInput(BaseModel):
    """The complete list of server ids, in the order they should display."""

    ordered_ids: list[int]


class ServerHeartbeatInput(BaseModel):
    """Reported by the agent on every heartbeat. Bandwidth is deliberately
    not collected - tracking per-interface counters would add another
    always-on sampling loop to the agent for a number the dashboard doesn't
    need."""

    cpu_percent: float = Field(ge=0)
    cpu_cores: int = Field(ge=0)
    ram_used: int = Field(ge=0)
    ram_total: int = Field(ge=0)
    swap_used: int = Field(ge=0)
    swap_total: int = Field(ge=0)
    disk_used: int = Field(ge=0)
    disk_total: int = Field(ge=0)


class SettingsInput(BaseModel):
    login_title: Optional[str] = None
    telegram_bot_token: Optional[str] = None
    telegram_chat_id: Optional[str] = None
    backup_enabled: Optional[bool] = None
    backup_interval_hours: Optional[int] = None
    agent_base_url: Optional[str] = None
    festival_enabled: Optional[bool] = None
    # ISO time with its offset, e.g. 2026-11-28T23:59:00+03:30; "" for no end.
    festival_ends_at: Optional[str] = None
    yalda_enabled: Optional[bool] = None
    # Same form as festival_ends_at.
    yalda_ends_at: Optional[str] = None


class NodeNamesInput(BaseModel):
    # Node key ("master" or Marzban's node id) -> name; blank restores Marzban's.
    names: dict[str, str] = {}


class TelegramBotInput(BaseModel):
    name: str
    url: str
    owner_key: str
    manager_key: str
    admin_id: Optional[int] = None
    is_active: bool = True


class TelegramBotUpdateInput(BaseModel):
    """Every field optional; a key left empty keeps the stored one."""

    name: Optional[str] = None
    url: Optional[str] = None
    owner_key: Optional[str] = None
    manager_key: Optional[str] = None
    admin_id: Optional[int] = None
    unassign: bool = False
    is_active: Optional[bool] = None
