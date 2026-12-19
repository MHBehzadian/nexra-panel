import time
import json
import requests
from datetime import datetime, timedelta, timezone

from backend.schema._input import ClientInput, ClientUpdateInput


class APIService:
    # Marzban fires a Telegram alert on every admin login, so tokens are reused
    # until they age out. Keyed per (url, username): the previous single-slot
    # cache never recorded the username it belonged to, so its guard could never
    # match and every single API call logged in again.
    _token_cache: dict[tuple[str, str], tuple[str, float]] = {}
    _token_ttl = 300
    # Without this a stalled Marzban holds the panel's request open until nginx
    # gives up and serves a 504.
    _request_timeout = 15

    def __init__(
        self, url: str, username: str, password: str, inbounds: dict | str | None = None
    ):
        self.url = url if url.endswith("/") else url + "/"
        self.username = username
        self.password = password
        self.token: str | None = None
        self.session = requests.Session()
        self.headers: dict[str, str] | None = None

        if isinstance(inbounds, str):
            try:
                self.inbounds = json.loads(inbounds)
            except (json.JSONDecodeError, TypeError):
                self.inbounds = {}
        else:
            self.inbounds = inbounds or {}

    async def _login(self):
        now = time.time()
        key = (self.url, self.username)

        cached = APIService._token_cache.get(key)
        if cached and now - cached[1] < APIService._token_ttl:
            self.token = cached[0]
            self.headers = {"Authorization": f"Bearer {self.token}"}
            return

        token = (
            requests.post(
                f"{self.url}api/admin/token",
                data={
                    "username": self.username,
                    "password": self.password,
                },
                timeout=self._request_timeout,
            )
            .json()
            .get("access_token")
        )

        # A failed login must not be cached, or the panel would keep replaying
        # the failure for the whole TTL.
        if token:
            APIService._token_cache[key] = (token, now)

        self.token = token
        self.headers = {"Authorization": f"Bearer {self.token}"}

    async def test_connection(self) -> bool:
        """Whether these credentials work, with any failure reported as False.

        Only for places that genuinely can't act on the difference; anything that
        tells a person their password was wrong must use verify_credentials().
        """
        try:
            return await self.verify_credentials()
        except Exception:
            return False

    async def verify_credentials(self) -> bool:
        """Whether Marzban accepts these credentials.

        Returns False only when Marzban actually rejects them, and raises when it
        couldn't be asked. test_connection() swallows both into False, which made
        an unreachable Marzban indistinguishable from a wrong password — and told
        the customer their own password was wrong.
        """
        response = requests.post(
            f"{self.url}api/admin/token",
            data={"username": self.username, "password": self.password},
            timeout=self._request_timeout,
        )
        if response.status_code in (401, 403, 422):
            return False
        response.raise_for_status()
        return bool(response.json().get("access_token"))

    async def get_users(self):
        await self._login()
        url = f"{self.url}api/users"
        response = self.session.get(url, headers=self.headers).json()
        return response

    async def get_user(self, username: str) -> dict | bool:
        await self._login()
        user = self.session.get(
            f"{self.url}api/user/{username}",
            headers=self.headers,
        ).json()
        return user

    async def find_user(self, username: str) -> dict | None:
        """One user, or None when Marzban says there is no such user for these
        credentials (404, or 403 for a non-sudo admin asking about someone
        else's user). Raises when Marzban couldn't be asked, so a network
        failure is never mistaken for a deleted user."""
        await self._login()
        response = self.session.get(
            f"{self.url}api/user/{username}",
            headers=self.headers,
            timeout=self._request_timeout,
        )
        if response.status_code in (403, 404):
            return None
        response.raise_for_status()
        return response.json()

    async def list_users(self, admins: list[str] | None = None, page_size: int = 500) -> list[dict]:
        """Every user these credentials can see, read page by page. `admins`
        asks Marzban to keep only those admins' users; the caller still checks
        each user's admin, since older versions ignore the filter. Raises if
        any page fails, so a partial list is never returned."""
        await self._login()
        users: list[dict] = []
        offset = 0
        while True:
            params = {"offset": offset, "limit": page_size}
            if admins:
                params["admin"] = admins
            response = self.session.get(
                f"{self.url}api/users",
                headers=self.headers,
                params=params,
                timeout=60,
            )
            response.raise_for_status()
            page = response.json().get("users", [])
            users.extend(page)
            if len(page) < page_size:
                return users
            offset += page_size

    async def list_newest_users(self, limit: int, admins: list[str]) -> tuple[list[dict], int | None]:
        """The most recently created users of these admins, newest first, and
        how many users Marzban counts for them in all. Raises on failure."""
        await self._login()
        response = self.session.get(
            f"{self.url}api/users",
            headers=self.headers,
            params={"offset": 0, "limit": limit, "sort": "-created_at", "admin": admins},
            timeout=self._request_timeout,
        )
        response.raise_for_status()
        body = response.json()
        return body.get("users", []), body.get("total")

    async def get_inbounds(self) -> dict:
        await self._login()
        url = f"{self.url}api/inbounds"

        response = self.session.get(url, headers=self.headers, timeout=self._request_timeout)

        # Transform to list of tags for each protocol
        inbounds = response.json()
        for protocol in inbounds:
            inbounds[protocol] = [item["tag"] for item in inbounds[protocol]]

        return inbounds

    async def create_user(self, user: ClientInput) -> int:
        await self._login()
        proxies = {k: {} for k in self.inbounds}
        expire_ts = user.expiry_time // 1000 if user.expiry_time else 0
        data_limit = int(user.total) if user.total is not None else 0

        on_hold = bool(user.on_hold and user.on_hold_days)
        data = {
            "username": user.email,
            # On hold: no expiry yet; Marzban starts the on_hold_expire_duration
            # at the user's first connection.
            "status": "on_hold" if on_hold else "active",
            "expire": 0 if on_hold else expire_ts,
            "data_limit": data_limit,
            "data_limit_reset_strategy": "no_reset",
            "inbounds": self.inbounds,
            "proxies": proxies,
            "note": (user.note or "").strip(),
            "on_hold_expire_duration": user.on_hold_days * 86400 if on_hold else 0,
            "on_hold_timeout": None,
        }

        response = self.session.post(
            f"{self.url}api/user",
            headers=self.headers,
            json=data,
        )
        return response.status_code

    async def update_user(self, username: str, user_data: ClientUpdateInput) -> int:
        await self._login()
        expire_ts = user_data.expiry_time // 1000 if user_data.expiry_time else 0
        data_limit = int(user_data.total) if user_data.total is not None else 0

        on_hold = bool(user_data.enable and user_data.on_hold and user_data.on_hold_days)
        update_data = {
            "status": "on_hold" if on_hold else ("active" if user_data.enable else "disabled"),
            "data_limit": data_limit,
            "expire": 0 if on_hold else expire_ts,
            "data_limit_reset_strategy": "no_reset",
            "proxies": {},
            "inbounds": {},
        }
        if on_hold:
            update_data["on_hold_expire_duration"] = user_data.on_hold_days * 86400
        # Marzban leaves a field it isn't sent as it is. This used to send ""
        # every time, which wiped the note of any user edited through Nexra.
        if user_data.note is not None:
            update_data["note"] = user_data.note.strip()

        response = self.session.put(
            f"{self.url}api/user/{username}",
            headers=self.headers,
            json=update_data,
        )
        return response.status_code

    async def reset_user_traffic(self, username: str) -> int:
        await self._login()
        response = self.session.post(
            f"{self.url}api/user/{username}/reset",
            headers=self.headers,
        )
        return response.status_code

    async def delete_user(self, username: str) -> int:
        await self._login()
        response = self.session.delete(
            f"{self.url}api/user/{username}",
            headers=self.headers,
        )
        return response.status_code

    async def get_admin(self, username: str) -> dict | None:
        """One admin's record as Marzban has it.

        Asks Marzban to filter first, then falls back to the whole list: the
        filter matches loosely on some versions and is missing on older ones, so
        the exact username is re-checked either way.
        """
        await self._login()
        for params in ({"username": username}, None):
            try:
                response = self.session.get(
                    f"{self.url}api/admins",
                    headers=self.headers,
                    params=params,
                    timeout=self._request_timeout,
                )
            except Exception:
                return None
            if response.status_code != 200:
                continue
            match = next(
                (a for a in response.json() if a.get("username") == username), None
            )
            if match:
                return match
        return None

    async def update_admin_password(self, admin_username: str, new_password: str) -> int:
        """Change another Marzban admin's password. Requires this APIService to be
        logged in as a sudo admin (self.username/self.password) — Marzban rejects
        this call from a non-sudo admin, even one modifying its own account.

        Marzban's AdminModify body requires `is_sudo`, so a password-only payload
        is rejected with 422. The admin's current record is read first and its
        flags echoed back unchanged: guessing `is_sudo` here would silently
        promote or demote the account being edited.
        """
        await self._login()

        current = await self.get_admin(admin_username)
        if current is None:
            return 404

        payload = {"password": new_password, "is_sudo": bool(current.get("is_sudo"))}
        for field in ("telegram_id", "discord_webhook"):
            if current.get(field) is not None:
                payload[field] = current[field]

        response = self.session.put(
            f"{self.url}api/admin/{admin_username}",
            headers=self.headers,
            json=payload,
            timeout=self._request_timeout,
        )
        # The old password's token is now worthless; keeping it cached would have
        # this admin's next call authenticate as someone who can no longer log in.
        if response.status_code == 200:
            APIService._token_cache.pop((self.url, admin_username), None)
        return response.status_code

    async def get_system_stats(self) -> dict:
        """Marzban's own /api/system snapshot: user counts, lifetime bandwidth
        and the CPU/RAM of the host Marzban itself runs on."""
        await self._login()
        response = self.session.get(
            f"{self.url}api/system",
            headers=self.headers,
            timeout=self._request_timeout,
        )
        if response.status_code != 200:
            return {}
        return response.json()

    async def get_nodes_usage(self, start: str, end: str) -> list[dict]:
        """Per-node traffic for a window. Marzban wants naive ISO timestamps."""
        await self._login()
        response = self.session.get(
            f"{self.url}api/nodes/usage",
            headers=self.headers,
            params={"start": start, "end": end},
            timeout=self._request_timeout,
        )
        if response.status_code != 200:
            return []
        return response.json().get("usages", [])

    async def get_users_usage(self, start: str, end: str, admins: list[str]) -> list[dict]:
        """Per-node traffic of these admins' users for a window, as Marzban
        keeps it (GET /api/users/usage; the admin filter needs sudo). Raises
        on failure so an outage isn't shown as no usage."""
        await self._login()
        response = self.session.get(
            f"{self.url}api/users/usage",
            headers=self.headers,
            params={"start": start, "end": end, "admin": admins},
            timeout=self._request_timeout,
        )
        response.raise_for_status()
        return response.json().get("usages", [])

    async def get_nodes_status(self) -> list[dict]:
        """Connection status for every configured remote node - does not
        include the master itself, which api/nodes/usage reports separately
        with a null node_id. Read-only, GET /api/nodes."""
        await self._login()
        response = self.session.get(
            f"{self.url}api/nodes",
            headers=self.headers,
            timeout=self._request_timeout,
        )
        if response.status_code != 200:
            return []

        nodes = response.json()
        if not isinstance(nodes, list):
            return []

        return [
            {
                "id": node.get("id"),
                "name": node.get("name"),
                # connected / connecting / error / disabled, per Marzban's enum.
                "status": node.get("status"),
                "message": node.get("message"),
                # What Marzban multiplies this node's traffic by when it
                # charges users; their volume, not the server's, is what sells.
                "usage_coefficient": node.get("usage_coefficient"),
            }
            for node in nodes
            if isinstance(node, dict)
        ]

    async def count_online_users(self, window_seconds: int = 180) -> int:
        """Count users seen within the window.

        Marzban has no online counter, and pulling every user is expensive: the
        response carries each user's proxies, inbounds and subscription links,
        which on a large panel is many megabytes. So this asks for the most
        recently seen users first and stops at the first one outside the
        window, which normally reads a page or two instead of the whole list.

        Marzban rejects the sort field on some builds; that falls back to
        paging in natural order and scanning everything, still bounded by
        max_pages so a huge panel cannot stall the request forever.
        """
        await self._login()

        cutoff = datetime.now(timezone.utc) - timedelta(seconds=window_seconds)
        page_size = 200
        max_pages = 40
        online = 0
        sorted_by_seen = True

        page = 0
        pages_read = 0

        while pages_read < max_pages:
            params = {"offset": page * page_size, "limit": page_size}
            if sorted_by_seen:
                params["sort"] = "-online_at"

            response = self.session.get(
                f"{self.url}api/users",
                headers=self.headers,
                params=params,
                timeout=self._request_timeout,
            )

            if response.status_code != 200:
                if sorted_by_seen and page == 0:
                    # Most likely the sort field is unsupported here. Retry the
                    # very same page unsorted; nothing is counted yet, so the
                    # fallback cannot double count. A later failure just
                    # returns what has been counted so far.
                    sorted_by_seen = False
                    continue
                return online

            pages_read += 1

            users = response.json().get("users", [])
            if not users:
                break

            for user in users:
                stamp = self._parse_online_at(user.get("online_at"))
                if stamp is None:
                    continue
                if stamp >= cutoff:
                    online += 1
                elif sorted_by_seen:
                    # Newest first, so everything after this is older too.
                    return online

            if len(users) < page_size:
                break

            page += 1

        return online

    @staticmethod
    def _parse_online_at(seen) -> datetime | None:
        if not seen:
            return None
        try:
            stamp = datetime.fromisoformat(str(seen).replace("Z", "+00:00"))
        except ValueError:
            return None
        # Marzban reports naive UTC; attach the timezone before comparing.
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=timezone.utc)
        return stamp

    async def get_hosts(self) -> dict:
        """Marzban's hosts, {inbound tag: [host]}, in the order Marzban builds
        subscription links from them. Requires sudo credentials."""
        await self._login()
        response = self.session.get(
            f"{self.url}api/hosts", headers=self.headers, timeout=self._request_timeout
        )
        response.raise_for_status()
        return response.json() or {}

    async def get_inbounds_detail(self) -> dict:
        """{protocol: [{tag, protocol, network, tls, port}]}, as Marzban gives it
        (get_inbounds() keeps only the tags)."""
        await self._login()
        response = self.session.get(
            f"{self.url}api/inbounds", headers=self.headers, timeout=self._request_timeout
        )
        response.raise_for_status()
        return response.json() or {}

    # The two calls below talk to the Nexra patch installed into Marzban
    # (marzban-patch/ in this repository). An unpatched Marzban has no such
    # route and answers 404 (or 405), which the caller reports as "not installed".
    SUB_CUSTOMIZATION_PATH = "api/nexra/sub-customization"

    async def get_sub_customization_status(self) -> tuple[int, dict]:
        await self._login()
        response = self.session.get(
            f"{self.url}{self.SUB_CUSTOMIZATION_PATH}",
            headers=self.headers,
            timeout=self._request_timeout,
        )
        try:
            body = response.json() if response.status_code == 200 else {}
        except ValueError:
            body = {}
        return response.status_code, body

    async def get_sub_page_preview(self, page: str, username: str, origin: str) -> tuple[int, str]:
        await self._login()
        response = self.session.get(
            f"{self.url}api/nexra/sub-page-preview",
            headers=self.headers,
            params={"page": page, "username": username, "origin": origin},
            timeout=self._request_timeout,
        )
        return response.status_code, response.text

    async def push_sub_customization(self, payload: dict) -> int:
        await self._login()
        response = self.session.put(
            f"{self.url}{self.SUB_CUSTOMIZATION_PATH}",
            headers=self.headers,
            json=payload,
            timeout=self._request_timeout,
        )
        return response.status_code

    async def get_admins(self) -> list[dict]:
        """List every admin as Marzban itself has them recorded (username,
        telegram_id, is_sudo, ...). Requires sudo credentials."""
        await self._login()
        response = self.session.get(
            f"{self.url}api/admins",
            headers=self.headers,
            timeout=self._request_timeout,
        )
        if response.status_code != 200:
            return []
        return response.json()

    async def create_admin(
        self, username: str, password: str, telegram_id: int | None = None
    ) -> tuple[int, str]:
        """Create a non-sudo admin in Marzban. Requires sudo credentials.

        Returns (status_code, detail) so the caller can report Marzban's own
        reason — most often a duplicate username — instead of a bare number.
        """
        await self._login()
        payload = {"username": username, "password": password, "is_sudo": False}
        if telegram_id:
            payload["telegram_id"] = telegram_id

        response = self.session.post(
            f"{self.url}api/admin", headers=self.headers, json=payload
        )
        detail = ""
        if response.status_code != 200:
            try:
                detail = str(response.json().get("detail", response.text))
            except Exception:
                detail = response.text
        return response.status_code, detail
