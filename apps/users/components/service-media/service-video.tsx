'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import {
  IconMaximize,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconVolume,
  IconVolumeOff,
} from '@tabler/icons-react'
import { formatClipLength } from '@repo/core/service-media'
import type { ServiceMedia } from '@repo/core/types'
import { useT } from '@repo/core/i18n'

/**
 * A garage's service video in the details sheet. It starts when the sheet
 * opens. Browsers refuse sound until a tap, so a start blocked for that
 * reason is retried muted and the sound button turns it on. A pause while
 * the file is still buffering is left paused. The poster stays until the
 * first frame. Controls: progress, pause, sound, full screen.
 *
 * The file is an H.264 MP4 on R2.
 */
export function ServiceVideo({
  video,
  serviceName,
  tag,
}: {
  video: ServiceMedia
  serviceName: string
  /** The "From <garage>" label over the top-left corner. */
  tag: ReactNode
}) {
  const t = useT()
  const ref = useRef<HTMLVideoElement>(null)
  const [started, setStarted] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [needsTap, setNeedsTap] = useState(false)
  const [time, setTime] = useState(0)
  const [failed, setFailed] = useState(false)
  const duration = video.durationSecs ?? 0

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let stopped = false
    setNeedsTap(false)
    setFailed(false)
    setStarted(false)
    setPlaying(false)
    el.src = video.url
    const go = async () => {
      try {
        await el.play()
      } catch (err) {
        if (stopped) return
        // Only a browser that blocked sound is retried muted. Pausing while
        // the file is still buffering rejects play() too, and that stays paused.
        if (!(err instanceof DOMException) || err.name !== 'NotAllowedError') return
        el.muted = true
        setMuted(true)
        try {
          await el.play()
        } catch (err) {
          if (stopped) return
          if (err instanceof DOMException && err.name === 'AbortError') return
          setNeedsTap(true)
        }
      }
    }
    void go()
    return () => {
      stopped = true
      el.pause()
    }
  }, [video.url])

  const start = async () => {
    const el = ref.current
    if (!el) return
    setNeedsTap(false)
    try {
      if (!el.src) el.src = video.url
      await el.play()
    } catch {
      setFailed(true)
    }
  }

  const toggle = () => {
    const el = ref.current
    if (!el) return
    if (!started) {
      void start()
    } else if (el.paused) {
      void el.play().catch(() => setFailed(true))
    } else {
      el.pause()
    }
  }

  const fullscreen = () => {
    const el = ref.current as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null
    if (!el) return
    // iPhone Safari only takes a video full screen through its own call.
    if (el.requestFullscreen) void el.requestFullscreen().catch(() => el.webkitEnterFullscreen?.())
    else el.webkitEnterFullscreen?.()
  }

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-[14px] border border-border bg-surface-elevated">
      <video
        ref={ref}
        poster={video.posterUrl ?? undefined}
        playsInline
        muted={muted}
        aria-label={t('Video of {serviceName}', { serviceName })}
        className="absolute inset-0 size-full object-cover"
        onPlay={() => {
          setStarted(true)
          setNeedsTap(false)
        }}
        onPlaying={() => {
          setPlaying(true)
          setNeedsTap(false)
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onError={() => setFailed(true)}
      />
      {/* The poster as an image until the first frame is actually playing. */}
      {!playing && video.posterUrl && (
        <Image
          src={video.posterUrl}
          alt=""
          fill
          unoptimized
          sizes="(max-width: 428px) 100vw, 400px"
          className="object-cover"
        />
      )}

      <div className="absolute left-2.5 top-2.5 z-10">{tag}</div>

      {needsTap && !playing ? (
        <button
          type="button"
          onClick={toggle}
          aria-label={t('Play video of {serviceName}', { serviceName })}
          className="absolute inset-0 z-[5] flex items-center justify-center focus-visible:outline-none"
        >
          <span className="flex size-14 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm ring-1 ring-white/15">
            <IconPlayerPlayFilled size={22} aria-hidden="true" />
          </span>
        </button>
      ) : playing ? (
        // While playing, a tap anywhere pauses, as on every phone player.
        <button
          type="button"
          onClick={toggle}
          aria-label={t('Pause video')}
          className="absolute inset-0 z-[5] focus-visible:outline-none"
        />
      ) : null}

      {!started && duration > 0 && (
        <span className="absolute bottom-2.5 right-2.5 z-10 rounded-[8px] bg-black/70 px-2 py-1 text-t4 font-medium text-white">
          <span className="font-numeric">{formatClipLength(duration)}</span>
        </span>
      )}

      {started && (
        <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/70 to-transparent px-3 pb-1 pt-6">
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(time, duration || 1)}
            onChange={(e) => {
              if (ref.current) ref.current.currentTime = Number(e.target.value)
            }}
            aria-label={t('Video position')}
            className="h-1 w-full cursor-pointer accent-brand-white"
          />
          <div className="flex items-center text-white">
            <button
              type="button"
              onClick={toggle}
              aria-label={playing ? t('Pause video') : t('Play video')}
              className="flex size-11 items-center justify-center"
            >
              {playing ? (
                <IconPlayerPauseFilled size={20} aria-hidden="true" />
              ) : (
                <IconPlayerPlayFilled size={20} aria-hidden="true" />
              )}
            </button>
            <span className="font-numeric text-t4">
              {formatClipLength(time)} / {formatClipLength(duration)}
            </span>
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? t('Sound on') : t('Sound off')}
              className="ml-auto flex size-11 items-center justify-center"
            >
              {muted ? (
                <IconVolumeOff size={20} aria-hidden="true" />
              ) : (
                <IconVolume size={20} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={fullscreen}
              aria-label={t('Full screen')}
              className="flex size-11 items-center justify-center"
            >
              <IconMaximize size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {failed && (
        <p
          role="status"
          className="absolute inset-x-0 bottom-0 z-10 bg-black/75 px-3 py-2 text-t5 text-error"
        >
          {t('The video did not load. Check the connection and try again.')}
        </p>
      )}
    </div>
  )
}
