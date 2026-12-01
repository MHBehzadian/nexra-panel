"""The superadmin's business report: how much traffic the servers carried day
by day over the last 30 days, how fast that is growing, what the next 30
days will likely carry, and what both come to in money at the cost and sale
prices per GB set on the page.

Usage is read from Marzban itself (api/nodes/usage, every node and the
master, every admin's users, Nexra's or not), one local day at a time, for
every Marzban panel, and summed. That is what the servers really carried,
which is what they cost. What users were charged, and so what sold, is the
same traffic with each node's usage coefficient applied, as Marzban does
when it counts a user's usage; sales are worked out on that. A finished day never changes, so it is
fetched once and kept in memory; today is never part of the report.

The growth is the slope of a least-squares line through the 30 days; the
forecast follows that line for 30 more (never below zero).
"""

import asyncio
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from backend.db import crud
from backend.services.marzban.api import APIService
from backend.utils.analytics import day_start, local
from backend.utils.logger import logger
from backend.utils.settings_store import get_settings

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


def _coefficients(url: str, username: str, password: str) -> dict:
    """Each node's usage coefficient as Marzban has it now (MASTER is 1).
    Blocking: run in a thread. Unreadable means 1 for every node."""
    api = APIService(url=url, username=username, password=password)
    try:
        nodes = asyncio.run(api.get_nodes_status())
    except Exception as exc:
        logger.warning(f"business report: node coefficients read failed for {url}: {exc}")
        return {}
    out = {}
    for node in nodes:
        try:
            out[node["id"]] = float(node.get("usage_coefficient") or 1)
        except (TypeError, ValueError):
            out[node["id"]] = 1.0
    return out


async def _panel_days(panel, days: list[datetime]) -> tuple[list[int], list[float], int, dict]:
    """This panel's server traffic on each day, the same with each node's
    coefficient applied (what its users were charged), how many days couldn't
    be read, and the coefficients used."""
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
    raw = [sum(day.values()) for day in per_day]
    billed = [sum(v * (1.0 if k == MASTER else coefs.get(k, 1.0)) for k, v in day.items()) for day in per_day]
    return raw, billed, missing, coefs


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
    results = await asyncio.gather(*(_panel_days(p, days) for p in panels))
    for panel, (raw_days, billed_days, panel_missing, coefs) in zip(panels, results):
        missing += panel_missing
        totals = [a + b for a, b in zip(totals, raw_days)]
        billed = [a + b for a, b in zip(billed, billed_days)]
        coefficients += [
            {"panel": panel.name, "node_id": node_id, "coefficient": c} for node_id, c in coefs.items() if c != 1
        ]

    intercept, slope = _trend([float(t) for t in totals])
    forecast = [max(0.0, intercept + slope * (DAYS + i)) for i in range(DAYS)]
    b_intercept, b_slope = _trend(billed)
    billed_forecast = [max(0.0, b_intercept + b_slope * (DAYS + i)) for i in range(DAYS)]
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
        "daily": [
            {"date": local(d).strftime("%Y-%m-%d"), "used": int(t)} for d, t in zip(days, totals)
        ],
        "forecast": [
            {"date": local(today + timedelta(days=i)).strftime("%Y-%m-%d"), "used": int(f)}
            for i, f in enumerate(forecast)
        ],
        "growth": {
            # How much more is used each day than the day before, on the trend.
            "per_day_bytes": slope,
            # That as a share of an average day, and over a month.
            "per_day_percent": (slope / past_avg * 100) if past_avg else None,
            "next_vs_last_percent": ((next_total - past_total) / past_total * 100) if past_total else None,
        },
        "last30": {"used": int(past_total), "billed": int(past_billed), "avg_per_day": int(past_avg), **last30},
        "next30": {"used": int(next_total), "billed": int(next_billed), "avg_per_day": int(next_total / DAYS), **next30},
        "monthly_average": {
            "revenue": round((last30["revenue"] + next30["revenue"]) / 2),
            "cost": round((last30["cost"] + next30["cost"]) / 2),
            "profit": round((last30["profit"] + next30["profit"]) / 2),
        },
    }
