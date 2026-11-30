/**
 * Hand-rolled SVG line chart, dependency-free like BarChart. One measure over
 * time: the points that happened as a solid line with a soft fill under it,
 * and an optional continuation (a forecast) dashed in the same colour, since
 * it is the same quantity, only not measured yet. Hovering or tapping anywhere
 * on the plot snaps a crosshair to the nearest day and shows its value.
 */

import { useEffect, useId, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

export interface LinePoint {
    /** Axis label (shown thinned out). */
    label: string
    value: number
    /** Full name for the tooltip; falls back to `label`. */
    title?: string
}

interface LineChartProps {
    actual: LinePoint[]
    /** Drawn dashed after `actual`, joined to its last point. */
    forecast?: LinePoint[]
    format: (value: number) => string
    /** Word shown in the tooltip for a forecast point. */
    forecastLabel?: string
    height?: number
    color?: string
    className?: string
}

const PAD_TOP = 12
const PAD_BOTTOM = 24
const PAD_LEFT = 82
const PAD_RIGHT = 8

export function LineChart({
    actual,
    forecast = [],
    format,
    forecastLabel = 'forecast',
    height = 260,
    color = 'hsl(var(--brand-blue))',
    className,
}: LineChartProps): JSX.Element {
    const [active, setActive] = useState<number | null>(null)
    // Drawn at the container's real width, so text keeps its size.
    const box = useRef<HTMLDivElement>(null)
    const [WIDTH, setWidth] = useState(640)
    useEffect(() => {
        const el = box.current
        if (!el) return
        const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))))
        observer.observe(el)
        return () => observer.disconnect()
    }, [])

    const points = [...actual, ...forecast]
    const n = points.length
    const max = Math.max(0, ...points.map((p) => p.value)) * 1.08 || 1
    const plotW = WIDTH - PAD_LEFT - PAD_RIGHT
    const plotH = height - PAD_TOP - PAD_BOTTOM
    const baseline = PAD_TOP + plotH
    const x = (i: number) => PAD_LEFT + (n > 1 ? (plotW * i) / (n - 1) : plotW / 2)
    const y = (v: number) => PAD_TOP + plotH * (1 - Math.max(0, v) / max)

    const path = (from: number, to: number) =>
        points
            .slice(from, to + 1)
            .map((p, k) => `${k ? 'L' : 'M'}${x(from + k).toFixed(1)},${y(p.value).toFixed(1)}`)
            .join(' ')
    const lastActual = actual.length - 1
    const solid = actual.length ? path(0, lastActual) : ''
    const dashed = forecast.length ? path(Math.max(0, lastActual), n - 1) : ''
    const area = actual.length
        ? `${solid} L${x(lastActual).toFixed(1)},${baseline} L${x(0).toFixed(1)},${baseline} Z`
        : ''

    // About one label per 70px, always including the first day.
    const every = Math.max(1, Math.ceil((n * 70) / plotW))
    const pick = (clientX: number) => {
        const rect = box.current?.getBoundingClientRect()
        if (!rect || n === 0) return
        const px = ((clientX - rect.left) / rect.width) * WIDTH
        const i = Math.round(((px - PAD_LEFT) / plotW) * (n - 1))
        setActive(Math.min(n - 1, Math.max(0, i)))
    }

    const hovered = active !== null ? points[active] : null
    const isForecast = active !== null && active > lastActual
    const tipLeft = active !== null ? (x(active) / WIDTH) * 100 : 0
    const gradientId = `lc-${useId().replace(/:/g, '')}`

    return (
        <div
            ref={box}
            dir="ltr"
            className={cn('relative w-full touch-pan-y', className)}
            onMouseMove={(e) => pick(e.clientX)}
            onMouseLeave={() => setActive(null)}
            onClick={(e) => pick(e.clientX)}
        >
            <svg
                viewBox={`0 0 ${WIDTH} ${height}`}
                className="block w-full h-auto select-none"
                role="img"
                aria-label={points.map((p) => `${p.title ?? p.label}: ${format(p.value)}`).join(', ')}
            >
                <defs>
                    <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor={color} stopOpacity={0.18} />
                        <stop offset="100%" stopColor={color} stopOpacity={0} />
                    </linearGradient>
                </defs>

                {/* Recessive grid: quarters of the scale, values on the left. */}
                {[1, 0.75, 0.5, 0.25].map((f) => {
                    const gy = PAD_TOP + plotH * (1 - f)
                    return (
                        <g key={f}>
                            <line x1={PAD_LEFT} x2={WIDTH - PAD_RIGHT} y1={gy} y2={gy} stroke="hsl(var(--border))" strokeDasharray="3 4" />
                            <text x={PAD_LEFT - 8} y={gy + 4} textAnchor="end" className="fill-muted-foreground" fontSize={11}>
                                {format(max * f)}
                            </text>
                        </g>
                    )
                })}
                <line x1={PAD_LEFT} x2={WIDTH - PAD_RIGHT} y1={baseline} y2={baseline} stroke="hsl(var(--border))" />

                {/* Where measured days end and the forecast begins. */}
                {forecast.length > 0 && actual.length > 0 && (
                    <line
                        x1={x(lastActual)}
                        x2={x(lastActual)}
                        y1={PAD_TOP}
                        y2={baseline}
                        stroke="hsl(var(--muted-foreground))"
                        strokeOpacity={0.35}
                        strokeDasharray="2 4"
                    />
                )}

                {area && <path d={area} fill={`url(#${gradientId})`} />}
                {solid && <path d={solid} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
                {dashed && (
                    <path
                        d={dashed}
                        fill="none"
                        stroke={color}
                        strokeWidth={2}
                        strokeOpacity={0.75}
                        strokeDasharray="6 5"
                        strokeLinecap="round"
                    />
                )}

                {points.map((p, i) =>
                    i % every === 0 || i === n - 1 ? (
                        <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="fill-muted-foreground" fontSize={11}>
                            {p.label}
                        </text>
                    ) : null
                )}

                {active !== null && hovered && (
                    <g>
                        <line x1={x(active)} x2={x(active)} y1={PAD_TOP} y2={baseline} stroke="hsl(var(--foreground))" strokeOpacity={0.25} />
                        <circle cx={x(active)} cy={y(hovered.value)} r={5} fill={color} stroke="hsl(var(--card))" strokeWidth={2} />
                    </g>
                )}
            </svg>

            {hovered && (
                <div
                    className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md whitespace-nowrap"
                    style={{ left: `${Math.min(88, Math.max(12, tipLeft))}%` }}
                >
                    <div className="text-muted-foreground">
                        {hovered.title ?? hovered.label}
                        {isForecast ? ` · ${forecastLabel}` : ''}
                    </div>
                    <div className="font-bold tabular">{format(hovered.value)}</div>
                </div>
            )}
        </div>
    )
}
