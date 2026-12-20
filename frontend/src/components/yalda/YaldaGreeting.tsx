import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { Pomegranate } from './Pomegranate'
import { currentYalda } from '@/lib/yalda'

// Set by the login page on a successful sign-in, so the greeting opens on the
// way in; read (and dropped) here.
export const JUST_SIGNED_IN_KEY = 'nx-just-signed-in'
// Which Yalda this browser has been greeted for (its end time), so someone who
// stays signed in through it still sees it once, and only once.
const GREETED_KEY = 'nx-yalda-greeted'

function shouldGreet(): boolean {
    try {
        const signedIn = sessionStorage.getItem(JUST_SIGNED_IN_KEY) === '1'
        sessionStorage.removeItem(JUST_SIGNED_IN_KEY)
        const which = currentYalda()?.ends_at || 'yalda'
        return signedIn || localStorage.getItem(GREETED_KEY) !== which
    } catch {
        return false
    }
}

function rememberGreeted(): void {
    try {
        localStorage.setItem(GREETED_KEY, currentYalda()?.ends_at || 'yalda')
    } catch {
        // Seen again next time; no harm.
    }
}

/** A red card that wishes everyone a happy Yalda when they sign in during it:
 * a large pomegranate on the left, the greeting on the right. */
export function YaldaGreeting({ live }: { live: boolean }) {
    const [open, setOpen] = useState(false)

    useEffect(() => {
        if (!live || !shouldGreet()) return
        const timer = setTimeout(() => setOpen(true), 500)
        return () => clearTimeout(timer)
    }, [live])

    useEffect(() => {
        if (!open) return
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [open])

    const close = () => {
        rememberGreeted()
        setOpen(false)
    }

    if (!open) return null

    return (
        <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[3px] animate-in fade-in duration-300"
            onClick={close}
            role="dialog"
            aria-modal="true"
            aria-label="یلدا مبارک"
        >
            <style>{`
                @keyframes nx-yalda-pop{from{opacity:0;transform:translateY(14px) scale(.96)}to{opacity:1;transform:none}}
                @keyframes nx-yalda-bob{
                    0%,100%{transform:rotate(-9deg)}
                    25%{transform:rotate(7deg) translateY(-3px)}
                    50%{transform:rotate(-5deg)}
                    75%{transform:rotate(4deg) translateY(-2px)}}
                .nx-yalda-card{animation:nx-yalda-pop .45s cubic-bezier(.2,.8,.2,1) both}
                .nx-yalda-big{transform-origin:50% 85%;animation:nx-yalda-bob 2.8s ease-in-out infinite}
                @media (prefers-reduced-motion:reduce){.nx-yalda-card,.nx-yalda-big{animation:none}}
            `}</style>
            <div
                className="nx-yalda-card relative w-full max-w-[560px] overflow-hidden rounded-[1.75rem] text-white shadow-[0_30px_80px_rgba(80,0,12,.55)]"
                style={{
                    background:
                        'radial-gradient(ellipse 60% 80% at 12% 50%, rgba(255,120,130,.28), transparent 70%), linear-gradient(135deg, #b0142b 0%, #8a0c20 55%, #5e0716 100%)',
                }}
                onClick={(e) => e.stopPropagation()}
                dir="ltr"
            >
                {/* A thin warm line along the top, like candlelight. */}
                <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent" />
                <button
                    onClick={close}
                    aria-label="بستن"
                    className="absolute right-3 top-3 rounded-full p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white"
                >
                    <X className="h-4 w-4" />
                </button>

                <div className="flex flex-col items-center gap-2 px-6 pb-6 pt-8 sm:flex-row sm:items-center sm:gap-4 sm:py-8 sm:pl-5 sm:pr-8">
                    <div className="relative shrink-0">
                        <div className="absolute inset-4 rounded-full bg-[#ff5a6a]/40 blur-2xl" />
                        <Pomegranate className="nx-yalda-big relative h-32 w-32 drop-shadow-[0_14px_22px_rgba(40,0,6,.5)] sm:h-40 sm:w-40" />
                    </div>

                    <div className="flex-1 text-center sm:text-right" dir="rtl">
                        <h2 className="text-3xl font-black leading-tight sm:text-4xl">یلدا مبارک</h2>
                        <p className="mt-3 text-[15px] leading-7 text-white/90 sm:leading-8">
                            یلدا فرصتی است برای قدردانی از گرمای وجود عزیزان … باشد که این فرصت را قدر بدانیم.
                            <br />
                            شبتان گرم، دلتان روشن و زمستانتان پر برکت
                        </p>
                        <p className="mt-2 text-sm font-medium text-white/65">نکسرا</p>
                        <button
                            onClick={close}
                            className="mt-5 min-w-[120px] rounded-xl bg-white px-6 py-2.5 text-sm font-bold text-[#8a0c20] shadow-[0_10px_24px_rgba(40,0,6,.35)] transition hover:-translate-y-0.5"
                        >
                            تأیید
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}
