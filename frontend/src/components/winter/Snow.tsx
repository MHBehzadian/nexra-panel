/** Winter on the login page: a gentle snowfall behind the card and a little
 * snow settled on its top edge. December to February only. */

export function isSnowSeason(now = new Date()): boolean {
    const m = now.getMonth()
    return m === 11 || m === 0 || m === 1
}

// Fixed, not Math.random(): the same flakes on every render.
function seeded(seed: number) {
    let s = seed
    return () => {
        s = (s * 16807) % 2147483647
        return (s - 1) / 2147483646
    }
}

const FLAKES = (() => {
    const r = seeded(7)
    return Array.from({ length: 46 }, () => {
        const size = 2 + r() * 4.5
        return {
            left: r() * 100,
            size,
            duration: 9 + r() * 10,
            delay: -r() * 19,
            drift: (r() - 0.5) * 70,
            opacity: 0.45 + r() * 0.5,
            blur: size < 3.2 ? 0.6 : 0,
        }
    })
})()

export const snowStyles = `
.nx-snow{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:0}
.nx-snow i{position:absolute;top:-12px;border-radius:50%;
  background:radial-gradient(circle at 35% 35%, #fff 0 35%, #d6e4f5 75%, #b9cde6 100%);
  box-shadow:0 0 4px rgba(70,110,170,.45);
  animation:nx-snow-fall linear infinite}
@keyframes nx-snow-fall{
  0%{transform:translate3d(0,-12px,0)}
  50%{transform:translate3d(calc(var(--drift) * .6),50vh,0)}
  100%{transform:translate3d(var(--drift),104vh,0)}}
.nx-card-wrap{position:relative;width:100%;max-width:412px;z-index:1}
.nx-snowcap{position:absolute;left:7px;right:7px;top:-17px;height:40px;z-index:2;pointer-events:none;
  filter:drop-shadow(0 3px 3px rgba(50,85,140,.30)) drop-shadow(0 0 1px rgba(80,110,160,.45))}
.nx-snowcap svg{width:100%;height:100%;display:block}
@media (prefers-reduced-motion:reduce){.nx-snow{display:none}}
`

export function Snowfall() {
    return (
        <div className="nx-snow" aria-hidden="true">
            {FLAKES.map((f, i) => (
                <i
                    key={i}
                    style={{
                        left: `${f.left}%`,
                        width: f.size,
                        height: f.size,
                        opacity: f.opacity,
                        filter: f.blur ? `blur(${f.blur}px)` : undefined,
                        animationDuration: `${f.duration}s`,
                        animationDelay: `${f.delay}s`,
                        ['--drift' as string]: `${f.drift}px`,
                    }}
                />
            ))}
        </div>
    )
}

/** Soft heaps of snow along the card's top edge, with a few short drips
 * over the rim. Drawn in a 400×40 box that stretches with the card. */
export function SnowCap() {
    return (
        <div className="nx-snowcap" aria-hidden="true">
            <svg viewBox="0 0 400 40" preserveAspectRatio="none">
                <defs>
                    <linearGradient id="nx-snow-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="#ffffff" />
                        <stop offset=".6" stopColor="#f2f7fd" />
                        <stop offset="1" stopColor="#d3e1f2" />
                    </linearGradient>
                </defs>
                <path
                    fill="url(#nx-snow-fill)"
                    stroke="#c3d5ec"
                    strokeWidth=".8"
                    d="M4 20 C8 11 20 9 32 12 C44 3 62 3 72 10 C84 4 100 6 108 12 C122 1 146 1 158 10
                       C170 5 184 6 194 12 C208 2 232 2 244 10 C256 5 272 6 280 12 C294 2 316 2 328 10
                       C340 5 356 7 364 12 C376 7 392 10 396 20
                       C399 24 398 26 394 26
                       L362 26 C358 26 357 30 356 34 C355 38.5 350 38.5 349 34 C348 30 347 26 343 26
                       L252 26 C248 26 247 29 246.5 31 C246 34 242 34 241.5 31 C241 29 240 26 236 26
                       L130 26 C126 26 125 30 124 35 C123 39.5 117.5 39.5 117 35 C116.5 30 115 26 111 26
                       L58 26 C54 26 53.5 28.5 53 30.5 C52.5 33 49 33 48.5 30.5 C48 28.5 47 26 44 26
                       L6 26 C2 26 1 23 4 20 Z"
                />
                <path
                    d="M34 12 C46 5 60 5 70 11 M160 11 C172 6 184 7 192 12 M282 12 C296 4 314 4 326 10"
                    stroke="#ffffff"
                    strokeWidth="2"
                    strokeLinecap="round"
                    fill="none"
                />
            </svg>
        </div>
    )
}
