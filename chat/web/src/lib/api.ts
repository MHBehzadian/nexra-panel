import PocketBase, { ClientResponseError } from 'pocketbase'

export type Level = 'owner' | 'admin' | 'member'

export interface Person {
    id: string
    username: string
    name: string
    level: Level
    online: boolean
    last_seen?: string
    blocked?: boolean
}

export interface Member extends Person {
    room_level: Level
}

export interface Message {
    id: string
    room: string
    seq: number
    sender: string
    name: string
    kind: 'text' | 'image' | 'voice' | 'file' | 'note'
    text: string
    file?: string
    file_name?: string
    file_size?: number
    duration?: number
    width?: number
    height?: number
    reply?: { id: string; seq: number; name: string; kind: Message['kind']; text: string }
    edited?: boolean
    deleted?: boolean
    nonce?: string
    at: string
}

export interface Room {
    id: string
    type: 'direct' | 'group'
    name: string
    admins_only: boolean
    last_seq: number
    last_at: string
    read_seq: number
    seen_seq: number
    level: Level
    count: number
    peer?: Person
    last?: Message
}

export interface Options {
    title: string
    logo: string
    members_can_dm: boolean
    /** The lowest level that makes groups. */
    group_creators: Level
}

export interface Invite {
    id: string
    code: string
    level: Level
    room: string
    uses_left: number
    expires: string
}

export type LiveEvent =
    | { type: 'ping' | 'refresh' }
    | { type: 'message' | 'changed'; message: Message }
    | { type: 'room' | 'left'; room: string }
    | { type: 'read'; room: string; user: string; seq: number }
    | { type: 'typing'; room: string; user: string; name: string }
    | { type: 'presence'; user: string; online: boolean; last_seen: string }

export const pb = new PocketBase(window.location.origin)
pb.autoCancellation(false)

/** The server's own words when it gave any. */
export function errorText(e: unknown): string {
    if (e instanceof ClientResponseError) {
        if (e.status === 0) return 'اتصال برقرار نشد. اینترنت را بررسی کنید.'
        if (e.status === 413) return 'فایل بزرگ‌تر از حد مجاز است.'
        if (e.status === 429) return 'تعداد تلاش‌ها زیاد بود؛ کمی بعد دوباره امتحان کنید.'
        const text = (e.response?.message as string) || ''
        if (/[\u0600-\u06ff]/.test(text)) return text
    }
    return 'مشکلی پیش آمد. دوباره امتحان کنید.'
}

const call = <T>(method: string, path: string, body?: unknown) =>
    pb.send<T>(`/api/chat${path}`, { method, body: body as BodyInit | undefined })

export const api = {
    info: () => call<{ title: string; logo: string }>('GET', '/info'),
    state: () => call<{ me: Person; options: Options; rooms: Room[]; people: Person[] }>('GET', '/state'),
    rename: (name: string) => call<Person>('PATCH', '/me', { name }),
    password: (old: string, next: string) => call<void>('POST', '/me/password', { old, new: next }),

    direct: (user: string) => call<Room>('POST', '/rooms', { user }),
    createGroup: (name: string, members: string[], admins_only: boolean) =>
        call<Room>('POST', '/rooms', { name, members, admins_only }),
    room: (id: string) => call<{ room: Room; members: Member[] }>('GET', `/rooms/${id}`),
    updateRoom: (id: string, body: { name?: string; admins_only?: boolean }) => call<Room>('PATCH', `/rooms/${id}`, body),
    deleteRoom: (id: string) => call<void>('DELETE', `/rooms/${id}`),
    addMembers: (id: string, users: string[]) => call<Room>('POST', `/rooms/${id}/members`, { users }),
    setLevel: (id: string, user: string, level: Level) => call<Room>('PATCH', `/rooms/${id}/members/${user}`, { level }),
    removeMember: (id: string, user: string) => call<void>('DELETE', `/rooms/${id}/members/${user}`),

    messages: (id: string, before?: number) =>
        call<{ messages: Message[]; more: boolean }>('GET', `/rooms/${id}/messages${before ? `?before=${before}` : ''}`),
    send: (id: string, form: FormData) => call<Message>('POST', `/rooms/${id}/messages`, form),
    read: (id: string, seq: number) => call<void>('POST', `/rooms/${id}/read`, { seq }),
    typing: (id: string) => call<void>('POST', `/rooms/${id}/typing`),
    edit: (id: string, text: string) => call<Message>('PATCH', `/messages/${id}`, { text }),
    remove: (id: string) => call<Message>('DELETE', `/messages/${id}`),

    invite: (code: string) => call<{ title: string; logo: string; room: string }>('GET', `/invites/${encodeURIComponent(code)}`),
    join: (body: { code: string; username: string; name: string; password: string }) => call<void>('POST', '/join', body),
    accept: (code: string) => call<{ room: string }>('POST', `/invites/${encodeURIComponent(code)}/accept`),

    users: () => call<Person[]>('GET', '/admin/users'),
    createUser: (body: { username: string; name: string; password: string; level: Level }) => call<Person>('POST', '/admin/users', body),
    updateUser: (id: string, body: { name?: string; level?: Level; blocked?: boolean; password?: string }) =>
        call<Person>('PATCH', `/admin/users/${id}`, body),
    invites: () => call<Invite[]>('GET', '/admin/invites'),
    createInvite: (body: { level: Level; room: string; uses: number; days: number }) => call<Invite>('POST', '/admin/invites', body),
    deleteInvite: (id: string) => call<void>('DELETE', `/admin/invites/${id}`),
    setOptions: (body: Partial<Options>) => call<Options>('PATCH', '/admin/options', body),
    setLogo: (form: FormData) => call<Options>('POST', '/admin/logo', form),
    removeLogo: () => call<Options>('DELETE', '/admin/logo'),
}

export const inviteUrl = (code: string) => `${window.location.origin}/#/join/${code}`

/** Files open with a token in their address; the server's lasts 12 hours. */
let token = ''
export async function renewFileToken() {
    token = await pb.files.getToken()
}
export function fileUrl(m: Message, opts: { thumb?: boolean; download?: boolean } = {}) {
    const q = new URLSearchParams({ token })
    if (opts.thumb) q.set('thumb', '800x0')
    if (opts.download) q.set('download', '1')
    return `/api/files/messages/${m.id}/${m.file}?${q}`
}
