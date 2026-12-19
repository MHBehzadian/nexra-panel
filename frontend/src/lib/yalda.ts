import { isWhiteLabel } from '@/lib/auth'

/** Yalda night, as the panel's public branding reports it: on or off and until
 * when, set in Settings. Only a few pomegranates — no theme, no offer. */
export interface YaldaInfo {
    enabled: boolean
    /** ISO time with offset; empty for no end. */
    ends_at: string
    /** Enabled and not yet over, by the server's clock. */
    active: boolean
}

const CACHE_KEY = 'nx-yalda'

export function isYaldaLive(y: YaldaInfo | null | undefined, now = Date.now()): boolean {
    if (!y?.active || isWhiteLabel()) return false
    if (!y.ends_at) return true
    const end = Date.parse(y.ends_at)
    return isNaN(end) || end > now
}

export function cachedYalda(): YaldaInfo | null {
    try {
        const raw = localStorage.getItem(CACHE_KEY)
        return raw ? (JSON.parse(raw) as YaldaInfo) : null
    } catch {
        return null
    }
}

// One copy for the whole app, like the festival's.
let current: YaldaInfo | null = cachedYalda()
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

export function currentYalda(): YaldaInfo | null {
    return current
}

export function setYalda(y: YaldaInfo | null | undefined): void {
    current = y ?? null
    try {
        if (current) localStorage.setItem(CACHE_KEY, JSON.stringify(current))
        else localStorage.removeItem(CACHE_KEY)
    } catch {
        // Not remembered; it is asked for again on the next load.
    }
    listeners.forEach((l) => l())
}

export function subscribeYalda(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export function loadYalda(fetchBranding: () => Promise<{ yalda?: YaldaInfo }>): Promise<void> {
    if (!loading) {
        loading = fetchBranding()
            .then((b) => setYalda(b.yalda))
            .catch(() => { })
    }
    return loading
}
