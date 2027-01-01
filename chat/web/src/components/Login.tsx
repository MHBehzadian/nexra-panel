import { useEffect, useState, type FormEvent } from 'react'
import { api, errorText } from '@/lib/api'
import { signIn, useChat } from '@/lib/store'
import { Button, ErrorLine, Field } from './ui'

/** Signing in, or making an account from an invite link. */
export function Login({ code }: { code?: string }) {
    const [title, setTitle] = useState('')
    const [logo, setLogo] = useState('')
    const [room, setRoom] = useState('')
    const [joining, setJoining] = useState(!!code)
    const [form, setForm] = useState({ username: '', name: '', password: '' })
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)

    const info = () =>
        void api
            .info()
            .then((i) => {
                setTitle(i.title)
                setLogo(i.logo)
            })
            .catch(() => {})
    useEffect(() => {
        setJoining(!!code)
        setError('')
        if (code) {
            api.invite(code)
                .then((i) => {
                    setTitle(i.title)
                    setLogo(i.logo)
                    setRoom(i.room)
                })
                .catch((e) => {
                    setError(errorText(e))
                    setJoining(false)
                    info()
                })
        } else info()
    }, [code])
    useEffect(() => {
        if (title) document.title = title
    }, [title])

    const submit = async (e: FormEvent) => {
        e.preventDefault()
        setBusy(true)
        setError('')
        try {
            if (joining) {
                try {
                    await api.join({ code: code!, ...form })
                } catch (x) {
                    throw new Error(errorText(x))
                }
                window.location.hash = '#/'
            }
            await signIn(form.username, form.password)
            const { rooms } = useChat.getState()
            if (joining && rooms.length === 1) window.location.hash = `#/r/${rooms[0].id}`
        } catch (x) {
            setError(x instanceof Error ? x.message : '')
            setBusy(false)
        }
    }
    const field = (key: keyof typeof form) => ({
        value: form[key],
        onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
        required: true,
        disabled: busy,
    })

    return (
        <div className="nx-login">
            <div className="nx-aurora nx-aurora-1" aria-hidden="true" />
            <div className="nx-aurora nx-aurora-2" aria-hidden="true" />
            <main className="nx-card">
                {logo ? (
                    <img src={logo} alt={title} className="mx-auto mb-5 h-24 max-w-[200px] object-contain" />
                ) : (
                    <div className="mb-5 flex min-h-[28px] items-center gap-2.5 font-black">
                        <span className="h-2 w-2 rounded-full bg-brand" /> <bdi>{title}</bdi>
                    </div>
                )}
                <h1 className="text-2xl font-black leading-normal">{joining ? 'ساخت حساب' : 'ورود'}</h1>
                <p className="mb-6 mt-1 text-sm leading-7 text-muted-foreground">
                    {!joining ? (
                        <>
                            به <bdi>{title}</bdi> خوش آمدید.
                        </>
                    ) : room ? (
                        <>
                            به گروه «<bdi>{room}</bdi>» دعوت شده‌اید.
                        </>
                    ) : (
                        <>
                            به <bdi>{title}</bdi> دعوت شده‌اید.
                        </>
                    )}
                </p>
                <form onSubmit={submit} className="space-y-4">
                    <ErrorLine>{error}</ErrorLine>
                    {joining && <Field label="نام شما" autoComplete="name" maxLength={60} {...field('name')} />}
                    <Field label="نام کاربری" ltr autoComplete="username" autoCapitalize="off" spellCheck={false} {...field('username')} />
                    <Field
                        label={joining ? 'رمز عبور (دست‌کم ۸ حرف)' : 'رمز عبور'}
                        ltr
                        type="password"
                        minLength={joining ? 8 : undefined}
                        autoComplete={joining ? 'new-password' : 'current-password'}
                        {...field('password')}
                    />
                    <Button type="submit" busy={busy} className="w-full bg-primary py-3.5 text-primary-foreground">
                        {joining ? 'ساخت حساب و ورود' : 'ورود'}
                    </Button>
                </form>
                {code && (
                    <button onClick={() => setJoining(!joining)} className="mt-4 w-full py-1 text-center text-sm font-bold text-brand">
                        {joining ? 'حساب دارم، وارد می‌شوم' : 'حساب ندارم'}
                    </button>
                )}
            </main>
        </div>
    )
}
