import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { getEdgeStatus } from '@/lib/edge'

/** While the panel abroad can't be reached, its pages would only show errors:
 * behind the edge, send the admin to the chat-or-panel page instead. Without
 * an edge (or once the panel answers), the page shows as always. */
export function EdgeGate({ children }: { children: React.ReactNode }) {
    const [away, setAway] = useState(false)
    useEffect(() => {
        let live = true
        getEdgeStatus().then((s) => live && setAway(!!s && !s.upstream && !!s.me?.can_chat))
        return () => {
            live = false
        }
    }, [])
    if (away) return <Navigate to="/hub" replace />
    return <>{children}</>
}
