# Nexra patch for Marzban: subscription customization

Lets each Nexra admin rename their users' configs, as seen in the VPN app:

- **Before the subscription starts** (on hold).
- **After it ends** (out of traffic or expired). An admin who names nothing
  here keeps the server's earlier default: the first config keeps its name,
  the rest take turns between "کاربر گرامی ... به پایان رسیده است" and its
  English line.

Only names change: no config is added or removed. For every user, the
subscription's name in the app is the user's own username.

Each admin can also choose the **page a browser shows** for their users'
subscription link, among Marzban's own and the pages written for Marzban
that install.sh downloads (Marzban Sub by x0sina, Marzban Templates 01 by
MuhammadAshouri; each pinned to one version and checked by SHA-256, into
`/var/lib/marzban/nexra-pages/<slug>/index.html`). Apps are not affected. A
missing page, or one that fails to render for a user, falls back to
Marzban's own page.

Admins set this on the **کاستومایز اشتراک‌ها** page of their Nexra panel.
Nexra pushes it to Marzban (`PUT /api/nexra/sub-customization`, sudo only);
Marzban keeps it in `/var/lib/marzban/nexra_sub.json` and applies it while
serving `/sub/...`. Subscription links do not change, and Nexra is never on
the subscription's path.

## Files

- `nexra_sub.py`: all the logic. Fails safe: on any error, Marzban names the
  config as it would without the patch.
- `v0.8.4/share.py`, `v0.8.4/subscription.py`: Marzban 0.8.4's files with the
  hooks (diff them against `v0.8.4/original/`, the files as they were on the
  server, earlier Nexra expired-remark patch included).
- `make-bundle.sh`: packs install.sh and the files above into one script.
- `install.sh`: installs into `/opt/marzban/custom/`, mounts the files in
  `docker-compose.yml`, restarts Marzban once, and rolls itself back if
  Marzban does not come up again within two minutes.

## Install / roll back (on the Marzban server, as root)

The repository is private, so the server can't download the patch. Build one
self-contained file here and copy it over:

```bash
marzban-patch/make-bundle.sh nexra-marzban-patch.sh
```

```bash
scp nexra-marzban-patch.sh root@<marzban server>:/root/
```

Then on the Marzban server:

```bash
bash /root/nexra-marzban-patch.sh install
```

```bash
bash /root/nexra-marzban-patch.sh rollback
```

If the repository is public, `install.sh` can also fetch the files itself:
`curl -fsSL https://raw.githubusercontent.com/MHBehzadian/nexra-panel/<commit>/marzban-patch/install.sh | bash -s -- install <commit>`.

Every install backs up `docker-compose.yml` and `custom/` to
`/opt/marzban/nexra-backup-<time>/`; rollback restores the latest one.
