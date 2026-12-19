import { useEffect, useState } from 'react'
import { settingsAPI } from '@/lib/api'
import { currentYalda, isYaldaLive, loadYalda, subscribeYalda } from '@/lib/yalda'
import { pomegranateDataUri } from '@/components/yalda/Pomegranate'

/** Whether it is Yalda night in the panel right now; re-checked every minute so
 * the pomegranates leave by themselves when it ends. */
export function useYalda(): boolean {
    const [yalda, setYalda] = useState(currentYalda)
    const [now, setNow] = useState(() => Date.now())

    useEffect(() => {
        const off = subscribeYalda(() => setYalda(currentYalda()))
        loadYalda(settingsAPI.getBranding)
        return off
    }, [])

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 60_000)
        return () => clearInterval(timer)
    }, [])

    return isYaldaLive(yalda, now)
}

/** The browser tab shows a pomegranate while Yalda is on, and the usual icon
 * the moment it isn't. */
export function useYaldaTabIcon(live: boolean): void {
    useEffect(() => {
        const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
        if (!link) return
        const usual = link.getAttribute('href') || ''
        if (live) link.setAttribute('href', pomegranateDataUri())
        return () => link.setAttribute('href', usual)
    }, [live])
}
