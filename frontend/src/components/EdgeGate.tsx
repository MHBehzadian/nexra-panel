import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { getEdgeStatus } from '@/lib/edge'
import { isChatOnly } from '@/lib/auth'

/** While the panel abroad can't be reached, its pages would only show errors:
 * behind the edge, send the admin to the chat-or-panel page instead. A locked
 * admin (signed in on the edge for the chat only) goes there too, before any
 * page of the panel asks it for data and is refused. Without an edge (or once
 * the panel answers), the page shows as always. */
export function EdgeGate({ children }: { children: React.ReactNode }) {
    const chatOnly = isChatOnly()
    const [state, setState] = useState<'wait' | 'hub' | 'panel'>(chatOnly ? 'wait' : 'panel')
    useEffect(() => {
        let live = true
        getEdgeStatus(chatOnly).then((s) => {
            if (!live) return
            const toHub = !!s?.me?.can_chat && (!s.upstream || !!s.me.suspended)
            setState(toHub ? 'hub' : 'panel')
        })
        return () => {
            live = false
        }
    }, [chatOnly])
    if (state === 'hub') return <Navigate to="/hub" replace />
    if (state === 'wait') {
        return (
            <div className="flex min-h-screen items-center justify-center bg-background">
                <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
            </div>
        )
    }
    return <>{children}</>
}
