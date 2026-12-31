import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { getUsername, isWhiteLabel } from '@/lib/auth'

// Bump the suffix to show a new notice to everyone again.
const SEEN_KEY = 'nx-notice-sensitive-days-1'

function seenBy(): string[] {
    try {
        return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]') as string[]
    } catch {
        return []
    }
}

function rememberSeen(username: string): void {
    try {
        localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...seenBy(), username])]))
    } catch {
        // Seen again next time; no harm.
    }
}

/** A warning sign that rocks gently, in the place the Yalda card had its
 * pomegranate. */
function WarningSign({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 120 112" className={className} aria-hidden="true">
            <defs>
                <linearGradient id="nx-warn-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#ffe27a" />
                    <stop offset="1" stopColor="#f5a300" />
                </linearGradient>
            </defs>
            <path
                d="M52.2 8.5a9 9 0 0 1 15.6 0l47.4 82.1A9 9 0 0 1 107.4 104H12.6a9 9 0 0 1-7.8-13.4z"
                fill="url(#nx-warn-fill)"
                stroke="#fff6d6"
                strokeWidth="3"
                strokeLinejoin="round"
            />
            <rect x="54" y="34" width="12" height="40" rx="6" fill="#3b2300" />
            <circle cx="60" cy="88" r="7" fill="#3b2300" />
        </svg>
    )
}

/** Shown once to each admin who signs in (per browser): during the sensitive
 * days ahead, this panel is how we stay in touch. Never on white-label panels,
 * which have no support section. */
export function ImportantNotice({ hold }: { hold?: boolean }) {
    const [open, setOpen] = useState(false)
    const username = getUsername() || 'admin'

    useEffect(() => {
        if (hold || isWhiteLabel() || seenBy().includes(username)) return
        const timer = setTimeout(() => setOpen(true), 500)
        return () => clearTimeout(timer)
    }, [hold, username])

    const close = useCallback(() => {
        rememberSeen(username)
        setOpen(false)
    }, [username])

    useEffect(() => {
        if (!open) return
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [open, close])

    if (!open) return null

    return (
        <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-[3px] animate-in fade-in duration-300"
            role="dialog"
            aria-modal="true"
            aria-label="اطلاعیه مهم"
        >
            <style>{`
                @keyframes nx-notice-pop{from{opacity:0;transform:translateY(14px) scale(.96)}to{opacity:1;transform:none}}
                @keyframes nx-notice-bob{
                    0%,100%{transform:rotate(-7deg)}
                    25%{transform:rotate(6deg) translateY(-3px)}
                    50%{transform:rotate(-4deg)}
                    75%{transform:rotate(3deg) translateY(-2px)}}
                @keyframes nx-notice-glow{0%,100%{opacity:.25;transform:scale(.8)}50%{opacity:.85;transform:scale(1.2)}}
                .nx-notice-card{animation:nx-notice-pop .45s cubic-bezier(.2,.8,.2,1) both}
                .nx-notice-big{transform-origin:50% 90%;animation:nx-notice-bob 2.8s ease-in-out infinite}
                .nx-notice-glow{animation:nx-notice-glow 2.4s ease-in-out infinite}
                .nx-notice-text{text-align:justify;text-align-last:right}
                @media (prefers-reduced-motion:reduce){.nx-notice-card,.nx-notice-big,.nx-notice-glow{animation:none}}
            `}</style>
            <div
                className="nx-notice-card relative w-full max-w-[580px] overflow-hidden rounded-[1.75rem] text-white shadow-[0_30px_80px_rgba(60,30,0,.55)]"
                style={{
                    background:
                        'radial-gradient(ellipse 60% 80% at 12% 50%, rgba(255,190,60,.25), transparent 70%), linear-gradient(135deg, #3a2a10 0%, #24190a 55%, #140d04 100%)',
                }}
                dir="ltr"
            >
                <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-200/60 to-transparent" />
                <button
                    onClick={close}
                    aria-label="بستن"
                    className="absolute right-3 top-3 rounded-full p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white"
                >
                    <X className="h-4 w-4" />
                </button>

                <div className="flex flex-col items-center gap-3 px-6 pb-6 pt-8 sm:flex-row sm:items-center sm:gap-5 sm:py-8 sm:pl-6 sm:pr-8">
                    <div className="relative shrink-0">
                        <div className="nx-notice-glow absolute inset-5 rounded-full bg-amber-400/50 blur-2xl" />
                        <WarningSign className="nx-notice-big relative h-28 w-28 drop-shadow-[0_14px_22px_rgba(0,0,0,.5)] sm:h-36 sm:w-36" />
                    </div>

                    <div className="w-full flex-1 text-right sm:w-auto" dir="rtl">
                        <h2 className="text-2xl font-black leading-tight text-amber-300 sm:text-3xl">همکار گرامی</h2>
                        <p className="nx-notice-text mt-3 text-[15px] leading-7 text-white/90 sm:leading-8">
                            با نزدیک شدن به روزهای حساس سال، در صورت اختلال یا قطعی احتمالی، مهم‌ترین راه ارتباطی ما
                            با شما <b className="text-white">همین پنل</b> خواهد بود و بخش پشتیبانی و چت آنلاین آن
                            به‌صورت خودکار فعال می‌شود.
                        </p>
                        <p className="nx-notice-text mt-2 text-[15px] leading-7 text-white/80">
                            از همراهی شما سپاسگزاریم؛ به امید اینترنتی آزاد و بدون فیلترینگ.
                        </p>
                        <p className="mt-2 text-sm font-medium text-white/55">نکسرا</p>
                        <button
                            onClick={close}
                            className="mt-5 min-w-[140px] rounded-xl bg-amber-400 px-6 py-2.5 text-sm font-bold text-[#2a1a00] shadow-[0_10px_24px_rgba(0,0,0,.35)] transition hover:-translate-y-0.5 hover:bg-amber-300"
                        >
                            متوجه شدم
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}
