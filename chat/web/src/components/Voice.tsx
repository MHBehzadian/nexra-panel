import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { clock, cn } from '@/lib/utils'

export function VoicePlayer({ src, duration, mine }: { src: string; duration?: number; mine: boolean }) {
    const audio = useRef<HTMLAudioElement>(null)
    const [playing, setPlaying] = useState(false)
    const [pos, setPos] = useState(0)
    const total = duration && duration > 0 ? duration : 0
    const pct = total ? Math.min(100, (pos / total) * 100) : 0

    return (
        <div className="flex w-[220px] max-w-full items-center gap-3" dir="ltr">
            <audio
                ref={audio}
                src={src}
                preload="none"
                onPlay={(e) => {
                    // One voice at a time.
                    document.querySelectorAll('audio').forEach((a) => a !== e.currentTarget && a.pause())
                    setPlaying(true)
                }}
                onPause={() => setPlaying(false)}
                onEnded={() => {
                    setPlaying(false)
                    setPos(0)
                }}
                onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
            />
            <button
                onClick={() => (audio.current?.paused ? void audio.current.play().catch(() => {}) : audio.current?.pause())}
                className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', mine ? 'bg-white text-brand' : 'bg-brand text-white')}
                aria-label={playing ? 'توقف' : 'پخش'}
            >
                {playing ? <Pause className="h-4 w-4" fill="currentColor" /> : <Play className="ml-0.5 h-4 w-4" fill="currentColor" />}
            </button>
            <div className="flex-1">
                <div
                    onClick={(e) => {
                        if (!audio.current || !total) return
                        const rect = e.currentTarget.getBoundingClientRect()
                        audio.current.currentTime = ((e.clientX - rect.left) / rect.width) * total
                    }}
                    className="cursor-pointer py-1.5"
                >
                    <div className={cn('h-1.5 rounded-full', mine ? 'bg-white/35' : 'bg-foreground/15')}>
                        <div className={cn('h-full rounded-full', mine ? 'bg-white' : 'bg-brand')} style={{ width: `${pct}%` }} />
                    </div>
                </div>
                <div className={cn('text-[11px] tabular-nums', mine ? 'text-white/80' : 'text-muted-foreground')}>{clock(playing || pos ? pos : total)}</div>
            </div>
        </div>
    )
}

function voiceType(): string {
    if (typeof MediaRecorder === 'undefined') return ''
    return ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? ''
}

/** Records from the microphone, five minutes at most. */
export function useRecorder(onDone: (blob: Blob, seconds: number) => void, onError: (text: string) => void) {
    const [recording, setRecording] = useState(false)
    const [elapsed, setElapsed] = useState(0)
    const rec = useRef<MediaRecorder | null>(null)
    const keep = useRef(true)
    const timer = useRef<ReturnType<typeof setInterval>>()
    const done = useRef(onDone)
    done.current = onDone

    const stop = (send: boolean) => {
        keep.current = send
        if (rec.current?.state === 'recording') rec.current.stop()
    }
    // Leaving the room throws the recording away.
    useEffect(() => () => stop(false), [])

    const start = async () => {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
            onError(window.isSecureContext ? 'مرورگر شما ضبط صدا را پشتیبانی نمی‌کند.' : 'ضبط صدا فقط روی نشانی https کار می‌کند.')
            return
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
            const type = voiceType()
            const r = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined)
            const chunks: Blob[] = []
            const started = Date.now()
            keep.current = true
            r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
            r.onstop = () => {
                stream.getTracks().forEach((t) => t.stop())
                clearInterval(timer.current)
                setRecording(false)
                const seconds = (Date.now() - started) / 1000
                if (keep.current && seconds >= 0.8) done.current(new Blob(chunks, { type: r.mimeType || type || 'audio/webm' }), seconds)
            }
            rec.current = r
            setElapsed(0)
            timer.current = setInterval(() => {
                const s = (Date.now() - started) / 1000
                setElapsed(s)
                if (s >= 300) stop(true)
            }, 250)
            r.start(1000)
            setRecording(true)
        } catch {
            onError('اجازه دسترسی به میکروفون داده نشد.')
        }
    }
    return { recording, elapsed, start, stop }
}
