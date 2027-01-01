import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, ImagePlus, ShieldCheck, Trash2, UserPlus } from 'lucide-react'
import { api, errorText, inviteUrl, type Invite, type Level, type Person } from '@/lib/api'
import { useChat } from '@/lib/store'
import { cn, copyText, dateOf, fa, levelName, logoForm } from '@/lib/utils'
import { Avatar, Button, Confirm, Dialog, ErrorLine, Field, IconButton, inputClass, LevelBadge, matches, SearchBox, Toggle } from './ui'

const levels: Level[] = ['member', 'admin', 'owner']

function LevelPick({ value, onChange, upTo }: { value: Level; onChange: (l: Level) => void; upTo: Level }) {
    const shown = levels.slice(0, levels.indexOf(upTo) + 1)
    if (shown.length < 2) return null
    return (
        <div>
            <span className="mb-1.5 block text-xs font-bold text-muted-foreground">سطح</span>
            <div className="flex gap-1 rounded-xl bg-muted p-1">
                {shown.map((l) => (
                    <button
                        key={l}
                        type="button"
                        aria-pressed={value === l}
                        onClick={() => onChange(l)}
                        className={cn('min-h-[36px] flex-1 rounded-lg text-sm font-bold', value === l ? 'bg-card text-brand shadow-sm' : 'text-muted-foreground')}
                    >
                        {levelName[l]}
                    </button>
                ))}
            </div>
        </div>
    )
}

/** Users, invite links and the chat's own settings, for its managers. */
export function Admin({ onClose }: { onClose: () => void }) {
    const owner = useChat((s) => s.me.level === 'owner')
    const [tab, setTab] = useState<'users' | 'invites' | 'options'>('users')
    const tabs = { users: 'کاربران', invites: 'دعوت', ...(owner && { options: 'تنظیمات' }) }
    return (
        <Dialog
            wide
            onClose={onClose}
            title={
                <>
                    <ShieldCheck className="h-5 w-5 text-brand" /> مدیریت
                </>
            }
        >
            <div className="mb-4 flex gap-1 rounded-xl bg-muted p-1" role="tablist">
                {Object.entries(tabs).map(([k, label]) => (
                    <button
                        key={k}
                        role="tab"
                        aria-selected={tab === k}
                        onClick={() => setTab(k as typeof tab)}
                        className={cn('min-h-[40px] flex-1 rounded-lg text-sm font-bold', tab === k ? 'bg-card shadow-sm' : 'text-muted-foreground')}
                    >
                        {label}
                    </button>
                ))}
            </div>
            {tab === 'users' && <UsersTab />}
            {tab === 'invites' && <InviteForm list />}
            {tab === 'options' && <OptionsTab />}
        </Dialog>
    )
}

/* ------------------------------------------------------------------ users */

function UsersTab() {
    const me = useChat((s) => s.me)
    const [users, setUsers] = useState<Person[]>([])
    const [q, setQ] = useState('')
    const [open, setOpen] = useState<Person | 'new' | null>(null)
    const [error, setError] = useState('')

    const load = useCallback(() => {
        api.users()
            .then(setUsers)
            .catch((e) => setError(errorText(e)))
    }, [])
    useEffect(load, [load])
    const close = () => {
        setOpen(null)
        load()
    }

    return (
        <div className="space-y-3">
            <div className="flex gap-2">
                <div className="flex-1">
                    <SearchBox value={q} onChange={setQ} placeholder="جستجوی کاربر" />
                </div>
                <Button className="min-h-0 px-4" onClick={() => setOpen('new')}>
                    <UserPlus className="h-4 w-4" /> جدید
                </Button>
            </div>
            <ErrorLine>{error}</ErrorLine>
            <div className="-mx-2">
                {users
                    .filter((u) => matches(u, q))
                    .map((u) => {
                        const fixed = u.id === me.id || (me.level !== 'owner' && u.level !== 'member')
                        return (
                            <button
                                key={u.id}
                                disabled={fixed}
                                onClick={() => setOpen(u)}
                                className={cn('flex w-full items-center gap-3 rounded-xl px-2 py-2 text-right', !fixed && 'hover:bg-muted', u.blocked && 'opacity-60')}
                            >
                                <Avatar name={u.name} online={u.online} />
                                <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-2">
                                        <bdi className="truncate font-bold">{u.name}</bdi>
                                        {u.id === me.id && <span className="text-xs text-muted-foreground">(شما)</span>}
                                        <LevelBadge level={u.level} />
                                        {u.blocked && <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-bold text-destructive">مسدود</span>}
                                    </span>
                                    <span className="block text-xs text-muted-foreground">
                                        <bdi>{u.username}</bdi>
                                    </span>
                                </span>
                            </button>
                        )
                    })}
            </div>
            {open && <UserDialog user={open === 'new' ? null : open} onClose={close} />}
        </div>
    )
}

function UserDialog({ user, onClose }: { user: Person | null; onClose: () => void }) {
    const me = useChat((s) => s.me)
    const [form, setForm] = useState({ username: '', name: user?.name ?? '', password: '', level: user?.level ?? ('member' as Level) })
    const [blocking, setBlocking] = useState(false)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    const run = async (f: () => Promise<unknown>) => {
        setBusy(true)
        setError('')
        try {
            await f()
            onClose()
        } catch (e) {
            setError(errorText(e))
            setBusy(false)
        }
    }

    return (
        <Dialog title={user ? user.name : 'کاربر جدید'} onClose={onClose}>
            <form
                className="space-y-4"
                onSubmit={(e) => {
                    e.preventDefault()
                    void run(() =>
                        user
                            ? api.updateUser(user.id, {
                                  name: form.name,
                                  ...(form.level !== user.level && { level: form.level }),
                                  ...(form.password && { password: form.password }),
                              })
                            : api.createUser(form)
                    )
                }}
            >
                <ErrorLine>{error}</ErrorLine>
                <Field label="نام" required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                {!user && (
                    <Field label="نام کاربری" ltr required autoCapitalize="off" autoComplete="off" spellCheck={false} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
                )}
                <Field
                    label={user ? 'رمز جدید (خالی = بدون تغییر)' : 'رمز عبور (دست‌کم ۸ حرف)'}
                    ltr
                    required={!user}
                    minLength={8}
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
                <LevelPick value={form.level} upTo={me.level === 'owner' ? 'owner' : 'member'} onChange={(level) => setForm({ ...form, level })} />
                <div className="flex gap-2">
                    <Button type="submit" busy={busy} className="flex-1">
                        {user ? 'ذخیره' : 'ساخت کاربر'}
                    </Button>
                    {user &&
                        (user.blocked ? (
                            <Button tone="plain" onClick={() => void run(() => api.updateUser(user.id, { blocked: false }))}>
                                رفع مسدودی
                            </Button>
                        ) : (
                            <Button tone="danger" onClick={() => setBlocking(true)}>
                                مسدود کردن
                            </Button>
                        ))}
                </div>
            </form>
            {blocking && user && (
                <Confirm
                    title="مسدود کردن"
                    text={`«${user.name}» همین حالا بیرون می‌رود و دیگر نمی‌تواند وارد شود. پیام‌هایش می‌ماند.`}
                    action="مسدود کن"
                    onClose={() => setBlocking(false)}
                    onYes={() =>
                        api.updateUser(user.id, { blocked: true }).then(onClose, (e) => {
                            throw new Error(errorText(e))
                        })
                    }
                />
            )}
        </Dialog>
    )
}

/* ---------------------------------------------------------------- invites */

/** Makes invite links; for one group when it is given. */
export function InviteForm({ room, list }: { room?: string; list?: boolean }) {
    const me = useChat((s) => s.me)
    const allRooms = useChat((s) => s.rooms)
    const groups = allRooms.filter((r) => r.type === 'group' && r.level !== 'member')
    const [form, setForm] = useState({ level: 'member' as Level, room: room ?? '', uses: '10', days: '7' })
    const [invites, setInvites] = useState<Invite[]>([])
    const [made, setMade] = useState<Invite | null>(null)
    const [copied, setCopied] = useState('')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    const load = useCallback(() => {
        if (list) api.invites().then(setInvites).catch((e) => setError(errorText(e)))
    }, [list])
    useEffect(load, [load])

    const copy = (i: Invite) => {
        void copyText(inviteUrl(i.code))
        setCopied(i.id)
        setTimeout(() => setCopied(''), 2000)
    }
    const row = (i: Invite) => (
        <div key={i.id} className="flex items-center gap-2 rounded-xl border bg-card p-3">
            <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold" dir="ltr">
                    {inviteUrl(i.code)}
                </div>
                <div className="mt-0.5 text-xs leading-5 text-muted-foreground">
                    {levelName[i.level]}
                    {i.room && ` · گروه «${i.room}»`} · {fa(i.uses_left)} بار دیگر · تا {dateOf(i.expires)}
                </div>
            </div>
            <Button tone="plain" className="min-h-0 px-3 py-2 text-xs" onClick={() => copy(i)}>
                <Copy className="h-3.5 w-3.5" /> {copied === i.id ? 'کپی شد' : 'کپی'}
            </Button>
            {list && (
                <IconButton
                    label="باطل کردن لینک"
                    className="text-destructive"
                    onClick={() =>
                        void api
                            .deleteInvite(i.id)
                            .then(load)
                            .catch((e) => setError(errorText(e)))
                    }
                >
                    <Trash2 className="h-4 w-4" />
                </IconButton>
            )}
        </div>
    )

    return (
        <div className="space-y-4">
            <p className="text-sm leading-7 text-muted-foreground">
                {room
                    ? 'هر کس این لینک را باز کند عضو گروه می‌شود؛ اگر حساب نداشته باشد همان‌جا می‌سازد.'
                    : 'هر کس این لینک را باز کند می‌تواند برای خودش حساب بسازد.'}
            </p>
            <ErrorLine>{error}</ErrorLine>
            <form
                className="space-y-3"
                onSubmit={async (e) => {
                    e.preventDefault()
                    setBusy(true)
                    setError('')
                    try {
                        setMade(await api.createInvite({ level: form.level, room: form.room, uses: Number(form.uses), days: Number(form.days) }))
                        load()
                    } catch (x) {
                        setError(errorText(x))
                    } finally {
                        setBusy(false)
                    }
                }}
            >
                {!room && groups.length > 0 && (
                    <label className="block">
                        <span className="mb-1.5 block text-xs font-bold text-muted-foreground">ورود به گروه</span>
                        <select value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} className={inputClass}>
                            <option value="">هیچ‌کدام</option>
                            {groups.map((g) => (
                                <option key={g.id} value={g.id}>
                                    {g.name}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                {!room && <LevelPick value={form.level} upTo={me.level === 'owner' ? 'admin' : 'member'} onChange={(level) => setForm({ ...form, level })} />}
                <div className="flex gap-2">
                    <Field label="تعداد استفاده" ltr type="number" min={1} max={1000} required value={form.uses} onChange={(e) => setForm({ ...form, uses: e.target.value })} />
                    <Field label="مهلت (روز)" ltr type="number" min={1} max={365} required value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} />
                </div>
                <Button type="submit" busy={busy} className="w-full">
                    ساخت لینک
                </Button>
            </form>
            {list ? invites.map(row) : made && row(made)}
        </div>
    )
}

/* ---------------------------------------------------------------- options */

function OptionsTab() {
    const options = useChat((s) => s.options)
    const [title, setTitle] = useState(options.title)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const input = useRef<HTMLInputElement>(null)
    const apply = (change: Promise<typeof options>) => {
        setError('')
        setBusy(true)
        change
            .then((o) => useChat.setState({ options: o }))
            .catch((e) => setError(errorText(e)))
            .finally(() => setBusy(false))
    }
    const save = (body: Partial<typeof options>) => apply(api.setOptions(body))
    const upload = async (file: File) => {
        try {
            apply(api.setLogo(await logoForm(file)))
        } catch {
            setError('این فایل عکس نیست.')
        }
    }
    return (
        <div className="space-y-4">
            <ErrorLine>{error}</ErrorLine>
            <div className="flex items-center gap-4">
                <button
                    type="button"
                    onClick={() => input.current?.click()}
                    aria-label="انتخاب لوگو"
                    className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-2 border-dashed bg-card p-2 text-muted-foreground hover:border-brand hover:text-brand"
                >
                    {options.logo ? <img src={options.logo} alt="لوگو" className="max-h-full max-w-full object-contain" /> : <ImagePlus className="h-6 w-6" />}
                </button>
                <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold">لوگو</div>
                    <p className="mb-2 mt-0.5 text-xs leading-5 text-muted-foreground">در صفحه ورود و آیکون برنامه دیده می‌شود. PNG بدون پس‌زمینه بهتر است.</p>
                    <div className="flex gap-2">
                        <Button tone="plain" busy={busy} className="min-h-0 px-3 py-2 text-xs" onClick={() => input.current?.click()}>
                            {options.logo ? 'عوض کردن' : 'انتخاب لوگو'}
                        </Button>
                        {options.logo && (
                            <Button tone="danger" disabled={busy} className="min-h-0 px-3 py-2 text-xs" onClick={() => apply(api.removeLogo())}>
                                حذف
                            </Button>
                        )}
                    </div>
                </div>
                <input
                    ref={input}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                        const f = e.target.files?.[0]
                        e.target.value = ''
                        if (f) void upload(f)
                    }}
                />
            </div>
            <div className="flex items-end gap-2">
                <div className="flex-1">
                    <Field label="عنوان چت" value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <Button disabled={!title.trim() || title.trim() === options.title} onClick={() => save({ title })}>
                    ذخیره
                </Button>
            </div>
            <div className="divide-y border-y">
                <Toggle
                    label="پیام خصوصی بین اعضا"
                    hint="خاموش باشد، اعضا فقط مدیران را در فهرست می‌بینند و فقط به آن‌ها پیام خصوصی می‌دهند."
                    value={options.members_can_dm}
                    onChange={(v) => save({ members_can_dm: v })}
                />
                <label className="flex items-center gap-3 py-2.5">
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm font-bold">چه کسی گروه بسازد</span>
                        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">فقط مالک این را عوض می‌کند. گروه‌های فعلی می‌مانند.</span>
                    </span>
                    <select
                        value={options.group_creators}
                        disabled={busy}
                        onChange={(e) => save({ group_creators: e.target.value as Level })}
                        className={cn(inputClass, 'w-40 shrink-0')}
                    >
                        <option value="owner">فقط مالک</option>
                        <option value="admin">مالک و مدیران</option>
                        <option value="member">همه</option>
                    </select>
                </label>
            </div>
        </div>
    )
}
