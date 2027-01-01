import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { LayoutDashboard, LogOut, MessageCircle, WifiOff } from 'lucide-react'
import { getEdgeStatus, type EdgeStatus } from '@/lib/edge'
import { logout } from '@/lib/auth'
import logo from '@/assets/nexra-wordmark.png'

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

    return (
        <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-5" dir="rtl">
            <style>{`
                .nx-hub-glow{position:absolute;border-radius:50%;filter:blur(90px);pointer-events:none}
                .nx-hub-card{transition:transform .2s ease, box-shadow .2s ease}
                .nx-hub-card:not([disabled]):hover{transform:translateY(-3px);box-shadow:var(--surface-shadow-hover)}
            `}</style>
            <div className="nx-hub-glow left-[-10%] top-[-15%] h-[50vw] w-[50vw] bg-[hsl(var(--brand-blue)/.35)]" />
            <div className="nx-hub-glow bottom-[-20%] right-[-10%] h-[45vw] w-[45vw] bg-[hsl(205_90%_60%/.28)]" />

            <main className="relative z-10 w-full max-w-[640px]">
                <div className="mb-8 flex flex-col items-center text-center">
                    <img src={logo} alt="Nexra" className="mb-5 h-10 w-auto" />
                    <h1 className="text-2xl font-black sm:text-3xl">خوش آمدید، {status.me.username}</h1>
                    <p className="mt-2 text-sm text-muted-foreground">کجا می‌خواهید بروید؟</p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                    <button
                        onClick={() => navigate('/chat')}
                        className="nx-hub-card relative flex flex-col items-start gap-4 rounded-[1.5rem] border bg-[image:var(--surface-gradient)] p-6 text-right shadow-[var(--surface-shadow)]"
                    >
                        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[hsl(var(--brand-blue)/.12)] text-[hsl(var(--brand-blue))]">
                            <MessageCircle className="h-6 w-6" />
                        </span>
                        <span>
                            <span className="block text-lg font-black">
                                {superadmin ? 'پیام‌های همکاران' : 'چت با پشتیبانی'}
                            </span>
                            <span className="mt-1 block text-sm leading-6 text-muted-foreground">
                                {superadmin
                                    ? 'گفتگو با همه همکاران و ارسال پیام همگانی'
                                    : 'متن، عکس و پیام صوتی؛ حتی وقتی اینترنت بین‌الملل قطع است'}
                            </span>
                        </span>
                        {unread > 0 && (
                            <span className="absolute left-5 top-5 min-w-[26px] rounded-full bg-[hsl(var(--brand-blue))] px-2 py-0.5 text-center text-xs font-black text-white">
                                {unread.toLocaleString('fa-IR')}
                            </span>
                        )}
                    </button>

                    <button
                        onClick={() => panelUp && navigate('/')}
                        disabled={!panelUp}
                        className="nx-hub-card flex flex-col items-start gap-4 rounded-[1.5rem] border bg-[image:var(--surface-gradient)] p-6 text-right shadow-[var(--surface-shadow)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-foreground/[.06] text-foreground">
                            {panelUp ? <LayoutDashboard className="h-6 w-6" /> : <WifiOff className="h-6 w-6" />}
                        </span>
                        <span>
                            <span className="block text-lg font-black">ورود به پنل</span>
                            <span className="mt-1 block text-sm leading-6 text-muted-foreground">
                                {panelUp
                                    ? 'مدیریت کاربران، حجم و گزارش‌ها'
                                    : 'پنل فعلاً در دسترس نیست؛ تا برقراری دوباره، از چت استفاده کنید.'}
                            </span>
                        </span>
                    </button>
                </div>

                <div className="mt-6 flex items-center justify-between px-1 text-xs text-muted-foreground">
                    <span className="flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${panelUp ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                        {panelUp ? 'ارتباط با پنل برقرار است' : 'ارتباط با پنل قطع است'}
                    </span>
                    <button onClick={logout} className="flex items-center gap-1.5 font-bold hover:text-foreground">
                        <LogOut className="h-3.5 w-3.5" />
                        خروج
                    </button>
                </div>
            </main>
        </div>
    )
}
