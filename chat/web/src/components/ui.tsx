import { forwardRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import * as RD from '@radix-ui/react-dialog'
import { Check, Loader2, Search, Users, X } from 'lucide-react'
import { cn, levelName } from '@/lib/utils'
import type { Level, Person, Room } from '@/lib/api'

export function Avatar({ name, group, online, size = 'md' }: { name: string; group?: boolean; online?: boolean; size?: 'md' | 'lg' }) {
    return (
        <span
            className={cn(
                'relative flex shrink-0 items-center justify-center rounded-full bg-brand/[.12] font-black text-brand',
                size === 'lg' ? 'h-16 w-16 text-2xl' : 'h-11 w-11'
            )}
        >
            {group ? <Users className={size === 'lg' ? 'h-7 w-7' : 'h-5 w-5'} /> : (name || '?').slice(0, 1).toUpperCase()}
            {online && <span className="absolute bottom-0 left-0 h-3 w-3 rounded-full border-2 border-background bg-emerald-500" />}
        </span>
    )
}

export const RoomAvatar = ({ room, size }: { room: Room; size?: 'md' | 'lg' }) => (
    <Avatar name={room.name} group={room.type === 'group'} online={room.peer?.online} size={size} />
)

export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string }>(
    ({ label, className, ...p }, ref) => (
        <button
            ref={ref}
            type="button"
            aria-label={label}
            title={label}
            className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-muted disabled:opacity-50', className)}
            {...p}
        />
    )
)

export function Button({
    busy,
    tone = 'brand',
    className,
    children,
    ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; tone?: 'brand' | 'plain' | 'danger' }) {
    return (
        <button
            type="button"
            {...p}
            disabled={busy || p.disabled}
            className={cn(
                'flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold disabled:opacity-50',
                tone === 'brand' && 'bg-brand text-white',
                tone === 'plain' && 'border hover:bg-muted',
                tone === 'danger' && 'bg-destructive/10 text-destructive hover:bg-destructive/[.15]',
                className
            )}
        >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {children}
        </button>
    )
}

export const inputClass =
    'h-11 w-full rounded-xl border bg-card px-3.5 text-[15px] outline-none placeholder:text-muted-foreground/70 focus:border-brand'

export function Field({ label, ltr, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; ltr?: boolean }) {
    return (
        <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-muted-foreground">{label}</span>
            <input {...p} dir={ltr ? 'ltr' : 'auto'} className={inputClass} />
        </label>
    )
}

export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
    return (
        <button type="button" role="switch" aria-checked={value} onClick={() => onChange(!value)} className="flex w-full items-center gap-3 py-2.5 text-right">
            <span className="flex-1">
                <span className="block text-sm font-bold">{label}</span>
                {hint && <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{hint}</span>}
            </span>
            <span className={cn('flex h-6 w-10 shrink-0 items-center rounded-full px-0.5 transition-colors', value ? 'bg-brand' : 'bg-foreground/20')}>
                <span className={cn('h-5 w-5 rounded-full bg-white shadow transition-transform', value && '-translate-x-4')} />
            </span>
        </button>
    )
}

export function LevelBadge({ level }: { level: Level }) {
    if (level === 'member') return null
    return (
        <span
            className={cn(
                'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold',
                level === 'owner' ? 'bg-brand text-white' : 'bg-brand/[.12] text-brand'
            )}
        >
            {levelName[level]}
        </span>
    )
}

export const ErrorLine = ({ children }: { children: ReactNode }) =>
    children ? (
        <div role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-xs leading-6 text-destructive">
            {children}
        </div>
    ) : null

export function Dialog({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
    return (
        <RD.Root open onOpenChange={(o) => !o && onClose()}>
            <RD.Portal>
                <RD.Overlay className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 p-3 animate-in fade-in sm:items-center">
                    <RD.Content
                        dir="rtl"
                        aria-describedby={undefined}
                        className={cn(
                            'flex max-h-[88dvh] w-full flex-col rounded-[1.5rem] border bg-background shadow-xl outline-none animate-in slide-in-from-bottom-4',
                            wide ? 'max-w-xl' : 'max-w-md'
                        )}
                    >
                        <div className="flex items-center gap-2 px-5 pb-2 pt-4">
                            <RD.Title className="flex flex-1 items-center gap-2 font-black">{title}</RD.Title>
                            <RD.Close asChild>
                                <IconButton label="بستن" className="-ml-2">
                                    <X className="h-5 w-5" />
                                </IconButton>
                            </RD.Close>
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
                    </RD.Content>
                </RD.Overlay>
            </RD.Portal>
        </RD.Root>
    )
}

export function Confirm({ title, text, action, onYes, onClose }: { title: string; text: string; action: string; onYes: () => Promise<unknown>; onClose: () => void }) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    return (
        <Dialog title={title} onClose={onClose}>
            <p className="mb-4 text-sm leading-7 text-muted-foreground">{text}</p>
            <ErrorLine>{error}</ErrorLine>
            <div className="mt-3 flex gap-2">
                <Button
                    tone="danger"
                    busy={busy}
                    className="flex-1"
                    onClick={async () => {
                        setBusy(true)
                        try {
                            await onYes()
                            onClose()
                        } catch (e) {
                            setError(e instanceof Error ? e.message : '')
                            setBusy(false)
                        }
                    }}
                >
                    {action}
                </Button>
                <Button tone="plain" onClick={onClose}>
                    انصراف
                </Button>
            </div>
        </Dialog>
    )
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
    return (
        <div className="flex items-center gap-2 rounded-xl bg-muted px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                aria-label={placeholder}
                dir={value ? 'auto' : 'rtl'}
                className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
        </div>
    )
}

export const matches = (p: Person, q: string) => `${p.name} ${p.username}`.toLowerCase().includes(q.trim().toLowerCase())

/** People to choose from, with a tick on the chosen ones. */
export function PeopleList({ people, chosen, onPick, empty }: { people: Person[]; chosen?: Set<string>; onPick: (p: Person) => void; empty: string }) {
    if (people.length === 0) return <div className="py-8 text-center text-sm text-muted-foreground">{empty}</div>
    return (
        <div className="-mx-2">
            {people.map((p) => (
                <button
                    key={p.id}
                    type="button"
                    onClick={() => onPick(p)}
                    aria-pressed={chosen?.has(p.id)}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-right hover:bg-muted"
                >
                    <Avatar name={p.name} online={p.online} />
                    <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                            <span className="truncate font-bold">{p.name}</span>
                            <LevelBadge level={p.level} />
                        </span>
                        <span className="block truncate text-xs text-muted-foreground" dir="ltr" style={{ textAlign: 'right' }}>
                            {p.username}
                        </span>
                    </span>
                    {chosen && (
                        <span className={cn('flex h-6 w-6 items-center justify-center rounded-full border-2', chosen.has(p.id) && 'border-brand bg-brand text-white')}>
                            {chosen.has(p.id) && <Check className="h-3.5 w-3.5" />}
                        </span>
                    )}
                </button>
            ))}
        </div>
    )
}
