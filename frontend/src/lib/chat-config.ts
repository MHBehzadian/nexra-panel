/** Finds the configs inside a chat message, so each can be shown left to right
 * and copied whole: share links (vless://, vmess://, …), an Xray/sing-box JSON
 * and a WireGuard file. */

export interface TextPart {
    config: boolean
    text: string
}

const SCHEMES = 'vless|vmess|trojan|ss|ssr|hysteria2?|hy2|tuic|anytls|wireguard|wg|socks5?'
// The name after # may hold spaces, so it runs to the end of the line, or to
// the next config on it.
const LINK = new RegExp(`\\b(?:${SCHEMES})://[^\\s#]+(?:#.*?(?=\\s+(?:${SCHEMES})://|$))?`, 'gim')

type Range = [from: number, to: number]

function jsonRange(text: string): Range | null {
    const from = text.indexOf('{')
    const to = text.lastIndexOf('}') + 1
    if (from < 0 || to <= from) return null
    try {
        const o = JSON.parse(text.slice(from, to))
        return o.outbounds || o.inbounds ? [from, to] : null
    } catch {
        return null
    }
}

function wireguardRange(text: string): Range | null {
    const from = text.search(/^[ \t]*\[Interface\]/im)
    if (from < 0) return null
    let at = from
    let to = from
    for (const line of text.slice(from).split('\n')) {
        const l = line.trim()
        if (l && !/^(\[(Interface|Peer)\]|[#;].*|\w+\s*=.*)$/i.test(l)) break
        at += line.length
        if (l) to = at
        at += 1
    }
    return /\[Peer\]/i.test(text.slice(from, to)) ? [from, to] : null
}

/** The message cut into plain text and configs, in order. */
export function splitConfigs(raw: string): TextPart[] {
    // A form turns every line break into CRLF on its way to the server.
    const text = raw.replace(/\r\n?/g, '\n')
    const block = jsonRange(text) ?? wireguardRange(text)
    const ranges: Range[] = block ? [block] : [...text.matchAll(LINK)].map((m) => [m.index!, m.index! + m[0].trimEnd().length])

    const parts: TextPart[] = []
    const plain = (s: string) => {
        // A config stands on its own lines; the breaks around it would only
        // leave gaps.
        const t = ranges.length ? s.replace(/^\s*\n|\n\s*$/g, '') : s
        if (t.trim()) parts.push({ config: false, text: t })
    }
    let at = 0
    for (const [from, to] of ranges) {
        plain(text.slice(at, from))
        parts.push({ config: true, text: text.slice(from, to) })
        at = to
    }
    plain(text.slice(at))
    return parts
}
