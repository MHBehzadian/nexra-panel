/**
 * Weekday x hour heatmap: one row per day of the week, one cell per hour.
 * Magnitude is one hue, light to dark (the brand blue at rising opacity, so it
 * reads on both themes); the darkest cell is the busiest hour. Hovering or
 * tapping a cell shows its value. Hours run left to right like a clock face,
 * whatever the page direction.
 */

import { useState } from 'react'
import { cn } from '@/lib/utils'

interface HeatmapProps {
    /** rows x 24 values */
    grid: number[][]
    rowLabels: string[]
    format: (value: number) => string
    /** Tooltip heading for a cell. */
    cellTitle: (row: number, hour: number) => string
    className?: string
}

const hourLabel = (h: number) => h.toLocaleString('fa-IR')

export function Heatmap({ grid, rowLabels, format, cellTitle, className }: HeatmapProps): JSX.Element {
    const [active, setActive] = useState<[number, number] | null>(null)
    const max = Math.max(0, ...grid.flat())

    return (
        <div dir="ltr" className={cn('relative w-full', className)} onMouseLeave={() => setActive(null)}>
            <div className="grid gap-[2px]" style={{ gridTemplateColumns: 'auto repeat(24, minmax(0, 1fr))' }}>
                {grid.map((row, r) => (
                    <div key={r} className="contents">
                        <div className="pr-2 text-[11px] leading-none text-muted-foreground self-center text-right whitespace-nowrap" dir="rtl">
                            {rowLabels[r]}
                        </div>
                        {row.map((v, h) => {
                            const t = max > 0 ? v / max : 0
                            const on = active && active[0] === r && active[1] === h
                            return (
                                <div
                                    key={h}
                                    className={cn('aspect-square min-h-[10px] rounded-[3px]', on && 'ring-2 ring-foreground/60')}
                                    style={{
                                        background: v > 0 ? `hsl(var(--brand-blue) / ${(0.08 + 0.92 * t).toFixed(3)})` : 'hsl(var(--muted))',
                                    }}
                                    onMouseEnter={() => setActive([r, h])}
                                    onClick={() => setActive([r, h])}
                                />
                            )
                        })}
                    </div>
                ))}
                <div />
                {Array.from({ length: 24 }, (_, h) => (
                    <div key={h} className="pt-1 text-center text-[10px] text-muted-foreground">
                        {h % 3 === 0 ? hourLabel(h) : ''}
                    </div>
                ))}
            </div>

            {active && (
                <div
                    dir="rtl"
                    className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md whitespace-nowrap"
                    style={{
                        left: `${Math.min(85, Math.max(15, ((active[1] + 0.5) / 24) * 100))}%`,
                        top: `${(active[0] / (grid.length + 1)) * 100}%`,
                    }}
                >
                    <div className="text-muted-foreground">{cellTitle(active[0], active[1])}</div>
                    <bdi dir="ltr" className="font-bold">{format(grid[active[0]][active[1]])}</bdi>
                </div>
            )}

            {/* Scale: what light and dark mean. */}
            <div className="mt-3 flex items-center justify-end gap-2 text-[11px] text-muted-foreground" dir="rtl">
                <span>کم‌مصرف</span>
                <div className="h-2 w-24 rounded" style={{ background: 'linear-gradient(to left, hsl(var(--brand-blue) / 0.08), hsl(var(--brand-blue)))' }} />
                <span>پرمصرف</span>
            </div>
        </div>
    )
}
