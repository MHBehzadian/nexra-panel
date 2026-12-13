import { useCallback, useEffect, useRef, useState } from 'react'
import {
    AlertTriangle,
    ArrowDown,
    ArrowUp,
    CheckCircle2,
    ChevronDown,
    Globe,
    Plus,
    RefreshCw,
    Save,
    Trash2,
    XCircle,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { subCustomizationAPI } from '@/lib/api'
import { getUserRole } from '@/lib/auth'
import { cn } from '@/lib/utils'
import { SubCustomizationData, SubCustomizationSettings, SubPreviewConfig } from '@/types'

type Tab = 'on_hold' | 'active' | 'ended'

const TABS: { value: Tab; label: string; soon?: boolean }[] = [
    { value: 'on_hold', label: 'قبل از شروع اشتراک' },
    { value: 'active', label: 'هنگام استفاده', soon: true },
    { value: 'ended', label: 'بعد از اتمام حجم یا زمان' },
]

const EMPTY: SubCustomizationSettings = {
    on_hold: { enabled: false, messages: [], renames: {} },
    ended: { enabled: false, messages: [] },
}

const VARIABLE_LABELS: Record<string, string> = {
    USERNAME: 'نام کاربری',
    DATA_LIMIT: 'حجم کل',
    DATA_USAGE: 'حجم مصرفی',
    DATA_LEFT: 'حجم باقی‌مانده',
    DAYS_LEFT: 'روزهای باقی‌مانده',
    EXPIRE_DATE: 'تاریخ انقضا',
    JALALI_EXPIRE_DATE: 'تاریخ انقضا (شمسی)',
}

// ------------------------------------------------------------ helpers ----

function bytesLabel(bytes: number): string {
    if (!bytes) return '0 B'
    const units = ['B', 'KB', 'MB', 'GB', 'TB']
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
    return `${parseFloat((bytes / Math.pow(1024, i)).toFixed(2))} ${units[i]}`
}

function protocolLabel(c: Pick<SubPreviewConfig, 'protocol' | 'network' | 'security'>): string {
    const names: Record<string, string> = {
        vmess: 'VMess',
        vless: 'VLESS',
        trojan: 'Trojan',
        ss: 'Shadowsocks',
        shadowsocks: 'Shadowsocks',
    }
    return [names[c.protocol] || c.protocol.toUpperCase(), (c.network || 'tcp').toUpperCase(), c.security.toUpperCase()]
        .filter(Boolean)
        .join(' | ')
}

/** The leading flag emoji of a config name, which the app turns into the row's icon. */
function leadingFlag(text: string): string | null {
    const m = text.match(/^\s*([\u{1F1E6}-\u{1F1FF}]{2})/u)
    return m ? m[1] : null
}

/** Fills {VARIABLES} the way Marzban will, from the preview user, so the
 *  preview reads like the real thing. */
function fillVariables(text: string, vars: Record<string, string>): string {
    return text.replace(/\{([A-Z_]+)\}/g, (all, name) => (name in vars ? vars[name] : all))
}

function sampleVariables(data: SubCustomizationData | null, state: Tab): Record<string, string> {
    const user = data?.preview?.sample_user
    const limit = user?.data_limit || 0
    const used = state === 'on_hold' ? 0 : state === 'ended' && limit ? limit : user?.used_traffic || 0
    const expire = user?.expire ? new Date(user.expire * 1000) : null
    const daysLeft = expire ? Math.max(0, Math.ceil((expire.getTime() - Date.now()) / 86_400_000)) : null
    return {
        USERNAME: user?.username || 'user123',
        DATA_LIMIT: limit ? bytesLabel(limit) : '∞',
        DATA_USAGE: bytesLabel(used),
        DATA_LEFT: limit ? bytesLabel(Math.max(0, limit - used)) : '∞',
        DAYS_LEFT: state === 'ended' ? '0' : daysLeft === null ? '∞' : String(daysLeft),
        EXPIRE_DATE: expire ? expire.toISOString().slice(0, 10) : '∞',
        JALALI_EXPIRE_DATE: expire
            ? expire.toLocaleDateString('fa-IR-u-nu-latn', { year: 'numeric', month: '2-digit', day: '2-digit' })
            : '∞',
    }
}

// --------------------------------------------------------- phone mock ----

interface PreviewRow {
    name: string
    subtitle: string
    message?: boolean
    renamed?: boolean
}

function PhonePreview({
    title,
    rows,
    usage,
}: {
    title: string
    rows: PreviewRow[]
    usage: { used: number; limit: number }
}): JSX.Element {
    const pct = usage.limit ? Math.min(100, (usage.used / usage.limit) * 100) : 0
    return (
        <div dir="ltr" className="mx-auto w-full max-w-[340px] rounded-[2rem] border-8 border-zinc-800 bg-zinc-100 p-3 shadow-xl dark:bg-zinc-900">
            <div className="overflow-hidden rounded-2xl bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100">
                <div className="flex items-center gap-2 px-3 pt-3 pb-1">
                    <ChevronDown className="h-4 w-4 text-zinc-400" />
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-base font-semibold">{title}</div>
                        <div className="text-[10px] text-zinc-400">Autoupdate - 12 h.</div>
                    </div>
                    <RefreshCw className="h-4 w-4 text-indigo-400" />
                </div>
                <div className="mx-3 mb-2 flex items-center gap-2 rounded-md bg-indigo-50 px-2 py-1 dark:bg-zinc-700">
                    <div className="relative h-4 flex-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-600">
                        <div className="absolute inset-y-0 left-0 bg-zinc-400/70" style={{ width: `${pct}%` }} />
                        <div className="relative text-center text-[9px] leading-4">
                            {bytesLabel(usage.used)}/{usage.limit ? bytesLabel(usage.limit) : '∞'}
                        </div>
                    </div>
                </div>
                <div className="max-h-[420px] overflow-y-auto">
                    {rows.length === 0 && (
                        <div className="px-3 py-6 text-center text-xs text-zinc-400">کانفیگی نیست</div>
                    )}
                    {rows.map((row, i) => {
                        const flag = leadingFlag(row.name)
                        const name = flag ? row.name.replace(flag, '').trim() : row.name
                        return (
                            <div
                                key={i}
                                className={cn(
                                    'flex items-center gap-3 border-t border-zinc-100 px-3 py-2 dark:border-zinc-700',
                                    row.message && 'bg-amber-50/60 dark:bg-amber-500/10'
                                )}
                            >
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-zinc-100 text-lg dark:bg-zinc-700">
                                    {flag ?? <Globe className="h-4 w-4 text-zinc-500" />}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div dir="auto" className="truncate text-sm font-semibold">
                                        {name || ' '}
                                    </div>
                                    <div className="text-[10px] text-zinc-400">{row.subtitle}</div>
                                </div>
                                {row.renamed && <span className="h-2 w-2 rounded-full bg-primary" title="تغییر نام داده شده" />}
                            </div>
                        )
                    })}
                </div>
            </div>
        </div>
    )
}

// ------------------------------------------------------ editor pieces ----

function EnabledSwitch({
    checked,
    onChange,
    label,
}: {
    checked: boolean
    onChange: (v: boolean) => void
    label: string
}): JSX.Element {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            onClick={() => onChange(!checked)}
            className="flex w-full items-center justify-between gap-4 rounded-lg border p-3 text-right"
        >
            <span className="text-sm font-medium">{label}</span>
            <span
                className={cn(
                    'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
                    checked ? 'bg-primary' : 'bg-muted'
                )}
            >
                <span
                    className={cn(
                        'inline-block h-5 w-5 rounded-full bg-white shadow transition-transform',
                        checked ? '-translate-x-5' : '-translate-x-0.5'
                    )}
                />
            </span>
        </button>
    )
}

function MessagesEditor({
    messages,
    max,
    maxText,
    placeholder,
    onChange,
    onFocusField,
}: {
    messages: string[]
    max: number
    maxText: number
    placeholder: string
    onChange: (next: string[]) => void
    onFocusField: (el: HTMLInputElement, set: (v: string) => void) => void
}): JSX.Element {
    const update = (i: number, v: string) => onChange(messages.map((m, j) => (j === i ? v : m)))
    const move = (i: number, d: number) => {
        const next = [...messages]
        const [item] = next.splice(i, 1)
        next.splice(i + d, 0, item)
        onChange(next)
    }
    return (
        <div className="space-y-2">
            {messages.map((m, i) => (
                <div key={i} className="flex items-center gap-1">
                    <Input
                        dir="auto"
                        value={m}
                        maxLength={maxText}
                        placeholder={placeholder}
                        onChange={(e) => update(i, e.target.value)}
                        onFocus={(e) => onFocusField(e.currentTarget, (v) => update(i, v))}
                    />
                    <Button type="button" variant="ghost" size="icon" disabled={i === 0} onClick={() => move(i, -1)} title="بالا">
                        <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={i === messages.length - 1}
                        onClick={() => move(i, 1)}
                        title="پایین"
                    >
                        <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onChange(messages.filter((_, j) => j !== i))}
                        title="حذف"
                    >
                        <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                </div>
            ))}
            <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={messages.length >= max}
                onClick={() => onChange([...messages, ''])}
            >
                <Plus className="ml-1 h-4 w-4" />
                افزودن خط پیام
            </Button>
        </div>
    )
}

function SyncBanner({ sync }: { sync: SubCustomizationData['sync'] }): JSX.Element | null {
    if (sync === 'synced') {
        return (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>تنظیمات روی سرور اعمال شده و با آپدیت بعدی ساب برای کاربرها نمایش داده میشه.</span>
            </div>
        )
    }
    if (sync === 'not_installed') {
        return (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                    تنظیمات ذخیره میشه، ولی هنوز روی سرور فعال نشده. به‌محض فعال شدن این قابلیت روی سرور، خودکار اعمال
                    میشه.
                </span>
            </div>
        )
    }
    if (sync === 'error') {
        return (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                <span>الان به سرور دسترسی نبود. تنظیمات ذخیره شده و دفعه‌ی بعد که این صفحه باز بشه دوباره ارسال میشه.</span>
            </div>
        )
    }
    return null
}

// --------------------------------------------------------------- page ----

export function SubCustomizationPage(): JSX.Element {
    const role = getUserRole()
    const [data, setData] = useState<SubCustomizationData | null>(null)
    const [settings, setSettings] = useState<SubCustomizationSettings>(EMPTY)
    const [saved, setSaved] = useState<string>(JSON.stringify(EMPTY))
    const [tab, setTab] = useState<Tab>('on_hold')
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    // The text field a variable chip writes into: the last one focused.
    const focused = useRef<{ el: HTMLInputElement; set: (v: string) => void } | null>(null)

    const load = useCallback(async () => {
        setLoading(true)
        setError(null)
        try {
            const d = await subCustomizationAPI.get()
            setData(d)
            setSettings(d.settings)
            setSaved(JSON.stringify(d.settings))
        } catch (e: any) {
            setError(e?.message || 'خطا در دریافت اطلاعات')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        if (role === 'admin') load()
    }, [role, load])

    const dirty = JSON.stringify(settings) !== saved

    const save = async () => {
        setSaving(true)
        setError(null)
        try {
            const result = await subCustomizationAPI.save(settings)
            setSettings(result.settings)
            setSaved(JSON.stringify(result.settings))
            setData((d) => (d ? { ...d, settings: result.settings, sync: result.sync } : d))
        } catch (e: any) {
            setError(e?.message || 'خطا در ذخیره')
        } finally {
            setSaving(false)
        }
    }

    const onFocusField = (el: HTMLInputElement, set: (v: string) => void) => {
        focused.current = { el, set }
    }

    const insertVariable = (name: string) => {
        const f = focused.current
        if (!f || !document.body.contains(f.el)) return
        const token = `{${name}}`
        const start = f.el.selectionStart ?? f.el.value.length
        const end = f.el.selectionEnd ?? start
        const next = f.el.value.slice(0, start) + token + f.el.value.slice(end)
        f.set(next)
        requestAnimationFrame(() => {
            f.el.focus()
            f.el.setSelectionRange(start + token.length, start + token.length)
        })
    }

    if (role !== 'admin') {
        return (
            <div dir="rtl" className="p-4 md:p-6">
                <p className="text-muted-foreground">این صفحه مخصوص ادمین‌هاست.</p>
            </div>
        )
    }

    const configs = data?.preview?.configs ?? []
    const sample = data?.preview?.sample_user
    const vars = sampleVariables(data, tab)
    const limits = data?.limits ?? { messages: 8, text: 120 }
    const messageSubtitle = 'VLESS | TCP'

    let rows: PreviewRow[] = []
    let usage = { used: sample?.used_traffic || 0, limit: sample?.data_limit || 0 }
    if (tab === 'on_hold') {
        usage = { used: 0, limit: sample?.data_limit || 0 }
        const s = settings.on_hold
        rows = [
            ...(s.enabled ? s.messages.filter((m) => m.trim()) : []).map((m) => ({
                name: fillVariables(m, vars),
                subtitle: messageSubtitle,
                message: true,
            })),
            ...configs.map((c) => {
                const rename = s.enabled && c.template ? s.renames[c.template] : undefined
                return {
                    name: rename ? fillVariables(rename, vars) : c.remark,
                    subtitle: protocolLabel(c),
                    renamed: Boolean(rename),
                }
            }),
        ]
    } else if (tab === 'ended') {
        usage = { used: sample?.data_limit || 0, limit: sample?.data_limit || 0 }
        const s = settings.ended
        const messages = s.messages.filter((m) => m.trim())
        rows =
            s.enabled && messages.length
                ? messages.map((m) => ({ name: fillVariables(m, vars), subtitle: messageSubtitle, message: true }))
                : configs.map((c) => ({ name: c.remark, subtitle: protocolLabel(c) }))
    } else {
        rows = configs.map((c) => ({ name: c.remark, subtitle: protocolLabel(c) }))
    }

    const variableChips = (
        <div className="space-y-1">
            <p className="text-xs text-muted-foreground">
                متغیرها (روی هر کدوم بزنید تا داخل فیلدی که انتخاب کردید اضافه بشه):
            </p>
            <div className="flex flex-wrap gap-1">
                {(data?.variables ?? Object.keys(VARIABLE_LABELS)).map((v) => (
                    <button
                        key={v}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertVariable(v)}
                        className="rounded-md border bg-muted/50 px-2 py-0.5 text-xs hover:bg-muted"
                        title={`{${v}}`}
                    >
                        {VARIABLE_LABELS[v] || v}
                    </button>
                ))}
            </div>
        </div>
    )

    return (
        <div dir="rtl" className="space-y-6 p-4 md:p-6 max-w-full overflow-x-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold">کاستومایز اشتراک‌ها</h1>
                    <p className="text-sm text-muted-foreground">
                        تعیین کنید کاربرهاتون قبل از شروع و بعد از تموم شدن اشتراک، توی اپ چی ببینن. لینک ساب هیچ تغییری
                        نمی‌کنه.
                    </p>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" onClick={load} disabled={loading}>
                        <RefreshCw className={cn('ml-1 h-4 w-4', loading && 'animate-spin')} />
                        بازخوانی
                    </Button>
                    <Button onClick={save} disabled={!dirty || saving || !data?.supported}>
                        <Save className="ml-1 h-4 w-4" />
                        {saving ? 'در حال ذخیره…' : 'ذخیره'}
                    </Button>
                </div>
            </div>

            {error && <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm">{error}</div>}
            {data && !data.supported && (
                <div className="rounded-lg border p-3 text-sm text-muted-foreground">
                    این قابلیت فقط برای پنل‌های مرزبان در دسترسه.
                </div>
            )}
            {data?.supported && <SyncBanner sync={data.sync} />}

            <div className="flex flex-wrap gap-2 border-b pb-2">
                {TABS.map((t) => (
                    <button
                        key={t.value}
                        type="button"
                        disabled={t.soon}
                        onClick={() => setTab(t.value)}
                        className={cn(
                            'rounded-md px-3 py-1.5 text-sm transition-colors',
                            tab === t.value ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
                            t.soon && 'cursor-not-allowed opacity-50 hover:bg-transparent'
                        )}
                    >
                        {t.label}
                        {t.soon && <span className="mr-1 text-[10px]">(به‌زودی)</span>}
                    </button>
                ))}
            </div>

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">
                            {tab === 'on_hold' ? 'قبل از شروع اشتراک' : 'بعد از اتمام حجم یا زمان'}
                        </CardTitle>
                        <p className="text-sm text-muted-foreground">
                            {tab === 'on_hold'
                                ? 'برای کاربرهایی که «شروع از اولین اتصال» دارن و هنوز وصل نشدن. کانفیگ‌های واقعی باید بمونن تا کاربر بتونه وصل بشه و اشتراکش شروع بشه؛ می‌تونید اسمشون رو عوض کنید و بالای لیست چند خط پیام بذارید.'
                                : 'وقتی حجم یا زمان اشتراک تموم بشه، به‌جای کانفیگ‌ها فقط این خط‌ها نمایش داده میشن. کاربر بعد از تمدید، با آپدیت ساب کانفیگ‌هاش رو دوباره می‌بینه.'}
                        </p>
                    </CardHeader>
                    <CardContent className="space-y-5">
                        {loading && !data ? (
                            <p className="text-sm text-muted-foreground">در حال بارگذاری…</p>
                        ) : tab === 'on_hold' ? (
                            <>
                                <EnabledSwitch
                                    label="فعال باشه"
                                    checked={settings.on_hold.enabled}
                                    onChange={(v) => setSettings((s) => ({ ...s, on_hold: { ...s.on_hold, enabled: v } }))}
                                />
                                <div className={cn('space-y-5', !settings.on_hold.enabled && 'pointer-events-none opacity-50')}>
                                    {variableChips}
                                    <div className="space-y-2">
                                        <h3 className="text-sm font-semibold">خط‌های پیام (بالای کانفیگ‌ها)</h3>
                                        <MessagesEditor
                                            messages={settings.on_hold.messages}
                                            max={limits.messages}
                                            maxText={limits.text}
                                            placeholder="مثلاً: 🔌 برای شروع اشتراک یک بار وصل شو"
                                            onFocusField={onFocusField}
                                            onChange={(messages) =>
                                                setSettings((s) => ({ ...s, on_hold: { ...s.on_hold, messages } }))
                                            }
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <h3 className="text-sm font-semibold">اسم کانفیگ‌ها</h3>
                                        {configs.length === 0 && (
                                            <p className="text-sm text-muted-foreground">
                                                کانفیگی پیدا نشد. برای دیدن کانفیگ‌ها حداقل یک کاربر بسازید.
                                            </p>
                                        )}
                                        {configs.map((c, i) => (
                                            <div key={i} className="grid gap-1 rounded-lg border p-2 sm:grid-cols-2 sm:items-center">
                                                <div className="min-w-0">
                                                    <div dir="auto" className="truncate text-sm font-medium">
                                                        {c.remark}
                                                    </div>
                                                    <div className="text-xs text-muted-foreground" dir="ltr">
                                                        {protocolLabel(c)}
                                                    </div>
                                                </div>
                                                {c.template ? (
                                                    <Input
                                                        dir="auto"
                                                        maxLength={limits.text}
                                                        placeholder="اسم جدید (خالی = بدون تغییر)"
                                                        value={settings.on_hold.renames[c.template] ?? ''}
                                                        onFocus={(e) => {
                                                            const template = c.template as string
                                                            onFocusField(e.currentTarget, (v) =>
                                                                setSettings((s) => ({
                                                                    ...s,
                                                                    on_hold: {
                                                                        ...s.on_hold,
                                                                        renames: { ...s.on_hold.renames, [template]: v },
                                                                    },
                                                                }))
                                                            )
                                                        }}
                                                        onChange={(e) => {
                                                            const template = c.template as string
                                                            const v = e.target.value
                                                            setSettings((s) => ({
                                                                ...s,
                                                                on_hold: {
                                                                    ...s.on_hold,
                                                                    renames: { ...s.on_hold.renames, [template]: v },
                                                                },
                                                            }))
                                                        }}
                                                    />
                                                ) : (
                                                    <p className="text-xs text-muted-foreground">
                                                        اسم این کانفیگ قابل تغییر نیست (تنظیمات سرور اخیراً عوض شده؛ بازخوانی کنید).
                                                    </p>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </>
                        ) : (
                            <>
                                <EnabledSwitch
                                    label="فعال باشه"
                                    checked={settings.ended.enabled}
                                    onChange={(v) => setSettings((s) => ({ ...s, ended: { ...s.ended, enabled: v } }))}
                                />
                                <div className={cn('space-y-5', !settings.ended.enabled && 'pointer-events-none opacity-50')}>
                                    {variableChips}
                                    <div className="space-y-2">
                                        <h3 className="text-sm font-semibold">خط‌های پیام (جای کانفیگ‌ها)</h3>
                                        <MessagesEditor
                                            messages={settings.ended.messages}
                                            max={limits.messages}
                                            maxText={limits.text}
                                            placeholder="مثلاً: ⛔ حجم اشتراکت تموم شده"
                                            onFocusField={onFocusField}
                                            onChange={(messages) =>
                                                setSettings((s) => ({ ...s, ended: { ...s.ended, messages } }))
                                            }
                                        />
                                        {settings.ended.enabled && settings.ended.messages.every((m) => !m.trim()) && (
                                            <p className="text-xs text-amber-600">
                                                تا وقتی حداقل یک خط ننویسید، کاربر همون کانفیگ‌های قبلی رو می‌بینه.
                                            </p>
                                        )}
                                    </div>
                                </div>
                            </>
                        )}
                    </CardContent>
                </Card>

                <div className="space-y-2">
                    <p className="text-center text-xs text-muted-foreground">
                        پیش‌نمایش{sample ? ` با کاربر ${sample.username}` : ''}
                    </p>
                    <PhonePreview title={vars.USERNAME} rows={rows} usage={usage} />
                </div>
            </div>
        </div>
    )
}
