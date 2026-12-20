<div align="center">
  <img width="160px" src="./media/nexra-logo.png" alt="Nexra Panel" />

  # Nexra Panel

  **A multi-panel admin manager for Marzban, 3x-ui, Tx-ui and Guard — with role-based access, a unified dashboard, custom login branding, and automatic Telegram backups.**

  <p align="center">
    <a href="https://t.me/NexraTunnel" target="_blank">
      <img src="https://img.shields.io/badge/Telegram-%40NexraTunnel-26A5E4?style=for-the-badge&logo=telegram&logoColor=white" alt="Telegram Channel" />
    </a>
    <img src="https://img.shields.io/badge/license-MIT-3DA639?style=for-the-badge" alt="MIT License" />
    <img src="https://img.shields.io/badge/docker-ready-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Ready" />
  </p>
</div>

---

## 🎯 Overview

Nexra Panel is a self-hosted dashboard for managing the **admins** of your VPN panels from one place. Create sub-admins with traffic and expiry limits, monitor usage, and manage users across multiple panels with role-based access (**SuperAdmin** / **Admin**).

---

## ⛓️ Supported panels

- [x] **Marzban**
- [x] **3x-ui**
- [x] **Tx-ui**
- [x] **Guard**
- [ ] **S-ui**

---

## ✨ Features

| Feature | Description |
|---------|-------------|
| 🔐 **Role-based access** | SuperAdmin & Admin roles with granular permissions |
| 📊 **Unified dashboard** | Monitor all your panels from a single interface |
| 👥 **Admin & user management** | Create, edit and limit admins/users across panels |
| 📈 **Traffic & quota** | Per-admin traffic budgets, with automatic return-on-delete |
| 🎨 **Custom branding** | Set the login page **title and logo** right from Settings |
| 💾 **Telegram backups** | Auto-send the database to a Telegram chat on a schedule |
| 📱 **PWA** | Install on a phone home screen with a custom name & icon |
| 🌙 **Dark / Light mode** | Theme-aware UI |
| 🐳 **Docker ready** | One-command deployment |

---

## ⚡ Quick start

```bash
git clone https://github.com/MHBehzadian/nexra-panel.git
cd nexra-panel
cp .env.example .env        # set ADMIN_USERNAME / ADMIN_PASSWORD / JWT_SECRET_KEY / PORT
docker compose pull && docker compose up -d
```

The image is built by GitHub Actions on every push to `main` and published as
`ghcr.io/mhbehzadian/nexra-panel:latest`, so the server only downloads it — no
npm or Python build there. To build on the server instead, use
`docker compose up -d --build`.

Then open:

```
http://<your-server>:<PORT>/<URLPATH>/login
```

(default `URLPATH` is `dashboard`).

**Update:**

```bash
./update.sh            # git pull + pull the new image + restart
./update.sh --build    # same, but build here (if ghcr.io is unreachable)
```

On a server that runs the panel from a separate deploy folder (e.g. `/opt/whale-panel`)
together with the top-up bot, `scripts/nexra-update.sh` updates both: it pulls the
panel image for its branch, fast-forwards the bot's checkout, backs up both data
folders and images first, and puts the previous version back if one fails to start.

```bash
curl -fsSL https://raw.githubusercontent.com/MHBehzadian/nexra-panel/main/scripts/nexra-update.sh -o /root/nexra-update.sh
chmod +x /root/nexra-update.sh
/root/nexra-update.sh --check   # see what would happen
/root/nexra-update.sh           # update the panel, then the bot
```

> **HTTPS:** put Nexra Panel behind a reverse proxy (Nginx/Caddy) pointed at the panel port, or set `SSL_KEYFILE` / `SSL_CERTFILE` in `.env`.

---

## ⚙️ Settings

From **Settings** (SuperAdmin) you can:

- **Login branding** — change the login page **title** and **upload a logo**.
- **Telegram backup** — enable automatic backups and set the **bot token**, **numeric chat id** and **interval (hours)**; a **Send test backup now** button lets you verify it instantly.

The backup is the panel database (`walpanel.db`), sent as a document to your Telegram chat.

---

## 📣 Telegram

Channel & updates: **[@NexraTunnel](https://t.me/NexraTunnel)**

---

## 🤝 Contributing

Issues and pull requests are welcome.

---

## 📄 Credits & license

Nexra Panel is built on top of [whale-panel](https://github.com/primeZdev/whale-panel) by primeZdev, and is released under the **MIT License** (see [LICENSE](./LICENSE)). The original copyright notice is retained as required by the license.
