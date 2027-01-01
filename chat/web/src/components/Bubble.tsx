import { memo, type ReactNode } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { Check, CheckCheck, Clock, Copy, Download, FileText, MoreVertical, Pencil, Reply, RotateCw, Trash2 } from 'lucide-react'
import { fileUrl, type Message } from '@/lib/api'
import { discard, preview, retry, type Pending } from '@/lib/store'
import { cn, copyText, nameColor, sizeOf, timeOf } from '@/lib/utils'
import { VoicePlayer } from './Voice'

/** Web addresses in a message open in a new tab. */
function Text({ text, mine }: { text: string; mine: boolean }) {
    const parts = text.split(/(https?:\/\/[^\s<>"«»]+[^\s<>"«».,،؛;:!?؟)\]])/g)
    return (
        <div className="whitespace-pre-wrap break-words text-[15px] leading-7 [overflow-wrap:anywhere]" dir="auto">
            {parts.map((p, i) =>
                i % 2 ? (
                    <a key={i} href={p} target="_blank" rel="noopener noreferrer" className={cn('underline underline-offset-4', !mine && 'text-brand')}>
                        <bdi>{p}</bdi>
                    </a>
                ) : (
                    p
                )
            )}
        </div>
    )
}

function Picture({ src, width, height, onOpen }: { src: string; width?: number; height?: number; onOpen?: () => void }) {
    // The space is kept before the picture arrives, so the thread doesn't jump.
    const w = width && height ? Math.min(width, 320, (288 * width) / height) : undefined
    return (
        <button onClick={onOpen} aria-label="دیدن عکس" className="-mx-1.5 my-0.5 block max-w-[calc(100%+.75rem)] overflow-hidden rounded-xl bg-black/5">
            <img
                src={src}
                alt=""
                loading="lazy"
                className="max-h-72 max-w-full object-cover"
                style={w ? { width: Math.max(w, 120), aspectRatio: `${width} / ${height}` } : undefined}
            />
        </button>
    )
}

function Shell({ mine, children, side }: { mine: boolean; children: ReactNode; side?: ReactNode }) {
    return (
        <div className={cn('group flex items-center gap-1', mine ? 'justify-start' : 'flex-row-reverse justify-start')}>
            <div
                className={cn(
                    'min-w-0 max-w-[82%] rounded-[1.15rem] px-3.5 py-2 shadow-sm sm:max-w-[70%]',
                    mine ? 'rounded-br-md bg-brand text-white' : 'rounded-bl-md border bg-card text-foreground'
                )}
            >
                {children}
            </div>
            {side}
        </div>
    )
}

const Foot = ({ mine, children }: { mine: boolean; children: ReactNode }) => (
    <div className={cn('mt-0.5 flex items-center justify-end gap-1 text-[11px]', mine ? 'text-white/75' : 'text-muted-foreground')}>{children}</div>
)

function Quote({ name, text, mine, onClick }: { name: string; text: string; mine: boolean; onClick?: () => void }) {
    return (
        <button
            onClick={onClick}
            className={cn('mb-1 block w-full rounded-lg border-r-[3px] px-2.5 py-1 text-right text-xs leading-5', mine ? 'border-white/80 bg-white/15' : 'border-brand bg-brand/[.08]')}
        >
            <span className={cn('block truncate font-bold', !mine && 'text-brand')}>{name}</span>
            <span className={cn('block truncate', mine ? 'text-white/85' : 'text-muted-foreground')}>{text}</span>
        </button>
    )
}

const item = 'flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm outline-none data-[highlighted]:bg-muted'

export const Bubble = memo(function Bubble({
    m,
    mine,
    seen,
    showName,
    canWrite,
    canDelete,
    on,
}: {
    m: Message
    mine: boolean
    seen: boolean
    showName: boolean
    canWrite: boolean
    canDelete: boolean
    on: { image: (src: string) => void; reply: (m: Message) => void; edit: (m: Message) => void; remove: (m: Message) => void; jump: (seq: number) => void }
}) {
    const menu = !m.deleted && (canWrite || canDelete || m.text) && (
        <Menu.Root dir="rtl" modal={false}>
            <Menu.Trigger
                aria-label="گزینه‌های پیام"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 hover:bg-muted focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(pointer:coarse)]:opacity-50"
            >
                <MoreVertical className="h-4 w-4" />
            </Menu.Trigger>
            <Menu.Portal>
                <Menu.Content
                    sideOffset={4}
                    collisionPadding={8}
                    // The composer takes the focus for a reply or an edit.
                    onCloseAutoFocus={(e) => e.preventDefault()}
                    className="z-50 min-w-[150px] rounded-xl border bg-popover p-1 text-popover-foreground shadow-xl animate-in fade-in zoom-in-95"
                >
                    {canWrite && (
                        <Menu.Item className={item} onSelect={() => on.reply(m)}>
                            <Reply className="h-4 w-4" /> پاسخ
                        </Menu.Item>
                    )}
                    {m.text && (
                        <Menu.Item className={item} onSelect={() => void copyText(m.text)}>
                            <Copy className="h-4 w-4" /> کپی متن
                        </Menu.Item>
                    )}
                    {mine && m.kind !== 'voice' && (
                        <Menu.Item className={item} onSelect={() => on.edit(m)}>
                            <Pencil className="h-4 w-4" /> ویرایش
                        </Menu.Item>
                    )}
                    {canDelete && (
                        <Menu.Item className={cn(item, 'text-destructive')} onSelect={() => on.remove(m)}>
                            <Trash2 className="h-4 w-4" /> حذف
                        </Menu.Item>
                    )}
                </Menu.Content>
            </Menu.Portal>
        </Menu.Root>
    )
    return (
        <Shell mine={mine} side={menu}>
            {showName && (
                <div className="truncate text-xs font-bold leading-6" style={{ color: nameColor(m.sender) }}>
                    <bdi>{m.name}</bdi>
                </div>
            )}
            {m.deleted ? (
                <div className={cn('text-sm italic leading-7', mine ? 'text-white/80' : 'text-muted-foreground')}>پیام حذف شد</div>
            ) : (
                <>
                    {m.reply && <Quote mine={mine} name={m.reply.name} text={preview(m.reply)} onClick={() => on.jump(m.reply!.seq)} />}
                    {m.kind === 'image' && (
                        <Picture
                            src={fileUrl(m, { thumb: (m.width ?? 0) > 800 && !m.file?.endsWith('.gif') })}
                            width={m.width}
                            height={m.height}
                            onOpen={() => on.image(fileUrl(m))}
                        />
                    )}
                    {m.kind === 'voice' && <VoicePlayer src={fileUrl(m)} duration={m.duration} mine={mine} />}
                    {m.kind === 'file' && (
                        <a href={fileUrl(m, { download: true })} download={m.file_name} className="flex items-center gap-3 py-1">
                            <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', mine ? 'bg-white text-brand' : 'bg-brand text-white')}>
                                <Download className="h-4 w-4" />
                            </span>
                            <span className="min-w-0">
                                <bdi className="block truncate text-sm font-bold">{m.file_name}</bdi>
                                <span className={cn('block text-[11px]', mine ? 'text-white/80' : 'text-muted-foreground')}>{sizeOf(m.file_size ?? 0)}</span>
                            </span>
                        </a>
                    )}
                    {m.text && <Text text={m.text} mine={mine} />}
                </>
            )}
            <Foot mine={mine}>
                {m.edited && !m.deleted && <span>ویرایش‌شده</span>}
                <span className="tabular-nums">{timeOf(m.at)}</span>
                {mine && !m.deleted && (seen ? <CheckCheck className="h-3.5 w-3.5" aria-label="خوانده شد" /> : <Check className="h-3.5 w-3.5" aria-label="فرستاده شد" />)}
            </Foot>
        </Shell>
    )
})

export function PendingBubble({ p }: { p: Pending }) {
    return (
        <div>
            <Shell mine>
                <div className={cn(!p.failed && 'opacity-80')}>
                    {p.reply && <Quote mine name={p.reply.name} text={preview(p.reply)} />}
                    {p.kind === 'image' && p.preview && <Picture src={p.preview} width={p.width} height={p.height} />}
                    {p.kind === 'voice' && p.preview && <VoicePlayer src={p.preview} duration={p.duration} mine />}
                    {p.kind === 'file' && (
                        <div className="flex items-center gap-3 py-1">
                            <FileText className="h-6 w-6 shrink-0" />
                            <bdi className="truncate text-sm font-bold">{p.fileName}</bdi>
                        </div>
                    )}
                    {p.text && <Text text={p.text} mine />}
                </div>
                <Foot mine>
                    <span className="tabular-nums">{timeOf(p.at)}</span>
                    {!p.failed && <Clock className="h-3 w-3" aria-label="در حال ارسال" />}
                </Foot>
            </Shell>
            {p.failed && (
                <div role="alert" className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-destructive">
                    <span>{p.failed}</span>
                    <button onClick={() => retry(p.nonce)} className="flex items-center gap-1 py-1 font-bold">
                        <RotateCw className="h-3 w-3" /> ارسال دوباره
                    </button>
                    <button onClick={() => discard(p.nonce)} className="py-1 font-bold text-muted-foreground">
                        حذف
                    </button>
                </div>
            )}
        </div>
    )
}
