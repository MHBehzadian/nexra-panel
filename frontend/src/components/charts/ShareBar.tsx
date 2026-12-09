/**
 * One bar split into parts of a whole (a 100% stacked bar), e.g. how much of
 * the month's sales each reseller made. Parts sit in the order given, start
 * of the reading direction first, with a 2px gap between them; hovering or
 * tapping a part names it with its share. The bar never carries identity
 * alone: the legend under it (rendered by the caller or via `legend`) names
 * every part with its percentage.
 */

import { useState } from 'react'
import { cn } from '@/lib/utils'

export interface SharePart {
    key: string
    label: string
    /** 0-100 */
    share: number
    color: string
    /** Extra line in the tooltip, e.g. the volume behind the share. */
    detail?: string
}

interface ShareBarProps {
    parts: SharePart[]
    className?: string
    height?: number
}

const pct = (v: number) => `${v.toLocaleString('fa-IR', { maximumFractionDigits: 1 })}٪`

export function ShareBar({ parts, className, height = 36 }: ShareBarProps): JSX.Element {
    const [active, setActive] = useState<string | null>(null)
    const shown = parts.filter((p) => p.share > 0)
    const hovered = shown.find((p) => p.key === active) ?? null

    // Where the hovered part's middle is, for the tooltip.
    let offset = 0
    let tipAt = 50
    for (const p of shown) {
        if (p.key === active) tipAt = offset + p.share / 2
        offset += p.share
    }

    return (
        <div className={cn('relative w-full', className)} onMouseLeave={() => setActive(null)}>
            <div
                role="img"
                aria-label={shown.map((p) => `${p.label}: ${pct(p.share)}`).join('، ')}
                className="flex w-full gap-[2px] overflow-hidden rounded-lg"
                style={{ height }}
            >
                {shown.map((p) => (
                    <div
                        key={p.key}
                        className="h-full min-w-[3px] transition-opacity"
                        style={{
                            flexGrow: p.share,
                            flexBasis: 0,
                            background: p.color,
                            opacity: active && active !== p.key ? 0.45 : 1,
                        }}
                        onMouseEnter={() => setActive(p.key)}
                        onClick={() => setActive(active === p.key ? null : p.key)}
                    />
                ))}
            </div>
            {hovered && (
                <div
                    className="pointer-events-none absolute bottom-full z-10 mb-2 -translate-x-1/2 rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md whitespace-nowrap"
                    // The bar runs right to left in RTL, so the offset is from the right.
                    style={{ right: `${Math.min(88, Math.max(12, tipAt))}%`, transform: 'translateX(50%)' }}
                >
                    <div className="font-bold">{hovered.label}</div>
                    <div className="text-muted-foreground">
                        {pct(hovered.share)}
                        {hovered.detail && (
                            <>
                                {' · '}
                                <bdi dir="ltr">{hovered.detail}</bdi>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}
