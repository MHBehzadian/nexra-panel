import { useCallback, useEffect, useState } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { Link2, LogOut, MoreVertical, Trash2, UserPlus } from 'lucide-react'
import { api, errorText, type Level, type Member, type Room } from '@/lib/api'
import { roomListeners, useChat } from '@/lib/store'
import { cn, fa, seenText } from '@/lib/utils'
import { InviteForm } from './Admin'
import { Avatar, Button, Confirm, Dialog, ErrorLine, Field, LevelBadge, matches, PeopleList, SearchBox, Toggle } from './ui'

const rank: Record<Level, number> = { owner: 2, admin: 1, member: 0 }
const item = 'cursor-pointer rounded-lg px-3 py-2.5 text-sm outline-none data-[highlighted]:bg-muted'

const explain = (e: unknown) => {
    throw new Error(errorText(e))
}

/** A group's members and their levels, and what its managers can change. */
export function GroupInfo({ room, onClose }: { room: Room; onClose: () => void }) {
    const { me, people } = useChat()
    const [members, setMembers] = useState<Member[] | null>(null)
    const [name, setName] = useState(room.name)
    const [view, setView] = useState<'info' | 'add' | 'invite'>('info')
    const [chosen, setChosen] = useState(new Set<string>())
    const [q, setQ] = useState('')
    const [ask, setAsk] = useState<{ title: string; text: string; action: string; run: () => Promise<unknown> } | null>(null)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const mine = rank[room.level]

    const load = useCallback(() => {
        api.room(room.id)
            .then((r) => setMembers(r.members))
            .catch((e) => setError(errorText(e)))
    }, [room.id])
    useEffect(() => {
        load()
        const on = (id: string) => id === room.id && load()
        roomListeners.add(on)
        return () => void roomListeners.delete(on)
    }, [load, room.id])

    const run = async (f: () => Promise<unknown>) => {
        setBusy(true)
        setError('')
        try {
            await f()
            return true
        } catch (e) {
            setError(errorText(e))
            return false
        } finally {
            setBusy(false)
        }
    }

    if (view === 'invite') {
        return (
            <Dialog title="لینک دعوت به گروه" onClose={onClose}>
                <InviteForm room={room.id} />
                <Button tone="plain" className="mt-3 w-full" onClick={() => setView('info')}>
                    بازگشت
                </Button>
            </Dialog>
        )
    }

    if (view === 'add') {
        const inside = new Set(members?.map((m) => m.id))
        const others = people.filter((p) => !inside.has(p.id))
        return (
            <Dialog title="افزودن عضو" onClose={onClose}>
                <div className="space-y-3">
                    <ErrorLine>{error}</ErrorLine>
                    <SearchBox value={q} onChange={setQ} placeholder="جستجوی نام" />
                    <PeopleList
                        people={others.filter((p) => matches(p, q))}
                        chosen={chosen}
                        onPick={(p) => {
                            const next = new Set(chosen)
                            if (!next.delete(p.id)) next.add(p.id)
                            setChosen(next)
                        }}
                        empty={others.length === 0 ? 'همه عضو این گروه‌اند.' : 'کسی پیدا نشد.'}
                    />
                    <div className="sticky bottom-0 -mx-5 -mb-5 flex gap-2 rounded-b-[1.5rem] border-t bg-background px-5 py-3">
                        <Button
                            className="flex-1"
                            busy={busy}
                            disabled={chosen.size === 0}
                            onClick={async () => {
                                if (await run(() => api.addMembers(room.id, [...chosen]))) {
                                    setChosen(new Set())
                                    setView('info')
                                }
                            }}
                        >
                            افزودن{chosen.size > 0 && ` ${fa(chosen.size)} نفر`}
                        </Button>
                        <Button tone="plain" onClick={() => setView('info')}>
                            بازگشت
                        </Button>
                    </div>
                </div>
            </Dialog>
        )
    }

    return (
        <Dialog title="اطلاعات گروه" onClose={onClose}>
            <div className="space-y-4">
                <div className="flex items-center gap-4">
                    <Avatar name={room.name} group size="lg" />
                    <div className="min-w-0">
                        <bdi className="block truncate text-lg font-black">{room.name}</bdi>
                        <div className="text-sm text-muted-foreground">{fa(room.count)} عضو</div>
                    </div>
                </div>
                <ErrorLine>{error}</ErrorLine>

                {mine > 0 && (
                    <>
                        <div className="flex items-end gap-2">
                            <div className="flex-1">
                                <Field label="نام گروه" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
                            </div>
                            <Button
                                busy={busy}
                                disabled={!name.trim() || name.trim() === room.name}
                                onClick={() => void run(() => api.updateRoom(room.id, { name }))}
                            >
                                ذخیره
                            </Button>
                        </div>
                        <div className="border-y">
                            <Toggle
                                label="فقط مدیران پیام بفرستند"
                                value={room.admins_only}
                                onChange={(v) => void run(() => api.updateRoom(room.id, { admins_only: v }))}
                            />
                        </div>
                        <div className="flex gap-2">
                            <Button tone="plain" className="flex-1" onClick={() => setView('add')}>
                                <UserPlus className="h-4 w-4" /> افزودن عضو
                            </Button>
                            {me.level !== 'member' && (
                                <Button tone="plain" className="flex-1" onClick={() => setView('invite')}>
                                    <Link2 className="h-4 w-4" /> لینک دعوت
                                </Button>
                            )}
                        </div>
                    </>
                )}

                <div>
                    {members?.map((m) => (
                        <div key={m.id} className="flex items-center gap-3 py-2">
                            <Avatar name={m.name} online={m.online} />
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                    <bdi className="truncate font-bold">{m.name}</bdi>
                                    {m.id === me.id && <span className="text-xs text-muted-foreground">(شما)</span>}
                                    <LevelBadge level={m.room_level} />
                                </div>
                                <div className={cn('text-xs', m.online ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}>{seenText(m)}</div>
                            </div>
                            {m.id !== me.id && mine > rank[m.room_level] && (
                                <Menu.Root dir="rtl">
                                    <Menu.Trigger aria-label={`گزینه‌های ${m.name}`} className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-muted">
                                        <MoreVertical className="h-4 w-4" />
                                    </Menu.Trigger>
                                    <Menu.Portal>
                                        <Menu.Content collisionPadding={8} className="z-[95] min-w-[170px] rounded-xl border bg-popover p-1 text-popover-foreground shadow-xl">
                                            {mine === 2 && (
                                                <>
                                                    <Menu.Item
                                                        className={item}
                                                        onSelect={() => void run(() => api.setLevel(room.id, m.id, m.room_level === 'admin' ? 'member' : 'admin'))}
                                                    >
                                                        {m.room_level === 'admin' ? 'برداشتن مدیریت' : 'مدیر گروه شود'}
                                                    </Menu.Item>
                                                    <Menu.Item
                                                        className={item}
                                                        onSelect={() =>
                                                            setAsk({
                                                                title: 'واگذاری گروه',
                                                                text: `«${m.name}» مالک گروه می‌شود و شما مدیر می‌مانید.`,
                                                                action: 'واگذار کن',
                                                                run: () => api.setLevel(room.id, m.id, 'owner').catch(explain),
                                                            })
                                                        }
                                                    >
                                                        واگذاری گروه
                                                    </Menu.Item>
                                                </>
                                            )}
                                            <Menu.Item
                                                className={cn(item, 'text-destructive')}
                                                onSelect={() =>
                                                    setAsk({
                                                        title: 'حذف عضو',
                                                        text: `«${m.name}» از گروه حذف می‌شود و دیگر پیام‌های آن را نمی‌بیند.`,
                                                        action: 'حذف از گروه',
                                                        run: () => api.removeMember(room.id, m.id).catch(explain),
                                                    })
                                                }
                                            >
                                                حذف از گروه
                                            </Menu.Item>
                                        </Menu.Content>
                                    </Menu.Portal>
                                </Menu.Root>
                            )}
                        </div>
                    ))}
                </div>

                <div className="flex gap-2">
                    <Button
                        tone="danger"
                        className="flex-1"
                        onClick={() =>
                            setAsk({
                                title: 'ترک گروه',
                                text:
                                    room.count === 1
                                        ? 'شما آخرین عضو هستید؛ گروه و پیام‌هایش پاک می‌شوند.'
                                        : mine === 2
                                          ? 'گروه به قدیمی‌ترین مدیر (یا عضو) واگذار می‌شود.'
                                          : 'دیگر پیام‌های این گروه را نمی‌بینید.',
                                action: 'ترک گروه',
                                run: () => api.removeMember(room.id, me.id).catch(explain),
                            })
                        }
                    >
                        <LogOut className="h-4 w-4" /> ترک گروه
                    </Button>
                    {mine === 2 && (
                        <Button
                            tone="danger"
                            className="flex-1"
                            onClick={() =>
                                setAsk({
                                    title: 'حذف گروه',
                                    text: 'گروه و همه پیام‌ها و فایل‌هایش برای همه پاک می‌شود و برنمی‌گردد.',
                                    action: 'حذف گروه',
                                    run: () => api.deleteRoom(room.id).catch(explain),
                                })
                            }
                        >
                            <Trash2 className="h-4 w-4" /> حذف گروه
                        </Button>
                    )}
                </div>
            </div>
            {ask && <Confirm title={ask.title} text={ask.text} action={ask.action} onYes={ask.run} onClose={() => setAsk(null)} />}
        </Dialog>
    )
}
