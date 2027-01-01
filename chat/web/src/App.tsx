import { useEffect, useState } from 'react'
import { Loader2, MessagesSquare } from 'lucide-react'
import { api, errorText } from '@/lib/api'
import { boot, loadThread, readActive, useChat } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Login } from '@/components/Login'
import { RoomList } from '@/components/RoomList'
import { Thread } from '@/components/Thread'
import { Button, Dialog } from '@/components/ui'

function useHash() {
    const [hash, setHash] = useState(window.location.hash)
    useEffect(() => {
        const on = () => setHash(window.location.hash)
        window.addEventListener('hashchange', on)
        return () => window.removeEventListener('hashchange', on)
    }, [])
    return hash
}

let booted = false

export default function App() {
    const { phase, active, rooms, options } = useChat()
    const hash = useHash()
    const code = hash.match(/^#\/join\/([\w-]+)/)?.[1]
    const wanted = hash.match(/^#\/r\/(\w+)/)?.[1] ?? null
    const [notice, setNotice] = useState('')

    useEffect(() => {
        if (!booted) void boot()
        booted = true
    }, [])

    const exists = rooms.some((r) => r.id === wanted)
    useEffect(() => {
        if (phase !== 'in') return
        useChat.setState({ active: exists ? wanted : null })
        if (exists && wanted) {
            void loadThread(wanted)
                .then(readActive)
                .catch(() => {})
        }
    }, [phase, wanted, exists])

    // A group's link, opened by somebody who is signed in.
    useEffect(() => {
        if (phase !== 'in' || !code) return
        api.accept(code)
            .then(async ({ room }) => {
                const r = room ? (await api.room(room)).room : null
                if (r) useChat.setState((s) => ({ rooms: [r, ...s.rooms.filter((x) => x.id !== r.id)] }))
                window.location.hash = room ? `#/r/${room}` : '#/'
            })
            .catch((e) => {
                setNotice(errorText(e))
                window.location.hash = '#/'
            })
    }, [phase, code])

    const unread = rooms.reduce((n, r) => n + Math.max(0, r.last_seq - r.read_seq), 0)
    useEffect(() => {
        if (phase === 'in') document.title = unread > 0 ? `(${unread}) ${options.title}` : options.title
    }, [phase, unread, options.title])

    if (phase === 'loading' || phase === 'broken') {
        return (
            <div className="flex h-[100dvh] flex-col items-center justify-center gap-4">
                {phase === 'loading' ? (
                    <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
                ) : (
                    <>
                        <p className="text-sm text-muted-foreground">به سرور وصل نشدیم. اینترنت را بررسی کنید.</p>
                        <Button
                            onClick={() => {
                                useChat.setState({ phase: 'loading' })
                                void boot()
                            }}
                        >
                            تلاش دوباره
                        </Button>
                    </>
                )}
            </div>
        )
    }
    if (phase === 'out') return <Login code={code} />

    const room = rooms.find((r) => r.id === active)
    return (
        <div className="flex h-[100dvh] bg-background">
            <aside className={cn('h-full w-full border-l md:block md:w-[340px] md:shrink-0', room ? 'hidden' : 'block')}>
                <RoomList />
            </aside>
            <section className={cn('h-full min-w-0 flex-1', room ? 'block' : 'hidden md:block')}>
                {room ? (
                    <Thread key={room.id} room={room} />
                ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
                        <MessagesSquare className="h-10 w-10 opacity-40" strokeWidth={1.5} />
                        یک گفتگو را انتخاب کنید.
                    </div>
                )}
            </section>
            {notice && (
                <Dialog title="لینک دعوت" onClose={() => setNotice('')}>
                    <p className="text-sm leading-7">{notice}</p>
                </Dialog>
            )}
        </div>
    )
}
