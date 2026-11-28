"""When a sales bot's next server-fee invoice goes out.

The top-up bot bills a customer's sales bot every 30 days from the day it
was made, the first 30 free (see the bot's server_fees.py); this works out
the same date from the bot's creation, for the panel to show.
"""

from datetime import datetime, timedelta

PERIOD = timedelta(days=30)


def next_fee_at(created_at: datetime | None, assigned: bool, active: bool, now: datetime | None = None):
    """The next invoice date (naive UTC, like created_at); None when none is
    billed: the superadmin's own bot, a switched-off one, or no date."""
    if created_at is None or not assigned or not active:
        return None
    now = now or datetime.utcnow()
    periods = max(0, int((now - created_at) / PERIOD))
    return created_at + PERIOD * (periods + 1)
