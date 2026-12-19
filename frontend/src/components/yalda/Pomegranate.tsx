// A small pomegranate for Yalda night: round fruit, its crown and one leaf.
// Drawn here rather than an emoji — there is no pomegranate emoji, and this
// keeps the same red on every phone and in both themes.

import { useId, type CSSProperties } from 'react'

// The shapes, shared by the component and the tab icon. No leaf (that read as
// an apple): a wide crown, and a split in the skin showing its seeds.
const SHAPES = (fill: string) => `
<path d='M32 14c-11 0-21 9-21 23s9.5 22 21 22 21-8 21-22-10-23-21-23z' fill='${fill}'/>
<path d='M26 17 L22 6 L28.5 11 L32 4 L35.5 11 L42 6 L38 17 Z' fill='#8f1024'/>
<path d='M26 17h12v3c-3 1.5-9 1.5-12 0z' fill='#a3142a'/>
<path d='M36 36c5-3 12-1 15 4-1 7-6 12-12 13-5-4-6-11-3-17z' fill='#f6d9c4'/>
<g fill='#d01a3a'><ellipse cx='41' cy='41' rx='2.3' ry='2.8'/><ellipse cx='46' cy='42' rx='2.3' ry='2.8'/><ellipse cx='43.5' cy='46.5' rx='2.3' ry='2.8'/><ellipse cx='39' cy='46' rx='2.2' ry='2.7'/><ellipse cx='48' cy='46.5' rx='2' ry='2.5'/><ellipse cx='41.5' cy='50.5' rx='2' ry='2.5'/></g>
<g fill='#fff' fill-opacity='.55'><circle cx='40.4' cy='40.2' r='.7'/><circle cx='45.4' cy='41.2' r='.7'/><circle cx='42.9' cy='45.7' r='.7'/><circle cx='38.4' cy='45.2' r='.7'/></g>
<ellipse cx='23' cy='29' rx='6' ry='3.4' transform='rotate(-35 23 29)' fill='#fff' fill-opacity='.32'/>`

const gradient = (id: string) =>
    `<radialGradient id='${id}' cx='36%' cy='36%' r='72%'><stop offset='0' stop-color='#f0475b'/><stop offset='.55' stop-color='#c8192f'/><stop offset='1' stop-color='#7a0b1b'/></radialGradient>`

/** The SVG markup on its own, for places that need a string (the tab icon). */
export function pomegranateSvg(): string {
    return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><defs>${gradient('g')}</defs>${SHAPES('url(#g)')}</svg>`
}

export function pomegranateDataUri(): string {
    return `data:image/svg+xml;utf8,${encodeURIComponent(pomegranateSvg())}`
}

export function Pomegranate({ className, title, style }: { className?: string; title?: string; style?: CSSProperties }) {
    // Its own gradient id: a page shows several, some of them hidden (the
    // phone menu), and a shared id drawn from a hidden one paints nothing.
    const gid = `nx-pom-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
    return (
        <svg
            viewBox="0 0 64 64"
            className={className}
            style={style}
            role={title ? 'img' : undefined}
            aria-label={title}
            aria-hidden={title ? undefined : true}
            dangerouslySetInnerHTML={{ __html: `<defs>${gradient(gid)}</defs>${SHAPES(`url(#${gid})`)}` }}
        />
    )
}
