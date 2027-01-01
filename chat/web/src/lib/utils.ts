import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import type { Level, Person } from './api'

export const cn = (...c: ClassValue[]) => twMerge(clsx(c))

export const fa = (n: number) => n.toLocaleString('fa-IR')

/** PocketBase writes "2027-01-01 10:00:00.000Z"; Safari wants the T. */
const date = (s: string) => new Date(s.replace(' ', 'T'))

export const timeOf = (s: string) => date(s).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })

export function dayOf(s: string) {
    const d = date(s)
    if (d.toDateString() === new Date().toDateString()) return 'امروز'
    if (d.toDateString() === new Date(Date.now() - 86400000).toDateString()) return 'دیروز'
    return d.toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' })
}

export function shortWhen(s: string) {
    if (!s) return ''
    const d = date(s)
    return d.toDateString() === new Date().toDateString() ? timeOf(s) : d.toLocaleDateString('fa-IR', { day: 'numeric', month: 'short' })
}

export const dateOf = (s: string) => date(s).toLocaleDateString('fa-IR', { day: 'numeric', month: 'long' })

export function seenText(p: Person) {
    if (p.online) return 'آنلاین'
    if (!p.last_seen) return 'آفلاین'
    const day = dayOf(p.last_seen)
    return `آخرین بازدید ${day} ${timeOf(p.last_seen)}`
}

export function clock(seconds: number) {
    const s = Math.max(0, Math.round(seconds))
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function sizeOf(bytes: number) {
    if (bytes < 1024 * 1024) return `${fa(Math.max(1, Math.round(bytes / 1024)))} کیلوبایت`
    return `${(bytes / 1024 / 1024).toLocaleString('fa-IR', { maximumFractionDigits: 1 })} مگابایت`
}

export const levelName: Record<Level, string> = { owner: 'مالک', admin: 'مدیر', member: 'عضو' }

/** One of the name colours, always the same for the same person. */
export function nameColor(id: string) {
    let h = 0
    for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
    return `var(--name-${(h % 6) + 1})`
}

/** Pictures go up at most 1600 px on the long side, as JPEG; a GIF or a file
 * that doesn't get smaller goes as it is. */
export async function shrinkImage(file: File): Promise<{ blob: Blob; width: number; height: number }> {
    const url = URL.createObjectURL(file)
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const i = new Image()
            i.onload = () => resolve(i)
            i.onerror = reject
            i.src = url
        })
        const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
        const width = Math.round(img.naturalWidth * scale)
        const height = Math.round(img.naturalHeight * scale)
        const original = { blob: file, width: img.naturalWidth, height: img.naturalHeight }
        if (file.type === 'image/gif') return original
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#fff' // JPEG has no transparency
        ctx.fillRect(0, 0, width, height)
        ctx.drawImage(img, 0, 0, width, height)
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82))
        return blob && blob.size < file.size ? { blob, width, height } : original
    } finally {
        URL.revokeObjectURL(url)
    }
}

/** The owner's logo as PNG: as it is, and squared for the tab and home screen. */
export async function logoForm(file: File): Promise<FormData> {
    const url = URL.createObjectURL(file)
    try {
        const img = new Image()
        img.src = url
        await img.decode()
        const w = img.naturalWidth || 512 // an SVG may have no size of its own
        const h = img.naturalHeight || 512
        const draw = async (width: number, height: number, inside: number) => {
            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const k = Math.min((width * inside) / w, (height * inside) / h)
            canvas.getContext('2d')!.drawImage(img, (width - w * k) / 2, (height - h * k) / 2, w * k, h * k)
            return new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error())), 'image/png'))
        }
        const k = Math.min(1, 600 / Math.max(w, h))
        const form = new FormData()
        form.set('logo', await draw(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), 1), 'logo.png')
        form.set('icon', await draw(512, 512, 0.9), 'icon.png')
        return form
    } finally {
        URL.revokeObjectURL(url)
    }
}

export async function copyText(text: string) {
    try {
        await navigator.clipboard.writeText(text)
    } catch {
        // Without HTTPS there is no clipboard API.
        const el = document.createElement('textarea')
        el.value = text
        document.body.append(el)
        el.select()
        document.execCommand('copy')
        el.remove()
    }
}
