import { useState } from 'react'
import { PenSquare, Settings2, ShieldCheck } from 'lucide-react'
import type { Room } from '@/lib/api'
import { preview, useChat } from '@/lib/store'
import { cn, fa, shortWhen } from '@/lib/utils'
import { Admin } from './Admin'
import { NewChat } from './NewChat'
import { Profile } from './Profile'
import { Avatar, IconButton, RoomAvatar, SearchBox } from './ui'

function lastLine(r: Room, me: string) {
    if (!r.last) return ''
    if (r.last.kind === 'note') return r.last.text
    const who = r.last.sender === me ? 'شما: ' : r.type === 'group' ? `${r.last.name}: ` : ''
    return who + preview(r.last)
}

export function RoomList() {
    const { me, rooms, options, active, typing, online } = useChat()
    const [q, setQ] = useState('')
    const [open, setOpen] = useState<'new' | 'admin' | 'profile' | null>(null)
    const shown = rooms.filter((r) => `${r.name} ${r.peer?.username ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()))

    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex items-center gap-1 border-b px-3 py-3">
                <button onClick={() => setOpen('profile')} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-0.5 text-right" title="پروفایل و تنظیمات">
                    <Avatar name={me.name} />
                    <span className="min-w-0">
                        <span className="block truncate font-black">{options.title}</span>
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', online ? 'bg-emerald-500' : 'bg-amber-500')} />
                            <span className="truncate">{online ? me.name : 'در حال اتصال…'}</span>
                        </span>
                    </span>
                </button>
                {me.level !== 'member' ? (
                    <IconButton label="مدیریت" onClick={() => setOpen('admin')}>
                        <ShieldCheck className="h-5 w-5" />
                    </IconButton>
                ) : (
                    <IconButton label="تنظیمات" onClick={() => setOpen('profile')}>
                        <Settings2 className="h-5 w-5" />
                    </IconButton>
                )}
                <IconButton label="گفتگوی جدید" onClick={() => setOpen('new')}>
                    <PenSquare className="h-5 w-5" />
                </IconButton>
            </header>
            <div className="px-3 py-2">
                <SearchBox value={q} onChange={setQ} placeholder="جستجوی گفتگو" />
            </div>
            <nav className="flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]" aria-label="گفتگوها">
                {shown.length === 0 && (
                    <div className="px-6 py-12 text-center text-sm leading-7 text-muted-foreground">
                        {rooms.length === 0 ? (
                            <>
                                هنوز گفتگویی نیست.
                                <button onClick={() => setOpen('new')} className="mx-auto mt-2 block font-bold text-brand">
                                    شروع گفتگو
                                </button>
                            </>
                        ) : (
                            'چیزی پیدا نشد.'
                        )}
                    </div>
                )}
                {shown.map((r) => {
                    const unread = Math.max(0, r.last_seq - r.read_seq)
                    const writing = Object.values(typing[r.id] ?? {})
                    return (
                        <a
                            key={r.id}
                            href={`#/r/${r.id}`}
                            aria-current={active === r.id ? 'page' : undefined}
                            className={cn('flex w-full items-center gap-3 px-4 py-3 text-right hover:bg-muted', active === r.id && 'bg-muted')}
                        >
                            <RoomAvatar room={r} />
                            <span className="min-w-0 flex-1">
                                <span className="flex items-center justify-between gap-2">
                                    <bdi className="truncate font-bold">{r.name}</bdi>
                                    <span className="shrink-0 text-[11px] text-muted-foreground">{r.last && shortWhen(r.last.at)}</span>
                                </span>
                                <span className="mt-0.5 flex h-5 items-center justify-between gap-2">
                                    {writing.length > 0 ? (
                                        <span className="truncate text-xs text-brand">{r.type === 'group' ? `${writing[0].name} می‌نویسد…` : 'در حال نوشتن…'}</span>
                                    ) : (
                                        <span className="truncate text-xs text-muted-foreground">{lastLine(r, me.id)}</span>
                                    )}
                                    {unread > 0 && (
                                        <span className="min-w-[20px] shrink-0 rounded-full bg-brand px-1.5 text-center text-[11px] font-black leading-5 text-white">
                                            {unread > 99 ? '+۹۹' : fa(unread)}
                                        </span>
                                    )}
                                </span>
                            </span>
                        </a>
                    )
                })}
            </nav>
            {open === 'new' && <NewChat onClose={() => setOpen(null)} />}
            {open === 'admin' && <Admin onClose={() => setOpen(null)} />}
            {open === 'profile' && <Profile onClose={() => setOpen(null)} />}
        </div>
    )
}
