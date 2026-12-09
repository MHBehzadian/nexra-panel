"""The superadmin's business report: how much traffic the servers carried day
by day over the last 30 days, how fast that is growing, what the next 30
days will likely carry, and what both come to in money at the cost and sale
prices per GB set on the page.

Usage is read from Marzban itself (api/nodes/usage, every node and the
master, every admin's users, Nexra's or not), one local day at a time, for
every Marzban panel, and summed. That is what the servers really carried,
which is what they cost. What users were charged, and so what sold, is the
same traffic with each node's usage coefficient applied, as Marzban does
when it counts a user's usage; sales are worked out on that. Marzban keeps
only the current coefficients, so the panel records every change it sees
(coefficient_watch_loop) and prices each day at the coefficients it had. A finished day never changes, so it is
fetched once and kept in memory; today is never part of the report.

The growth is the slope of a least-squares line through the 30 days; the
forecast follows that line for 30 more (never below zero).
"""

import asyncio
from datetime import datetime, timedelta

from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.db import crud
from backend.db.model import Admins, AdminTrafficLog
from backend.services.marzban.api import APIService
from backend.utils.analytics import day_start, local
from backend.utils.logger import logger
from backend.utils.settings_store import get_settings, update_settings

DAYS = 30
GB = 1024**3
# Days fetched from Marzban at once, per panel: each is a thread doing a
# blocking request, and Marzban answers them from one database.
_PARALLEL = 4
MASTER = "master"
# (panel id, day start as naive UTC ISO) -> {node id or MASTER: bytes}.
_day_cache: dict[tuple[int, str], dict] = {}


def _usage_between(url: str, username: str, password: str, start: datetime, end: datetime) -> dict | None:
    """Bytes each of a panel's nodes carried in [start, end), keyed by node id
    (MASTER for the main server); None if Marzban couldn't be asked.
    Blocking: run in a thread."""
    api = APIService(url=url, username=username, password=password)
    try:
        entries = asyncio.run(
            api.get_nodes_usage(start.isoformat(timespec="seconds"), end.isoformat(timespec="seconds"))
        )
    except Exception as exc:
        logger.warning(f"business report: usage read failed for {url}: {exc}")
        return None
    if not isinstance(entries, list):
        return None
    out: dict = {}
    for e in entries:
        key = e.get("node_id") if e.get("node_id") is not None else MASTER
        out[key] = out.get(key, 0) + int(e.get("uplink") or 0) + int(e.get("downlink") or 0)
    return out


def _coefficients(url: str, username: str, password: str) -> dict | None:
    """Each node's usage coefficient as Marzban has it now (MASTER is 1);
    None if Marzban couldn't be asked. Blocking: run in a thread."""
    api = APIService(url=url, username=username, password=password)
    try:
        nodes = asyncio.run(api.get_nodes_status())
    except Exception as exc:
        logger.warning(f"business report: node coefficients read failed for {url}: {exc}")
        return None
    out = {}
    for node in nodes:
        try:
            out[node["id"]] = float(node.get("usage_coefficient") or 1)
        except (TypeError, ValueError):
            out[node["id"]] = 1.0
    return out


# How often coefficient changes are looked for, so each day is priced with
# the coefficient it really had.
COEF_WATCH_SECONDS = 600
# Entries kept per panel; far more than 30 days of changes ever needs.
_HISTORY_LIMIT = 200


def _history(panel_id: int) -> list[dict]:
    return (get_settings().get("node_coefficient_history") or {}).get(str(panel_id), [])


def record_coefficients(panel_id: int, coefs: dict, at: datetime) -> None:
    """Add the panel's coefficients to its history if they differ from the
    last ones recorded. Nodes at 1x are left out, so a node set back to 1
    simply disappears from the latest entry."""
    current = {str(k): float(v) for k, v in coefs.items() if float(v) != 1.0}
    history = _history(panel_id)
    if history and history[-1]["coefs"] == current:
        return
    all_history = dict(get_settings().get("node_coefficient_history") or {})
    all_history[str(panel_id)] = (history + [{"since": at.isoformat(), "coefs": current}])[-_HISTORY_LIMIT:]
    update_settings({"node_coefficient_history": all_history})
    logger.info(f"Node usage coefficients of panel #{panel_id} are now {current or 'all 1x'}")


def coefficients_on(panel_id: int, day_start_utc: datetime, fallback: dict) -> dict:
    """The coefficients in force at the start of that day: the last change
    recorded before it, or the earliest known for days before any was
    recorded. `fallback` (the current ones) when nothing is recorded yet."""
    history = _history(panel_id)
    if not history:
        return fallback
    chosen = history[0]["coefs"]
    for entry in history:
        if datetime.fromisoformat(entry["since"]) <= day_start_utc:
            chosen = entry["coefs"]
        else:
            break
    return {(int(k) if str(k).isdigit() else k): v for k, v in chosen.items()}


async def coefficient_watch_loop() -> None:
    """Record coefficient changes as they happen, whether or not anyone has
    the report open."""
    from backend.db.engin import sessionLocal  # here: avoids an import cycle at startup

    while True:
        try:
            db = sessionLocal()
            try:
                panels = [p for p in crud.get_all_panels(db) if p.panel_type == "marzban" and p.is_active]
            finally:
                db.close()
            for panel in panels:
                coefs = await asyncio.to_thread(_coefficients, panel.url, panel.username, panel.password)
                if coefs is not None:
                    record_coefficients(panel.id, coefs, datetime.utcnow())
        except Exception as exc:  # one bad pass must not end the loop
            logger.warning(f"coefficient watch failed: {exc}")
        await asyncio.sleep(COEF_WATCH_SECONDS)


# The forecast's mix of nodes is taken from this many most recent days.
_MIX_DAYS = 7


async def _panel_days(panel, days: list[datetime]) -> tuple[list[int], list[float], int, dict, tuple[float, float]]:
    """This panel's server traffic on each day, the same with each node's
    coefficient applied (what its users were charged), how many days couldn't
    be read, the current coefficients, and (recent traffic at today's
    coefficients, recent traffic) for pricing the forecast."""
    gate = asyncio.Semaphore(_PARALLEL)
    missing = 0

    async def one(start: datetime) -> dict:
        nonlocal missing
        key = (panel.id, start.isoformat())
        if key in _day_cache:
            return _day_cache[key]
        async with gate:
            used = await asyncio.to_thread(
                _usage_between, panel.url, panel.username, panel.password, start, start + timedelta(days=1)
            )
        if used is None:
            missing += 1
            return {}
        # An empty answer may be Marzban having nothing yet rather than a
        # quiet day, so only real traffic is kept for good.
        if sum(used.values()) > 0:
            _day_cache[key] = used
        return used

    coefs, per_day = await asyncio.gather(
        asyncio.to_thread(_coefficients, panel.url, panel.username, panel.password),
        asyncio.gather(*(one(d) for d in days)),
    )
    if coefs is None:
        coefs = {}
    else:
        record_coefficients(panel.id, coefs, datetime.utcnow())
    raw = [sum(day.values()) for day in per_day]
    billed = []
    for start, day in zip(days, per_day):
        # Each day at the coefficients it had, not today's.
        on_day = coefficients_on(panel.id, start, coefs)
        billed.append(sum(v * (1.0 if k == MASTER else float(on_day.get(k, 1.0))) for k, v in day.items()))
    recent = per_day[-_MIX_DAYS:]
    mix = (
        sum(v * (1.0 if k == MASTER else coefs.get(k, 1.0)) for day in recent for k, v in day.items()),
        float(sum(sum(day.values()) for day in recent)),
    )
    return raw, billed, missing, coefs, mix


def _trend(values: list[float]) -> tuple[float, float]:
    """(intercept, slope) of the least-squares line through values at x = 0..n-1."""
    n = len(values)
    if n < 2:
        return (values[0] if values else 0.0), 0.0
    mean_x = (n - 1) / 2
    mean_y = sum(values) / n
    sxx = sum((x - mean_x) ** 2 for x in range(n))
    sxy = sum((x - mean_x) * (y - mean_y) for x, y in enumerate(values))
    slope = sxy / sxx if sxx else 0.0
    return mean_y - slope * mean_x, slope


# Resellers shown by name in the dependency bar; the rest are one "others".
TOP_RESELLERS = 5


def _dependency(db: Session, start: datetime, end: datetime, sell: float) -> dict:
    """How much of what was sold in [start, end) each reseller sold: the net
    of what their balance was charged for selling (new users, raised limits,
    resets) less what came back (deleted or lowered users), from
    AdminTrafficLog, the same log the admins' Analytics page reads.

    A reseller is a person: panels on one Telegram account (several of their
    own, or ones they made for colleagues) count together. The top
    TOP_RESELLERS are named, the rest make up "others"."""
    rows = (
        db.query(AdminTrafficLog.admin_id, func.sum(AdminTrafficLog.amount))
        .filter(AdminTrafficLog.created_at >= start, AdminTrafficLog.created_at < end)
        .group_by(AdminTrafficLog.admin_id)
        .all()
    )
    admins = {a.id: a for a in db.query(Admins).all()}
    groups: dict[str, dict] = {}
    for admin_id, amount in rows:
        admin = admins.get(admin_id)
        if admin is None:
            key, name = f"gone:{admin_id}", f"#{admin_id}"
        elif admin.telegram_id:
            key, name = f"tg:{admin.telegram_id}", admin.username
        else:
            key, name = f"admin:{admin.id}", admin.username
        group = groups.setdefault(key, {"panels": [], "sold": 0, "telegram_id": admin.telegram_id if admin else None})
        group["sold"] += int(amount or 0)
        if name not in group["panels"]:
            group["panels"].append(name)

    # Refunds outweighing sales mean the reseller sold nothing on balance.
    sellers = [g for g in groups.values() if g["sold"] > 0]
    sellers.sort(key=lambda g: g["sold"], reverse=True)
    total = sum(g["sold"] for g in sellers)

    def part(name: str, sold: int, panels: list[str], telegram_id=None) -> dict:
        return {
            "name": name,
            "panels": panels,
            "telegram_id": telegram_id,
            "sold": sold,
            "share": (sold / total * 100) if total else 0.0,
            "revenue": round(sold / GB * sell),
        }

    top = [
        part(g["panels"][0], g["sold"], g["panels"], g["telegram_id"]) for g in sellers[:TOP_RESELLERS]
    ]
    rest = sellers[TOP_RESELLERS:]
    others = part("others", sum(g["sold"] for g in rest), [p for g in rest for p in g["panels"]])
    first = db.query(func.min(AdminTrafficLog.created_at)).scalar()
    return {
        "total_sold": total,
        "top": top,
        "others": others,
        "others_count": len(rest),
        "resellers": len(sellers),
        # When the sales log starts; later than the window's start means
        # fewer than 30 days are behind these figures.
        "log_since": first.isoformat() if first else None,
    }


def _money(used_bytes: float, billed_bytes: float, cost: float, sell: float) -> dict:
    """Sales on what users were charged (coefficients applied); cost on what
    the servers actually carried."""
    gb = used_bytes / GB
    billed_gb = billed_bytes / GB
    revenue = billed_gb * sell
    spent = gb * cost
    return {
        "gb": gb,
        "billed_gb": billed_gb,
        "revenue": round(revenue),
        "cost": round(spent),
        "profit": round(revenue - spent),
    }


async def build_report(db: Session, now: datetime | None = None) -> dict:
    now = now or datetime.utcnow()
    today = day_start(now)
    days = [today - timedelta(days=DAYS - i) for i in range(DAYS)]  # oldest first, today left out

    panels = [p for p in crud.get_all_panels(db) if p.panel_type == "marzban" and p.is_active]
    totals = [0] * DAYS
    billed = [0.0] * DAYS
    missing = 0
    coefficients = []
    mix_billed = mix_raw = 0.0
    results = await asyncio.gather(*(_panel_days(p, days) for p in panels))
    for panel, (raw_days, billed_days, panel_missing, coefs, mix) in zip(panels, results):
        missing += panel_missing
        mix_billed += mix[0]
        mix_raw += mix[1]
        totals = [a + b for a, b in zip(totals, raw_days)]
        billed = [a + b for a, b in zip(billed, billed_days)]
        coefficients += [
            {"panel": panel.name, "node_id": node_id, "coefficient": c} for node_id, c in coefs.items() if c != 1
        ]

    intercept, slope = _trend([float(t) for t in totals])
    forecast = [max(0.0, intercept + slope * (DAYS + i)) for i in range(DAYS)]
    # What sells next month is next month's traffic at today's coefficients,
    # over the recent mix of nodes. Fitting a line through the coefficient-
    # weighted days instead would read a coefficient change as growth.
    ratio_now = (mix_billed / mix_raw) if mix_raw else 1.0
    billed_forecast = [f * ratio_now for f in forecast]
    past_total = sum(totals)
    next_total = sum(forecast)
    past_billed = sum(billed)
    next_billed = sum(billed_forecast)
    past_avg = past_total / DAYS

    settings = get_settings()
    cost = float(settings.get("price_cost_per_gb") or 0)
    sell = float(settings.get("price_sell_per_gb") or 0)
    last30 = _money(past_total, past_billed, cost, sell)
    next30 = _money(next_total, next_billed, cost, sell)

    return {
        "generated_at": now.isoformat(),
        "panels": [p.name for p in panels],
        "days_unread": missing,
        # Nodes whose traffic Marzban charges users at other than 1x. Applied
        # at today's values to every day, since Marzban keeps no history of them.
        "coefficients": coefficients,
        "prices": {"cost_per_gb": cost, "sell_per_gb": sell},
        # `used`: what the servers carried; `billed`: the same with each day's
        # node coefficients, as users were charged.
        "daily": [
            {"date": local(d).strftime("%Y-%m-%d"), "used": int(t), "billed": int(b)}
            for d, t, b in zip(days, totals, billed)
        ],
        "forecast": [
            {"date": local(today + timedelta(days=i)).strftime("%Y-%m-%d"), "used": int(f), "billed": int(bf)}
            for i, (f, bf) in enumerate(zip(forecast, billed_forecast))
        ],
        "growth": {
            # How much more traffic the servers carry each day than the day
            # before, on the trend, and that as a share of an average day.
            "per_day_bytes": slope,
            "per_day_percent": (slope / past_avg * 100) if past_avg else None,
            # The next 30 days against the last 30 in what sells (at today's
            # coefficients); the same as traffic when every coefficient is 1.
            "next_vs_last_percent": ((next_billed - past_billed) / past_billed * 100) if past_billed else None,
        },
        "coefficient_ratio_now": ratio_now,
        "last30": {"used": int(past_total), "billed": int(past_billed), "avg_per_day": int(past_avg), **last30},
        "next30": {"used": int(next_total), "billed": int(next_billed), "avg_per_day": int(next_total / DAYS), **next30},
        # Who the last 30 days' sales came from.
        "dependency": _dependency(db, days[0], today, sell),
        "monthly_average": {
            "revenue": round((last30["revenue"] + next30["revenue"]) / 2),
            "cost": round((last30["cost"] + next30["cost"]) / 2),
            "profit": round((last30["profit"] + next30["profit"]) / 2),
        },
    }
