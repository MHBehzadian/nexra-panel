import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Loader2, Mic, Paperclip, Pencil, Reply, SendHorizontal, Trash2, X } from 'lucide-react'
import { api, errorText, type Message } from '@/lib/api'
import { preview, send } from '@/lib/store'
import { clock, shrinkImage } from '@/lib/utils'
import { useRecorder } from './Voice'

const MAX = 20 * 1024 * 1024
// What was being written in each room, until the page closes.
const drafts = new Map<string, string>()

const round = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full'

export function Composer({
    room,
    reply,
    editing,
    onDone,
    files,
}: {
    room: string
    reply: Message | null
    editing: Message | null
    onDone: () => void
    files: React.MutableRefObject<(f: File[]) => void>
}) {
    const [text, setText] = useState(drafts.get(room) ?? '')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const input = useRef<HTMLInputElement>(null)
    const area = useRef<HTMLTextAreaElement>(null)
    const typed = useRef(0)
    const [coarse] = useState(() => window.matchMedia('(pointer: coarse)').matches)

    const answer = reply ?? undefined
    const voice = useRecorder((blob, duration) => {
        send({ room, kind: 'voice', text: '', file: blob, duration, preview: URL.createObjectURL(blob), reply: answer })
        onDone()
    }, setError)

    useLayoutEffect(() => {
        const el = area.current
        if (!el) return
        el.style.height = 'auto'
        el.style.height = `${Math.min(el.scrollHeight, 160)}px`
    }, [text, voice.recording])

    useEffect(() => {
        setText(editing ? editing.text : (drafts.get(room) ?? ''))
        if (editing || reply) area.current?.focus()
    }, [editing, reply, room])

    const write = (t: string) => {
        setText(t)
        if (editing) return
        drafts.set(room, t)
        if (t.trim() && Date.now() - typed.current > 3000) {
            typed.current = Date.now()
            api.typing(room).catch(() => {})
        }
    }

    const submit = async () => {
        const t = text.trim()
        if (busy || (!t && !(editing && editing.kind !== 'text'))) return
        setError('')
        if (editing) {
            setBusy(true)
            try {
                await api.edit(editing.id, t)
                onDone()
            } catch (e) {
                setError(errorText(e))
            } finally {
                setBusy(false)
            }
            return
        }
        send({ room, kind: 'text', text: t, reply: answer })
        typed.current = 0
        write('')
        onDone()
        area.current?.focus()
    }

    const attach = async (list: File[]) => {
        setError('')
        let caption = text.trim()
        let re = answer
        for (const f of list) {
            let item: Pick<Parameters<typeof send>[0], 'kind' | 'file' | 'width' | 'height' | 'preview'> = { kind: 'file', file: f }
            if (/^image\/(jpeg|png|gif|webp|heic|heif|avif|bmp)$/.test(f.type)) {
                try {
                    const { blob, width, height } = await shrinkImage(f)
                    if (/^image\/(jpeg|png|gif|webp)$/.test(blob.type)) item = { kind: 'image', file: blob, width, height, preview: URL.createObjectURL(blob) }
                } catch {
                    /* a picture this browser can't open goes as a file */
                }
            }
            if (item.file!.size > MAX) {
                setError(`«${f.name}» بزرگ‌تر از ۲۰ مگابایت است.`)
                continue
            }
            const fileName = item.file === f ? f.name : f.name.replace(/\.\w+$/, '') + '.jpg'
            send({ room, text: caption, fileName, reply: re, ...item })
            if (caption) write('')
            caption = ''
            re = undefined
        }
        onDone()
    }
    files.current = (l) => void attach(l)

    return (
        <div className="border-t bg-background/95 px-3 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur">
            {error && (
                <div role="alert" className="mb-2 flex items-center justify-between rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    <span>{error}</span>
                    <button onClick={() => setError('')} aria-label="بستن">
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            )}
            {(editing || reply) && (
                <div className="mb-2 flex items-center gap-3 rounded-xl border-r-[3px] border-brand bg-muted px-3 py-1.5">
                    {editing ? <Pencil className="h-4 w-4 shrink-0 text-brand" /> : <Reply className="h-4 w-4 shrink-0 text-brand" />}
                    <div className="min-w-0 flex-1 text-xs leading-5">
                        <div className="truncate font-bold text-brand">{editing ? 'ویرایش پیام' : `پاسخ به ${reply!.name}`}</div>
                        <div className="truncate text-muted-foreground">{preview((editing ?? reply)!)}</div>
                    </div>
                    <button onClick={onDone} aria-label="انصراف" className="p-1.5 text-muted-foreground">
                        <X className="h-4 w-4" />
                    </button>
                </div>
            )}
            {voice.recording ? (
                <div className="flex items-center gap-3">
                    <button onClick={() => voice.stop(false)} className={`${round} text-destructive hover:bg-destructive/10`} aria-label="لغو">
                        <Trash2 className="h-5 w-5" />
                    </button>
                    <div className="flex flex-1 items-center gap-2 rounded-full bg-muted px-4 py-2.5 text-sm">
                        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
                        <span className="tabular-nums" dir="ltr">
                            {clock(voice.elapsed)}
                        </span>
                        <span className="text-muted-foreground">در حال ضبط…</span>
                    </div>
                    <button onClick={() => voice.stop(true)} className={`${round} bg-brand text-white`} aria-label="ارسال">
                        <SendHorizontal className="h-5 w-5 rotate-180" />
                    </button>
                </div>
            ) : (
                <div className="flex items-end gap-2">
                    {!editing && (
                        <>
                            <input
                                ref={input}
                                type="file"
                                multiple
                                className="hidden"
                                onChange={(e) => {
                                    const list = [...(e.target.files ?? [])]
                                    e.target.value = ''
                                    if (list.length) void attach(list)
                                }}
                            />
                            <button onClick={() => input.current?.click()} className={`${round} text-muted-foreground hover:bg-muted`} aria-label="ارسال عکس یا فایل" title="ارسال عکس یا فایل">
                                <Paperclip className="h-5 w-5" />
                            </button>
                        </>
                    )}
                    <textarea
                        ref={area}
                        value={text}
                        onChange={(e) => write(e.target.value)}
                        onPaste={(e) => {
                            const list = [...e.clipboardData.files]
                            if (list.length && !editing) {
                                e.preventDefault()
                                void attach(list)
                            }
                        }}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey && !coarse && !e.nativeEvent.isComposing) {
                                e.preventDefault()
                                void submit()
                            } else if (e.key === 'Escape') onDone()
                        }}
                        rows={1}
                        maxLength={8000}
                        dir={text ? 'auto' : 'rtl'}
                        placeholder="پیام خود را بنویسید…"
                        aria-label="متن پیام"
                        className="max-h-40 min-h-[44px] flex-1 resize-none rounded-[1.4rem] border bg-card px-4 py-2.5 text-[15px] leading-6 outline-none focus:border-brand"
                    />
                    {text.trim() || editing ? (
                        <button onClick={() => void submit()} disabled={busy} className={`${round} bg-brand text-white disabled:opacity-60`} aria-label={editing ? 'ذخیره' : 'ارسال'}>
                            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : editing ? <Check className="h-5 w-5" /> : <SendHorizontal className="h-5 w-5 rotate-180" />}
                        </button>
                    ) : (
                        <button onClick={() => void voice.start()} className={`${round} bg-brand text-white`} aria-label="ضبط پیام صوتی" title="ضبط پیام صوتی">
                            <Mic className="h-5 w-5" />
                        </button>
                    )}
                </div>
            )}
        </div>
    )
}
