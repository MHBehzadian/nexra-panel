# Nexra Chat

A light group chat in the look of the panel's support chat. One binary of
about 25 MB that needs no Docker and no database server.

- **Direct chats and groups**: text, pictures, voice, files up to 20 MB,
  replies, editing, deleting, read ticks, typing, who is online, unread counts.
- **Levels** in the whole chat: *owner* (everything), *admin* (members and
  invite links), *member*. Each group has its own owner, admins and members,
  and can be set so that only its admins write.
- **Who makes groups** is the owner's setting: the owner alone (at first), the
  admins too, or everybody.
- **Nobody signs up alone**: accounts are made by an admin or from an invite
  link, which can lead straight into a group and has a limit and an end date.
- **Your own logo and title**: Management → Settings. There is none by default.
- **Bad connections**: a message that couldn't be sent is tried again and never
  arrives twice; after an outage the page catches up by itself.

The backend is [PocketBase](https://pocketbase.io) (MIT): accounts, SQLite,
files, realtime, daily backups and Let's Encrypt. The Go files here add the
chat and its rules on top; PocketBase's own record API is closed.

## Installing

```bash
curl -fsSL https://raw.githubusercontent.com/MHBehzadian/nexra-panel/claude/awesome-edison-nyt2ij/chat/install.sh -o /root/nexra-chat-install.sh
```

```bash
bash /root/nexra-chat-install.sh
```

Lies `nexra-chat-linux-amd64` (or `-arm64`) with its `.sha256` beside the
script, that is installed and nothing is downloaded.

It asks for a domain and the owner's username, and prints the password. Run it
again to update. With a domain it needs port 80 for the certificate. Browsers
allow voice recording only over HTTPS.

Behind your own Nginx, leave the domain empty and pass everything on, without
buffering (messages arrive over a long-lived response):

```nginx
location / {
    proxy_pass http://127.0.0.1:8090;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_buffering off;
    proxy_read_timeout 1h;
    client_max_body_size 32m;
}
```

Settings are in `/etc/nexra-chat.env`, the data in `/var/lib/nexra-chat`. The
last three nightly backups are in its `backups` folder; they include the files,
so leave room for them. Messages are not encrypted on the disk.

A lost owner's password:

```bash
cd /var/lib/nexra-chat && runuser -u nexra-chat -- nexra-chat owner USERNAME --dir /var/lib/nexra-chat
```

## Developing

```bash
cd web && npm ci && npm run build && cd .. && go build -o nexra-chat .
```

`go test ./...` checks the rules. For the page with live reload, run
`./nexra-chat serve` and `npm run dev` in `web/`.
