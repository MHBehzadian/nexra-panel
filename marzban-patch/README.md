# Nexra patch for Marzban: subscription customization

Lets each Nexra admin choose what their users see in the VPN app:

- **Before the subscription starts** (on hold): new names for their configs.
- **After it ends** (out of traffic or expired): new names for their configs,
  e.g. "⛔ حجم اشتراکت تموم شده".

Only names change: no config is added or removed.
- For every user, the subscription's name in the app is the user's own
  username (instead of "Subscription").

Admins set this on the **کاستومایز اشتراک‌ها** page of their Nexra panel.
Nexra pushes it to Marzban (`PUT /api/nexra/sub-customization`, sudo only);
Marzban keeps it in `/var/lib/marzban/nexra_sub.json` and applies it while
serving `/sub/...`. Subscription links do not change, and Nexra is never on
the subscription's path.

## Files

- `nexra_sub.py`: all the logic. Fails safe: on any error, Marzban serves the
  subscription as it would without the patch.

The hooks into Marzban's own subscription code, and the install / uninstall
script, are written against the exact Marzban version running on the server
(pending).
