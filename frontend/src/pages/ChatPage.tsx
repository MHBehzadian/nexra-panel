import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import {
    ArrowRight,
    Check,
    CheckCheck,
    Copy,
    ImagePlus,
    Loader2,
    Megaphone,
    Mic,
    Pause,
    Play,
    Plus,
    Search,
    SendHorizontal,
    Trash2,
    WifiOff,
    Lock,
    X,
} from 'lucide-react'
import {
    chatAPI,
    getEdgeStatus,
    mediaUrl,
    wsUrl,
    type ChatConv,
    type ChatMessage,
    type EdgeStatus,
} from '@/lib/edge'
import { splitConfigs } from '@/lib/chat-config'
import { translate } from '@/lib/errors'
import { cn, copyText } from '@/lib/utils'

/* ------------------------------------------------------------------ helpers */

const fa = (n: number) => n.toLocaleString('fa-IR')

function timeOf(iso: string) {
    return new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })
}

function dayOf(iso: string) {
    const d = new Date(iso)
    const today = new Date()
    const yesterday = new Date(Date.now() - 86400000)
    if (d.toDateString() === today.toDateString()) return 'امروز'
    if (d.toDateString() === yesterday.toDateString()) return 'دیروز'
    return d.toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' })
}

function shortWhen(iso: string) {
    if (!iso || iso.startsWith('0001')) return ''
    const d = new Date(iso)
    return d.toDateString() === new Date().toDateString()
        ? timeOf(iso)
        : d.toLocaleDateString('fa-IR', { day: 'numeric', month: 'short' })
}

function clock(seconds: number) {
    const s = Math.max(0, Math.round(seconds))
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function merge(list: ChatMessage[], more: ChatMessage[]) {
    const by = new Map(list.map((m) => [m.id, m]))
    for (const m of more) by.set(m.id, m)
    return [...by.values()].sort((a, b) => a.id - b.id)
}

/** Pictures go up at most 1600 px on the long side, as JPEG; a GIF or a file
 * that doesn't get smaller goes as it is. */
async function shrinkImage(file: File): Promise<Blob> {
    if (file.type === 'image/gif') return file
    try {
        const url = URL.createObjectURL(file)
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const i = new Image()
            i.onload = () => resolve(i)
            i.onerror = reject
            i.src = url
        })
        URL.revokeObjectURL(url)
        const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.naturalWidth * scale)
        canvas.height = Math.round(img.naturalHeight * scale)
        const ctx = canvas.getContext('2d')!
        // JPEG has no transparency; without this a see-through picture turns black.
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82))
        return blob && blob.size < file.size ? blob : file
    } catch {
        return file
    }
}

/** The pictures on the clipboard. Word and Excel put a picture of the text next
 * to the text itself; there the text is what was meant. */
function pastedImages(data: DataTransfer | null): File[] {
    if (!data || (data.getData('text/plain') && data.getData('text/html'))) return []
    return [...data.files].filter((f) => f.type.startsWith('image/'))
}

function pickVoiceType(): string {
    const options = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']
    for (const t of options) {
        if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(t)) return t
    }
    return ''
}

/* ------------------------------------------------------------------ live */

/** The edge's socket: new messages and read receipts as they happen, with a
 * reconnect that backs off. */
function useChatSocket(enabled: boolean, onEvent: (e: { type: string; message?: ChatMessage; conversation?: ChatConv }) => void) {
    const [online, setOnline] = useState(false)
    const handler = useRef(onEvent)
    useEffect(() => {
        handler.current = onEvent
    }, [onEvent])

    useEffect(() => {
        if (!enabled) return
        let ws: WebSocket | null = null
        let stopped = false
        let wait = 1000
        let timer: ReturnType<typeof setTimeout> | undefined
        const open = () => {
            ws = new WebSocket(wsUrl())
            ws.onopen = () => {
                wait = 1000
                setOnline(true)
            }
            ws.onmessage = (ev) => {
                try {
                    handler.current(JSON.parse(ev.data))
                } catch {
                    /* ignore */
                }
            }
            ws.onclose = () => {
                setOnline(false)
                if (stopped) return
                timer = setTimeout(open, wait)
                wait = Math.min(wait * 2, 20000)
            }
        }
        open()
        return () => {
            stopped = true
            clearTimeout(timer)
            ws?.close()
        }
    }, [enabled])
    return online
}

/* ------------------------------------------------------------------ voice */

function VoicePlayer({ src, duration, mine }: { src: string; duration?: number; mine: boolean }) {
    const audio = useRef<HTMLAudioElement>(null)
    const [playing, setPlaying] = useState(false)
    const [pos, setPos] = useState(0)
    const total = duration && duration > 0 ? duration : 0

    const toggle = () => {
        const a = audio.current
        if (!a) return
        if (a.paused) void a.play()
        else a.pause()
    }
    const seek = (e: React.MouseEvent<HTMLDivElement>) => {
        const a = audio.current
        if (!a || !total) return
        const rect = e.currentTarget.getBoundingClientRect()
        // The bar fills from the left, like the sound it shows.
        a.currentTime = ((e.clientX - rect.left) / rect.width) * total
    }
    const pct = total ? Math.min(100, (pos / total) * 100) : 0

    return (
        <div className="flex w-[220px] max-w-full items-center gap-3" dir="ltr">
            <audio
                ref={audio}
                src={src}
                preload="metadata"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => {
                    setPlaying(false)
                    setPos(0)
                }}
                onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
            />
            <button
                onClick={toggle}
                className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                    mine ? 'bg-white text-[hsl(var(--brand-blue))]' : 'bg-[hsl(var(--brand-blue))] text-white'
                )}
                aria-label={playing ? 'توقف' : 'پخش'}
            >
                {playing ? <Pause className="h-4 w-4" fill="currentColor" /> : <Play className="ml-0.5 h-4 w-4" fill="currentColor" />}
            </button>
            <div className="flex-1">
                <div onClick={seek} className={cn('h-1.5 cursor-pointer rounded-full', mine ? 'bg-white/35' : 'bg-foreground/15')}>
                    <div className={cn('h-full rounded-full', mine ? 'bg-white' : 'bg-[hsl(var(--brand-blue))]')} style={{ width: `${pct}%` }} />
                </div>
                <div className={cn('mt-1 text-[11px] tabular-nums', mine ? 'text-white/80' : 'text-muted-foreground')}>
                    {clock(playing || pos ? pos : total)}
                </div>
            </div>
        </div>
    )
}

/* ------------------------------------------------------------------ bubble */

/** Under a message with a config in it, as Telegram's buttons. */
function CopyConfig({ config, label }: { config: string; label: string }) {
    const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
    useEffect(() => {
        if (state === 'idle') return
        const t = setTimeout(() => setState('idle'), 2000)
        return () => clearTimeout(t)
    }, [state])
    return (
        <button
            onClick={() => void copyText(config).then((done) => setState(done ? 'done' : 'failed'))}
            className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-[hsl(var(--brand-blue)/.12)] px-4 text-sm font-bold text-[hsl(var(--brand-blue))] hover:bg-[hsl(var(--brand-blue)/.2)]"
        >
            {state === 'done' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span aria-live="polite">{state === 'done' ? 'کپی شد' : state === 'failed' ? 'کپی نشد' : label}</span>
        </button>
    )
}

function Bubble({ m, mine, seen, onImage }: { m: ChatMessage; mine: boolean; seen: boolean; onImage: (src: string) => void }) {
    const parts = useMemo(() => splitConfigs(m.text ?? ''), [m.text])
    const configs = parts.filter((p) => p.config)
    return (
        <div className={cn('flex', mine ? 'justify-start' : 'justify-end')}>
            <div className="min-w-0 max-w-[82%] sm:max-w-[70%]">
                <div
                    className={cn(
                        'rounded-[1.15rem] px-3.5 py-2 shadow-sm',
                        mine
                            ? 'rounded-br-md bg-[hsl(var(--brand-blue))] text-white'
                            : 'rounded-bl-md border bg-card text-foreground'
                    )}
                >
                    {m.broadcast && (
                        <div className={cn('mb-1 flex items-center gap-1 text-[11px] font-bold', mine ? 'text-white/80' : 'text-[hsl(var(--brand-blue))]')}>
                            <Megaphone className="h-3 w-3" /> پیام همگانی
                        </div>
                    )}
                    {m.kind === 'image' && m.media && (
                        <button onClick={() => onImage(mediaUrl(m.media!))} className="-mx-1.5 -mt-0.5 mb-1 block overflow-hidden rounded-xl">
                            <img src={mediaUrl(m.media)} alt="" loading="lazy" className="max-h-72 w-auto max-w-full object-cover" />
                        </button>
                    )}
                    {m.kind === 'voice' && m.media && <VoicePlayer src={mediaUrl(m.media)} duration={m.duration} mine={mine} />}
                    {parts.map((p, i) =>
                        p.config ? (
                            <div
                                key={i}
                                dir="ltr"
                                className={cn(
                                    'my-1 whitespace-pre-wrap rounded-lg px-2.5 py-2 text-left font-mono text-xs leading-5 [overflow-wrap:anywhere] [word-break:break-all]',
                                    mine ? 'bg-white/15' : 'bg-muted'
                                )}
                            >
                                {p.text}
                            </div>
                        ) : (
                            // Each line takes its own direction, so a link or an
                            // address among Persian lines stays readable.
                            <div key={i} className="whitespace-pre-wrap text-[15px] leading-7 [overflow-wrap:anywhere] [unicode-bidi:plaintext]">
                                {p.text}
                            </div>
                        )
                    )}
                    <div className={cn('mt-0.5 flex items-center justify-end gap-1 text-[11px]', mine ? 'text-white/75' : 'text-muted-foreground')}>
                        <span className="tabular-nums">{timeOf(m.at)}</span>
                        {mine && (seen ? <CheckCheck className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />)}
                    </div>
                </div>
                {configs.length > 0 && (
                    <div className="mt-1 space-y-1">
                        {configs.map((p, i) => (
                            <CopyConfig key={i} config={p.text} label={configs.length > 1 ? `کپی کانفیگ ${fa(i + 1)}` : 'کپی کانفیگ'} />
                        ))}
                        {configs.length > 1 && <CopyConfig config={configs.map((p) => p.text).join('\n')} label="کپی همه کانفیگ‌ها" />}
                    </div>
                )}
            </div>
        </div>
    )
}

/* ------------------------------------------------------------------ composer */

function Composer({ onSend, disabled }: { onSend: (form: FormData) => Promise<void>; disabled?: boolean }) {
    const [text, setText] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [recording, setRecording] = useState(false)
    const [elapsed, setElapsed] = useState(0)
    const recorder = useRef<MediaRecorder | null>(null)
    const chunks = useRef<Blob[]>([])
    const started = useRef(0)
    const keep = useRef(true)
    const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
    const fileInput = useRef<HTMLInputElement>(null)
    const area = useRef<HTMLTextAreaElement>(null)
    // Pasted pictures wait above the box until they are sent.
    const [pasted, setPasted] = useState<{ file: File; url: string }[]>([])
    const sending = useRef(false)
    const coarse = useMemo(() => window.matchMedia?.('(pointer: coarse)').matches, [])

    useLayoutEffect(() => {
        const el = area.current
        if (!el) return
        el.style.height = 'auto'
        el.style.height = `${Math.min(el.scrollHeight, 160)}px`
    }, [text])

    const run = async (form: FormData) => {
        setBusy(true)
        setError(null)
        try {
            await onSend(form)
            return true
        } catch (e) {
            setError(e instanceof Error ? e.message : 'ارسال نشد')
            return false
        } finally {
            setBusy(false)
        }
    }

    useEffect(() => {
        // Ctrl+V works with the cursor anywhere on the page but another box.
        const onPaste = (e: ClipboardEvent) => {
            const el = e.target
            if (disabled || (el !== area.current && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement))) return
            const files = pastedImages(e.clipboardData)
            if (!files.length) return
            e.preventDefault()
            setPasted((old) => [...old, ...files.map((file) => ({ file, url: URL.createObjectURL(file) }))])
            area.current?.focus()
        }
        document.addEventListener('paste', onPaste)
        return () => document.removeEventListener('paste', onPaste)
    }, [disabled])

    const unpaste = (url: string) => {
        URL.revokeObjectURL(url)
        setPasted((old) => old.filter((p) => p.url !== url))
    }

    /** What is in the box: the pasted pictures, the text with the first. */
    const submit = async () => {
        if (!pasted.length) return sendText()
        if (sending.current) return
        sending.current = true
        try {
            let caption = text.trim()
            for (const p of pasted) {
                if (!(await sendImage(p.file, caption))) break
                unpaste(p.url)
                caption = ''
            }
        } finally {
            sending.current = false
        }
    }

    const sendText = async () => {
        const t = text.trim()
        if (!t || busy) return
        const form = new FormData()
        form.set('kind', 'text')
        form.set('text', t)
        if (await run(form)) setText('')
    }

    const sendImage = async (file: File, caption: string) => {
        setBusy(true)
        const blob = await shrinkImage(file)
        const form = new FormData()
        form.set('kind', 'image')
        form.set('file', blob, 'image')
        if (caption) form.set('text', caption)
        const sent = await run(form)
        if (sent && caption) setText('')
        return sent
    }

    const startVoice = async () => {
        setError(null)
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
            setError('مرورگر شما ضبط صدا را پشتیبانی نمی‌کند.')
            return
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
            const type = pickVoiceType()
            const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined)
            chunks.current = []
            keep.current = true
            rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data)
            rec.onstop = async () => {
                stream.getTracks().forEach((t) => t.stop())
                clearInterval(timer.current)
                setRecording(false)
                const seconds = (Date.now() - started.current) / 1000
                if (!keep.current || seconds < 0.8) return
                const blob = new Blob(chunks.current, { type: rec.mimeType || type || 'audio/webm' })
                const form = new FormData()
                form.set('kind', 'voice')
                form.set('file', blob, 'voice')
                form.set('duration', seconds.toFixed(1))
                await run(form)
            }
            recorder.current = rec
            started.current = Date.now()
            setElapsed(0)
            timer.current = setInterval(() => {
                const s = (Date.now() - started.current) / 1000
                setElapsed(s)
                if (s >= 300) rec.stop() // five minutes at most
            }, 250)
            rec.start(1000)
            setRecording(true)
        } catch {
            setError('اجازه دسترسی به میکروفون داده نشد.')
        }
    }

    const stopVoice = (send: boolean) => {
        keep.current = send
        if (recorder.current?.state === 'recording') recorder.current.stop()
    }

    useEffect(() => () => clearInterval(timer.current), [])

    return (
        <div className="border-t bg-background/95 px-3 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur">
            {error && (
                <div className="mb-2 flex items-center justify-between rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    <span>{error}</span>
                    <button onClick={() => setError(null)} aria-label="بستن">
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            )}
            {pasted.length > 0 && (
                <div className="mb-2 flex gap-2 overflow-x-auto pt-2">
                    {pasted.map((p) => (
                        <div key={p.url} className="relative shrink-0">
                            <img src={p.url} alt="عکس آماده ارسال" className="h-20 w-20 rounded-xl border object-cover" />
                            <button
                                onClick={() => unpaste(p.url)}
                                disabled={busy}
                                className="absolute -top-2 left-1 flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-background shadow disabled:opacity-50"
                                aria-label="حذف عکس"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        </div>
                    ))}
                </div>
            )}
            {recording ? (
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => stopVoice(false)}
                        className="flex h-11 w-11 items-center justify-center rounded-full text-destructive hover:bg-destructive/10"
                        aria-label="لغو"
                    >
                        <Trash2 className="h-5 w-5" />
                    </button>
                    <div className="flex flex-1 items-center gap-2 rounded-full bg-muted px-4 py-2.5 text-sm">
                        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
                        <span className="tabular-nums" dir="ltr">{clock(elapsed)}</span>
                        <span className="text-muted-foreground">در حال ضبط…</span>
                    </div>
                    <button
                        onClick={() => stopVoice(true)}
                        className="flex h-11 w-11 items-center justify-center rounded-full bg-[hsl(var(--brand-blue))] text-white"
                        aria-label="ارسال"
                    >
                        <SendHorizontal className="h-5 w-5 rotate-180" />
                    </button>
                </div>
            ) : (
                <div className="flex items-end gap-2">
                    <input
                        ref={fileInput}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                            const f = e.target.files?.[0]
                            e.target.value = ''
                            if (f) void sendImage(f, text.trim())
                        }}
                    />
                    <button
                        onClick={() => fileInput.current?.click()}
                        disabled={busy || disabled}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted disabled:opacity-50"
                        aria-label="ارسال تصویر"
                    >
                        <ImagePlus className="h-5 w-5" />
                    </button>
                    <textarea
                        ref={area}
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey && !coarse) {
                                e.preventDefault()
                                void submit()
                            }
                        }}
                        rows={1}
                        dir={text ? 'auto' : 'rtl'}
                        placeholder="پیام خود را بنویسید…"
                        disabled={disabled}
                        className="max-h-40 min-h-[44px] flex-1 resize-none rounded-[1.4rem] border bg-card px-4 py-2.5 text-[15px] leading-6 outline-none focus:border-[hsl(var(--brand-blue))]"
                    />
                    {text.trim() || pasted.length > 0 ? (
                        <button
                            onClick={() => void submit()}
                            disabled={busy || disabled}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--brand-blue))] text-white disabled:opacity-60"
                            aria-label="ارسال"
                        >
                            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <SendHorizontal className="h-5 w-5 rotate-180" />}
                        </button>
                    ) : (
                        <button
                            onClick={() => void startVoice()}
                            disabled={busy || disabled}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--brand-blue))] text-white disabled:opacity-60"
                            aria-label="ضبط پیام صوتی"
                        >
                            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Mic className="h-5 w-5" />}
                        </button>
                    )}
                </div>
            )}
        </div>
    )
}

/* ------------------------------------------------------------------ thread */

function Thread({
    me,
    withUser,
    incoming,
    onBack,
    upstream,
    online,
}: {
    me: NonNullable<EdgeStatus['me']>
    withUser?: string
    incoming: { message?: ChatMessage; conversation?: ChatConv; n: number } | null
    onBack: () => void
    upstream: boolean
    online: boolean
}) {
    const mySide = me.role === 'superadmin' ? 'support' : 'admin'
    const [messages, setMessages] = useState<ChatMessage[]>([])
    const [conv, setConv] = useState<ChatConv | null>(null)
    const [loading, setLoading] = useState(true)
    const [more, setMore] = useState(false)
    const [viewer, setViewer] = useState<string | null>(null)
    const scroller = useRef<HTMLDivElement>(null)
    const stick = useRef(true)

    const convKey = withUser || me.username

    const markRead = useCallback(() => {
        if (document.visibilityState === 'visible') chatAPI.read(withUser).then(setConv).catch(() => {})
    }, [withUser])

    const load = useCallback(async () => {
        try {
            const r = await chatAPI.messages(withUser)
            setMessages((old) => merge(old, r.messages))
            setConv(r.conversation)
            setMore(r.messages.length >= 50)
        } finally {
            setLoading(false)
        }
    }, [withUser])

    useEffect(() => {
        setMessages([])
        setConv(null)
        setLoading(true)
        stick.current = true
        void load().then(markRead)
    }, [load, markRead])

    // Without the socket, look for new messages every 15 seconds.
    useEffect(() => {
        if (online) return
        const t = setInterval(() => void load(), 15000)
        return () => clearInterval(t)
    }, [online, load])

    useEffect(() => {
        const onVisible = () => document.visibilityState === 'visible' && markRead()
        document.addEventListener('visibilitychange', onVisible)
        return () => document.removeEventListener('visibilitychange', onVisible)
    }, [markRead])

    useEffect(() => {
        if (!incoming) return
        const c = incoming.conversation
        if (c && c.username === convKey) setConv(c)
        const m = incoming.message
        if (m && m.conv === convKey) {
            setMessages((old) => merge(old, [m]))
            if (m.from !== mySide) markRead()
        }
    }, [incoming, convKey, mySide, markRead])

    useLayoutEffect(() => {
        const el = scroller.current
        if (el && stick.current) el.scrollTop = el.scrollHeight
    }, [messages])

    const older = async () => {
        const first = messages[0]
        if (!first) return
        const el = scroller.current
        const before = el ? el.scrollHeight - el.scrollTop : 0
        const r = await chatAPI.messages(withUser, first.id)
        stick.current = false
        setMessages((old) => merge(old, r.messages))
        setMore(r.messages.length >= 50)
        requestAnimationFrame(() => {
            if (el) el.scrollTop = el.scrollHeight - before
        })
    }

    const send = async (form: FormData) => {
        if (withUser) form.set('with', withUser)
        const m = await chatAPI.send(form)
        stick.current = true
        setMessages((old) => merge(old, [m]))
    }

    const seenUpTo = conv ? (mySide === 'admin' ? conv.read_by_support : conv.read_by_admin) : 0
    const title = me.role === 'superadmin' ? withUser : 'پشتیبانی نکسرا'

    let lastDay = ''
    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex items-center gap-3 border-b bg-background/95 px-3 py-3 backdrop-blur">
                <button onClick={onBack} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-muted" aria-label="بازگشت">
                    <ArrowRight className="h-5 w-5" />
                </button>
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[hsl(var(--brand-blue)/.12)] font-black text-[hsl(var(--brand-blue))]">
                    {(title || '?').slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                    <div className="truncate font-black">{title}</div>
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className={cn('h-1.5 w-1.5 rounded-full', online ? 'bg-emerald-500' : 'bg-amber-500')} />
                        {online ? 'متصل' : 'در حال اتصال…'}
                    </div>
                </div>
            </header>

            {me.suspended && (
                <div className="flex items-start gap-2 bg-rose-500/10 px-4 py-2.5 text-xs leading-6 text-rose-700 dark:text-rose-300">
                    <Lock className="mt-1 h-3.5 w-3.5 shrink-0" />
                    <span>
                        {translate(me.suspended_message || 'Your panel has been suspended. Contact support.')} تا آن موقع این چت
                        راه ارتباط شما با پشتیبانی است.
                    </span>
                </div>
            )}
            {!upstream && !me.suspended && (
                <div className="flex items-center gap-2 bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-300">
                    <WifiOff className="h-3.5 w-3.5 shrink-0" />
                    ارتباط با پنل فعلاً قطع است؛ این چت از سرور داخل کار می‌کند.
                </div>
            )}

            <div
                ref={scroller}
                onScroll={(e) => {
                    const el = e.currentTarget
                    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
                }}
                className="flex-1 space-y-2 overflow-y-auto px-3 py-4 sm:px-6"
            >
                {more && (
                    <div className="flex justify-center">
                        <button onClick={() => void older()} className="rounded-full bg-muted px-4 py-1.5 text-xs font-bold text-muted-foreground hover:text-foreground">
                            پیام‌های قبلی
                        </button>
                    </div>
                )}
                {loading && (
                    <div className="flex justify-center py-10">
                        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                    </div>
                )}
                {!loading && messages.length === 0 && (
                    <div className="mx-auto mt-10 max-w-xs text-center text-sm leading-7 text-muted-foreground">
                        {me.role === 'superadmin'
                            ? 'هنوز پیامی رد و بدل نشده است.'
                            : 'سؤال یا مشکلتان را بنویسید، عکس بفرستید یا پیام صوتی بگذارید؛ همین‌جا جواب می‌دهیم.'}
                    </div>
                )}
                {messages.map((m) => {
                    const day = dayOf(m.at)
                    const sep = day !== lastDay
                    lastDay = day
                    const mine = m.from === mySide
                    return (
                        <div key={m.id}>
                            {sep && (
                                <div className="my-3 flex justify-center">
                                    <span className="rounded-full bg-muted px-3 py-1 text-[11px] font-bold text-muted-foreground">{day}</span>
                                </div>
                            )}
                            <Bubble m={m} mine={mine} seen={mine && seenUpTo >= m.id} onImage={setViewer} />
                        </div>
                    )
                })}
            </div>

            <Composer onSend={send} />

            {viewer && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4" onClick={() => setViewer(null)}>
                    <img src={viewer} alt="" className="max-h-full max-w-full rounded-lg" />
                    <button className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white" aria-label="بستن">
                        <X className="h-5 w-5" />
                    </button>
                </div>
            )}
        </div>
    )
}

/* ------------------------------------------------------------------ inbox */

function Inbox({
    convs,
    active,
    onOpen,
    onBack,
    onBroadcast,
}: {
    convs: ChatConv[]
    active?: string
    onOpen: (u: string) => void
    onBack: () => void
    onBroadcast: () => void
}) {
    const [q, setQ] = useState('')
    const [picking, setPicking] = useState(false)
    const [admins, setAdmins] = useState<string[]>([])

    useEffect(() => {
        if (picking && admins.length === 0) chatAPI.admins().then(setAdmins).catch(() => {})
    }, [picking, admins.length])

    const needle = q.trim().toLowerCase()
    const shown = convs.filter((c) => c.last_id > 0 && c.username.toLowerCase().includes(needle))
    const pickable = admins.filter((a) => a.toLowerCase().includes(needle))

    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex items-center gap-2 border-b px-3 py-3">
                <button onClick={onBack} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-muted" aria-label="بازگشت">
                    <ArrowRight className="h-5 w-5" />
                </button>
                <div className="flex-1 font-black">{picking ? 'گفتگوی جدید' : 'پیام‌های همکاران'}</div>
                <button
                    onClick={onBroadcast}
                    className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-muted"
                    aria-label="پیام همگانی"
                    title="پیام همگانی"
                >
                    <Megaphone className="h-5 w-5" />
                </button>
                <button
                    onClick={() => setPicking((v) => !v)}
                    className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-muted"
                    aria-label="گفتگوی جدید"
                    title="گفتگوی جدید"
                >
                    {picking ? <X className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
                </button>
            </header>
            <div className="px-3 py-2">
                <div className="flex items-center gap-2 rounded-xl bg-muted px-3">
                    <Search className="h-4 w-4 text-muted-foreground" />
                    <input
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder="جستجوی نام کاربری"
                        className="h-10 flex-1 bg-transparent text-sm outline-none"
                        dir="auto"
                    />
                </div>
            </div>
            <div className="flex-1 overflow-y-auto">
                {picking ? (
                    pickable.map((a) => (
                        <button
                            key={a}
                            onClick={() => {
                                setPicking(false)
                                onOpen(a)
                            }}
                            className="flex w-full items-center gap-3 px-4 py-3 text-right hover:bg-muted"
                        >
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[hsl(var(--brand-blue)/.12)] font-black text-[hsl(var(--brand-blue))]">
                                {a.slice(0, 1).toUpperCase()}
                            </span>
                            <span className="font-bold" dir="ltr">{a}</span>
                        </button>
                    ))
                ) : shown.length === 0 ? (
                    <div className="px-6 py-12 text-center text-sm text-muted-foreground">هنوز گفتگویی نیست.</div>
                ) : (
                    shown.map((c) => (
                        <button
                            key={c.username}
                            onClick={() => onOpen(c.username)}
                            className={cn('flex w-full items-center gap-3 px-4 py-3 text-right hover:bg-muted', active === c.username && 'bg-muted')}
                        >
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--brand-blue)/.12)] font-black text-[hsl(var(--brand-blue))]">
                                {c.username.slice(0, 1).toUpperCase()}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="flex items-center justify-between gap-2">
                                    <span className="truncate font-bold" dir="ltr">{c.username}</span>
                                    <span className="shrink-0 text-[11px] text-muted-foreground">{shortWhen(c.last_at)}</span>
                                </span>
                                <span className="mt-0.5 flex items-center justify-between gap-2">
                                    <span className="truncate text-xs text-muted-foreground">
                                        {c.last_from === 'support' ? 'شما: ' : ''}
                                        <bdi>{c.last_text}</bdi>
                                    </span>
                                    {c.unread_support > 0 && (
                                        <span className="min-w-[20px] shrink-0 rounded-full bg-[hsl(var(--brand-blue))] px-1.5 text-center text-[11px] font-black leading-5 text-white">
                                            {fa(c.unread_support)}
                                        </span>
                                    )}
                                </span>
                            </span>
                        </button>
                    ))
                )}
            </div>
        </div>
    )
}

function BroadcastDialog({ onClose }: { onClose: () => void }) {
    const [text, setText] = useState('')
    const [busy, setBusy] = useState(false)
    const [result, setResult] = useState<string | null>(null)
    const send = async () => {
        if (!text.trim()) return
        setBusy(true)
        try {
            const form = new FormData()
            form.set('kind', 'text')
            form.set('text', text.trim())
            const r = await chatAPI.broadcast(form)
            setResult(`برای ${fa(r.sent)} همکار فرستاده شد.`)
            setText('')
        } catch (e) {
            setResult(e instanceof Error ? e.message : 'ارسال نشد')
        } finally {
            setBusy(false)
        }
    }
    return (
        <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={onClose}>
            <div className="w-full max-w-md rounded-[1.5rem] border bg-background p-5 shadow-xl" onClick={(e) => e.stopPropagation()} dir="rtl">
                <div className="mb-1 flex items-center gap-2 font-black">
                    <Megaphone className="h-5 w-5 text-[hsl(var(--brand-blue))]" /> پیام همگانی
                </div>
                <p className="mb-3 text-xs leading-6 text-muted-foreground">در گفتگوی همه همکاران شما دیده می‌شود.</p>
                <textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    rows={5}
                    dir={text ? 'auto' : 'rtl'}
                    className="w-full resize-none rounded-xl border bg-card p-3 text-[15px] leading-7 outline-none focus:border-[hsl(var(--brand-blue))]"
                    placeholder="متن پیام…"
                />
                {result && <div className="mt-2 text-xs text-muted-foreground">{result}</div>}
                <div className="mt-4 flex gap-2">
                    <button
                        onClick={() => void send()}
                        disabled={busy || !text.trim()}
                        className="flex-1 rounded-xl bg-[hsl(var(--brand-blue))] py-2.5 text-sm font-bold text-white disabled:opacity-50"
                    >
                        {busy ? 'در حال ارسال…' : 'ارسال برای همه'}
                    </button>
                    <button onClick={onClose} className="rounded-xl border px-5 py-2.5 text-sm font-bold">
                        بستن
                    </button>
                </div>
            </div>
        </div>
    )
}

/* ------------------------------------------------------------------ page */

export default function ChatPage() {
    const navigate = useNavigate()
    const [status, setStatus] = useState<EdgeStatus | null | undefined>(undefined)
    const [convs, setConvs] = useState<ChatConv[]>([])
    const [active, setActive] = useState<string | undefined>(undefined)
    const [incoming, setIncoming] = useState<{ message?: ChatMessage; conversation?: ChatConv; n: number } | null>(null)
    const [broadcasting, setBroadcasting] = useState(false)

    useEffect(() => {
        let live = true
        const load = () => getEdgeStatus(true).then((s) => live && setStatus(s))
        load()
        const t = setInterval(load, 20000)
        return () => {
            live = false
            clearInterval(t)
        }
    }, [])

    const me = status?.me
    const superadmin = me?.role === 'superadmin'

    const loadConvs = useCallback(() => {
        chatAPI.conversations().then(setConvs).catch(() => {})
    }, [])

    useEffect(() => {
        if (superadmin) loadConvs()
    }, [superadmin, loadConvs])

    const onEvent = useCallback((e: { type: string; message?: ChatMessage; conversation?: ChatConv }) => {
        setIncoming((old) => ({ message: e.message, conversation: e.conversation, n: (old?.n || 0) + 1 }))
        const c = e.conversation
        if (c) {
            setConvs((old) => [c, ...old.filter((x) => x.username !== c.username)].sort((a, b) => b.last_at.localeCompare(a.last_at)))
        }
    }, [])

    const online = useChatSocket(!!me?.can_chat, onEvent)

    const unread = superadmin ? convs.reduce((n, c) => n + c.unread_support, 0) : 0
    useEffect(() => {
        const base = 'Nexra · Chat'
        document.title = unread > 0 ? `(${unread}) ${base}` : base
    }, [unread])

    if (status === undefined) {
        return (
            <div className="flex h-[100dvh] items-center justify-center bg-background">
                <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
            </div>
        )
    }
    if (!status || !me?.can_chat) return <Navigate to="/" replace />

    const back = () => navigate('/hub')

    return (
        <div className="flex h-[100dvh] bg-background" dir="rtl">
            {superadmin ? (
                <>
                    <aside className={cn('h-full w-full border-l md:block md:w-[340px] md:shrink-0', active ? 'hidden' : 'block')}>
                        <Inbox convs={convs} active={active} onOpen={setActive} onBack={back} onBroadcast={() => setBroadcasting(true)} />
                    </aside>
                    <section className={cn('h-full min-w-0 flex-1', active ? 'block' : 'hidden md:block')}>
                        {active ? (
                            <Thread
                                key={active}
                                me={me}
                                withUser={active}
                                incoming={incoming}
                                onBack={() => {
                                    setActive(undefined)
                                    loadConvs()
                                }}
                                upstream={status.upstream}
                                online={online}
                            />
                        ) : (
                            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">یک گفتگو را انتخاب کنید.</div>
                        )}
                    </section>
                    {broadcasting && <BroadcastDialog onClose={() => setBroadcasting(false)} />}
                </>
            ) : (
                <section className="mx-auto h-full w-full max-w-3xl border-x">
                    <Thread me={me} incoming={incoming} onBack={back} upstream={status.upstream} online={online} />
                </section>
            )}
        </div>
    )
}
