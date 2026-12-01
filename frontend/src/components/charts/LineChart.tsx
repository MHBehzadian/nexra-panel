/**
 * Hand-rolled SVG line chart, dependency-free like BarChart. One or more
 * measures over the same days: the days that happened as a solid line, and an
 * optional continuation (a forecast) dashed in the same colour, since it is
 * the same quantity, only not measured yet. The first series gets a soft fill
 * under it. Hovering or tapping anywhere on the plot snaps a crosshair to the
 * nearest day and shows every series' value there. With more than one series
 * a legend sits above the plot and each line is named at its end.
 */

import { useEffect, useId, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

export interface LineDay {
    /** Axis label (shown thinned out). */
    label: string
    /** Full name for the tooltip; falls back to `label`. */
    title?: string
}

export interface LineSeries {
    name: string
    color: string
    /** One value per measured day. */
    actual: number[]
    /** One value per forecast day, drawn dashed after `actual`. */
    forecast?: number[]
}

interface LineChartProps {
    /** Labels for the measured days followed by the forecast days. */
    days: LineDay[]
    series: LineSeries[]
    format: (value: number) => string
    /** Word shown in the tooltip for a forecast day. */
    forecastLabel?: string
    height?: number
    className?: string
}

const PAD_TOP = 12
const PAD_BOTTOM = 24
const PAD_LEFT = 82
const PAD_RIGHT = 8

export function LineChart({
    days,
    series,
    format,
    forecastLabel = 'forecast',
    height = 260,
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
    const gradientId = `lc-${useId().replace(/:/g, '')}`

    const n = days.length
    const measured = series[0]?.actual.length ?? 0
    const lastActual = measured - 1
    const values = (s: LineSeries) => [...s.actual, ...(s.forecast ?? [])]
    const max = Math.max(0, ...series.flatMap(values)) * 1.08 || 1
    const plotW = WIDTH - PAD_LEFT - PAD_RIGHT
    const plotH = height - PAD_TOP - PAD_BOTTOM
    const baseline = PAD_TOP + plotH
    const x = (i: number) => PAD_LEFT + (n > 1 ? (plotW * i) / (n - 1) : plotW / 2)
    const y = (v: number) => PAD_TOP + plotH * (1 - Math.max(0, v) / max)

    const path = (vals: number[], from: number, to: number) =>
        vals
            .slice(from, to + 1)
            .map((v, k) => `${k ? 'L' : 'M'}${x(from + k).toFixed(1)},${y(v).toFixed(1)}`)
            .join(' ')

    // About one label per 70px, always including the first day.
    const every = Math.max(1, Math.ceil((n * 70) / plotW))
    const pick = (clientX: number) => {
        const rect = box.current?.getBoundingClientRect()
        if (!rect || n === 0) return
        const px = ((clientX - rect.left) / rect.width) * WIDTH
        const i = Math.round(((px - PAD_LEFT) / plotW) * (n - 1))
        setActive(Math.min(n - 1, Math.max(0, i)))
    }

    const isForecast = active !== null && active > lastActual
    const tipLeft = active !== null ? (x(active) / WIDTH) * 100 : 0
    const many = series.length > 1

    // Names at the end of each line, nudged apart so they never overlap.
    const endLabels = many
        ? series
              .map((s) => ({ s, y: y(values(s)[n - 1] ?? 0) }))
              .sort((a, b) => a.y - b.y)
              .map((l, i, all) => {
                  if (i > 0 && l.y - all[i - 1].y < 14) l.y = all[i - 1].y + 14
                  return l
              })
        : []

    return (
        <div className={cn('w-full', className)}>
            {many && (
                <div dir="rtl" className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {series.map((s) => (
                        <span key={s.name} className="inline-flex items-center gap-1.5">
                            <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} />
                            {s.name}
                        </span>
                    ))}
                </div>
            )}
            <div
                ref={box}
                dir="ltr"
                className="relative w-full touch-pan-y"
                onMouseMove={(e) => pick(e.clientX)}
                onMouseLeave={() => setActive(null)}
                onClick={(e) => pick(e.clientX)}
            >
                <svg
                    viewBox={`0 0 ${WIDTH} ${height}`}
                    className="block w-full h-auto select-none"
                    role="img"
                    aria-label={series
                        .map((s) => `${s.name}: ${values(s).map((v, i) => `${days[i]?.title ?? days[i]?.label} ${format(v)}`).join(', ')}`)
                        .join(' | ')}
                >
                    <defs>
                        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                            <stop offset="0%" stopColor={series[0]?.color} stopOpacity={0.18} />
                            <stop offset="100%" stopColor={series[0]?.color} stopOpacity={0} />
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
                    {measured > 0 && n > measured && (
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

                    {/* Drawn last-first, so the first (main) series sits on top. */}
                    {[...series].reverse().map((s, ri) => {
                        const main = ri === series.length - 1
                        const all = values(s)
                        const solid = s.actual.length ? path(all, 0, lastActual) : ''
                        const dashed = s.forecast?.length ? path(all, Math.max(0, lastActual), all.length - 1) : ''
                        return (
                            <g key={s.name}>
                                {main && solid && (
                                    <path
                                        d={`${solid} L${x(lastActual).toFixed(1)},${baseline} L${x(0).toFixed(1)},${baseline} Z`}
                                        fill={`url(#${gradientId})`}
                                    />
                                )}
                                {solid && (
                                    <path d={solid} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                                )}
                                {dashed && (
                                    <path
                                        d={dashed}
                                        fill="none"
                                        stroke={s.color}
                                        strokeWidth={2}
                                        strokeOpacity={0.75}
                                        strokeDasharray="6 5"
                                        strokeLinecap="round"
                                    />
                                )}
                            </g>
                        )
                    })}

                    {endLabels.map(({ s, y: ly }) => (
                        <text key={s.name} x={WIDTH - PAD_RIGHT - 2} y={ly - 6} textAnchor="end" className="fill-foreground" fontSize={11} fontWeight={600}>
                            {s.name}
                        </text>
                    ))}

                    {days.map((d, i) =>
                        i % every === 0 || i === n - 1 ? (
                            <text
                                key={i}
                                x={x(i)}
                                y={height - 6}
                                textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}
                                className="fill-muted-foreground"
                                fontSize={11}
                            >
                                {d.label}
                            </text>
                        ) : null
                    )}

                    {active !== null && (
                        <g>
                            <line x1={x(active)} x2={x(active)} y1={PAD_TOP} y2={baseline} stroke="hsl(var(--foreground))" strokeOpacity={0.25} />
                            {series.map((s) => (
                                <circle key={s.name} cx={x(active)} cy={y(values(s)[active] ?? 0)} r={5} fill={s.color} stroke="hsl(var(--card))" strokeWidth={2} />
                            ))}
                        </g>
                    )}
                </svg>

                {active !== null && days[active] && (
                    <div
                        dir="rtl"
                        className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border bg-popover px-2.5 py-1.5 text-xs shadow-md whitespace-nowrap"
                        style={{ left: `${Math.min(85, Math.max(15, tipLeft))}%` }}
                    >
                        <div className="text-muted-foreground">
                            {days[active].title ?? days[active].label}
                            {isForecast ? ` · ${forecastLabel}` : ''}
                        </div>
                        {series.map((s) => (
                            <div key={s.name} className="flex items-center gap-1.5">
                                {many && <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />}
                                {many && <span className="text-muted-foreground">{s.name}:</span>}
                                <bdi dir="ltr" className="font-bold tabular">{format(values(s)[active] ?? 0)}</bdi>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    )
}
