import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Coins, Loader2, RefreshCw, Save, TrendingUp, Users, Wallet } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LineChart } from '@/components/charts/LineChart'
import { ShareBar } from '@/components/charts/ShareBar'
import { businessAPI } from '@/lib/api'
import { formatTraffic } from '@/lib/traffic-converter'
import { cn } from '@/lib/utils'
import { BusinessDependency, BusinessMoney, BusinessReport } from '@/types'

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
