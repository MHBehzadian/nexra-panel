import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { userSchema, UserFormData, ClientsOutput } from '@/types'
import { userAPI } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import { AlertCircle, Loader2, Shuffle } from 'lucide-react'

interface UserFormDialogProps {
    isOpen: boolean
    onClose: () => void
    onSuccess: () => void
    user?: ClientsOutput | null
    existingUsernames?: string[]
    // Whether the admin's panel keeps a note per user (Marzban does).
    supportsNote?: boolean
    // Whether users can wait for their first connection to start their days
    // (Marzban's "on hold").
    supportsOnHold?: boolean
    // Marzban's rules for usernames apply (checked here as the admin types).
    strictUsername?: boolean
    // Reloads the user list, e.g. after a request whose answer never came.
    onRefresh?: () => void
}

// Marzban's own rule: 3 to 32 characters of English letters, digits and
// _ - . @, and the name must open with 3 letters, digits or _ (so "mr.x" or
// "ab-cd" are refused). Anything else comes back as a bare 422, which the
// admin saw only as "failed", so say what is wrong while they type.
export function usernameProblem(name: string): string | null {
    if (!name) return null
    if (/\s/.test(name)) return 'فاصله در نام کاربری مجاز نیست'
    if (/[^A-Za-z0-9_.@-]/.test(name)) return 'فقط حروف انگلیسی، عدد و علامت‌های _ - . @ مجاز است'
    if (name.length < 3) return 'نام کاربری حداقل ۳ کاراکتر است'
    if (name.length > 32) return 'نام کاربری حداکثر ۳۲ کاراکتر است'
    if (!/^[A-Za-z0-9_]{3}/.test(name)) return 'سه کاراکتر اول باید حرف انگلیسی، عدد یا _ باشد (مثلاً mrmosavi یا mr_mosavi)'
    return null
}

// How long to wait for the panel: a create talks to Marzban up to four
// times (15 s each at worst), so this is well past any real answer.
const SAVE_TIMEOUT_MS = 45000

function noAnswer(error: any): boolean {
    return !error?.response && ['ECONNABORTED', 'ETIMEDOUT', 'ERR_NETWORK'].includes(error?.code)
}

// Random username: 5 to 7 English digits, avoiding names already in use.
function generateRandomUsername(taken: Set<string>): string {
    for (let attempt = 0; attempt < 50; attempt++) {
        const length = 5 + Math.floor(Math.random() * 3) // 5, 6 or 7
        const bytes = crypto.getRandomValues(new Uint8Array(length))
        let name = ''
        for (const b of bytes) {
            name += String(b % 10)
        }
        if (!taken.has(name)) {
            return name
        }
    }
    // Fell through 50 collisions: widen to the longest allowed length.
    const bytes = crypto.getRandomValues(new Uint8Array(7))
    let name = ''
    for (const b of bytes) {
        name += String(b % 10)
    }
    return name
}

export function UserFormDialog({ isOpen, onClose, onSuccess, user, existingUsernames = [], supportsNote = false, supportsOnHold = false, strictUsername = false, onRefresh }: UserFormDialogProps): JSX.Element {
    const [serverError, setServerError] = useState<string | null>(null)
    // Expiry as it stands on the server, kept so an edit that doesn't touch the
    // days field re-sends the exact same timestamp instead of a rounded date.
    const [originalExpiry, setOriginalExpiry] = useState<{ days: number; unix: number } | null>(null)

    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
        reset,
        setValue,
        watch,
        setError,
    } = useForm<UserFormData>({
        resolver: zodResolver(userSchema),
        // What almost every new user gets, so the common case is one field
        // (the username) rather than three.
        defaultValues: {
            email: '',
            totalGb: 30,
            expiryDatetime: 30,
            note: '',
            onHold: false,
        },
    })

    useEffect(() => {
        if (user) {
            setValue('email', user.username)
            setValue('totalGb', user.data_limit / (1024 ** 3))
            setValue('note', user.note ?? '')
            setValue('onHold', !!user.on_hold)
            if (user.on_hold && user.on_hold_days) {
                // Not started: the days it will get, not days left.
                setValue('expiryDatetime', user.on_hold_days)
                setOriginalExpiry(null)
            } else if (user.expiry_date_unix) {
                const exp = new Date(user.expiry_date_unix)
                const today = new Date()
                today.setHours(0, 0, 0, 0)
                const diffMs = exp.getTime() - today.getTime()
                const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24))
                const days = diffDays > 0 ? diffDays : 0
                setValue('expiryDatetime', days)
                setOriginalExpiry({ days, unix: user.expiry_date_unix })
            } else {
                setOriginalExpiry(null)
            }
        } else {
            reset()
            setOriginalExpiry(null)
        }
    }, [user, isOpen, setValue, reset])

    const handleRandomUsername = () => {
        const taken = new Set(existingUsernames)
        setValue('email', generateRandomUsername(taken), { shouldValidate: true })
    }

    const email = watch('email') ?? ''
    const nameProblem = !user && strictUsername ? usernameProblem(email.trim()) : null

    const onSubmit = async (data: UserFormData) => {
        setServerError(null)
        data.email = data.email.trim()
        if (!user && strictUsername) {
            const problem = usernameProblem(data.email)
            if (problem) {
                setError('email', { message: problem })
                return
            }
        }

        // On hold needs a number of days to start counting at first connection.
        const onHold = supportsOnHold && !!data.onHold
        let onHoldDays: number | null = null
        if (onHold) {
            const days = typeof data.expiryDatetime === 'number' ? Math.floor(data.expiryDatetime) : NaN
            if (!Number.isFinite(days) || days < 1) {
                setError('expiryDatetime', { message: 'برای شمارش از اولین اتصال، تعداد روز را وارد کنید' })
                return
            }
            onHoldDays = days
        }

        try {
            // Convert expiry days (number) to date string YYYY-MM-DD for backend
            let expiryForSubmit: string | number | null | undefined = null
            if (data.expiryDatetime === null || data.expiryDatetime === undefined || data.expiryDatetime === '') {
                expiryForSubmit = null
            } else if (
                originalExpiry !== null &&
                typeof data.expiryDatetime === 'number' &&
                data.expiryDatetime === originalExpiry.days
            ) {
                // Days field untouched - resend the stored timestamp verbatim so
                // editing something else never shortens the subscription.
                expiryForSubmit = originalExpiry.unix
            } else if (typeof data.expiryDatetime === 'number') {
                const d = new Date()
                d.setHours(0, 0, 0, 0)
                d.setDate(d.getDate() + Math.max(0, Math.floor(data.expiryDatetime)))
                const year = d.getFullYear()
                const month = String(d.getMonth() + 1).padStart(2, '0')
                const day = String(d.getDate()).padStart(2, '0')
                expiryForSubmit = `${year}-${month}-${day}`
            } else {
                expiryForSubmit = String(data.expiryDatetime)
            }

            // Sent only where the panel keeps notes, and on an edit only when it
            // changed, so saving never rewrites a note someone else just set.
            const note = data.note ?? ''
            const noteForSubmit = !supportsNote
                ? undefined
                : user
                    ? (note.trim() === (user.note ?? '').trim() ? undefined : note.trim())
                    : (note.trim() || undefined)

            if (user?.uuid || user?.username || user?.id) {
                await userAPI.updateUser(
                    user.uuid || user.username || '0',
                    data.email,
                    data.totalGb,
                    expiryForSubmit,
                    user.sub_id || '',
                    user.status,
                    user.flow || '',
                    user.id?.toString(),
                    noteForSubmit,
                    onHoldDays,
                    SAVE_TIMEOUT_MS
                )
            } else {
                // Create
                await userAPI.createUser(
                    data.email,
                    data.totalGb,
                    onHold ? null : expiryForSubmit,
                    noteForSubmit,
                    onHoldDays,
                    SAVE_TIMEOUT_MS
                )
            }

            onSuccess()
        } catch (error: any) {
            console.error('Form submission error:', error)
            if (noAnswer(error)) {
                // The request may have reached the panel and done its work
                // with only the answer lost on the way back, so reload the
                // list and let the admin look before trying again (a second
                // try can't make a duplicate: the panel refuses the name).
                onRefresh?.()
                setServerError(
                    user
                        ? 'جوابی از پنل نرسید (اینترنت شما یا مسیر تا پنل قطع شد). ممکن است تغییر ذخیره شده باشد؛ لیست کاربران را نگاه کنید و اگر اعمال نشده بود، دوباره ذخیره کنید.'
                        : 'جوابی از پنل نرسید (اینترنت شما یا مسیر تا پنل قطع شد). ممکن است کاربر ساخته شده باشد؛ لیست کاربران را نگاه کنید و اگر نبود، دوباره «ایجاد کاربر» را بزنید.'
                )
                return
            }
            setServerError(error?.message || 'Operation failed')
        }
    }

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{user ? 'Edit User' : 'Create New User'}</DialogTitle>
                    <DialogDescription>
                        {user ? 'Update user information' : 'Add a new user to the system'}
                    </DialogDescription>
                </DialogHeader>

                <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                    {serverError && (
                        <div className="flex items-gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive border border-destructive/20">
                            <AlertCircle className="h-4 w-4 mr-2 flex-shrink-0 mt-0.5" />
                            <p>{serverError}</p>
                        </div>
                    )}

                    {/* Email */}
                    <div className="space-y-2">
                        <Label htmlFor="email">Username/Email *</Label>
                        <div className="flex gap-2">
                            <Input
                                id="email"
                                type="text"
                                placeholder="username or email"
                                disabled={isSubmitting || !!user}
                                className="flex-1"
                                {...register('email')}
                            />
                            {!user && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={handleRandomUsername}
                                    disabled={isSubmitting}
                                    title="Generate a random 5-7 digit username"
                                >
                                    <Shuffle className="h-4 w-4 mr-2" />
                                    Random
                                </Button>
                            )}
                        </div>
                        {(nameProblem || errors.email) && (
                            <p className="text-sm text-destructive" dir="rtl">{nameProblem || errors.email?.message}</p>
                        )}
                    </div>

                    {/* Traffic in GB */}
                    <div className="space-y-2">
                        <Label htmlFor="totalGb">Traffic (GB) *</Label>
                        <Input
                            id="totalGb"
                            type="number"
                            step="0.1"
                            min="0.1"
                            placeholder="1.0"
                            disabled={isSubmitting}
                            {...register('totalGb', { valueAsNumber: true })}
                        />
                        {errors.totalGb && (
                            <p className="text-sm text-destructive">{errors.totalGb.message}</p>
                        )}
                        <p className="text-xs text-muted-foreground">Minimum 0.1 GB</p>
                    </div>

                    {/* Expiry Date */}
                    <div className="space-y-2">
                        <Label htmlFor="expiryDatetime">
                            {watch('onHold') && supportsOnHold ? 'Days (from first connection) *' : 'Expiry (days)'}
                        </Label>
                        <Input
                            id="expiryDatetime"
                            type="number"
                            min={0}
                            step={1}
                            placeholder="Enter number of days (e.g. 10)"
                            disabled={isSubmitting}
                            {...register('expiryDatetime', { valueAsNumber: true })}
                        />
                        {errors.expiryDatetime && (
                            <p className="text-sm text-destructive">{errors.expiryDatetime.message}</p>
                        )}
                        <p className="text-xs text-muted-foreground">
                            {watch('onHold') && supportsOnHold
                                ? 'Starts counting the first time the user connects'
                                : 'Optional - Leave empty for no expiry'}
                        </p>
                        {supportsOnHold && (
                            <label className="flex items-center gap-2 cursor-pointer pt-1" dir="rtl">
                                <input
                                    type="checkbox"
                                    disabled={isSubmitting}
                                    {...register('onHold')}
                                    className="h-4 w-4 rounded border border-input"
                                />
                                <span className="text-sm">شمارش زمان بعد از اولین اتصال</span>
                            </label>
                        )}
                    </div>

                    {/* Note - Marzban's own per-user note, the same one its dashboard shows */}
                    {supportsNote && (
                        <div className="space-y-2">
                            <Label htmlFor="note">Note</Label>
                            <Textarea
                                id="note"
                                dir="auto"
                                rows={3}
                                maxLength={500}
                                placeholder="e.g. customer name, phone, payment…"
                                disabled={isSubmitting}
                                {...register('note')}
                            />
                            {errors.note && (
                                <p className="text-sm text-destructive">{errors.note.message}</p>
                            )}
                            <p className="text-xs text-muted-foreground">Optional - Saved on the panel, visible in Marzban too</p>
                        </div>
                    )}
                </form>

                <DialogFooter className="gap-2 sm:gap-0">
                    <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
                        Cancel
                    </Button>
                    <Button onClick={handleSubmit(onSubmit)} disabled={isSubmitting || !!nameProblem}>
                        {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        {isSubmitting ? 'Saving...' : user ? 'Update User' : 'Create User'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
