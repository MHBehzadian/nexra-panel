import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { partnerAPI, PartnerCalcInfo } from '@/lib/api'
import logo from '@/assets/logo.png'

/*
 * The public partnership calculator, linked from the login page ("no account
 * yet?"): what someone would earn as a Nexra reseller, from their own numbers.
 * The same arithmetic as the top-up bot's calculator (nexra-topup-bot
 * app/bot/calc.py), on the price per GB the bot is set to. «درخواست همکاری»
 * opens the bot with the numbers in the /start link, straight into the
 * partnership form.
 */

const styles = `
.pc-root{min-height:100vh;position:relative;overflow:hidden;background:hsl(var(--background));color:hsl(var(--foreground));
  padding:28px 18px 48px;-webkit-font-smoothing:antialiased;
  background-image:radial-gradient(ellipse 70% 45% at 50% -10%, hsl(var(--brand-blue) / .14), transparent 62%)}
.pc-aurora{position:absolute;border-radius:50%;filter:blur(90px);pointer-events:none;opacity:.55}
.pc-a1{width:44vw;height:44vw;min-width:340px;min-height:340px;top:-16%;right:-10%;background:radial-gradient(circle, hsl(var(--brand-blue) / .55), transparent 70%)}
.pc-a2{width:38vw;height:38vw;min-width:300px;min-height:300px;bottom:-14%;left:-8%;background:radial-gradient(circle, hsl(190 95% 55% / .40), transparent 70%)}
.pc-wrap{position:relative;z-index:1;max-width:1040px;margin:0 auto}
.pc-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:26px}
.pc-top img{height:46px;width:auto}
.pc-top a{font-size:13px;font-weight:700;color:hsl(var(--muted-foreground));text-decoration:none}
.pc-top a:hover{color:hsl(var(--foreground))}
.pc-hero{text-align:center;margin-bottom:28px}
.pc-hero h1{font-size:clamp(24px,4vw,36px);font-weight:900;line-height:1.5}
.pc-hero h1 em{font-style:normal;background:linear-gradient(135deg,#19c8ff,#2d6bff);-webkit-background-clip:text;background-clip:text;color:transparent}
.pc-hero p{margin-top:6px;font-size:15px;color:hsl(var(--muted-foreground))}
.pc-grid{display:grid;grid-template-columns:1.1fr .9fr;gap:20px;align-items:start}
@media (max-width:860px){.pc-grid{grid-template-columns:1fr}}
.pc-card{background:var(--surface-gradient);border:1px solid hsl(var(--border));border-radius:1.5rem;padding:22px;
  box-shadow:inset 0 1px 0 0 var(--surface-highlight), var(--surface-shadow)}
.pc-q{padding:16px 0;border-bottom:1px solid hsl(var(--border))}
.pc-q:first-child{padding-top:4px}.pc-q:last-child{border-bottom:0;padding-bottom:4px}
.pc-label{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:800;margin-bottom:12px}
.pc-label span.n{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:12px;color:#fff;background:linear-gradient(135deg,#19c8ff,#2d6bff);flex:none}
.pc-step{display:flex;align-items:center;gap:10px}
.pc-step button{width:44px;height:44px;border-radius:12px;border:1px solid hsl(var(--input));background:hsl(var(--card));font-size:22px;line-height:1;cursor:pointer;color:hsl(var(--foreground));font-family:inherit;transition:background .15s,border-color .15s}
.pc-step button:hover{border-color:hsl(var(--brand-blue));background:hsl(var(--brand-blue) / .06)}
.pc-val{flex:1;text-align:center;font-size:22px;font-weight:900}
.pc-val small{font-size:13px;font-weight:600;color:hsl(var(--muted-foreground));margin-right:4px}
.pc-range{width:100%;margin-top:12px;accent-color:hsl(var(--brand-blue))}
.pc-chips{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.pc-chips button{font-family:inherit;font-size:13px;padding:6px 12px;border-radius:99px;border:1px solid hsl(var(--border));background:hsl(var(--card));cursor:pointer;color:hsl(var(--foreground))}
.pc-chips button.on{border-color:hsl(var(--brand-blue));background:hsl(var(--brand-blue) / .1);font-weight:800}
.pc-hint{margin-top:10px;font-size:13px;color:hsl(var(--muted-foreground));line-height:1.9}
.pc-hint b{color:hsl(var(--foreground))}
.pc-warn{margin-top:10px;font-size:13px;color:hsl(var(--destructive));font-weight:700}
.pc-yesno{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pc-yesno button{font-family:inherit;font-size:14px;font-weight:800;padding:12px;border-radius:12px;border:1px solid hsl(var(--input));background:hsl(var(--card));cursor:pointer;color:hsl(var(--foreground))}
.pc-yesno button.on{border-color:hsl(var(--brand-blue));background:hsl(var(--brand-blue) / .1)}
.pc-gift{margin-top:12px;border-radius:14px;padding:12px 14px;background:hsl(var(--brand-blue) / .07);border:1px dashed hsl(var(--brand-blue) / .45);font-size:13px;line-height:2}
.pc-res{position:sticky;top:20px;background:#0b1220;color:#e8f1ff;border-color:#1c2a44;
  background-image:radial-gradient(90% 50% at 100% 0%, rgba(25,200,255,.22), transparent 60%), radial-gradient(80% 50% at 0% 100%, rgba(45,107,255,.28), transparent 60%)}
.pc-res .k{font-size:14px;color:#9fb3d1;text-align:center}
.pc-big{text-align:center;font-size:clamp(34px,5vw,46px);font-weight:900;line-height:1.3;margin-top:6px;background:linear-gradient(135deg,#19e3ff,#2d6bff);-webkit-background-clip:text;background-clip:text;color:transparent}
.pc-unit{text-align:center;font-size:14px;color:#c6d4ea}
.pc-rows{margin-top:18px;border-radius:14px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);padding:2px 14px}
.pc-rows div{display:flex;justify-content:space-between;padding:10px 0;font-size:14px;color:#b9c8e0;border-bottom:1px solid rgba(255,255,255,.07)}
.pc-rows div:last-child{border-bottom:0}
.pc-rows b{color:#fff}
.pc-rows b.neg{color:#ff9aa2}
.pc-bot{margin-top:14px;font-size:13px;line-height:1.9;color:#9ff0cf;background:rgba(95,240,181,.08);border:1px solid rgba(95,240,181,.25);border-radius:12px;padding:10px 12px}
.pc-cta{display:block;margin-top:18px;text-align:center;text-decoration:none;font-weight:900;font-size:16px;padding:15px;border-radius:14px;color:#0b1220;background:linear-gradient(135deg,#19e3ff,#2d6bff);box-shadow:0 14px 30px rgba(45,107,255,.35);transition:transform .15s}
.pc-cta:hover{transform:translateY(-2px)}
.pc-cta.off{pointer-events:none;opacity:.45}
.pc-note{margin-top:10px;text-align:center;font-size:12px;color:#8fa3c2;line-height:1.8}
/* Phones: the result is below all four questions, so the profit rides along
   at the bottom while they adjust, and a tap jumps down to the full result. */
.pc-mini{display:none}
@media (max-width:860px){
  .pc-root{padding-bottom:96px}
  .pc-mini{display:flex;position:fixed;left:12px;right:12px;bottom:12px;z-index:5;align-items:center;justify-content:space-between;gap:10px;
    padding:12px 16px;border-radius:16px;text-decoration:none;color:#e8f1ff;background:#0b1220;border:1px solid #1c2a44;box-shadow:0 14px 34px rgba(11,18,32,.35)}
  .pc-mini span{font-size:12px;color:#9fb3d1}
  .pc-mini b{font-size:18px;font-weight:900;background:linear-gradient(135deg,#19e3ff,#2d6bff);-webkit-background-clip:text;background-clip:text;color:transparent}
  .pc-mini.hide{display:none}
}
.pc-empty{max-width:460px;margin:60px auto;text-align:center}
.pc-empty p{margin:14px 0 22px;color:hsl(var(--muted-foreground));line-height:1.9}
.pc-empty a{font-weight:800;color:hsl(var(--brand-blue))}
`

const fa = (n: number) => Math.round(n).toLocaleString('fa-IR')
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

function shortToman(n: number): string {
    if (Math.abs(n) >= 1e9) return `${(Math.round(n / 1e8) / 10).toLocaleString('fa-IR')} میلیارد`
    if (Math.abs(n) >= 1e6) return `${(Math.round(n / 1e5) / 10).toLocaleString('fa-IR')} میلیون`
    return `${fa(n / 1000)} هزار`
}

function Stepper({ value, unit, step, min, max, onChange }: {
    value: number; unit: string; step: number; min: number; max: number; onChange: (v: number) => void
}) {
    return (
        <>
            <div className="pc-step">
                {/* Right to left, like the slider under it: less on the right, more on the left. */}
                <button type="button" aria-label="کمتر" onClick={() => onChange(clamp(value - step, min, max))}>−</button>
                <div className="pc-val">{fa(value)}<small>{unit}</small></div>
                <button type="button" aria-label="بیشتر" onClick={() => onChange(clamp(value + step, min, max))}>+</button>
            </div>
            <input
                className="pc-range" type="range" dir="rtl" min={min} max={max} step={step}
                value={value} onChange={(e) => onChange(Number(e.target.value))}
            />
        </>
    )
}

export function PartnerCalcPage() {
    const [info, setInfo] = useState<PartnerCalcInfo | null>(null)
    const [customers, setCustomers] = useState(5)
    const [gb, setGb] = useState(50)
    const [priceK, setPriceK] = useState<number | null>(null) // null: still the suggested price
    const [bot, setBot] = useState<boolean | null>(null)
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
        const daily = customers * gb
        const freeDays = daily ? Math.ceil(freeGb / daily) : Infinity
        return { services, volume, serviceCost, cost, revenue, profit: revenue - cost, per: price - serviceCost, freeDays }
    }, [customers, gb, ppg, price, days, freeGb])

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
                <div className="pc-empty pc-card">
                    <img src={logo} alt="Nexra" style={{ height: 52, margin: '0 auto' }} />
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
            <div className="pc-aurora pc-a1" aria-hidden="true" />
            <div className="pc-aurora pc-a2" aria-hidden="true" />
            <div className="pc-wrap">
                <div className="pc-top">
                    <img src={logo} alt="Nexra" />
                    <Link to="/login">حساب دارید؟ ورود ←</Link>
                </div>

                <div className="pc-hero">
                    <h1>اگه همکار <em>نکسرا</em> بشی، ماهی چقدر درمیاری؟</h1>
                    <p>عددها رو با فروش خودت تنظیم کن؛ نتیجه همون لحظه حساب می‌شه.</p>
                </div>

                <div className="pc-grid">
                    <section className="pc-card">
                        <div className="pc-q">
                            <div className="pc-label"><span className="n">۱</span>روزی حدوداً چند تا مشتری داری؟</div>
                            <Stepper value={customers} unit="مشتری در روز" step={1} min={cMin} max={Math.min(cMax, 100)} onChange={setCustomers} />
                            <div className="pc-chips">
                                {[3, 5, 10, 20].map((n) => (
                                    <button key={n} type="button" className={n === customers ? 'on' : ''} onClick={() => setCustomers(n)}>{fa(n)}</button>
                                ))}
                            </div>
                        </div>

                        <div className="pc-q">
                            <div className="pc-label"><span className="n">۲</span>هر سرویسی که می‌فروشی معمولاً چند گیگه؟</div>
                            <Stepper value={gb} unit="گیگ" step={5} min={gMin} max={Math.min(gMax, 300)} onChange={(v) => { setGb(v); setPriceK(null) }} />
                            <div className="pc-chips">
                                {[20, 30, 50, 100].map((n) => (
                                    <button key={n} type="button" className={n === gb ? 'on' : ''} onClick={() => { setGb(n); setPriceK(null) }}>{fa(n)} گیگ</button>
                                ))}
                            </div>
                            <div className="pc-hint">قیمت خریدش از نکسرا: <b>{fa(r.serviceCost)} تومان</b></div>
                        </div>

                        <div className="pc-q">
                            <div className="pc-label"><span className="n">۳</span>این سرویس رو چند می‌فروشی؟</div>
                            <Stepper
                                value={price / 1000} unit="هزار تومان" step={10} min={pMin} max={Math.min(pMax, 2000)}
                                onChange={setPriceK}
                            />
                            <div className="pc-hint">سود تو از هر سرویس: <b>{fa(r.per)} تومان</b></div>
                            {loss && <div className="pc-warn">با این قیمت ضرر می‌کنی؛ قیمت فروش رو بالاتر ببر.</div>}
                        </div>

                        <div className="pc-q">
                            <div className="pc-label"><span className="n">۴</span>ربات فروش اختصاصی هم می‌خوای؟</div>
                            <div className="pc-yesno">
                                <button type="button" className={bot === true ? 'on' : ''} onClick={() => setBot(true)}>✅ آره، ربات می‌خوام</button>
                                <button type="button" className={bot === false ? 'on' : ''} onClick={() => setBot(false)}>فعلاً نه</button>
                            </div>
                            <div className="pc-hint">یه ربات تلگرام با اسم خودت که ۲۴ ساعته می‌فروشه، رسید کارت‌به‌کارت رو خودکار تأیید می‌کنه و سرویس رو همون لحظه تحویل می‌ده.</div>
                            <div className="pc-gift">
                                🎁 اگه شارژ اولیه‌ات بالای <b>{fa(freeGb)} گیگ</b> باشه، راه‌اندازی ربات کاملاً رایگانه، ماه اولش هم رایگانه، و بعدش هم اگه استفاده‌ات از ربات خوب باشه رایگان می‌مونه.
                            </div>
                        </div>
                    </section>

                    <aside className="pc-card pc-res" id="pc-result">
                        <div className="k">سود خالص ماهانه‌ی تو با {fa(customers)} مشتری در روز</div>
                        <div className="pc-big">{loss ? '—' : fa(r.profit)}</div>
                        <div className="pc-unit">تومان</div>
                        <div className="pc-rows">
                            <div>سرویس در ماه<b>{fa(r.services)}</b></div>
                            <div>فروش ماهانه<b>{shortToman(r.revenue)} تومان</b></div>
                            <div>حجم موردنیاز<b>{fa(r.volume)} گیگ</b></div>
                            <div>خرید حجم از نکسرا<b className="neg">{shortToman(r.cost)} تومان</b></div>
                        </div>
                        {bot === true && (
                            <div className="pc-bot">
                                {r.freeDays <= days
                                    ? <>🤖 ربات فروش اختصاصی: <b>رایگان</b> — با شارژ اولیه‌ی {fa(freeGb)} گیگ (حدود {fa(r.freeDays)} روز فروش خودت).</>
                                    : <>🤖 با شارژ اولیه‌ی بالای {fa(freeGb)} گیگ، ربات اختصاصی و ماه اولش رایگانه.</>}
                            </div>
                        )}
                        <a className={loss ? 'pc-cta off' : 'pc-cta'} href={link} target="_blank" rel="noopener noreferrer">
                            🤝 درخواست همکاری
                        </a>
                        <div className="pc-note">
                            ربات نکسرا در تلگرام باز می‌شه و فرم همکاری با همین عددها شروع می‌شه.
                            <br />اعداد بر اساس ورودی شما و تعرفه‌ی امروز نکسرا است.
                        </div>
                    </aside>
                </div>
            </div>
            <a className={resultInView ? 'pc-mini hide' : 'pc-mini'} href="#pc-result">
                <span>سود خالص ماهانه</span>
                <b>{loss ? '—' : `${fa(r.profit)} تومان`}</b>
            </a>
        </div>
    )
}
