import { useState } from 'react'
import { LogOut } from 'lucide-react'
import { api, errorText } from '@/lib/api'
import { NOTIFY_KEY, signIn, signOut, useChat } from '@/lib/store'
import { Avatar, Button, Dialog, ErrorLine, Field, LevelBadge, Toggle } from './ui'

export function Profile({ onClose }: { onClose: () => void }) {
    const { me } = useChat()
    const [name, setName] = useState(me.name)
    const [pass, setPass] = useState({ old: '', next: '' })
    const [changing, setChanging] = useState(false)
    const [dark, setDark] = useState(document.documentElement.classList.contains('dark'))
    const canNotify = typeof Notification !== 'undefined'
    const [notify, setNotify] = useState(canNotify && Notification.permission === 'granted' && localStorage.getItem(NOTIFY_KEY) === '1')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    const run = async (f: () => Promise<unknown>) => {
        setBusy(true)
        setError('')
        try {
            await f()
        } catch (e) {
            setError(errorText(e))
        } finally {
            setBusy(false)
        }
    }

    return (
        <Dialog title="پروفایل و تنظیمات" onClose={onClose}>
            <div className="space-y-4">
                <div className="flex items-center gap-4">
                    <Avatar name={me.name} size="lg" />
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 font-black">
                            <bdi className="truncate">{me.name}</bdi>
                            <LevelBadge level={me.level} />
                        </div>
                        <div className="text-sm text-muted-foreground">
                            <bdi>{me.username}</bdi>
                        </div>
                    </div>
                </div>
                <ErrorLine>{error}</ErrorLine>
                <div className="flex items-end gap-2">
                    <div className="flex-1">
                        <Field label="نام نمایشی" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
                    </div>
                    <Button
                        busy={busy && !changing}
                        disabled={!name.trim() || name.trim() === me.name}
                        onClick={() => void run(async () => useChat.setState({ me: await api.rename(name) }))}
                    >
                        ذخیره
                    </Button>
                </div>
                <div className="divide-y border-y">
                    <Toggle
                        label="حالت تیره"
                        value={dark}
                        onChange={(v) => {
                            setDark(v)
                            document.documentElement.classList.toggle('dark', v)
                            document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!.content = v ? '#080e18' : '#f8f9fb'
                            localStorage.setItem('theme', v ? 'dark' : 'light')
                        }}
                    />
                    {canNotify && (
                        <Toggle
                            label="اعلان پیام جدید"
                            hint="وقتی این صفحه باز است ولی جلوی چشم نیست."
                            value={notify}
                            onChange={async (v) => {
                                if (v && (await Notification.requestPermission()) !== 'granted') {
                                    setError('مرورگر اجازه اعلان نداد؛ آن را در تنظیمات مرورگر باز کنید.')
                                    return
                                }
                                setNotify(v)
                                localStorage.setItem(NOTIFY_KEY, v ? '1' : '0')
                            }}
                        />
                    )}
                </div>
                {changing ? (
                    <form
                        className="space-y-3"
                        onSubmit={(e) => {
                            e.preventDefault()
                            void run(async () => {
                                await api.password(pass.old, pass.next)
                                await signIn(me.username, pass.next)
                                onClose()
                            })
                        }}
                    >
                        <Field label="رمز فعلی" ltr type="password" required autoComplete="current-password" value={pass.old} onChange={(e) => setPass({ ...pass, old: e.target.value })} />
                        <Field label="رمز جدید (دست‌کم ۸ حرف)" ltr type="password" required minLength={8} autoComplete="new-password" value={pass.next} onChange={(e) => setPass({ ...pass, next: e.target.value })} />
                        <Button type="submit" busy={busy} className="w-full">
                            تغییر رمز
                        </Button>
                    </form>
                ) : (
                    <div className="flex gap-2">
                        <Button tone="plain" className="flex-1" onClick={() => setChanging(true)}>
                            تغییر رمز
                        </Button>
                        <Button tone="danger" className="flex-1" onClick={signOut}>
                            <LogOut className="h-4 w-4" /> خروج
                        </Button>
                    </div>
                )}
            </div>
        </Dialog>
    )
}
