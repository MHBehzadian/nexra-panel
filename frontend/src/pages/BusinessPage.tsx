import { useCallback, useEffect, useState } from 'react'
import {
    AlertTriangle,
    Clock,
    Coins,
    Loader2,
    Package,
    RefreshCw,
    Save,
    Sparkles,
    TrendingDown,
    TrendingUp,
    UserX,
    Users,
    Wallet,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LineChart } from '@/components/charts/LineChart'
import { ShareBar } from '@/components/charts/ShareBar'
import { Heatmap } from '@/components/charts/Heatmap'
import { businessAPI } from '@/lib/api'
import { formatTraffic } from '@/lib/traffic-converter'
import { cn } from '@/lib/utils'
import {
    BusinessDependency,
    BusinessMoney,
    BusinessPeaks,
    BusinessPrepaid,
    BusinessReport,
    BusinessTrendRow,
    BusinessTrends,
} from '@/types'

// Latin units and signs inside Persian text: isolated, so "39.07 TB" and
// "+27.1%" never come out reversed.
const Ltr = ({ children }: { children: React.ReactNode }) => <bdi dir="ltr">{children}</bdi>
const traffic = (bytes: number) => <Ltr>{formatTraffic(bytes)}</Ltr>

const toman = (v: number) => `${Math.round(v).toLocaleString('fa-IR')} تومان`
const percent = (v: number | null, digits = 1) =>
    v === null ? '—' : `${v > 0 ? '+' : ''}${v.toLocaleString('fa-IR', { maximumFractionDigits: digits })}٪`
const shortDate = (iso: string) =>
    new Date(iso + 'T12:00:00').toLocaleDateString('fa-IR', { day: 'numeric', month: 'short' })
const longDate = (iso: string) =>
    new Date(iso + 'T12:00:00').toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' })

function Tile({
    title,
    value,
    sub,
    icon: Icon,
    tone,
}: {
    title: string
    value: React.ReactNode
    sub?: React.ReactNode
    icon: typeof Wallet
    tone?: 'good' | 'bad'
}) {
    return (
        <Card>
            <CardContent className="p-5">
                <div className="flex items-start justify-between gap-2">
                    <p className="text-sm text-muted-foreground">{title}</p>
                    <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                </div>
                <p
                    className={cn(
                        'mt-2 text-2xl font-black tabular',
                        tone === 'good' && 'text-emerald-600 dark:text-emerald-400',
                        tone === 'bad' && 'text-destructive'
                    )}
                >
                    {value}
                </p>
                {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
            </CardContent>
        </Card>
    )
}

const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)']
const OTHERS = 'var(--series-other)'
const share = (v: number) => `${v.toLocaleString('fa-IR', { maximumFractionDigits: 1 })}٪`

/** Who the month's sales came from: the top resellers, then everyone else. */
function Dependency({ d, pricesSet, generatedAt }: { d: BusinessDependency; pricesSet: boolean; generatedAt: string }) {
    if (!d.total_sold) {
        return <p className="text-sm text-muted-foreground">در ۳۰ روز گذشته فروشی ثبت نشده است.</p>
    }
    const parts = [
        ...d.top.map((r, i) => ({ ...r, key: r.name + i, color: SERIES[i], label: r.name })),
        ...(d.others_count
            ? [{ ...d.others, key: 'others', color: OTHERS, label: `سایر نماینده‌ها (${d.others_count.toLocaleString('fa-IR')} نفر)` }]
            : []),
    ]
    const leader = d.top[0]
    const topShare = d.top.reduce((sum, r) => sum + r.share, 0)
    // Rough reading of concentration, so the bar comes with a verdict.
    const level =
        leader.share >= 40 ? 'زیاد' : leader.share >= 25 || topShare >= 85 ? 'متوسط' : 'کم'
    const since = d.log_since ? new Date(d.log_since) : null
    // Measured from when the report was made, not the moment of drawing.
    const shortLog = since && new Date(generatedAt).getTime() - since.getTime() < 29 * 86_400_000

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-start gap-x-6 gap-y-2 text-sm leading-7">
                <p>
                    بیشترین وابستگی به <b>{leader.name}</b> است: <b className="tabular">{share(leader.share)}</b> از فروش ماه.
                    {d.top.length > 1 && (
                        <>
                            {' '}
                            {d.top.length.toLocaleString('fa-IR')} نماینده‌ی اول روی هم <b className="tabular">{share(topShare)}</b> فروش را
                            دارند.
                        </>
                    )}
                </p>
                <span
                    className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold',
                        level === 'زیاد' && 'border-destructive/40 text-destructive',
                        level === 'متوسط' && 'border-amber-500/40 text-amber-600 dark:text-amber-400',
                        level === 'کم' && 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                    )}
                >
                    {level !== 'کم' && <AlertTriangle className="h-3.5 w-3.5" />}
                    وابستگی {level}
                </span>
            </div>

            <ShareBar
                parts={parts.map((p) => ({
                    key: p.key,
                    label: p.label,
                    share: p.share,
                    color: p.color,
                    detail: formatTraffic(p.sold),
                }))}
            />

            <ul className="divide-y text-sm">
                {parts.map((p) => (
                    <li key={p.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                        <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: p.color }} />
                        <span className="min-w-0 flex-1">
                            <span className="font-semibold">{p.label}</span>
                            {p.key !== 'others' && p.panels.length > 1 && (
                                <span className="block text-xs text-muted-foreground">
                                    {p.panels.length.toLocaleString('fa-IR')} پنل: {p.panels.join('، ')}
                                </span>
                            )}
                        </span>
                        <span className="w-14 text-left font-black tabular">{share(p.share)}</span>
                        <span className="w-24 text-left text-muted-foreground tabular">{traffic(p.sold)}</span>
                        {pricesSet && <span className="w-36 text-left text-muted-foreground tabular">{toman(p.revenue)}</span>}
                    </li>
                ))}
            </ul>

            <p className="text-xs leading-6 text-muted-foreground">
                بر اساس حجمی که هر نماینده در ۳۰ روز گذشته فروخته است: حجمی که برای ساخت یا تمدید یوزرها از موجودی پنلش کم شده، منهای حجم برگشتی یوزرهای
                حذف‌شده. پنل‌هایی که روی یک آیدی تلگرام هستند (پنل‌های خود نماینده و پنل‌هایی که برای همکارش ساخته) یک نماینده حساب می‌شوند.
                {shortLog &&
                    ` ثبت فروش‌ها از ${since!.toLocaleDateString('fa-IR', { day: 'numeric', month: 'long' })} شروع شده، پس این درصدها از کمتر از ۳۰ روز آمده‌اند.`}
            </p>
        </div>
    )
}

const faNum = (v: number, digits = 0) => v.toLocaleString('fa-IR', { maximumFractionDigits: digits })
const dayName = (iso: string) => new Date(iso).toLocaleDateString('fa-IR', { day: 'numeric', month: 'long' })

function TrendList({
    title,
    icon: Icon,
    count,
    empty,
    rows,
    render,
    tone,
}: {
    title: string
    icon: typeof Users
    count: number
    empty: string
    rows: BusinessTrendRow[]
    render: (r: BusinessTrendRow) => React.ReactNode
    tone: 'bad' | 'warn' | 'good'
}) {
    return (
        <div className="min-w-0 rounded-xl border p-4">
            <div className="mb-3 flex items-center gap-2">
                <Icon
                    className={cn(
                        'h-4 w-4',
                        tone === 'bad' && 'text-destructive',
                        tone === 'warn' && 'text-amber-600 dark:text-amber-400',
                        tone === 'good' && 'text-emerald-600 dark:text-emerald-400'
                    )}
                />
                <span className="font-bold">{title}</span>
                <span className="mr-auto rounded-full bg-muted px-2 py-0.5 text-xs tabular">{faNum(count)}</span>
            </div>
            {rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">{empty}</p>
            ) : (
                <ul className="space-y-2.5 text-sm">
                    {rows.map((r) => (
                        <li key={r.name} className="flex items-start justify-between gap-3">
                            <span className="min-w-0">
                                <span className="font-semibold">{r.name}</span>
                                {r.panels.length > 1 && (
                                    <span className="block truncate text-xs text-muted-foreground">{r.panels.join('، ')}</span>
                                )}
                            </span>
                            <span className="shrink-0 text-left text-xs leading-5">{render(r)}</span>
                        </li>
                    ))}
                </ul>
            )}
            {count > rows.length && (
                <p className="mt-2 text-xs text-muted-foreground">و {faNum(count - rows.length)} نفر دیگر</p>
            )}
        </div>
    )
}

/** Who sells less than last month, who stopped, who is new. */
function Trends({ t }: { t: BusinessTrends }) {
    return (
        <div className="grid gap-4 lg:grid-cols-3">
            <TrendList
                title="افت فروش"
                icon={TrendingDown}
                tone="bad"
                count={t.declining_count}
                rows={t.declining}
                empty={`کسی بیش از ${faNum(t.drop_percent)}٪ افت نداشته است.`}
                render={(r) => (
                    <>
                        <b className="text-destructive tabular">
                            <Ltr>{faNum(r.change ?? 0)}٪</Ltr>
                        </b>
                        <span className="block text-muted-foreground">
                            این ماه {traffic(r.cur)} · ماه قبل {traffic(r.prev)}
                        </span>
                    </>
                )}
            />
            <TrendList
                title="بی‌فعالیت"
                icon={UserX}
                tone="warn"
                count={t.inactive_count}
                rows={t.inactive}
                empty={`همه در ${faNum(t.inactive_days)} روز گذشته فروش داشته‌اند.`}
                render={(r) => (
                    <>
                        <b className="tabular">{faNum(r.days ?? 0)} روز</b> بدون فروش
                        {r.last_sale && <span className="block text-muted-foreground">آخرین فروش {dayName(r.last_sale)}</span>}
                    </>
                )}
            />
            <TrendList
                title="نماینده‌های جدید"
                icon={Sparkles}
                tone="good"
                count={t.new_count}
                rows={t.new}
                empty="این ماه نماینده‌ی جدیدی فروش نداشته است."
                render={(r) => (
                    <>
                        فروش {traffic(r.cur)}
                        {r.last_sale && <span className="block text-muted-foreground">آخرین فروش {dayName(r.last_sale)}</span>}
                    </>
                )}
            />
        </div>
    )
}

/** Traffic paid for but not yet made into users. */
function Prepaid({ p, pricesSet }: { p: BusinessPrepaid; pricesSet: boolean }) {
    if (!p.total) return <p className="text-sm text-muted-foreground">در پنل‌ها حجم استفاده‌نشده‌ای نیست.</p>
    return (
        <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
                <div>
                    <p className="text-xs text-muted-foreground">حجم در پنل‌ها</p>
                    <p className="text-2xl font-black tabular">{traffic(p.total)}</p>
                    <p className="text-xs text-muted-foreground">در پنل {faNum(p.holders)} نماینده</p>
                </div>
                <div>
                    <p className="text-xs text-muted-foreground">کافی برای</p>
                    <p className="text-2xl font-black tabular">{p.days_of_cover === null ? '—' : `${faNum(p.days_of_cover)} روز`}</p>
                    <p className="text-xs text-muted-foreground">با سرعت فروش ۳۰ روز گذشته</p>
                </div>
                {pricesSet && (
                    <div>
                        <p className="text-xs text-muted-foreground">ارزش با قیمت فروش</p>
                        <p className="text-2xl font-black tabular">{toman(p.value_at_sell)}</p>
                        <p className="text-xs text-muted-foreground">هزینه‌ی سرورش در آینده: {toman(p.cost_to_serve)}</p>
                    </div>
                )}
            </div>
            <ul className="divide-y text-sm">
                {p.top.map((h, i) => (
                    <li key={h.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                        <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: SERIES[i] }} />
                        <span className="min-w-0 flex-1">
                            <span className="font-semibold">{h.name}</span>
                            {h.panels.length > 1 && <span className="block text-xs text-muted-foreground">{h.panels.join('، ')}</span>}
                        </span>
                        <span className="w-24 text-left tabular">{traffic(h.balance)}</span>
                        <span className="w-12 text-left text-muted-foreground tabular">{faNum(h.share)}٪</span>
                        <span className="w-40 text-left text-xs text-muted-foreground">
                            {h.days_left === null ? 'این ماه فروشی نداشته' : `حدود ${faNum(h.days_left)} روز دیگر تمام می‌شود`}
                        </span>
                    </li>
                ))}
            </ul>
            <p className="text-xs leading-6 text-muted-foreground">
                حجمی که نماینده‌ها خریده‌اند ولی هنوز برای یوزر مصرف نکرده‌اند. وقتی تمام شود، دوباره شارژ می‌کنند؛ «روزهای باقی‌مانده» با سرعت فروش ۳۰ روز گذشته‌ی هر نماینده
                حساب شده.
                {p.overdrawn > 0 && <> همچنین {traffic(p.overdrawn)} بیش از موجودی پنل‌ها مصرف شده (پنل‌های منفی).</>}
            </p>
        </div>
    )
}

const WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه']
const hourRange = (h: number) => `ساعت ${faNum(h)} تا ${faNum((h + 1) % 24)}`

/** When usage peaks: weekday x hour, the average day of each weekday, busiest dates. */
function Peaks({ k, generatedAt }: { k: BusinessPeaks; generatedAt: string }) {
    const flat = k.grid.flatMap((row, r) => row.map((v, h) => ({ r, h, v })))
    if (!flat.some((c) => c.v > 0)) return <p className="text-sm text-muted-foreground">هنوز مصرف ساعتی ثبت نشده است.</p>
    const peak = flat.reduce((a, b) => (b.v > a.v ? b : a))
    // Quietest hour of the week on average across days: when to do maintenance.
    const byHour = Array.from({ length: 24 }, (_, h) => k.grid.reduce((s, row) => s + row[h], 0))
    const quiet = byHour.indexOf(Math.min(...byHour))
    const busyHour = byHour.indexOf(Math.max(...byHour))
    const maxDay = Math.max(...k.weekdays.map((w) => w.avg_day))
    const topWeekday = k.weekdays.findIndex((w) => w.avg_day === maxDay)
    const since = k.since ? new Date(k.since) : null
    const short = since && new Date(generatedAt).getTime() - since.getTime() < (k.weeks * 7 - 1) * 86_400_000

    return (
        <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3 text-sm">
                <div className="rounded-xl border p-3">
                    <p className="text-xs text-muted-foreground">شلوغ‌ترین زمان</p>
                    <p className="font-bold">
                        {WEEKDAYS[peak.r]}، {hourRange(peak.h)}
                    </p>
                </div>
                <div className="rounded-xl border p-3">
                    <p className="text-xs text-muted-foreground">پرمصرف‌ترین روز هفته / ساعت</p>
                    <p className="font-bold">
                        {WEEKDAYS[topWeekday]}‌ها · {hourRange(busyHour)}
                    </p>
                </div>
                <div className="rounded-xl border p-3">
                    <p className="text-xs text-muted-foreground">کم‌مصرف‌ترین ساعت (برای تعمیرات)</p>
                    <p className="font-bold">{hourRange(quiet)}</p>
                </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
                <div>
                    <p className="mb-2 text-xs text-muted-foreground">میانگین مصرف هر ساعت، به تفکیک روز هفته ({faNum(k.weeks)} هفته‌ی گذشته)</p>
                    <Heatmap
                        grid={k.grid}
                        rowLabels={WEEKDAYS}
                        format={(v) => formatTraffic(v)}
                        cellTitle={(r, h) => `${WEEKDAYS[r]}، ${hourRange(h)}`}
                    />
                </div>
                <div className="space-y-5">
                    <div>
                        <p className="mb-2 text-xs text-muted-foreground">میانگین مصرف هر روز هفته</p>
                        <ul className="space-y-1.5 text-xs">
                            {k.weekdays.map((w, i) => (
                                <li key={w.weekday} className="flex items-center gap-2">
                                    <span className="w-16 shrink-0">{WEEKDAYS[i]}</span>
                                    <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted">
                                        <span
                                            className="block h-full rounded-full"
                                            style={{
                                                width: `${maxDay ? (w.avg_day / maxDay) * 100 : 0}%`,
                                                background: i === topWeekday ? 'hsl(var(--brand-blue))' : 'hsl(var(--brand-blue) / 0.45)',
                                            }}
                                        />
                                    </span>
                                    <span className="w-16 shrink-0 text-left tabular">{traffic(w.avg_day)}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div>
                        <p className="mb-2 text-xs text-muted-foreground">پرمصرف‌ترین روزهای ۳۰ روز گذشته</p>
                        <ol className="space-y-1 text-xs">
                            {k.busiest_dates.map((d, i) => (
                                <li key={d.date} className="flex justify-between gap-2">
                                    <span>
                                        {faNum(i + 1)}. {longDate(d.date)}
                                    </span>
                                    <span className="tabular">{traffic(d.used)}</span>
                                </li>
                            ))}
                        </ol>
                    </div>
                </div>
            </div>
            <p className="text-xs leading-6 text-muted-foreground">
                نقشه و روزهای هفته از مصرف یوزرهای نماینده‌های نکسرا ساعت‌به‌ساعت (به وقت تهران) و «پرمصرف‌ترین روزها» از ترافیک کل سرورها.
                {short && since && ` ثبت مصرف ساعتی از ${since.toLocaleDateString('fa-IR', { day: 'numeric', month: 'long' })} شروع شده، پس هنوز ${faNum(k.weeks)} هفته کامل نیست.`}
            </p>
        </div>
    )
}

function PeriodRow({ label, m, showBilled }: { label: string; m: BusinessMoney; showBilled: boolean }) {
    return (
        <tr className="border-t">
            <td className="py-2.5 pl-3 font-semibold whitespace-nowrap">{label}</td>
            <td className="py-2.5 px-3 tabular">{traffic(m.used)}</td>
            {showBilled && <td className="py-2.5 px-3 tabular">{traffic(m.billed)}</td>}
            <td className="py-2.5 px-3 tabular">{traffic(m.avg_per_day)}</td>
            <td className="py-2.5 px-3 tabular">{toman(m.revenue)}</td>
            <td className="py-2.5 px-3 tabular">{toman(m.cost)}</td>
            <td className={cn('py-2.5 pr-3 tabular font-bold', m.profit < 0 && 'text-destructive')}>{toman(m.profit)}</td>
        </tr>
    )
}

export function BusinessPage() {
    const [report, setReport] = useState<BusinessReport | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)
    const [cost, setCost] = useState('')
    const [sell, setSell] = useState('')
    const [saving, setSaving] = useState(false)
    const [saved, setSaved] = useState(false)

    const load = useCallback(async () => {
        setLoading(true)
        setError(null)
        try {
            const data = await businessAPI.get()
            setReport(data)
            setCost(data.prices.cost_per_gb ? String(data.prices.cost_per_gb) : '')
            setSell(data.prices.sell_per_gb ? String(data.prices.sell_per_gb) : '')
        } catch (err: any) {
            setError(err?.message || 'گزارش ساخته نشد')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        load()
    }, [load])

    const savePrices = async () => {
        const c = Number(cost.replace(/[,٬]/g, '') || 0)
        const s = Number(sell.replace(/[,٬]/g, '') || 0)
        if (!Number.isFinite(c) || !Number.isFinite(s) || c < 0 || s < 0) {
            setError('قیمت‌ها باید عدد مثبت باشند')
            return
        }
        setSaving(true)
        setError(null)
        try {
            await businessAPI.setPrices(c, s)
            setSaved(true)
            setTimeout(() => setSaved(false), 1500)
            await load()
        } catch (err: any) {
            setError(err?.message || 'ذخیره نشد')
        } finally {
            setSaving(false)
        }
    }

    const pricesSet = !!report && (report.prices.sell_per_gb > 0 || report.prices.cost_per_gb > 0)
    // A coefficient now, or on any of the days shown (one since set back to 1).
    const withCoefficients =
        !!report && ((report.coefficients?.length ?? 0) > 0 || report.daily.some((d) => d.billed !== d.used))
    const hasUsage = !!report && report.last30.used > 0

    return (
        <div dir="rtl" className="space-y-6 p-4 md:p-6 max-w-6xl">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold tracking-tight">گزارش درآمد</h1>
                    <p className="text-muted-foreground">
                        مصرف ۳۰ روز گذشته‌ی سرورها، سرعت رشد آن، پیش‌بینی ۳۰ روز آینده و درآمد ماهانه
                    </p>
                </div>
                <Button variant="outline" onClick={load} disabled={loading}>
                    <RefreshCw className={cn('h-4 w-4 ml-2', loading && 'animate-spin')} />
                    به‌روزرسانی
                </Button>
            </div>

            {error && (
                <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    {error}
                </div>
            )}

            {/* Prices first: every money figure below depends on them. */}
            <Card>
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">قیمت هر گیگابایت</CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                        <div className="space-y-2">
                            <Label htmlFor="cost">قیمت تمام‌شده (تومان)</Label>
                            <Input id="cost" inputMode="decimal" dir="ltr" placeholder="مثلاً 300" value={cost} onChange={(e) => setCost(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="sell">قیمت فروش (تومان)</Label>
                            <Input id="sell" inputMode="decimal" dir="ltr" placeholder="مثلاً 1100" value={sell} onChange={(e) => setSell(e.target.value)} />
                        </div>
                        <Button onClick={savePrices} disabled={saving}>
                            {saving ? <Loader2 className="h-4 w-4 ml-2 animate-spin" /> : <Save className="h-4 w-4 ml-2" />}
                            {saved ? 'ذخیره شد' : 'ذخیره'}
                        </Button>
                    </div>
                    {report && report.prices.sell_per_gb > 0 && (
                        <p className="mt-3 text-xs text-muted-foreground">
                            سود هر گیگابایت: {toman(report.prices.sell_per_gb - report.prices.cost_per_gb)}
                        </p>
                    )}
                </CardContent>
            </Card>

            {loading && !report && (
                <div className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    در حال خواندن مصرف روزانه از مرزبان…
                </div>
            )}

            {report && (
                <>
                    {report.days_unread > 0 && (
                        <div className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                            مصرف {report.days_unread.toLocaleString('fa-IR')} روز از مرزبان خوانده نشد و صفر حساب شده؛ «به‌روزرسانی» را دوباره بزنید.
                        </div>
                    )}

                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <Tile
                            title="درآمد خالص ماهانه (میانگین)"
                            value={pricesSet ? toman(report.monthly_average.profit) : '—'}
                            sub={pricesSet ? `فروش ${toman(report.monthly_average.revenue)} · هزینه ${toman(report.monthly_average.cost)}` : 'قیمت‌ها را وارد کنید'}
                            icon={Wallet}
                            tone={pricesSet ? (report.monthly_average.profit >= 0 ? 'good' : 'bad') : undefined}
                        />
                        <Tile
                            title="سود ۳۰ روز گذشته"
                            value={pricesSet ? toman(report.last30.profit) : '—'}
                            sub={
                                withCoefficients ? (
                                    <>حجم فروش {traffic(report.last30.billed)} · ترافیک سرورها {traffic(report.last30.used)}</>
                                ) : (
                                    <>مصرف {traffic(report.last30.used)}</>
                                )
                            }
                            icon={Coins}
                        />
                        <Tile
                            title="سود پیش‌بینی ۳۰ روز آینده"
                            value={pricesSet ? toman(report.next30.profit) : '—'}
                            sub={
                                withCoefficients ? (
                                    <>حجم فروش {traffic(report.next30.billed)} · ترافیک سرورها {traffic(report.next30.used)}</>
                                ) : (
                                    <>مصرف پیش‌بینی {traffic(report.next30.used)}</>
                                )
                            }
                            icon={Coins}
                        />
                        <Tile
                            title="رشد مصرف"
                            value={<Ltr>{percent(report.growth.next_vs_last_percent)}</Ltr>}
                            sub={
                                hasUsage ? (
                                    <>
                                        {withCoefficients ? 'فروش' : 'مصرف'} ۳۰ روز آینده نسبت به ۳۰ روز گذشته · ترافیک هر روز{' '}
                                        <Ltr>
                                            {report.growth.per_day_bytes >= 0 ? '+' : '−'}
                                            {formatTraffic(Math.abs(report.growth.per_day_bytes))}
                                        </Ltr>{' '}
                                        (<Ltr>{percent(report.growth.per_day_percent, 2)}</Ltr>) نسبت به روز قبل
                                    </>
                                ) : (
                                    'هنوز مصرفی ثبت نشده'
                                )
                            }
                            icon={TrendingUp}
                            tone={report.growth.next_vs_last_percent === null ? undefined : report.growth.next_vs_last_percent >= 0 ? 'good' : 'bad'}
                        />
                    </div>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-base">مصرف روزانه</CardTitle>
                            <p className="text-xs text-muted-foreground">
                                خط پر: ۳۰ روز گذشته · خط‌چین: پیش‌بینی ۳۰ روز آینده با همین روند
                            </p>
                        </CardHeader>
                        <CardContent>
                            <LineChart
                                days={[...report.daily, ...report.forecast].map((d) => ({ label: shortDate(d.date), title: longDate(d.date) }))}
                                series={
                                    withCoefficients
                                        ? [
                                              // What sells first: it is what the money figures follow.
                                              {
                                                  name: 'با ضریب (فروش)',
                                                  color: 'hsl(var(--brand-blue))',
                                                  actual: report.daily.map((d) => d.billed),
                                                  forecast: report.forecast.map((d) => d.billed),
                                              },
                                              {
                                                  name: 'ترافیک سرورها',
                                                  color: 'hsl(var(--muted-foreground))',
                                                  actual: report.daily.map((d) => d.used),
                                                  forecast: report.forecast.map((d) => d.used),
                                              },
                                          ]
                                        : [
                                              {
                                                  name: 'مصرف',
                                                  color: 'hsl(var(--brand-blue))',
                                                  actual: report.daily.map((d) => d.used),
                                                  forecast: report.forecast.map((d) => d.used),
                                              },
                                          ]
                                }
                                format={(v) => formatTraffic(v)}
                                forecastLabel="پیش‌بینی"
                            />
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-base flex items-center gap-2">
                                <Users className="h-4 w-4 text-muted-foreground" />
                                وابستگی درآمد به نماینده‌ها
                            </CardTitle>
                            <p className="text-xs text-muted-foreground">سهم هر نماینده از فروش ۳۰ روز گذشته</p>
                        </CardHeader>
                        <CardContent>
                            <Dependency d={report.dependency} pricesSet={pricesSet} generatedAt={report.generated_at} />
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-base flex items-center gap-2">
                                <TrendingDown className="h-4 w-4 text-muted-foreground" />
                                هشدار ریزش نماینده‌ها
                            </CardTitle>
                            <p className="text-xs text-muted-foreground">
                                فروش ۳۰ روز گذشته در برابر ۳۰ روز قبل از آن؛ افت بیشتر از {faNum(report.trends.drop_percent)}٪، یا{' '}
                                {faNum(report.trends.inactive_days)} روز بدون فروش
                            </p>
                        </CardHeader>
                        <CardContent>
                            <Trends t={report.trends} />
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-base flex items-center gap-2">
                                <Package className="h-4 w-4 text-muted-foreground" />
                                حجم پیش‌خرید (هنوز یوزر نشده)
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <Prepaid p={report.prepaid} pricesSet={pricesSet} />
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-base flex items-center gap-2">
                                <Clock className="h-4 w-4 text-muted-foreground" />
                                زمان اوج مصرف
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <Peaks k={report.peaks} generatedAt={report.generated_at} />
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-base">گذشته و آینده</CardTitle>
                        </CardHeader>
                        <CardContent className="overflow-x-auto">
                            <table className="w-full text-sm text-right whitespace-nowrap">
                                <thead className="text-muted-foreground">
                                    <tr>
                                        <th className="py-2 pl-3 font-medium"></th>
                                        <th className="py-2 px-3 font-medium">{withCoefficients ? 'ترافیک سرورها' : 'مصرف کل'}</th>
                                        {withCoefficients && <th className="py-2 px-3 font-medium">حجم با ضریب (فروش)</th>}
                                        <th className="py-2 px-3 font-medium">میانگین روزانه</th>
                                        <th className="py-2 px-3 font-medium">فروش</th>
                                        <th className="py-2 px-3 font-medium">هزینه</th>
                                        <th className="py-2 pr-3 font-medium">سود</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <PeriodRow label="۳۰ روز گذشته" m={report.last30} showBilled={withCoefficients} />
                                    <PeriodRow label="۳۰ روز آینده (پیش‌بینی)" m={report.next30} showBilled={withCoefficients} />
                                </tbody>
                            </table>
                            <p className="mt-4 text-xs leading-6 text-muted-foreground">
                                مصرف از خود مرزبان خوانده می‌شود (همه‌ی نودها و سرور اصلی، {report.panels.length ? `پنل ${report.panels.join('، ')}` : 'هیچ پنل مرزبانی'}) و امروز که هنوز تمام نشده حساب نمی‌شود.
                                پیش‌بینی، ادامه‌ی خط روند ۳۰ روز گذشته است؛ درآمد ماهانه میانگین ۳۰ روز گذشته و ۳۰ روز آینده است.
                                {report.last30.gb > 0 && ` هر روز به‌طور میانگین ${(report.last30.gb / 30).toLocaleString('fa-IR', { maximumFractionDigits: 0 })} گیگابایت مصرف شده است.`}
                            </p>
                            <p className="mt-2 text-xs leading-6 text-muted-foreground">
                                ضریب مصرف نودها: فروش و رشد مصرف با حجمی حساب می‌شوند که مرزبان با ضریب هر نود از یوزرها کم می‌کند، و هزینه با ترافیک واقعی سرورها.
                                هر روز با ضریبی حساب می‌شود که همان روز فعال بوده؛ پنل هر ۱۰ دقیقه تغییر ضریب‌ها را ثبت می‌کند (روزهای قبل از اولین ثبت با ضریب فعلی حساب می‌شوند).
                                {withCoefficients
                                    ? ` ضریب‌های فعلی: ${report.coefficients
                                          .map((c) => `نود ${c.node_id.toLocaleString('fa-IR')}${report.panels.length > 1 ? ` (${c.panel})` : ''} × ${c.coefficient.toLocaleString('fa-IR')}`)
                                          .join('، ')}.`
                                    : ' الان همه‌ی نودها ضریب ۱ دارند.'}
                            </p>
                        </CardContent>
                    </Card>
                </>
            )}
        </div>
    )
}
