import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowRight, Loader2, Megaphone, WifiOff, X } from 'lucide-react'
import { api, errorText, type Message, type Room } from '@/lib/api'
import { loadOlder, useChat } from '@/lib/store'
import { cn, dayOf, fa, seenText } from '@/lib/utils'
import { Bubble, PendingBubble } from './Bubble'
import { Composer } from './Composer'
import { GroupInfo } from './GroupInfo'
import { Confirm, RoomAvatar } from './ui'

const Pill = ({ children }: { children: string }) => (
    <div className="my-3 flex justify-center">
        <span dir="rtl" className="max-w-[90%] rounded-full bg-muted px-3 py-1 text-center text-[11px] font-bold leading-5 text-muted-foreground">{children}</span>
    </div>
)

export function Thread({ room }: { room: Room }) {
    const { me, online } = useChat()
    const thread = useChat((s) => s.threads[room.id])
    const allPending = useChat((s) => s.pending)
    const typing = Object.values(useChat((s) => s.typing[room.id]) ?? {})
    const pending = useMemo(() => allPending.filter((p) => p.room === room.id), [allPending, room.id])
    const [reply, setReply] = useState<Message | null>(null)
    const [editing, setEditing] = useState<Message | null>(null)
    const [removing, setRemoving] = useState<Message | null>(null)
    const [viewer, setViewer] = useState('')
    const [info, setInfo] = useState(false)
    const [older, setOlder] = useState(false)
    const [dropping, setDropping] = useState(false)
    const [away, setAway] = useState(false)
    const scroller = useRef<HTMLDivElement>(null)
    const content = useRef<HTMLDivElement>(null)
    const stick = useRef(true)
    const files = useRef<(f: File[]) => void>(() => {})

    const group = room.type === 'group'
    const manager = group && room.level !== 'member'
    const canWrite = !room.admins_only || manager
    const list = thread?.list ?? []

    const toEnd = () => {
        const el = scroller.current
        if (el) el.scrollTop = el.scrollHeight
    }
    useLayoutEffect(() => {
        if (stick.current) toEnd()
    }, [list, pending, typing.length])
    // Also when a picture or the keyboard changes the height.
    useEffect(() => {
        const ro = new ResizeObserver(() => stick.current && toEnd())
        ro.observe(scroller.current!)
        ro.observe(content.current!)
        return () => ro.disconnect()
    }, [])

    const showOlder = async () => {
        const el = scroller.current!
        setOlder(true)
        stick.current = false
        const before = el.scrollHeight - el.scrollTop
        try {
            await loadOlder(room.id)
            requestAnimationFrame(() => (el.scrollTop = el.scrollHeight - before))
        } catch {
            /* the button is still there */
        } finally {
            setOlder(false)
        }
    }

    const jump = useCallback(
        async (seq: number) => {
            stick.current = false
            // Loads back to the message, within reason.
            for (let i = 0; i < 20; i++) {
                const t = useChat.getState().threads[room.id]
                if (!t || !t.more || t.list[0]?.seq <= seq) break
                await loadOlder(room.id).catch(() => (i = 20))
            }
            requestAnimationFrame(() => {
                const el = document.getElementById(`m-${seq}`)
                el?.scrollIntoView({ block: 'center' })
                el?.animate([{ backgroundColor: 'hsl(var(--brand-blue) / .22)' }, { backgroundColor: 'transparent' }], 1600)
            })
        },
        [room.id]
    )
    const on = useMemo(
        () => ({
            image: setViewer,
            jump: (seq: number) => void jump(seq),
            remove: setRemoving,
            reply: (m: Message) => {
                setEditing(null)
                setReply(m)
            },
            edit: (m: Message) => {
                setReply(null)
                setEditing(m)
            },
        }),
        [jump]
    )
    const done = useCallback(() => {
        setReply(null)
        setEditing(null)
    }, [])

    useEffect(() => {
        stick.current = true
    }, [pending.length])

    const status = typing.length
        ? null
        : group
          ? `${fa(room.count)} عضو`
          : room.peer
            ? seenText(room.peer)
            : ''

    let day = ''
    let sender = ''
    return (
        <div
            className="relative flex h-full min-h-0 flex-col"
            onDragOver={(e) => {
                if (canWrite && e.dataTransfer.types.includes('Files')) {
                    e.preventDefault()
                    setDropping(true)
                }
            }}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
            onDrop={(e) => {
                setDropping(false)
                if (!canWrite || !e.dataTransfer.files.length) return
                e.preventDefault()
                files.current([...e.dataTransfer.files])
            }}
        >
            <header className="flex items-center gap-2 border-b bg-background/95 px-3 py-3 backdrop-blur">
                <a href="#/" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-muted md:hidden" aria-label="بازگشت">
                    <ArrowRight className="h-5 w-5" />
                </a>
                <button
                    disabled={!group}
                    onClick={() => setInfo(true)}
                    title={group ? 'اعضا و تنظیمات گروه' : undefined}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-0.5 text-right"
                >
                    <RoomAvatar room={room} />
                    <span className="min-w-0">
                        <bdi className="block truncate font-black">{room.name}</bdi>
                        {status === null ? (
                            <span className="nx-typing block truncate text-xs text-brand">
                                {group ? `${typing[0].name}${typing.length > 1 ? ` و ${fa(typing.length - 1)} نفر دیگر` : ''} می‌نویسد` : 'در حال نوشتن'}
                                <i />
                                <i />
                                <i />
                            </span>
                        ) : (
                            <span className={cn('block truncate text-xs', room.peer?.online ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}>{status}</span>
                        )}
                    </span>
                </button>
            </header>

            {!online && (
                <div className="flex items-center gap-2 bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-300">
                    <WifiOff className="h-3.5 w-3.5 shrink-0" />
                    اتصال قطع شده؛ خودکار دوباره وصل می‌شود.
                </div>
            )}

            <div
                ref={scroller}
                onScroll={(e) => {
                    const el = e.currentTarget
                    const gap = el.scrollHeight - el.scrollTop - el.clientHeight
                    stick.current = gap < 80
                    setAway(gap > 400)
                }}
                className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-6"
            >
                <div ref={content} className="space-y-2 py-4">
                    {thread?.more && (
                        <div className="flex justify-center">
                            <button
                                disabled={older}
                                onClick={() => void showOlder()}
                                className="flex items-center gap-2 rounded-full bg-muted px-4 py-1.5 text-xs font-bold text-muted-foreground hover:text-foreground"
                            >
                                {older && <Loader2 className="h-3 w-3 animate-spin" />} پیام‌های قبلی
                            </button>
                        </div>
                    )}
                    {!thread && (
                        <div className="flex justify-center py-10">
                            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                        </div>
                    )}
                    {thread && list.length === 0 && pending.length === 0 && (
                        <div className="mx-auto mt-10 max-w-xs text-center text-sm leading-7 text-muted-foreground">
                            هنوز پیامی رد و بدل نشده است.
                        </div>
                    )}
                    {list.map((m) => {
                        const d = dayOf(m.at)
                        const newDay = d !== day
                        const firstOfRun = newDay || m.sender !== sender
                        day = d
                        sender = m.kind === 'note' ? '' : m.sender
                        const mine = m.sender === me.id
                        return (
                            <div key={m.id} id={`m-${m.seq}`} className="rounded-xl">
                                {newDay && <Pill>{d}</Pill>}
                                {m.kind === 'note' ? (
                                    <Pill>{m.text}</Pill>
                                ) : (
                                    <Bubble
                                        m={m}
                                        mine={mine}
                                        seen={mine && room.seen_seq >= m.seq}
                                        showName={group && !mine && firstOfRun}
                                        canWrite={canWrite}
                                        canDelete={mine || manager}
                                        on={on}
                                    />
                                )}
                            </div>
                        )
                    })}
                    {pending.map((p) => (
                        <PendingBubble key={p.nonce} p={p} />
                    ))}
                </div>
            </div>

            <div className="relative">
                {away && (
                    <button
                        onClick={toEnd}
                        aria-label="آخرین پیام‌ها"
                        className="absolute -top-14 left-4 flex h-11 w-11 items-center justify-center rounded-full border bg-card shadow-lg"
                    >
                        <ArrowDown className="h-5 w-5" />
                    </button>
                )}
                {canWrite ? (
                    <Composer room={room.id} reply={reply} editing={editing} onDone={done} files={files} />
                ) : (
                    <div className="flex items-center justify-center gap-2 border-t px-4 pb-[max(env(safe-area-inset-bottom),16px)] pt-4 text-sm text-muted-foreground">
                        <Megaphone className="h-4 w-4" /> در این گروه فقط مدیران پیام می‌فرستند.
                    </div>
                )}
            </div>

            {dropping && (
                <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-[1.5rem] border-2 border-dashed border-brand bg-background/90 font-black text-brand">
                    فایل را اینجا رها کنید
                </div>
            )}
            {info && <GroupInfo room={room} onClose={() => setInfo(false)} />}
            {removing && (
                <Confirm
                    title="حذف پیام"
                    text="این پیام برای همه حذف می‌شود."
                    action="حذف"
                    onClose={() => setRemoving(null)}
                    onYes={() =>
                        api.remove(removing.id).catch((e) => {
                            throw new Error(errorText(e))
                        })
                    }
                />
            )}
            {viewer && <Viewer src={viewer} onClose={() => setViewer('')} />}
        </div>
    )
}

function Viewer({ src, onClose }: { src: string; onClose: () => void }) {
    useEffect(() => {
        const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
        window.addEventListener('keydown', on)
        return () => window.removeEventListener('keydown', on)
    }, [onClose])
    return (
        <div role="dialog" aria-label="عکس" className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4" onClick={onClose}>
            <img src={src} alt="" className="max-h-full max-w-full rounded-lg" />
            <button autoFocus className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white" aria-label="بستن">
                <X className="h-5 w-5" />
            </button>
        </div>
    )
}
