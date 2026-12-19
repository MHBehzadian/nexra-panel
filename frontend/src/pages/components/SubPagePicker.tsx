import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, ExternalLink, Eye, Monitor, Smartphone } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { subCustomizationAPI } from '@/lib/api'
import { cn } from '@/lib/utils'
import { SubPage } from '@/types'

const DEFAULT_PAGE: SubPage = {
    slug: 'default',
    name: 'پیش‌فرض مرزبان',
    author: 'Marzban',
    homepage: '',
    description: 'همون صفحه‌ای که کاربرها تا الان می‌دیدن.',
    loads: '',
}

// The preview frame is sandboxed without allow-same-origin, so the page can't
// reach this panel or its login cookie. In such a frame localStorage,
// sessionStorage and document.cookie throw, and pages that use them stop
// running; this gives them in-memory stand-ins for the preview only.
const STORAGE_SHIM = `<script>(function(){function S(){var d={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}}["localStorage","sessionStorage"].forEach(function(n){try{window[n].length}catch(e){try{Object.defineProperty(window,n,{value:S(),configurable:true})}catch(_){}}});try{document.cookie}catch(e){try{var c="";Object.defineProperty(document,"cookie",{get:function(){return c},set:function(v){c=String(v).split(";")[0]},configurable:true})}catch(_){}}})();<\/script>`

function withShim(html: string): string {
    const head = html.match(/<head[^>]*>/i)
    if (head && head.index !== undefined) {
        const at = head.index + head[0].length
        return html.slice(0, at) + STORAGE_SHIM + html.slice(at)
    }
    return STORAGE_SHIM + html
}

/**
 * Picks the page a browser shows for the subscription link of this admin's
 * users. Apps are not affected: they get the configs as before.
 */
export function SubPagePicker({
    pages,
    installed,
    selected,
    onSelect,
    hasSample,
}: {
    pages: SubPage[]
    /** Slugs installed on the panel's Marzban; null when unknown. */
    installed: string[] | null
    selected: string
    onSelect: (slug: string) => void
    /** Whether the admin has a user to render a preview with. */
    hasSample: boolean
}): JSX.Element {
    const all = [DEFAULT_PAGE, ...pages]
    const [previewing, setPreviewing] = useState(selected)
    const [html, setHtml] = useState<Record<string, string>>({})
    const [failed, setFailed] = useState<Record<string, string>>({})
    const [loading, setLoading] = useState(false)
    const [wide, setWide] = useState(false)

    const isInstalled = (slug: string) => slug === 'default' || installed === null || installed.includes(slug)

    useEffect(() => {
        if (!hasSample || html[previewing] || failed[previewing]) return
        if (installed !== null && !isInstalled(previewing)) return
        let live = true
        setLoading(true)
        subCustomizationAPI
            .pagePreview(previewing)
            .then((h) => live && setHtml((m) => ({ ...m, [previewing]: h })))
            .catch((e: any) => live && setFailed((m) => ({ ...m, [previewing]: e?.message || 'خطا' })))
            .finally(() => live && setLoading(false))
        return () => {
            live = false
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [previewing, hasSample, installed])

    const current = all.find((p) => p.slug === previewing) ?? DEFAULT_PAGE

    return (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <Card>
                <CardHeader>
                    <CardTitle className="text-base">صفحه‌ی ساب در مرورگر</CardTitle>
                    <p className="text-sm text-muted-foreground">
                        وقتی کاربرهای شما لینک ساب رو توی مرورگر باز می‌کنن، این صفحه رو می‌بینن. اپ‌ها هیچ تغییری
                        نمی‌بینن و کانفیگ‌ها مثل قبل دریافت میشن.
                    </p>
                    {installed === null && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                            <span>
                                این قابلیت هنوز روی سرور فعال نشده. انتخابتون ذخیره میشه و بعد از فعال شدن روی سرور اعمال
                                میشه.
                            </span>
                        </div>
                    )}
                </CardHeader>
                <CardContent className="space-y-3">
                    {all.map((p) => {
                        const ok = isInstalled(p.slug)
                        const active = selected === p.slug
                        return (
                            <div
                                key={p.slug}
                                className={cn(
                                    'rounded-lg border p-3 transition-colors',
                                    active && 'border-primary ring-1 ring-primary',
                                    !ok && 'opacity-60'
                                )}
                            >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <span className="font-semibold" dir="ltr">
                                                {p.name}
                                            </span>
                                            {active && <CheckCircle2 className="h-4 w-4 text-primary" />}
                                        </div>
                                        <div className="text-xs text-muted-foreground" dir="ltr">
                                            {p.homepage ? (
                                                <a
                                                    href={p.homepage}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1 hover:underline"
                                                >
                                                    {p.author}
                                                    <ExternalLink className="h-3 w-3" />
                                                </a>
                                            ) : (
                                                p.author
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex gap-2">
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant={previewing === p.slug ? 'secondary' : 'outline'}
                                            onClick={() => setPreviewing(p.slug)}
                                            disabled={!ok}
                                        >
                                            <Eye className="ml-1 h-4 w-4" />
                                            پیش‌نمایش
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant={active ? 'default' : 'outline'}
                                            disabled={!ok}
                                            onClick={() => {
                                                onSelect(p.slug)
                                                setPreviewing(p.slug)
                                            }}
                                        >
                                            {active ? 'انتخاب شده' : 'انتخاب'}
                                        </Button>
                                    </div>
                                </div>
                                <p className="mt-2 text-sm">{p.description}</p>
                                {p.loads && <p className="mt-1 text-xs text-muted-foreground">{p.loads}</p>}
                                {!ok && <p className="mt-1 text-xs text-amber-600">روی این سرور نصب نیست.</p>}
                            </div>
                        )
                    })}
                </CardContent>
            </Card>

            <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                        پیش‌نمایش «<span dir="ltr">{current.name}</span>» با یکی از کاربرهای خودتون
                    </p>
                    <div className="flex gap-1">
                        <Button type="button" size="icon" variant={wide ? 'ghost' : 'secondary'} onClick={() => setWide(false)} title="موبایل">
                            <Smartphone className="h-4 w-4" />
                        </Button>
                        <Button type="button" size="icon" variant={wide ? 'secondary' : 'ghost'} onClick={() => setWide(true)} title="دسکتاپ">
                            <Monitor className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
                <div
                    className={cn(
                        'mx-auto overflow-hidden bg-white',
                        wide ? 'w-full rounded-lg border' : 'w-[375px] max-w-full rounded-[2rem] border-8 border-zinc-800'
                    )}
                >
                    {!hasSample ? (
                        <div className="flex h-[640px] items-center justify-center p-6 text-center text-sm text-zinc-500">
                            برای پیش‌نمایش حداقل یک کاربر بسازید.
                        </div>
                    ) : failed[previewing] ? (
                        <div className="flex h-[640px] items-center justify-center p-6 text-center text-sm text-zinc-500">
                            پیش‌نمایش در دسترس نیست: {failed[previewing]}
                        </div>
                    ) : html[previewing] ? (
                        // The page is other people's code: scripts may run, but in an
                        // opaque origin with no access to this panel or its session.
                        <iframe
                            title="subscription page preview"
                            srcDoc={withShim(html[previewing])}
                            sandbox="allow-scripts"
                            className="h-[640px] w-full"
                        />
                    ) : (
                        <div className="flex h-[640px] items-center justify-center text-sm text-zinc-500">
                            {loading ? 'در حال بارگذاری…' : 'روی «پیش‌نمایش» بزنید.'}
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
