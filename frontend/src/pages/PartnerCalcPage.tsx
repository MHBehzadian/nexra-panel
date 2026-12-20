import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { partnerAPI, PartnerCalcInfo } from '@/lib/api'
import wordmark from '@/assets/nexra-wordmark.png'

/*
 * The public partnership calculator, linked from the login page ("no account
 * yet?"): what someone would earn as a Nexra reseller, from their own numbers.
 * The same arithmetic as the top-up bot's calculator (nexra-topup-bot
 * app/bot/calc.py), on the price per GB the bot is set to. «درخواست همکاری»
 * opens the bot with the numbers in the /start link, straight into the
 * partnership form.
 *
 * Light and plain: questions on the right, the result in a card on the left;
 * on phones the result follows the questions and the profit rides along in a
 * bar at the bottom.
 */

const styles = `
.pc-root{min-height:100vh;background:#fff;color:#111827;padding:40px 24px 64px;-webkit-font-smoothing:antialiased}
.pc-wrap{max-width:1000px;margin:0 auto}
.pc-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:56px}
.pc-top img{height:20px;width:auto}
.pc-top a{display:inline-flex;align-items:center;gap:8px;font-size:15px;font-weight:600;color:#1e3a8a;text-decoration:none}
.pc-top a:hover{color:#2f6de4}
.pc-hero h1{font-size:clamp(26px,4.2vw,40px);font-weight:900;line-height:1.55;letter-spacing:-.01em}
.pc-hero h1 em{font-style:normal;color:#2f6de4}
.pc-hero p{margin-top:8px;font-size:16px;color:#4b5563}
.pc-grid{display:grid;grid-template-columns:1fr 400px;gap:56px;align-items:start;margin-top:44px}
@media (max-width:900px){.pc-grid{grid-template-columns:1fr;gap:28px;margin-top:28px}}

.pc-q{padding:0 0 32px;margin-bottom:32px;border-bottom:1px solid #e5e9f0}
.pc-label{font-size:16px;color:#374151;margin-bottom:16px}
.pc-row{display:flex;align-items:center;justify-content:space-between;gap:16px}
.pc-val{display:flex;align-items:baseline;gap:10px}
.pc-val b{font-size:40px;font-weight:900;line-height:1}
.pc-val span{font-size:16px;color:#374151}
.pc-seg{display:flex;border:1px solid #d7dde6;border-radius:12px;overflow:hidden;flex:none}
.pc-seg button{width:52px;height:46px;border:0;background:#fff;font-size:22px;line-height:1;color:#111827;cursor:pointer;font-family:inherit}
.pc-seg button + button{border-right:1px solid #d7dde6}
.pc-seg button:hover{background:#f3f6fb}

.pc-range{-webkit-appearance:none;appearance:none;width:100%;height:4px;margin:26px 0 4px;border-radius:99px;outline:none;
  background:linear-gradient(to left,#2f6de4 var(--p),#e3e8f0 var(--p))}
.pc-range::-webkit-slider-thumb{-webkit-appearance:none;width:26px;height:26px;border-radius:50%;background:#2f6de4;border:4px solid #fff;box-shadow:0 0 0 2px #2f6de4;cursor:pointer}
.pc-range::-moz-range-thumb{width:18px;height:18px;border-radius:50%;background:#2f6de4;border:4px solid #fff;box-shadow:0 0 0 2px #2f6de4;cursor:pointer}

.pc-under{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-top:18px}
.pc-chips{display:flex;gap:8px;flex-wrap:wrap}
.pc-chips button{font-family:inherit;font-size:15px;min-width:56px;padding:10px 16px;border-radius:12px;border:0;background:#f1f4f8;color:#374151;cursor:pointer}
.pc-chips button:hover{background:#e7ecf3}
.pc-chips button.on{background:#0f172a;color:#fff;font-weight:700}
.pc-hint{font-size:15px;color:#4b5563}
.pc-hint b{color:#111827;font-weight:800}
.pc-warn{margin-top:10px;font-size:14px;color:#dc2626;font-weight:700}
@media (max-width:900px){.pc-under{flex-direction:column;align-items:flex-start}}

.pc-bot{display:flex;align-items:center;justify-content:space-between;gap:20px}
.pc-bot b{display:block;font-size:18px;font-weight:800;margin-bottom:6px}
.pc-bot span{font-size:15px;color:#4b5563;line-height:1.8}
.pc-switch{position:relative;width:60px;height:34px;flex:none;border-radius:99px;border:0;background:#d7dde6;cursor:pointer;transition:background .2s}
.pc-switch::after{content:"";position:absolute;top:4px;right:4px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform .2s}
.pc-switch.on{background:#2f6de4}
.pc-switch.on::after{transform:translateX(-26px)}

.pc-res{position:sticky;top:24px;border:1px solid #e1e6ee;border-radius:24px;padding:28px 26px}
.pc-res .k{font-size:16px;color:#4b5563}
.pc-sum{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:10px}
.pc-sum b{font-size:clamp(34px,4.6vw,48px);font-weight:900;color:#2f6de4;line-height:1.3}
.pc-sum span{font-size:17px;font-weight:800}
.pc-rows{margin-top:16px;border-top:1px solid #e5e9f0}
.pc-rows div{display:flex;justify-content:space-between;align-items:center;padding:16px 0;font-size:15px;color:#4b5563;border-bottom:1px solid #e5e9f0}
.pc-rows b{color:#111827;font-weight:800}
.pc-cta{display:block;margin-top:24px;text-align:center;text-decoration:none;font-weight:800;font-size:17px;padding:16px;border-radius:14px;color:#fff;background:#2f6de4;transition:background .15s}
.pc-cta:hover{background:#2a5fcc}
.pc-cta.off{pointer-events:none;opacity:.45}

.pc-mini{display:none}
@media (max-width:900px){
  .pc-root{padding:28px 18px 120px}
  .pc-top{margin-bottom:36px}
  .pc-res{position:static}
  .pc-mini{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:5;align-items:center;justify-content:space-between;gap:12px;
    padding:18px 22px calc(18px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #e1e6ee;text-decoration:none;color:#111827}
  .pc-mini > span{font-size:16px;color:#4b5563}
  .pc-mini strong{display:flex;align-items:baseline;gap:8px}
  .pc-mini strong b{font-size:26px;font-weight:900;color:#2f6de4}
  .pc-mini strong span{font-size:15px;font-weight:800}
  .pc-mini.hide{display:none}
}
.pc-empty{max-width:440px;margin:80px auto;text-align:center}
.pc-empty img{height:20px;margin:0 auto}
.pc-empty p{margin:20px 0 24px;color:#4b5563;line-height:1.9}
.pc-empty a{font-weight:700;color:#2f6de4}
`

const fa = (n: number) => Math.round(n).toLocaleString('fa-IR')
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

function shortToman(n: number): string {
    if (Math.abs(n) >= 1e9) return `${(Math.round(n / 1e8) / 10).toLocaleString('fa-IR')} میلیارد`
    if (Math.abs(n) >= 1e6) return `${(Math.round(n / 1e5) / 10).toLocaleString('fa-IR')} میلیون`
    return `${fa(n / 1000)} هزار`
}

function Arrow() {
    return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5M11 6l-6 6 6 6" />
        </svg>
    )
}

function Question({ label, value, unit, step, min, max, onChange, children }: {
    label: string; value: number; unit: string; step: number; min: number; max: number
    onChange: (v: number) => void; children?: React.ReactNode
}) {
    const pct = max > min ? ((value - min) / (max - min)) * 100 : 0
    return (
        <div className="pc-q">
            <div className="pc-label">{label}</div>
            <div className="pc-row">
                <div className="pc-val"><b>{fa(value)}</b><span>{unit}</span></div>
                {/* Right to left: less on the right, more on the left, as the slider runs. */}
                <div className="pc-seg" dir="rtl">
                    <button type="button" aria-label="کمتر" onClick={() => onChange(clamp(value - step, min, max))}>−</button>
                    <button type="button" aria-label="بیشتر" onClick={() => onChange(clamp(value + step, min, max))}>+</button>
                </div>
            </div>
            <input
                className="pc-range" type="range" dir="rtl" min={min} max={max} step={step} value={value}
                style={{ '--p': `${clamp(pct, 0, 100)}%` } as CSSProperties}
                onChange={(e) => onChange(Number(e.target.value))}
            />
            {children}
        </div>
    )
}

export function PartnerCalcPage() {
    const [info, setInfo] = useState<PartnerCalcInfo | null>(null)
    const [customers, setCustomers] = useState(5)
    const [gb, setGb] = useState(50)
    const [priceK, setPriceK] = useState<number | null>(null) // null: still the suggested price
    const [bot, setBot] = useState(true)
    const [resultInView, setResultInView] = useState(false)

    useEffect(() => {
        document.title = 'محاسبه‌گر سود همکاری | Nexra'
        const root = document.documentElement
        const wasDark = root.classList.contains('dark')
        root.classList.remove('dark')
        partnerAPI.getCalc().then(setInfo).catch(() => setInfo({ enabled: false }))
        return () => {
            if (wasDark) root.classList.add('dark')
        }
    }, [])

    const ppg = info?.price_per_gb || 0
    const freeGb = info?.free_bot_gb || 1000
    const days = info?.days || 30
    const [cMin, cMax] = info?.limits?.customers || [1, 500]
    const [gMin, gMax] = info?.limits?.gb || [5, 1000]
    const [pMin, pMax] = info?.limits?.price_k || [10, 50000]

    // About twice what the service costs, rounded up to 10 thousand toman: the
    // bot suggests the same until they pick their own.
    const suggestedK = clamp(Math.ceil((gb * ppg * 2) / 10000) * 10, pMin, pMax)
    const price = (priceK ?? suggestedK) * 1000

    const r = useMemo(() => {
        const services = customers * days
        const volume = services * gb
        const serviceCost = Math.round(gb * ppg)
        const cost = Math.round(volume * ppg)
        const revenue = services * price
        return { services, volume, serviceCost, cost, revenue, profit: revenue - cost, per: price - serviceCost }
    }, [customers, gb, ppg, price, days])

    // The phone bar steps aside once the full result is on screen.
    useEffect(() => {
        const el = document.getElementById('pc-result')
        if (!el || !('IntersectionObserver' in window)) return
        const io = new IntersectionObserver(([e]) => setResultInView(e.isIntersecting), { threshold: 0.25 })
        io.observe(el)
        return () => io.disconnect()
    }, [info])

    if (!info) return <div className="pc-root"><style>{styles}</style></div>

    if (!info.enabled || !ppg || !info.bot_username) {
        return (
            <div className="pc-root" dir="rtl">
                <style>{styles}</style>
                <div className="pc-empty">
                    <img src={wordmark} alt="Nexra" />
                    <p>محاسبه‌گر سود همکاری فعلاً در دسترس نیست. لطفاً کمی بعد دوباره سر بزنید.</p>
                    <Link to="/login">بازگشت به صفحه‌ی ورود</Link>
                </div>
            </div>
        )
    }

    const loss = r.per <= 0
    const link = `https://t.me/${info.bot_username}?start=partner_c${customers}_g${gb}_p${price / 1000}_b${bot ? 1 : 0}`

    return (
        <div className="pc-root" dir="rtl">
            <style>{styles}</style>
            <div className="pc-wrap">
                <div className="pc-top">
                    <img src={wordmark} alt="Nexra" />
                    <Link to="/login">حساب دارید؟ ورود <Arrow /></Link>
                </div>

                <div className="pc-hero">
                    <h1>اگه همکار <em>نکسرا</em> بشی، ماهی چقدر درمیاری؟</h1>
                    <p>بر اساس تعرفه‌ی امروز نکسرا</p>
                </div>

                <div className="pc-grid">
                    <section>
                        <Question label="روزی حدوداً چند تا مشتری داری؟" value={customers} unit="مشتری در روز"
                            step={1} min={cMin} max={Math.min(cMax, 100)} onChange={setCustomers}>
                            <div className="pc-under">
                                <div className="pc-chips">
                                    {[3, 5, 10, 20].map((n) => (
                                        <button key={n} type="button" className={n === customers ? 'on' : ''} onClick={() => setCustomers(n)}>{fa(n)}</button>
                                    ))}
                                </div>
                            </div>
                        </Question>

                        <Question label="هر سرویسی که می‌فروشی معمولاً چند گیگه؟" value={gb} unit="گیگ"
                            step={5} min={gMin} max={Math.min(gMax, 300)} onChange={(v) => { setGb(v); setPriceK(null) }}>
                            <div className="pc-under">
                                <div className="pc-chips">
                                    {[20, 30, 50, 100].map((n) => (
                                        <button key={n} type="button" className={n === gb ? 'on' : ''} onClick={() => { setGb(n); setPriceK(null) }}>{fa(n)} گیگ</button>
                                    ))}
                                </div>
                                <div className="pc-hint">قیمت خریدش از نکسرا: <b>{fa(r.serviceCost)} تومان</b></div>
                            </div>
                        </Question>

                        <Question label="این سرویس رو چند می‌فروشی؟" value={price / 1000} unit="هزار تومان"
                            step={10} min={pMin} max={Math.min(pMax, 2000)} onChange={setPriceK}>
                            <div className="pc-under">
                                <div className="pc-hint">سود تو از هر سرویس: <b>{fa(r.per)} تومان</b></div>
                            </div>
                            {loss && <div className="pc-warn">با این قیمت ضرر می‌کنی؛ قیمت فروش رو بالاتر ببر.</div>}
                        </Question>

                        <div className="pc-bot">
                            <div>
                                <b>ربات فروش اختصاصی</b>
                                <span>راه‌اندازی و ماه اول رایگان، با شارژ اولیه‌ی بالای {fa(freeGb)} گیگ</span>
                            </div>
                            <button
                                type="button" role="switch" aria-checked={bot} aria-label="ربات فروش اختصاصی"
                                className={bot ? 'pc-switch on' : 'pc-switch'} onClick={() => setBot(!bot)}
                            />
                        </div>
                    </section>

                    <aside className="pc-res" id="pc-result">
                        <div className="k">سود خالص ماهانه</div>
                        <div className="pc-sum">
                            <b>{loss ? '—' : fa(r.profit)}</b>
                            <span>تومان</span>
                        </div>
                        <div className="pc-rows">
                            <div>سرویس در ماه<b>{fa(r.services)}</b></div>
                            <div>فروش ماهانه<b>{shortToman(r.revenue)} تومان</b></div>
                            <div>حجم موردنیاز<b>{fa(r.volume)} گیگ</b></div>
                            <div>خرید حجم از نکسرا<b>{shortToman(r.cost)} تومان</b></div>
                        </div>
                        <a className={loss ? 'pc-cta off' : 'pc-cta'} href={link} target="_blank" rel="noopener noreferrer">
                            درخواست همکاری
                        </a>
                    </aside>
                </div>
            </div>
            <a className={resultInView ? 'pc-mini hide' : 'pc-mini'} href="#pc-result">
                <span>سود خالص ماهانه</span>
                <strong><b>{loss ? '—' : fa(r.profit)}</b><span>تومان</span></strong>
            </a>
        </div>
    )
}
