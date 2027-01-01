import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, Lock, LogOut, ShieldCheck, WifiOff } from 'lucide-react'
import { getEdgeStatus, type EdgeStatus } from '@/lib/edge'
import { logout } from '@/lib/auth'
import { translate } from '@/lib/errors'

const styles = `
.nx-hub{position:relative;min-height:100vh;overflow:hidden;background:hsl(var(--background));color:hsl(var(--foreground));
  background-image:radial-gradient(ellipse 70% 50% at 50% -10%, hsl(var(--brand-blue) / .12), transparent 62%)}
.nx-hub-aurora{position:absolute;border-radius:50%;filter:blur(80px);pointer-events:none;will-change:transform}
.nx-hub-a1{width:46vw;height:46vw;min-width:360px;min-height:360px;top:-16%;left:-10%;
  background:radial-gradient(circle, hsl(var(--brand-blue) / .55), transparent 70%);animation:nx-hub-d1 24s ease-in-out infinite alternate}
.nx-hub-a2{width:40vw;height:40vw;min-width:300px;min-height:300px;bottom:-18%;right:-8%;
  background:radial-gradient(circle, hsl(205 90% 60% / .42), transparent 70%);animation:nx-hub-d2 30s ease-in-out infinite alternate}
@keyframes nx-hub-d1{to{transform:translate3d(8vw,6vh,0) scale(1.12)}}
@keyframes nx-hub-d2{to{transform:translate3d(-7vw,-5vh,0) scale(.94)}}

.nx-hub-avatar{position:relative;display:grid;place-items:center;width:76px;height:76px;border-radius:26px;color:#fff;
  font-size:32px;font-weight:900;letter-spacing:-.02em;
  background:radial-gradient(circle at 30% 25%, rgba(255,255,255,.35), transparent 55%),
             linear-gradient(145deg, hsl(var(--brand-blue)), hsl(230 70% 45%));
  box-shadow:0 14px 34px hsl(var(--brand-blue) / .35), inset 0 1px 0 rgba(255,255,255,.35)}
.nx-hub-avatar::before{content:"";position:absolute;inset:-7px;border-radius:32px;border:1.5px solid hsl(var(--brand-blue) / .22)}
.nx-hub-avatar::after{content:"";position:absolute;inset:-7px;border-radius:32px;border:1.5px solid hsl(var(--brand-blue) / .5);
  animation:nx-hub-halo 3s ease-out infinite}
@keyframes nx-hub-halo{0%{opacity:.7;transform:scale(.92)}100%{opacity:0;transform:scale(1.18)}}
@media (min-width:640px){.nx-hub-avatar{width:88px;height:88px;font-size:38px;border-radius:30px}}
.nx-hub-rise{animation:nx-hub-rise .55s cubic-bezier(.2,.8,.2,1) both}
@keyframes nx-hub-rise{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}

.nx-hub-card{position:relative;overflow:hidden;border-radius:1.75rem;text-align:right;
  transition:transform .22s cubic-bezier(.2,.8,.2,1), box-shadow .22s ease}
.nx-hub-card:not(:disabled):hover{transform:translateY(-4px)}
.nx-hub-card:not(:disabled):active{transform:translateY(-1px)}
.nx-hub-card:focus-visible{outline:3px solid hsl(var(--brand-blue) / .5);outline-offset:3px}

/* Chat: the way in that always works, so it is the one that stands out. */
.nx-hub-chat{color:#fff;
  background:radial-gradient(ellipse 80% 90% at 0% 0%, rgba(255,255,255,.22), transparent 60%),
             linear-gradient(140deg, hsl(var(--brand-blue)) 0%, hsl(222 80% 50%) 60%, hsl(230 70% 42%) 100%);
  box-shadow:0 22px 50px hsl(var(--brand-blue) / .35)}
.nx-hub-chat:not(:disabled):hover{box-shadow:0 28px 60px hsl(var(--brand-blue) / .45)}

.nx-hub-panel{background:var(--surface-gradient);border:1px solid hsl(var(--border));
  box-shadow:inset 0 1px 0 0 var(--surface-highlight), var(--surface-shadow)}
.nx-hub-panel:not(:disabled):hover{box-shadow:inset 0 1px 0 0 var(--surface-highlight), var(--surface-shadow-hover)}
.nx-hub-panel:disabled{cursor:not-allowed}
.nx-hub-panel:disabled .nx-hub-art{filter:grayscale(1);opacity:.45}

/* The art: SVG parts move around their own centre. */
.nx-hub-art *{transform-box:fill-box}
/* Chat: the first bubble writes its lines, the second one types. */
.nx-hub-b1{transform-origin:10% 100%;animation:nx-hub-pop .6s cubic-bezier(.3,1.6,.5,1) .2s both, nx-hub-float 5s ease-in-out .8s infinite}
.nx-hub-b2{transform-origin:90% 100%;animation:nx-hub-pop .6s cubic-bezier(.3,1.6,.5,1) .55s both, nx-hub-float 5s ease-in-out -1.7s infinite}
@keyframes nx-hub-pop{from{opacity:0;transform:scale(.4)}to{opacity:1;transform:scale(1)}}
@keyframes nx-hub-float{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-5px) rotate(-1.5deg)}}
.nx-hub-line{transform-origin:100% 50%;animation:nx-hub-write 4.2s ease-in-out infinite}
.nx-hub-line.l2{animation-delay:.35s}
@keyframes nx-hub-write{0%,8%{transform:scaleX(0)}30%,82%{transform:scaleX(1)}96%,100%{transform:scaleX(0)}}
.nx-hub-dot{transform-origin:50% 50%;animation:nx-hub-hop 1.2s ease-in-out infinite}
.nx-hub-dot.d2{animation-delay:.15s}.nx-hub-dot.d3{animation-delay:.3s}
@keyframes nx-hub-hop{0%,60%,100%{transform:translateY(0);opacity:.55}30%{transform:translateY(-6px);opacity:1}}
.nx-hub-ping{transform-origin:50% 50%;animation:nx-hub-ping 4.2s ease-out infinite}
@keyframes nx-hub-ping{0%,55%{transform:scale(0);opacity:0}62%{transform:scale(1.15);opacity:1}70%,88%{transform:scale(1);opacity:1}100%{transform:scale(0);opacity:0}}

/* Panel: the chart draws itself, the last point pulses, the tiles fill. */
.nx-hub-chart{stroke-dasharray:150;animation:nx-hub-draw 4.5s ease-in-out infinite}
@keyframes nx-hub-draw{0%{stroke-dashoffset:150}45%,85%{stroke-dashoffset:0}100%{stroke-dashoffset:-150}}
.nx-hub-area{animation:nx-hub-area 4.5s ease-in-out infinite}
@keyframes nx-hub-area{0%,20%{opacity:0}50%,80%{opacity:1}100%{opacity:0}}
.nx-hub-point{transform-origin:50% 50%;animation:nx-hub-point 4.5s ease-in-out infinite}
@keyframes nx-hub-point{0%,40%{transform:scale(0)}50%{transform:scale(1.3)}56%,85%{transform:scale(1)}100%{transform:scale(0)}}
.nx-hub-ring{transform-origin:50% 50%;animation:nx-hub-ring2 1.5s ease-out infinite}
@keyframes nx-hub-ring2{0%{transform:scale(.6);opacity:.7}100%{transform:scale(2.4);opacity:0}}
.nx-hub-bar{transform-origin:50% 100%;animation:nx-hub-bar 4.5s ease-in-out infinite}
.nx-hub-bar.r2{animation-delay:.15s}.nx-hub-bar.r3{animation-delay:.3s}
@keyframes nx-hub-bar{0%,10%{transform:scaleY(.25)}40%,85%{transform:scaleY(1)}100%{transform:scaleY(.25)}}
.nx-hub-tile{animation:nx-hub-tile 3s ease-in-out infinite}
@keyframes nx-hub-tile{0%,100%{opacity:.6}50%{opacity:1}}
.nx-hub-panel:disabled .nx-hub-art *{animation:none!important}
.nx-hub-panel:disabled .nx-hub-chart{stroke-dasharray:none}
.nx-hub-panel:disabled .nx-hub-area,.nx-hub-panel:disabled .nx-hub-ring{opacity:0}

.nx-hub-pulse{position:relative}
.nx-hub-pulse::after{content:"";position:absolute;inset:-4px;border-radius:999px;border:2px solid currentColor;opacity:0;
  animation:nx-hub-ring 2s ease-out infinite}
@keyframes nx-hub-ring{0%{opacity:.6;transform:scale(.6)}100%{opacity:0;transform:scale(1.6)}}
.nx-hub-go{transition:transform .2s ease}
.nx-hub-card:not(:disabled):hover .nx-hub-go{transform:translateX(-4px)}

@media (prefers-reduced-motion:reduce){
  .nx-hub-aurora,.nx-hub-rise,.nx-hub-art *,.nx-hub-pulse::after,.nx-hub-avatar::after{animation:none!important}
  .nx-hub-chart{stroke-dasharray:none}
}
`

function greeting(): string {
    const h = new Date().getHours()
    if (h >= 5 && h < 12) return 'صبح بخیر'
    if (h >= 12 && h < 16) return 'ظهر بخیر'
    if (h >= 16 && h < 20) return 'عصر بخیر'
    return 'شب بخیر'
}

/** Two chat bubbles: one writes its lines, the other is typing. */
function ChatArt() {
    return (
        <svg viewBox="0 0 150 110" className="nx-hub-art h-[76px] w-[104px] shrink-0 overflow-visible sm:h-[92px] sm:w-[126px]" aria-hidden="true">
            <g className="nx-hub-b1">
                <rect x="6" y="8" width="92" height="44" rx="18" fill="rgba(255,255,255,.95)" />
                <path d="M22 50 L16 64 L34 51 Z" fill="rgba(255,255,255,.95)" />
                <rect className="nx-hub-line" x="20" y="22" width="52" height="6" rx="3" fill="hsl(222 80% 55% / .4)" />
                <rect className="nx-hub-line l2" x="38" y="33" width="34" height="6" rx="3" fill="hsl(222 80% 55% / .22)" />
                <g className="nx-hub-ping">
                    <circle cx="94" cy="11" r="8" fill="#f43f5e" stroke="#fff" strokeWidth="2.5" />
                </g>
            </g>
            <g className="nx-hub-b2">
                <rect x="58" y="56" width="86" height="42" rx="18" fill="rgba(255,255,255,.24)" stroke="rgba(255,255,255,.45)" />
                <path d="M128 96 L136 108 L118 97 Z" fill="rgba(255,255,255,.24)" />
                <circle className="nx-hub-dot" cx="86" cy="77" r="4.5" fill="#fff" />
                <circle className="nx-hub-dot d2" cx="101" cy="77" r="4.5" fill="#fff" />
                <circle className="nx-hub-dot d3" cx="116" cy="77" r="4.5" fill="#fff" />
            </g>
        </svg>
    )
}

/** A small dashboard: bars that fill and a chart that draws itself. */
function PanelArt() {
    return (
        <svg viewBox="0 0 150 110" className="nx-hub-art h-[76px] w-[104px] shrink-0 overflow-visible sm:h-[92px] sm:w-[126px]" aria-hidden="true">
            <defs>
                <linearGradient id="nx-hub-area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="hsl(var(--brand-blue))" stopOpacity=".28" />
                    <stop offset="1" stopColor="hsl(var(--brand-blue))" stopOpacity="0" />
                </linearGradient>
            </defs>
            <rect x="8" y="8" width="134" height="94" rx="16" fill="hsl(var(--brand-blue) / .08)" stroke="hsl(var(--brand-blue) / .25)" />
            <rect className="nx-hub-tile" x="20" y="20" width="50" height="26" rx="8" fill="hsl(var(--brand-blue) / .16)" />
            <rect className="nx-hub-bar" x="28" y="30" width="6" height="10" rx="2" fill="hsl(var(--brand-blue) / .7)" />
            <rect className="nx-hub-bar r2" x="38" y="26" width="6" height="14" rx="2" fill="hsl(var(--brand-blue) / .7)" />
            <rect className="nx-hub-bar r3" x="48" y="28" width="6" height="12" rx="2" fill="hsl(var(--brand-blue) / .7)" />
            <rect x="78" y="20" width="52" height="26" rx="8" fill="hsl(var(--foreground) / .07)" />
            <rect className="nx-hub-tile" x="86" y="28" width="30" height="5" rx="2.5" fill="hsl(var(--foreground) / .18)" style={{ animationDelay: '-1.5s' }} />
            <rect x="86" y="36" width="18" height="4" rx="2" fill="hsl(var(--foreground) / .1)" />
            <path className="nx-hub-area" d="M22 86 L44 70 L62 76 L86 58 L106 64 L128 52 L128 94 L22 94 Z" fill="url(#nx-hub-area)" />
            <path className="nx-hub-chart" d="M22 86 L44 70 L62 76 L86 58 L106 64 L128 52" fill="none" stroke="hsl(var(--brand-blue))" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" pathLength={150} />
            <circle className="nx-hub-ring" cx="128" cy="52" r="5" fill="none" stroke="hsl(var(--brand-blue))" strokeWidth="2" />
            <circle className="nx-hub-point" cx="128" cy="52" r="5" fill="hsl(var(--brand-blue))" />
        </svg>
    )
}

/** Where an admin lands after signing in through the edge: the chat with
 * support, or the panel. While the panel abroad can't be reached, only the
 * chat opens. */
export default function HubPage() {
    const navigate = useNavigate()
    const [status, setStatus] = useState<EdgeStatus | null | undefined>(undefined)

    useEffect(() => {
        let live = true
        const load = () => getEdgeStatus(true).then((s) => live && setStatus(s))
        load()
        const t = setInterval(load, 15000)
        return () => {
            live = false
            clearInterval(t)
        }
    }, [])

    if (status === undefined) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-background">
                <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
            </div>
        )
    }
    if (!status || !status.me?.can_chat) return <Navigate to="/" replace />

    const superadmin = status.me.role === 'superadmin'
    const unread = status.unread || 0
    const panelUp = status.upstream
    // Locked in the panel (an unpaid invoice): signed in here for the chat only.
    const locked = !!status.me.suspended
    const lockedText = locked
        ? translate(status.me.suspended_message || 'Your panel has been suspended. Contact support.')
        : ''
    const canPanel = panelUp && !locked
    const pill = locked
        ? { cls: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300', dot: 'bg-rose-500 text-rose-500', text: 'پنل شما مسدود است؛ چت با پشتیبانی باز است' }
        : panelUp
          ? { cls: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', dot: 'bg-emerald-500 text-emerald-500', text: 'همه چیز وصل است' }
          : { cls: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300', dot: 'bg-amber-500 text-amber-500', text: 'ارتباط با پنل قطع است؛ چت فعال است' }

    return (
        <div className="nx-hub" dir="rtl">
            <style>{styles}</style>
            <div className="nx-hub-aurora nx-hub-a1" aria-hidden="true" />
            <div className="nx-hub-aurora nx-hub-a2" aria-hidden="true" />

            <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-[760px] flex-col px-5 pb-8 pt-8 sm:pt-16">
                <header className="nx-hub-rise flex flex-col items-center text-center">
                    <div className="nx-hub-avatar" aria-hidden="true">
                        <span>{status.me.username.slice(0, 1).toUpperCase()}</span>
                    </div>
                    <h1 className="mt-5 text-[24px] font-black leading-tight sm:text-[32px]">
                        {greeting()}، <span dir="ltr">{status.me.username}</span>
                    </h1>
                    <p className="mt-2 text-[15px] text-muted-foreground">از کجا شروع کنیم؟</p>
                    <span className={`mt-5 inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold ${pill.cls}`}>
                        <span className={`nx-hub-pulse h-2 w-2 rounded-full ${pill.dot}`} />
                        {pill.text}
                    </span>
                </header>

                <main className="mt-9 grid gap-4 sm:grid-cols-[1.15fr_1fr] sm:gap-5">
                    <button
                        onClick={() => navigate('/chat')}
                        className="nx-hub-card nx-hub-chat nx-hub-rise flex min-h-[200px] flex-col p-5 sm:min-h-[230px] sm:p-7"
                        style={{ animationDelay: '.08s' }}
                    >
                        <div className="flex items-start justify-between">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-[11px] font-bold backdrop-blur">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                همیشه در دسترس
                            </span>
                            {unread > 0 && (
                                <span className="min-w-[30px] rounded-full bg-white px-2.5 py-1 text-center text-xs font-black text-[hsl(var(--brand-blue))] shadow-lg">
                                    {unread.toLocaleString('fa-IR')} پیام تازه
                                </span>
                            )}
                        </div>
                        <div className="mt-3 flex flex-1 items-end justify-between gap-3">
                            <div>
                                <div className="text-[22px] font-black leading-tight">
                                    {superadmin ? 'پیام‌های همکاران' : 'چت با پشتیبانی'}
                                </div>
                                <p className="mt-2 max-w-[230px] text-[13.5px] leading-6 text-white/85">
                                    {superadmin
                                        ? 'گفتگو با همکاران و پیام همگانی به همه'
                                        : locked
                                          ? 'برای رفع مسدودی و پرداخت، همین‌جا با پشتیبانی گفتگو کنید.'
                                          : 'حتی وقتی اینترنت بین‌الملل قطع است، همین‌جا جواب می‌گیرید.'}
                                </p>
                            </div>
                            <ChatArt />
                        </div>
                        <div className="mt-5 flex items-center justify-between border-t border-white/20 pt-4 text-sm font-black">
                            <span>{superadmin ? 'باز کردن صندوق پیام' : 'شروع گفتگو'}</span>
                            <ArrowLeft className="nx-hub-go h-5 w-5" />
                        </div>
                    </button>

                    <button
                        onClick={() => canPanel && navigate('/')}
                        disabled={!canPanel}
                        className="nx-hub-card nx-hub-panel nx-hub-rise flex min-h-[200px] flex-col p-5 sm:min-h-[230px] sm:p-7"
                        style={{ animationDelay: '.16s' }}
                    >
                        <div className="flex items-start justify-between">
                            <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
                                    locked
                                        ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                                        : panelUp
                                          ? 'bg-[hsl(var(--brand-blue)/.1)] text-[hsl(var(--brand-blue))]'
                                          : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                }`}
                            >
                                {locked ? (
                                    <><Lock className="h-3.5 w-3.5" /> مسدود</>
                                ) : panelUp ? (
                                    'آماده'
                                ) : (
                                    <><WifiOff className="h-3.5 w-3.5" /> فعلاً در دسترس نیست</>
                                )}
                            </span>
                        </div>
                        <div className="mt-3 flex flex-1 items-end justify-between gap-3">
                            <div>
                                <div className="text-[22px] font-black leading-tight">ورود به پنل</div>
                                <p className="mt-2 max-w-[240px] text-[13.5px] leading-6 text-muted-foreground">
                                    {locked
                                        ? lockedText
                                        : panelUp
                                          ? 'کاربران، حجم، سرورها و گزارش‌ها'
                                          : 'تا برقراری دوباره ارتباط، از چت استفاده کنید.'}
                                </p>
                            </div>
                            <PanelArt />
                        </div>
                        <div className="mt-5 flex items-center justify-between border-t pt-4 text-sm font-black">
                            <span className={canPanel ? '' : 'text-muted-foreground'}>
                                {locked ? 'بعد از رفع مسدودی باز می‌شود' : panelUp ? 'ورود' : 'منتظر اتصال…'}
                            </span>
                            {canPanel && <ArrowLeft className="nx-hub-go h-5 w-5" />}
                        </div>
                    </button>
                </main>

                <footer className="nx-hub-rise mt-auto flex items-center justify-center pt-10" style={{ animationDelay: '.24s' }}>
                    <button
                        onClick={logout}
                        className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-muted-foreground transition hover:bg-foreground/5 hover:text-foreground"
                    >
                        <LogOut className="h-3.5 w-3.5" />
                        خروج از حساب
                    </button>
                </footer>
            </div>
        </div>
    )
}
