import { create } from 'zustand'
import { ClientResponseError } from 'pocketbase'
import { api, errorText, pb, renewFileToken, type LiveEvent, type Message, type Options, type Person, type Room } from './api'

/** A message on its way: shown at once, and sent again when asked to. */
export interface Pending {
    nonce: string
    room: string
    kind: 'text' | 'image' | 'voice' | 'file'
    text: string
    file?: Blob
    fileName?: string
    preview?: string
    duration?: number
    width?: number
    height?: number
    reply?: Message
    at: string
    failed?: string
}

interface Thread {
    list: Message[]
    more: boolean
}

interface State {
    phase: 'loading' | 'out' | 'in' | 'broken'
    me: Person
    options: Options
    rooms: Room[]
    people: Person[]
    threads: Record<string, Thread>
    pending: Pending[]
    typing: Record<string, Record<string, { name: string; until: number }>>
    online: boolean
    active: string | null
}

const nobody: Person = { id: '', username: '', name: '', level: 'member', online: false }

export const useChat = create<State>(() => ({
    phase: 'loading',
    me: nobody,
    options: { title: 'Nexra Chat', logo: '', members_can_dm: true, group_creators: 'owner' },
    rooms: [],
    people: [],
    threads: {},
    pending: [],
    typing: {},
    online: false,
    active: null,
}))

const get = useChat.getState
const set = useChat.setState

const byTime = (rooms: Room[]) => [...rooms].sort((a, b) => b.last_at.localeCompare(a.last_at))

function patchRoom(id: string, patch: (r: Room) => Partial<Room>) {
    set((s) => ({ rooms: byTime(s.rooms.map((r) => (r.id === id ? { ...r, ...patch(r) } : r))) }))
}

function putRoom(room: Room) {
    set((s) => ({ rooms: byTime([...s.rooms.filter((r) => r.id !== room.id), room]) }))
}

function dropRoom(id: string) {
    set((s) => {
        const threads = { ...s.threads }
        delete threads[id]
        return { rooms: s.rooms.filter((r) => r.id !== id), threads, active: s.active === id ? null : s.active }
    })
    if (window.location.hash === `#/r/${id}`) window.location.hash = '#/'
}

function merge(list: Message[], more: Message[]) {
    const by = new Map(list.map((m) => [m.id, m]))
    for (const m of more) by.set(m.id, m)
    return [...by.values()].sort((a, b) => a.seq - b.seq)
}

/* --------------------------------------------------------------- session */

export async function boot() {
    if (!pb.authStore.isValid) return set({ phase: 'out' })
    try {
        await pb.collection('users').authRefresh()
        await loadState()
        await renewFileToken()
        set({ phase: 'in' })
        void listen()
    } catch (e) {
        if (e instanceof ClientResponseError && (e.status === 401 || e.status === 403 || e.status === 404)) signOut()
        else set({ phase: 'broken' })
    }
}

export async function signIn(username: string, password: string) {
    try {
        await pb.collection('users').authWithPassword(username.trim().toLowerCase(), password)
    } catch (e) {
        if (e instanceof ClientResponseError && (e.status === 400 || e.status === 403)) {
            throw new Error('نام کاربری یا رمز درست نیست.')
        }
        throw new Error(errorText(e))
    }
    await boot()
}

export function signOut() {
    void pb.realtime.unsubscribe().catch(() => {})
    clearInterval(watch)
    pb.authStore.clear()
    set({ phase: 'out', me: nobody, rooms: [], people: [], threads: {}, pending: [], typing: {}, online: false, active: null })
}

async function loadState() {
    const s = await api.state()
    set({ me: s.me, options: s.options, rooms: byTime(s.rooms), people: s.people })
}

// The token of the files lasts 12 hours on the server.
setInterval(() => get().phase === 'in' && void renewFileToken().catch(() => {}), 6 * 3600_000)

/* ------------------------------------------------------------------ live */

let watch: ReturnType<typeof setInterval> | undefined
let heard = 0
let connecting = false

/** Subscribes to the live events. The server pings every 25 seconds, so a
 * line that has been quiet for longer is dead, whatever the browser thinks. */
async function listen() {
    clearInterval(watch)
    let first = true
    const connect = async () => {
        if (connecting) return
        connecting = true
        try {
            await pb.realtime.unsubscribe()
            await pb.realtime.subscribe('PB_CONNECT', () => {
                heard = Date.now()
                set({ online: true })
                if (!first) void catchUp()
                first = false
            })
            await pb.realtime.subscribe('chat', (e: LiveEvent) => {
                heard = Date.now()
                if (!get().online) set({ online: true })
                onEvent(e)
            })
            heard = Date.now()
        } catch {
            set({ online: false })
        } finally {
            connecting = false
        }
    }
    pb.realtime.onDisconnect = () => set({ online: false })
    await connect()
    watch = setInterval(() => {
        if (Date.now() - heard > 60_000) {
            set({ online: false })
            heard = Date.now() - 45_000 // the next try in 15 seconds
            void connect()
        }
    }, 5000)
}
window.addEventListener('online', () => (heard = Math.min(heard, Date.now() - 61_000)))

/** After a broken connection: the state, and the newest page of every open
 * thread. A thread that has moved on by more than a page starts anew. */
async function catchUp() {
    try {
        await loadState()
        for (const id of Object.keys(get().threads)) {
            if (get().rooms.some((r) => r.id === id)) await loadThread(id)
            else dropRoom(id)
        }
        readActive()
    } catch (e) {
        if (e instanceof ClientResponseError && e.status === 401) signOut()
    }
}

const roomLoads = new Map<string, Promise<void>>()
function reloadRoom(id: string) {
    let p = roomLoads.get(id)
    if (!p) {
        p = api
            .room(id)
            .then((r) => putRoom(r.room))
            .catch((e) => {
                if (e instanceof ClientResponseError && e.status === 404) dropRoom(id)
            })
            .finally(() => roomLoads.delete(id))
        roomLoads.set(id, p)
    }
    return p
}

/** Runs when the members or settings of a room may have changed. */
export const roomListeners = new Set<(id: string) => void>()

function onEvent(e: LiveEvent) {
    const s = get()
    switch (e.type) {
        case 'message': {
            const m = e.message
            received(m)
            stopTyping(m.room, m.sender)
            if (!s.rooms.some((r) => r.id === m.room)) void reloadRoom(m.room)
            if (m.sender !== s.me.id && m.kind !== 'note') notify(m)
            break
        }
        case 'changed': {
            const m = e.message
            set((st) => {
                const t = st.threads[m.room]
                if (!t) return {}
                const list = t.list.map((x) => {
                    if (x.id === m.id) return m
                    if (x.reply?.id !== m.id) return x
                    return { ...x, reply: { ...x.reply, text: m.deleted ? 'پیام حذف‌شده' : m.text.slice(0, 120), kind: m.deleted ? ('text' as const) : m.kind } }
                })
                return { threads: { ...st.threads, [m.room]: { ...t, list } } }
            })
            patchRoom(m.room, (r) => (r.last?.id === m.id ? { last: m } : {}))
            break
        }
        case 'room':
            void reloadRoom(e.room)
            roomListeners.forEach((f) => f(e.room))
            break
        case 'left':
            dropRoom(e.room)
            break
        case 'read':
            patchRoom(e.room, (r) =>
                e.user === s.me.id ? { read_seq: Math.max(r.read_seq, e.seq) } : { seen_seq: Math.max(r.seen_seq, e.seq) }
            )
            break
        case 'typing': {
            const until = Date.now() + 5000
            set((st) => ({ typing: { ...st.typing, [e.room]: { ...st.typing[e.room], [e.user]: { name: e.name, until } } } }))
            setTimeout(() => stopTyping(e.room, e.user, until), 5000)
            break
        }
        case 'presence': {
            const patch = <T extends Person>(p: T): T => (p.id === e.user ? { ...p, online: e.online, last_seen: e.last_seen } : p)
            set((st) => ({
                people: st.people.map(patch),
                rooms: st.rooms.map((r) => (r.peer?.id === e.user ? { ...r, peer: patch(r.peer) } : r)),
            }))
            break
        }
        case 'refresh':
            void loadState().catch(() => {})
    }
}

function stopTyping(room: string, user: string, until?: number) {
    set((s) => {
        const t = s.typing[room]
        if (!t?.[user] || (until && t[user].until !== until)) return {}
        const rest = { ...t }
        delete rest[user]
        return { typing: { ...s.typing, [room]: rest } }
    })
}

/* -------------------------------------------------------------- messages */

/** A new message, whether it came as an event or as the answer to sending it. */
function received(m: Message) {
    const mine = m.sender === get().me.id
    set((s) => {
        const t = s.threads[m.room]
        return {
            threads: t ? { ...s.threads, [m.room]: { ...t, list: merge(t.list, [m]) } } : s.threads,
            pending: mine && m.nonce ? s.pending.filter((p) => p.nonce !== m.nonce || (p.preview && URL.revokeObjectURL(p.preview))) : s.pending,
        }
    })
    patchRoom(m.room, (r) => ({
        ...(m.seq >= r.last_seq ? { last_seq: m.seq, last_at: m.at, last: m } : {}),
        ...(mine ? { read_seq: Math.max(r.read_seq, m.seq) } : { seen_seq: m.sender ? Math.max(r.seen_seq, m.seq) : r.seen_seq }),
    }))
    readActive()
}

export async function loadThread(id: string) {
    const page = await api.messages(id)
    set((s) => {
        const t = s.threads[id]
        const newest = t?.list[t.list.length - 1]?.seq
        // What arrived live meanwhile is newer than the page.
        const joins = t && newest !== undefined && page.messages.length > 0 && page.messages[0].seq <= newest + 1
        const next: Thread = joins ? { list: merge(t.list, page.messages), more: t.more } : { list: page.messages, more: page.more }
        return { threads: { ...s.threads, [id]: next } }
    })
}

export async function loadOlder(id: string) {
    const first = get().threads[id]?.list[0]
    if (!first) return
    const page = await api.messages(id, first.seq)
    set((s) => {
        const t = s.threads[id]
        return t ? { threads: { ...s.threads, [id]: { list: merge(t.list, page.messages), more: page.more } } } : {}
    })
}

/** Marks the open room read, while somebody is looking at it. */
export function readActive() {
    const s = get()
    const r = s.rooms.find((x) => x.id === s.active)
    if (!r || document.visibilityState !== 'visible' || !s.threads[r.id] || r.read_seq >= r.last_seq) return
    const seq = r.last_seq
    patchRoom(r.id, () => ({ read_seq: seq }))
    api.read(r.id, seq).catch(() => patchRoom(r.id, () => ({ read_seq: r.read_seq })))
}
document.addEventListener('visibilitychange', readActive)

// One at a time, so messages arrive in the order they were written.
let queue: Promise<void> = Promise.resolve()

export function send(p: Omit<Pending, 'nonce' | 'at'>) {
    const item: Pending = { ...p, nonce: crypto.getRandomValues(new Uint32Array(3)).join('-'), at: new Date().toISOString() }
    set((s) => ({ pending: [...s.pending, item] }))
    queue = queue.then(() => deliver(item))
}

export function retry(nonce: string) {
    const item = get().pending.find((p) => p.nonce === nonce)
    if (!item) return
    set((s) => ({ pending: s.pending.map((p) => (p.nonce === nonce ? { ...p, failed: undefined } : p)) }))
    queue = queue.then(() => deliver(item))
}

export function discard(nonce: string) {
    set((s) => ({ pending: s.pending.filter((p) => p.nonce !== nonce) }))
}

async function deliver(p: Pending) {
    const form = new FormData()
    form.set('kind', p.kind)
    form.set('text', p.text)
    form.set('nonce', p.nonce)
    if (p.reply) form.set('reply_to', p.reply.id)
    if (p.file) form.set('file', p.file, p.fileName || p.kind)
    for (const k of ['duration', 'width', 'height'] as const) if (p[k]) form.set(k, String(p[k]))
    for (let wait = 1000; ; wait *= 2) {
        try {
            received(await api.send(p.room, form))
            return
        } catch (e) {
            // No answer: the same nonce makes trying again safe.
            if (e instanceof ClientResponseError && e.status === 0 && wait <= 4000) {
                await new Promise((r) => setTimeout(r, wait))
                continue
            }
            set((s) => ({ pending: s.pending.map((x) => (x.nonce === p.nonce ? { ...x, failed: errorText(e) } : x)) }))
            return
        }
    }
}

/* ---------------------------------------------------------------- notices */

export const NOTIFY_KEY = 'nx-chat-notify'

export const preview = (m: Pick<Message, 'kind' | 'text' | 'deleted'> & { file_name?: string }) =>
    m.deleted
        ? 'پیام حذف شد'
        : m.text || { image: '🖼 عکس', voice: '🎤 پیام صوتی', file: `📎 ${m.file_name || 'فایل'}`, text: '', note: '' }[m.kind]

function notify(m: Message) {
    if (document.visibilityState === 'visible' || localStorage.getItem(NOTIFY_KEY) !== '1') return
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    const room = get().rooms.find((r) => r.id === m.room)
    const title = room?.type === 'group' ? `${m.name} · ${room.name}` : m.name
    try {
        const n = new Notification(title, { body: preview(m), tag: m.room, icon: '/icon.png' })
        n.onclick = () => {
            window.focus()
            window.location.hash = `#/r/${m.room}`
            n.close()
        }
    } catch {
        /* Android's Chrome only shows them from a service worker */
    }
}
