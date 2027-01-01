import { useState } from 'react'
import { Users } from 'lucide-react'
import { api, errorText, type Room } from '@/lib/api'
import { useChat } from '@/lib/store'
import { fa } from '@/lib/utils'
import { Button, Dialog, ErrorLine, Field, matches, PeopleList, SearchBox, Toggle } from './ui'

function enter(r: Room) {
    useChat.setState((s) => ({ rooms: [r, ...s.rooms.filter((x) => x.id !== r.id)] }))
    window.location.hash = `#/r/${r.id}`
}

/** A direct chat with somebody, or a new group. */
export function NewChat({ onClose }: { onClose: () => void }) {
    const { me, people, options } = useChat()
    const mayGroup = me.level === 'owner' || options.group_creators === 'member' || options.group_creators === me.level
    const [group, setGroup] = useState(false)
    const [q, setQ] = useState('')
    const [name, setName] = useState('')
    const [adminsOnly, setAdminsOnly] = useState(false)
    const [chosen, setChosen] = useState(new Set<string>())
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const shown = people.filter((p) => matches(p, q))

    const run = async (make: () => Promise<Room>) => {
        setBusy(true)
        setError('')
        try {
            enter(await make())
            onClose()
        } catch (e) {
            setError(errorText(e))
            setBusy(false)
        }
    }
    const toggle = (id: string) => {
        const next = new Set(chosen)
        if (!next.delete(id)) next.add(id)
        setChosen(next)
    }

    return (
        <Dialog title={group ? 'گروه جدید' : 'گفتگوی جدید'} onClose={onClose}>
            <div className="space-y-3">
                <ErrorLine>{error}</ErrorLine>
                {group && (
                    <>
                        <Field label="نام گروه" value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} />
                        <Toggle
                            label="فقط مدیران پیام بفرستند"
                            hint="برای گروه اعلان؛ بقیه فقط می‌خوانند."
                            value={adminsOnly}
                            onChange={setAdminsOnly}
                        />
                    </>
                )}
                {!group && mayGroup && (
                    <button onClick={() => setGroup(true)} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-xl px-2 py-2 text-right hover:bg-muted">
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand text-white">
                            <Users className="h-5 w-5" />
                        </span>
                        <span className="font-bold">ساخت گروه</span>
                    </button>
                )}
                <SearchBox value={q} onChange={setQ} placeholder="جستجوی نام" />
                <PeopleList
                    people={shown}
                    chosen={group ? chosen : undefined}
                    onPick={(p) => (group ? toggle(p.id) : !busy && void run(() => api.direct(p.id)))}
                    empty={people.length === 0 ? 'هنوز کس دیگری اینجا نیست.' : 'کسی پیدا نشد.'}
                />
                {group && (
                    <div className="sticky bottom-0 -mx-5 -mb-5 flex gap-2 rounded-b-[1.5rem] border-t bg-background px-5 py-3">
                        <Button
                            className="flex-1"
                            busy={busy}
                            disabled={!name.trim()}
                            onClick={() => void run(() => api.createGroup(name, [...chosen], adminsOnly))}
                        >
                            ساخت گروه{chosen.size > 0 && ` با ${fa(chosen.size)} عضو`}
                        </Button>
                        <Button tone="plain" onClick={() => setGroup(false)}>
                            بازگشت
                        </Button>
                    </div>
                )}
            </div>
        </Dialog>
    )
}
