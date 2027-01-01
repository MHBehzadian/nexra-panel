import { getToken } from './auth'

/** The Nexra edge: a server inside Iran in front of the panel, on its own
 * domain. It passes everything on to the panel while it can, stands in for it
 * while it can't, and runs the chat with support. When the panel is reached
 * some other way there is no edge, and none of this shows. */

const PREFIX = import.meta.env.VITE_URL_PREFIX || 'dashboard'
export const EDGE_BASE = `/${PREFIX}/edge`

export interface EdgeStatus {
    edge: true
    upstream: boolean
    ready: boolean
    me?: {
        username: string
        role: 'admin' | 'superadmin'
        can_chat: boolean
        // Locked in the panel (an unpaid invoice): the chat only.
        suspended?: boolean
        suspended_message?: string
    }
    unread?: number
}

export interface ChatMessage {
    id: number
    conv: string
    from: 'admin' | 'support'
    sender: string
    kind: 'text' | 'image' | 'voice'
    text?: string
    media?: string
    mime?: string
    size?: number
    duration?: number
    broadcast?: boolean
    at: string
}

export interface ChatConv {
    username: string
    last_at: string
    last_id: number
    last_from: string
    last_kind: string
    last_text: string
    unread_admin: number
    unread_support: number
    read_by_admin: number
    read_by_support: number
}

function headers(): HeadersInit {
    const token = getToken()
    return token ? { Authorization: `Bearer ${token}` } : {}
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${EDGE_BASE}${path}`, {
        ...init,
        headers: { ...headers(), ...(init.headers || {}) },
        credentials: 'same-origin',
    })
    let body: { success?: boolean; data?: T; message?: string } | null = null
    try {
        body = await res.json()
    } catch {
        body = null
    }
    if (!res.ok || !body?.success) {
        throw new Error(body?.message || `Error ${res.status}`)
    }
    return body.data as T
}

let statusPromise: Promise<EdgeStatus | null> | null = null

/** null when the panel is reached directly, without an edge in front. */
export function getEdgeStatus(fresh = false): Promise<EdgeStatus | null> {
    if (!statusPromise || fresh) {
        statusPromise = call<EdgeStatus>('/status')
            .then((s) => (s && s.edge ? s : null))
            .catch(() => null)
    }
    return statusPromise
}

export const chatAPI = {
    conversations: () => call<ChatConv[]>('/chat/conversations'),
    admins: () => call<string[]>('/chat/admins'),
    messages: (withUser?: string, before?: number) => {
        const q = new URLSearchParams()
        if (withUser) q.set('with', withUser)
        if (before) q.set('before', String(before))
        return call<{ messages: ChatMessage[]; conversation: ChatConv }>(`/chat/messages?${q}`)
    },
    read: (withUser?: string) =>
        call<ChatConv>(`/chat/read${withUser ? `?with=${encodeURIComponent(withUser)}` : ''}`, { method: 'POST' }),
    send: (form: FormData) => call<ChatMessage>('/chat/messages', { method: 'POST', body: form }),
    broadcast: (form: FormData) => call<{ sent: number }>('/chat/broadcast', { method: 'POST', body: form }),
}

export function mediaUrl(id: string): string {
    return `${EDGE_BASE}/chat/media/${id}`
}

export function wsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${proto}//${window.location.host}${EDGE_BASE}/chat/ws`
}
