import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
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
 * One question a slide (customers a day, GB a service, sale price, sales bot),
 * then the monthly profit counts up on its own screen. There the numbers stay
 * open to change: tap one and the profit follows it.
 */

const styles = `
.pc-root{min-height:100vh;min-height:100dvh;background:#fff;color:#111827;padding:32px 22px 40px;-webkit-font-smoothing:antialiased;display:flex;flex-direction:column}
.pc-wrap{width:100%;max-width:560px;margin:0 auto;flex:1;display:flex;flex-direction:column}
.pc-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:40px}
.pc-top img{height:20px;width:auto}
.pc-top a{display:inline-flex;align-items:center;gap:8px;font-size:15px;font-weight:600;color:#1e3a8a;text-decoration:none}
.pc-top a:hover{color:#2f6de4}
.pc-stage{flex:1;display:flex;flex-direction:column}

/* slides come in from the side they are heading to */
@keyframes pc-fwd{from{opacity:0;transform:translateX(-36px)}to{opacity:1;transform:none}}
@keyframes pc-back{from{opacity:0;transform:translateX(36px)}to{opacity:1;transform:none}}
@keyframes pc-rise{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
.pc-slide{flex:1;display:flex;flex-direction:column}
.pc-slide.fwd{animation:pc-fwd .32s cubic-bezier(.2,.7,.2,1)}
.pc-slide.back{animation:pc-back .32s cubic-bezier(.2,.7,.2,1)}
.pc-slide.rise{animation:pc-rise .45s cubic-bezier(.2,.7,.2,1)}
@media (prefers-reduced-motion:reduce){.pc-slide.fwd,.pc-slide.back,.pc-slide.rise{animation:none}}

/* intro */
.pc-intro{flex:1;display:flex;flex-direction:column;justify-content:center;padding-bottom:40px}
.pc-intro h1{font-size:clamp(30px,7vw,44px);font-weight:900;line-height:1.5;letter-spacing:-.01em}
.pc-intro h1 em{font-style:normal;color:#2f6de4}
.pc-intro p{margin-top:14px;font-size:17px;color:#4b5563;line-height:1.9}
.pc-intro .pc-btn{margin-top:36px}
.pc-intro small{display:block;margin-top:14px;font-size:14px;color:#6b7280;text-align:center}

/* progress */
.pc-prog{display:flex;align-items:center;gap:14px;margin-bottom:34px}
.pc-prog .bars{flex:1;display:flex;gap:6px}
.pc-prog .bars i{flex:1;height:5px;border-radius:99px;background:#e3e8f0;transition:background .3s}
.pc-prog .bars i.on{background:#2f6de4}
.pc-prog span{font-size:14px;color:#6b7280;white-space:nowrap}

/* question */
.pc-ask{font-size:clamp(22px,5.4vw,28px);font-weight:900;line-height:1.6}
.pc-sub{margin-top:8px;font-size:15px;color:#6b7280;line-height:1.9}
.pc-dial{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-top:40px}
.pc-dial .v{text-align:center;flex:1}
.pc-dial .v b{display:block;font-size:clamp(56px,15vw,76px);font-weight:900;line-height:1.1}
.pc-dial .v span{display:block;margin-top:6px;font-size:16px;color:#4b5563}
.pc-round{width:58px;height:58px;flex:none;border-radius:50%;border:1px solid #d7dde6;background:#fff;font-size:26px;line-height:1;color:#111827;cursor:pointer;font-family:inherit;transition:background .15s,border-color .15s}
.pc-round:hover{background:#f3f6fb;border-color:#c5cedb}
.pc-round:disabled{opacity:.35;cursor:default}

.pc-range{-webkit-appearance:none;appearance:none;width:100%;height:4px;margin:32px 0 6px;border-radius:99px;outline:none;
  background:linear-gradient(to left,#2f6de4 var(--p),#e3e8f0 var(--p))}
.pc-range::-webkit-slider-thumb{-webkit-appearance:none;width:26px;height:26px;border-radius:50%;background:#2f6de4;border:4px solid #fff;box-shadow:0 0 0 2px #2f6de4;cursor:pointer}
.pc-range::-moz-range-thumb{width:18px;height:18px;border-radius:50%;background:#2f6de4;border:4px solid #fff;box-shadow:0 0 0 2px #2f6de4;cursor:pointer}

.pc-chips{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:22px}
.pc-chips button{font-family:inherit;font-size:15px;min-width:60px;padding:10px 16px;border-radius:12px;border:0;background:#f1f4f8;color:#374151;cursor:pointer}
.pc-chips button:hover{background:#e7ecf3}
.pc-chips button.on{background:#0f172a;color:#fff;font-weight:700}
.pc-hint{margin-top:24px;text-align:center;font-size:15px;color:#4b5563}
.pc-hint b{color:#111827;font-weight:800}
.pc-warn{margin-top:12px;text-align:center;font-size:14px;color:#dc2626;font-weight:700}

/* bot question */
.pc-opts{display:flex;flex-direction:column;gap:12px;margin-top:30px}
.pc-opt{display:flex;gap:14px;align-items:flex-start;text-align:right;font-family:inherit;padding:18px;border-radius:16px;border:1.5px solid #e1e6ee;background:#fff;cursor:pointer;transition:border-color .15s,background .15s;color:#111827}
.pc-opt:hover{border-color:#c5cedb}
.pc-opt.on{border-color:#2f6de4;background:#f5f8fe}
.pc-opt .dot{width:22px;height:22px;flex:none;margin-top:3px;border-radius:50%;border:2px solid #c5cedb;position:relative}
.pc-opt.on .dot{border-color:#2f6de4}
.pc-opt.on .dot::after{content:"";position:absolute;inset:4px;border-radius:50%;background:#2f6de4}
.pc-opt b{display:block;font-size:17px;font-weight:800}
.pc-opt span{display:block;margin-top:6px;font-size:14px;color:#4b5563;line-height:1.9}
.pc-perks{margin-top:10px;display:flex;flex-direction:column;gap:4px}
.pc-perks div{font-size:14px;color:#374151;display:flex;gap:8px;align-items:center}
.pc-perks div::before{content:"";width:6px;height:6px;border-radius:50%;background:#2f6de4;flex:none}

/* nav */
.pc-nav{margin-top:auto;padding-top:36px;display:flex;gap:10px;align-items:center}
.pc-btn{display:block;width:100%;text-align:center;text-decoration:none;font-family:inherit;font-weight:800;font-size:17px;padding:16px;border-radius:14px;border:0;color:#fff;background:#2f6de4;cursor:pointer;transition:background .15s}
.pc-btn:hover{background:#2a5fcc}
.pc-btn:disabled,.pc-btn.off{opacity:.45;pointer-events:none}
.pc-ghost{flex:none;font-family:inherit;font-size:16px;font-weight:700;padding:16px 18px;border-radius:14px;border:0;background:#f1f4f8;color:#374151;cursor:pointer}
.pc-ghost:hover{background:#e7ecf3}

/* result */
.pc-res .k{font-size:17px;color:#4b5563}
.pc-res .who{font-size:clamp(24px,6vw,30px);font-weight:900;line-height:1.5}
.pc-sum{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-top:22px}
.pc-sum b{font-size:clamp(44px,12.5vw,68px);font-weight:900;color:#2f6de4;line-height:1.15;font-variant-numeric:tabular-nums}
.pc-sum span{font-size:19px;font-weight:800}
.pc-ticks{display:flex;gap:3px;height:44px;margin-top:26px}
.pc-ticks i{flex:1;border-radius:99px;background:#d3def7;transition:background .25s}
.pc-ticks i.on{background:#2f6de4}
.pc-share{display:flex;justify-content:space-between;gap:12px;margin-top:12px;font-size:14px;color:#4b5563}
.pc-share b{color:#111827;font-weight:800}
.pc-stats{display:grid;grid-template-columns:repeat(3,1fr);margin-top:28px;border-top:1px solid #e5e9f0;border-bottom:1px solid #e5e9f0}
.pc-stats div{padding:18px 6px;text-align:center}
.pc-stats div + div{border-right:1px solid #e5e9f0}
.pc-stats b{display:block;font-size:clamp(18px,4.6vw,22px);font-weight:900}
.pc-stats span{display:block;margin-top:4px;font-size:13px;color:#6b7280}
.pc-botline{display:flex;gap:10px;align-items:center;margin-top:20px;font-size:15px;font-weight:800}
.pc-botline svg{flex:none}
.pc-botline.dim{font-weight:600;color:#6b7280}
.pc-note{margin-top:6px;font-size:13px;color:#6b7280}

.pc-edit{margin-top:30px}
.pc-edit > .t{font-size:15px;color:#4b5563;margin-bottom:12px}
.pc-pills{display:flex;gap:8px;flex-wrap:wrap}
.pc-pill{font-family:inherit;font-size:15px;font-weight:700;padding:10px 14px;border-radius:12px;border:1.5px solid #e1e6ee;background:#fff;color:#111827;cursor:pointer;display:inline-flex;gap:6px;align-items:center}
.pc-pill:hover{border-color:#c5cedb}
.pc-pill.on{border-color:#2f6de4;background:#f5f8fe;color:#1e4fc0}
.pc-pill svg{opacity:.55}
.pc-tune{margin-top:14px;padding:18px;border-radius:16px;background:#f7f9fc}
.pc-tune .row{display:flex;align-items:center;justify-content:space-between;gap:12px}
.pc-tune .row b{font-size:30px;font-weight:900}
.pc-tune .row span{font-size:15px;color:#4b5563;margin-right:8px}
.pc-tune .pc-round{width:46px;height:46px;font-size:22px}
.pc-tune .pc-range{margin:20px 0 2px}
.pc-tune .pc-hint{margin-top:12px}
.pc-tune.bot .row b{font-size:17px}
.pc-switch{position:relative;width:60px;height:34px;flex:none;border-radius:99px;border:0;background:#d7dde6;cursor:pointer;transition:background .2s}
.pc-switch::after{content:"";position:absolute;top:4px;right:4px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform .2s}
.pc-switch.on{background:#2f6de4}
.pc-switch.on::after{transform:translateX(-26px)}
.pc-res .pc-btn{margin-top:30px}
.pc-again{display:block;margin:16px auto 0;font-family:inherit;font-size:15px;font-weight:700;color:#4b5563;background:none;border:0;cursor:pointer}
.pc-again:hover{color:#2f6de4}

.pc-empty{max-width:440px;margin:80px auto;text-align:center}
.pc-empty img{height:20px;margin:0 auto}
.pc-empty p{margin:20px 0 24px;color:#4b5563;line-height:1.9}
.pc-empty a{font-weight:700;color:#2f6de4}

@media (min-width:700px){
  .pc-root{padding:44px 32px 56px}
  .pc-top{margin-bottom:56px}
  .pc-nav{margin-top:56px}
}
`

const fa = (n: number) => Math.round(n).toLocaleString('fa-IR')
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

function shortToman(n: number): string {
    if (Math.abs(n) >= 1e9) return `${(Math.round(n / 1e8) / 10).toLocaleString('fa-IR')} میلیارد`
    if (Math.abs(n) >= 1e6) return `${(Math.round(n / 1e5) / 10).toLocaleString('fa-IR')} میلیون`
    return `${fa(n / 1000)} هزار`
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** A number that runs to its target instead of jumping; `from` restarts it there. */
function useRunningNumber(target: number, from: number | null): number {
    const [shown, setShown] = useState(from ?? target)
    const shownRef = useRef(from ?? target) // the value on screen, for the next run to start from

    useEffect(() => {
        const show = (v: number) => { shownRef.current = v; setShown(v) }
        const start = from ?? shownRef.current
        if (reducedMotion() || start === target) {
            show(target)
            return
        }
        const dur = from !== null ? 1100 : 380
        const t0 = performance.now()
        let raf = 0
        const tick = (t: number) => {
            const k = Math.min(1, (t - t0) / dur)
            const e = 1 - Math.pow(1 - k, 3)
            show(start + (target - start) * e)
            if (k < 1) raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(raf)
    }, [target, from])

    return shown
}

function Arrow() {
    return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5M11 6l-6 6 6 6" />
        </svg>
    )
}

function Pen() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 20h4L19 9l-4-4L4 16v4z" />
        </svg>
    )
}

function Check({ color = '#2f6de4' }: { color?: string }) {
    return (
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="11" fill={color} />
            <path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    )
}

function Range({ value, min, max, step, onChange }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
    const pct = max > min ? ((clamp(value, min, max) - min) / (max - min)) * 100 : 0
    return (
        <input
            className="pc-range" type="range" dir="rtl" min={min} max={max} step={step} value={clamp(value, min, max)}
            style={{ '--p': `${pct}%` } as CSSProperties}
            onChange={(e) => onChange(Number(e.target.value))}
        />
    )
}

/** One number: big in the middle, − on the right and + on the left (as the slider runs), presets under it. */
function Dial({ value, unit, step, min, max, sliderMax, presets, presetLabel, onChange, children }: {
    value: number; unit: string; step: number; min: number; max: number; sliderMax: number
    presets?: number[]; presetLabel?: (n: number) => string; onChange: (v: number) => void; children?: ReactNode
}) {
    return (
        <>
            <div className="pc-dial">
                <button type="button" className="pc-round" aria-label="کمتر" disabled={value <= min} onClick={() => onChange(clamp(value - step, min, max))}>−</button>
                <div className="v" aria-live="polite"><b>{fa(value)}</b><span>{unit}</span></div>
                <button type="button" className="pc-round" aria-label="بیشتر" disabled={value >= max} onClick={() => onChange(clamp(value + step, min, max))}>+</button>
            </div>
            <Range value={value} min={min} max={sliderMax} step={step} onChange={onChange} />
            {presets && (
                <div className="pc-chips">
                    {presets.map((n) => (
                        <button key={n} type="button" className={n === value ? 'on' : ''} onClick={() => onChange(n)}>
                            {presetLabel ? presetLabel(n) : fa(n)}
                        </button>
                    ))}
                </div>
            )}
            {children}
        </>
    )
}

/** The compact editor under the result. */
function Tune({ value, unit, step, min, max, sliderMax, onChange, children }: {
    value: number; unit: string; step: number; min: number; max: number; sliderMax: number
    onChange: (v: number) => void; children?: ReactNode
}) {
    return (
        <div className="pc-tune">
            <div className="row">
                <button type="button" className="pc-round" aria-label="کمتر" disabled={value <= min} onClick={() => onChange(clamp(value - step, min, max))}>−</button>
                <div><b>{fa(value)}</b><span>{unit}</span></div>
                <button type="button" className="pc-round" aria-label="بیشتر" disabled={value >= max} onClick={() => onChange(clamp(value + step, min, max))}>+</button>
            </div>
            <Range value={value} min={min} max={sliderMax} step={step} onChange={onChange} />
            {children}
        </div>
    )
}

type Step = 0 | 1 | 2 | 3 | 4 | 5 // 0 intro, 1–4 questions, 5 result
type Field = 'customers' | 'gb' | 'price' | 'bot'
const QUESTIONS = 4
const TICKS = 50

export function PartnerCalcPage() {
    const [info, setInfo] = useState<PartnerCalcInfo | null>(null)
    const [step, setStep] = useState<Step>(0)
    const [dir, setDir] = useState<'fwd' | 'back' | 'rise'>('rise')
    const [customers, setCustomers] = useState(5)
    const [gb, setGb] = useState(50)
    const [priceK, setPriceK] = useState<number | null>(null) // null: still the suggested price
    const [bot, setBot] = useState<boolean | null>(null)
    const [editing, setEditing] = useState<Field | null>(null)
    const [revealFrom, setRevealFrom] = useState<number | null>(null)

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
        const profit = revenue - cost
        return {
            services, volume, serviceCost, cost, revenue, profit, per: price - serviceCost,
            share: revenue > 0 ? clamp(Math.round((profit / revenue) * 100), 0, 100) : 0,
            botFreeDays: Math.ceil(freeGb / Math.max(1, customers * gb)),
        }
    }, [customers, gb, ppg, price, days, freeGb])

    const loss = r.per <= 0
    const shownProfit = useRunningNumber(loss ? 0 : r.profit, revealFrom)

    const go = (to: Step) => {
        setDir(to === 5 ? 'rise' : to > step ? 'fwd' : 'back')
        if (to === 5) setRevealFrom(0)
        setEditing(null)
        setStep(to)
        window.scrollTo({ top: 0 })
    }

    // The count-up runs once, on arrival; later changes just glide.
    useEffect(() => {
        if (revealFrom === null) return
        const t = setTimeout(() => setRevealFrom(null), 1150)
        return () => clearTimeout(t)
    }, [revealFrom])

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

    const wantsBot = bot === true
    const link = `https://t.me/${info.bot_username}?start=partner_c${customers}_g${gb}_p${price / 1000}_b${wantsBot ? 1 : 0}`
    const setGbFresh = (v: number) => { setGb(v); setPriceK(null) }
    const progress = (n: number) => (
        <div className="pc-prog">
            <div className="bars">{Array.from({ length: QUESTIONS }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}</div>
            <span>{fa(n)} از {fa(QUESTIONS)}</span>
        </div>
    )
    const nav = (next: ReactNode) => (
        <div className="pc-nav">
            <button type="button" className="pc-ghost" onClick={() => go((step - 1) as Step)}>قبلی</button>
            {next}
        </div>
    )
    const priceHint = (
        <>
            <div className="pc-hint">سود تو از هر سرویس: <b>{fa(r.per)} تومان</b></div>
            {loss && <div className="pc-warn">با این قیمت ضرر می‌کنی؛ قیمت فروش رو بالاتر ببر.</div>}
        </>
    )

    let body: ReactNode
    if (step === 0) {
        body = (
            <div className="pc-intro">
                <h1>اگه همکار <em>نکسرا</em> بشی، ماهی چقدر درمیاری؟</h1>
                <p>چهار تا سؤال کوتاه جواب بده، بر اساس تعرفه‌ی امروز نکسرا سود ماهانه‌ات رو حساب می‌کنیم.</p>
                <button type="button" className="pc-btn" onClick={() => go(1)}>بیا باهم حساب کنیم</button>
                <small>کمتر از یک دقیقه</small>
            </div>
        )
    } else if (step === 1) {
        body = (
            <>
                {progress(1)}
                <div className="pc-ask">روزی حدوداً چند تا مشتری داری؟</div>
                <div className="pc-sub">یه عدد تقریبی کافیه؛ بعداً هم می‌تونی عوضش کنی.</div>
                <Dial value={customers} unit="مشتری در روز" step={1} min={cMin} max={cMax} sliderMax={Math.min(cMax, 100)}
                    presets={[3, 5, 10, 20]} onChange={setCustomers} />
                {nav(<button type="button" className="pc-btn" onClick={() => go(2)}>بعدی</button>)}
            </>
        )
    } else if (step === 2) {
        body = (
            <>
                {progress(2)}
                <div className="pc-ask">هر سرویسی که می‌فروشی معمولاً چند گیگه؟</div>
                <Dial value={gb} unit="گیگ" step={5} min={gMin} max={gMax} sliderMax={Math.min(gMax, 300)}
                    presets={[20, 30, 50, 100]} presetLabel={(n) => `${fa(n)} گیگ`} onChange={setGbFresh}>
                    <div className="pc-hint">قیمت خریدش از نکسرا: <b>{fa(r.serviceCost)} تومان</b></div>
                </Dial>
                {nav(<button type="button" className="pc-btn" onClick={() => go(3)}>بعدی</button>)}
            </>
        )
    } else if (step === 3) {
        body = (
            <>
                {progress(3)}
                <div className="pc-ask">این سرویس {fa(gb)} گیگی رو چند می‌فروشی؟</div>
                <div className="pc-sub">پیشنهاد ما {fa(suggestedK)} هزار تومنه؛ هر قیمتی می‌خوای بذار.</div>
                <Dial value={price / 1000} unit="هزار تومان" step={10} min={pMin} max={pMax} sliderMax={Math.min(pMax, 2000)}
                    onChange={setPriceK}>
                    {priceHint}
                </Dial>
                {nav(<button type="button" className="pc-btn" disabled={loss} onClick={() => go(4)}>بعدی</button>)}
            </>
        )
    } else if (step === 4) {
        body = (
            <>
                {progress(4)}
                <div className="pc-ask">ربات فروش اختصاصی هم می‌خوای؟</div>
                <div className="pc-sub">یه ربات تلگرام با اسم خودت که ۲۴ ساعته می‌فروشه، رسید کارت‌به‌کارت رو خودکار تأیید می‌کنه و سرویس رو همون لحظه تحویل می‌ده.</div>
                <div className="pc-opts" role="radiogroup">
                    <button type="button" role="radio" aria-checked={bot === true} className={bot === true ? 'pc-opt on' : 'pc-opt'} onClick={() => setBot(true)}>
                        <i className="dot" />
                        <div>
                            <b>آره، ربات هم می‌خوام</b>
                            <span>با شارژ اولیه‌ی بالای {fa(freeGb)} گیگ:</span>
                            <div className="pc-perks">
                                <div>راه‌اندازی کاملاً رایگان</div>
                                <div>ماه اول رایگان</div>
                                <div>بعدش هم اگه استفاده‌ات خوب باشه، رایگان می‌مونه</div>
                            </div>
                        </div>
                    </button>
                    <button type="button" role="radio" aria-checked={bot === false} className={bot === false ? 'pc-opt on' : 'pc-opt'} onClick={() => setBot(false)}>
                        <i className="dot" />
                        <div>
                            <b>فعلاً نه</b>
                            <span>هر وقت خواستی می‌تونی اضافه‌ش کنی.</span>
                        </div>
                    </button>
                </div>
                {nav(<button type="button" className="pc-btn" disabled={bot === null} onClick={() => go(5)}>ببین چقدر درمیاری</button>)}
            </>
        )
    } else {
        const on = Math.round((r.share / 100) * TICKS)
        const pill = (f: Field, label: string) => (
            <button type="button" className={editing === f ? 'pc-pill on' : 'pc-pill'} aria-expanded={editing === f}
                onClick={() => setEditing(editing === f ? null : f)}>
                {label}<Pen />
            </button>
        )
        body = (
            <div className="pc-res">
                <div className="who">با {fa(customers)} مشتری در روز</div>
                <div className="k">سود خالص ماهانه‌ی تو</div>
                <div className="pc-sum">
                    <b>{loss ? '—' : fa(shownProfit)}</b>
                    <span>تومان</span>
                </div>

                {!loss && (
                    <>
                        <div className="pc-ticks" aria-hidden="true">
                            {Array.from({ length: TICKS }, (_, i) => <i key={i} className={i < on ? 'on' : ''} />)}
                        </div>
                        <div className="pc-share">
                            <span><b>{fa(r.share)} درصد</b> فروش، سود خودته</span>
                            <span>{fa(100 - r.share)} درصد خرید حجم</span>
                        </div>
                    </>
                )}
                {loss && <div className="pc-warn" style={{ textAlign: 'right' }}>با این قیمت ضرر می‌کنی؛ قیمت فروش رو بالاتر ببر.</div>}

                <div className="pc-stats">
                    <div><b>{fa(r.services)}</b><span>سرویس در ماه</span></div>
                    <div><b>{shortToman(r.revenue)}</b><span>فروش ماهانه</span></div>
                    <div><b>{fa(r.volume)}</b><span>گیگ در ماه</span></div>
                </div>

                {wantsBot ? (
                    <>
                        <div className="pc-botline">
                            <Check />
                            {r.botFreeDays <= days ? 'ربات فروش اختصاصی رایگان' : `ربات اختصاصی با شارژ ${fa(freeGb)} گیگی رایگان`}
                        </div>
                        <div className="pc-note">
                            {r.botFreeDays <= days
                                ? `شارژ اولیه‌ی ${fa(freeGb)} گیگ حدود ${fa(r.botFreeDays)} روز فروش خودته.`
                                : 'بر اساس عددهای خودت و تعرفه‌ی امروز نکسرا'}
                        </div>
                    </>
                ) : (
                    <div className="pc-note" style={{ marginTop: 18 }}>بر اساس عددهای خودت و تعرفه‌ی امروز نکسرا</div>
                )}

                <div className="pc-edit">
                    <div className="t">عددها رو عوض کن، سودت همین‌جا حساب می‌شه:</div>
                    <div className="pc-pills">
                        {pill('customers', `${fa(customers)} مشتری`)}
                        {pill('gb', `${fa(gb)} گیگ`)}
                        {pill('price', `${fa(price / 1000)} هزار تومان`)}
                        {pill('bot', wantsBot ? 'با ربات' : 'بدون ربات')}
                    </div>
                    {editing === 'customers' && (
                        <Tune value={customers} unit="مشتری در روز" step={1} min={cMin} max={cMax} sliderMax={Math.min(cMax, 100)} onChange={setCustomers} />
                    )}
                    {editing === 'gb' && (
                        <Tune value={gb} unit="گیگ" step={5} min={gMin} max={gMax} sliderMax={Math.min(gMax, 300)} onChange={setGbFresh}>
                            <div className="pc-hint">قیمت فروش هم به پیشنهاد ما برگشت: <b>{fa(suggestedK)} هزار تومان</b></div>
                        </Tune>
                    )}
                    {editing === 'price' && (
                        <Tune value={price / 1000} unit="هزار تومان" step={10} min={pMin} max={pMax} sliderMax={Math.min(pMax, 2000)} onChange={setPriceK}>
                            {priceHint}
                        </Tune>
                    )}
                    {editing === 'bot' && (
                        <div className="pc-tune bot">
                            <div className="row">
                                <div><b>ربات فروش اختصاصی</b></div>
                                <button type="button" role="switch" aria-checked={wantsBot} aria-label="ربات فروش اختصاصی"
                                    className={wantsBot ? 'pc-switch on' : 'pc-switch'} onClick={() => setBot(!wantsBot)} />
                            </div>
                            <div className="pc-hint" style={{ textAlign: 'right' }}>راه‌اندازی و ماه اول رایگان، با شارژ اولیه‌ی بالای {fa(freeGb)} گیگ</div>
                        </div>
                    )}
                </div>

                <a className={loss ? 'pc-btn off' : 'pc-btn'} href={link} target="_blank" rel="noopener noreferrer">درخواست همکاری</a>
                <button type="button" className="pc-again" onClick={() => go(1)}>از اول حساب کن</button>
            </div>
        )
    }

    return (
        <div className="pc-root" dir="rtl">
            <style>{styles}</style>
            <div className="pc-wrap">
                <div className="pc-top">
                    <img src={wordmark} alt="Nexra" />
                    <Link to="/login">حساب دارید؟ ورود <Arrow /></Link>
                </div>
                <div className="pc-stage">
                    <div key={step} className={`pc-slide ${dir}`}>{body}</div>
                </div>
            </div>
        </div>
    )
}
