import React, { useEffect, useRef, useState } from 'react'
import { useApp, fmtTime } from '../app'
import { subscribe, getTick } from '../audio'
import * as I from './icons'

// module-cached color extraction — one canvas, one draw per unique thumb
const tintCache = new Map()
function extractTint(url) {
  if (!url) return null
  if (tintCache.has(url)) return tintCache.get(url)
  let result = null
  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = 48
      c.height = 48
      const ctx = c.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(img, 0, 0, 48, 48)
      let r = 0, g = 0, b = 0, wSum = 0
      try {
        const d = ctx.getImageData(0, 0, 48, 48).data
        for (let i = 0; i < d.length; i += 4) {
          const rr = d[i], gg = d[i + 1], bb = d[i + 2]
          const mx = Math.max(rr, gg, bb), mn = Math.min(rr, gg, bb)
          const sat = mx === 0 ? 0 : (mx - mn) / mx
          const lum = (rr * 0.3 + gg * 0.59 + bb * 0.11) / 255
          // favour saturated, mid-brightness pixels — avoids near-black/near-white averaging
          const w = 0.4 + sat * 1.2 + (1 - Math.abs(lum - 0.55)) * 0.8
          r += rr * w; g += gg * w; b += bb * w; wSum += w
        }
      } catch {}
      if (wSum) result = [Math.round(r / wSum), Math.round(g / wSum), Math.round(b / wSum)]
      tintCache.set(url, result)
    }
    img.onerror = () => tintCache.set(url, null)
    img.src = url
  } catch { tintCache.set(url, null) }
  return result
}

// full-screen now playing sheet — drag to dismiss, drag to scrub
export default function NowPlaying({ onClose }) {
  const {
    current, playing, resolving, togglePlay, playNext, playPrev, seek,
    shuffle, setShuffle, repeat, setRepeat, liked, toggleLike,
    toggleQueue, toggleLyrics, notify, openArtist,
    syncAccount, syncConnected, syncDevices, transferDevice, setView
  } = useApp()
  const [tint, setTint] = useState(null)
  const [pos, setPos] = useState(0)
  const [dragY, setDragY] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [scrubbing, setScrubbing] = useState(false)
  const [scrubX, setScrubX] = useState(0)
  const [devicesOpen, setDevicesOpen] = useState(false)
  const dragRef = useRef(null)
  const scrubElRef = useRef(null)
  const scrubbingRef = useRef(false)

  const duration = Number(current?.seconds || current?.duration) || 0
  const isLiked = !!current && liked.some((t) => t.id === current.id)

  useEffect(() => {
    if (current?.thumb) {
      const t = extractTint(current.thumb)
      setTint(t)
      // async completion after cache miss — re-read once the image resolves
      const timer = setTimeout(() => {
        const late = tintCache.get(current.thumb)
        if (late !== undefined) setTint(late)
      }, 600)
      return () => clearTimeout(timer)
    }
    setTint(null)
  }, [current?.thumb])

  useEffect(() => subscribe(() => {
    if (scrubbingRef.current) return
    const { position, duration: d } = getTick()
    const dur = d || duration
    setPos(dur > 0 ? Math.min(dur, Math.max(0, position)) : 0)
  }), [duration])

  const pct = duration > 0 ? Math.min(1, pos / duration) : 0
  const displayPos = scrubbing ? scrubX * duration : pos

  const onPointerDown = (e) => {
    if (e.target.closest?.('.m-sheet')) return
    dragRef.current = { y: e.clientY, t: performance.now(), dy: 0, vy: 0, moved: false }
  }

  const onPointerMove = (e) => {
    const d = dragRef.current
    if (!d) return
    d.dy = e.clientY - d.y
    const dt = Math.max(1, performance.now() - d.t)
    d.vy = d.dy / dt
    if (d.dy > 8 || d.moved) { d.moved = true; setDragging(true) }
    if (d.dy > 0) setDragY(d.dy)
  }

  const onPointerUp = () => {
    const d = dragRef.current
    dragRef.current = null
    if (!d) return
    const shouldClose = d.dy > 140 || d.vy > 0.6
    if (shouldClose) { onClose() } else { setDragY(0); setDragging(false) }
  }

  const scrubFromEvent = (e) => {
    const el = scrubElRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    setScrubX(x)
    return x
  }

  const onScrubStart = (e) => {
    e.stopPropagation()
    setScrubbing(true)
    scrubbingRef.current = true
    scrubFromEvent(e)
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const onScrubMove = (e) => {
    if (scrubbingRef.current) scrubFromEvent(e)
  }

  const onScrubEnd = (e) => {
    if (!scrubbingRef.current) return
    scrubbingRef.current = false
    setScrubbing(false)
    const x = scrubFromEvent(e)
    if (duration > 0) seek(x * duration)
  }

  const cast = () => {
    if (!syncAccount) { notify('sign in to use devices'); setDevicesOpen(false); setView('account'); return }
    setDevicesOpen((o) => !o)
  }

  return (
    <div
      className={`m-np ${dragging ? 'dragging' : ''}`}
      style={{ '--np-tint': tint ? `${tint[0]},${tint[1]},${tint[2]}` : '18,18,18' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {current?.thumb && <div className="m-np-bg" style={{ backgroundImage: `url("${current.thumb.replace(/"/g, '%22')}")` }} />}
      <div className="m-np-shade" />

      <div
        className="m-np-panel"
        style={{ transform: dragY ? `translateY(${dragY}px)` : undefined }}
      >
        <div className="m-np-grabber" />

        <header className="m-np-topbar">
          <span className="m-np-label">{current?.source || 'Now playing'}</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close player"><I.Back size={20} style={{ transform: 'rotate(-90deg)' }} /></button>
        </header>

        <div className="m-np-art">
          {current?.thumb
            ? <img src={current.thumb} alt="" onError={(e) => { e.target.style.display = 'none' }} />
            : <I.Mic size={64} />}
        </div>

        <div className="m-np-meta">
          <div className="m-np-title">{current?.title} {current?.explicit ? <span className="explicit">E</span> : null}</div>
          <button className="artist-link m-np-artist" onClick={() => { if (current) { onClose(); openArtist(current.artist, current.thumb) } }}>{current?.artist}</button>
        </div>

        <div className="m-np-scrub-wrap">
          <div className="m-np-scrub" ref={scrubElRef}
            onPointerDown={onScrubStart}
            onPointerMove={onScrubMove}
            onPointerUp={onScrubEnd}
            onPointerCancel={onScrubEnd}>
            <div className="m-np-scrub-track">
              <div className="m-np-scrub-fill" style={{ width: `${(scrubbing ? scrubX : pct) * 100}%` }} />
              <div className="m-np-scrub-knob" style={{ left: `${(scrubbing ? scrubX : pct) * 100}%` }} />
            </div>
          </div>
          <div className="m-np-times">
            <span>{fmtTime(displayPos)}</span>
            <span>{fmtTime(duration)}</span>
          </div>
        </div>

        <div className="m-np-controls">
          <button className={`m-np-ctrl ${shuffle ? 'on' : ''}`} onClick={() => setShuffle(!shuffle)} aria-label="Shuffle"><I.Shuffle size={20} /></button>
          <button className="m-np-ctrl" onClick={playPrev} aria-label="Previous"><I.Prev size={28} /></button>
          <button className="m-np-play" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>
            {resolving ? <span className="spin" /> : playing ? <I.Pause size={30} /> : <I.Play size={30} style={{ marginLeft: 3 }} />}
          </button>
          <button className="m-np-ctrl" onClick={() => playNext(false)} aria-label="Next"><I.Next size={28} /></button>
          <button className={`m-np-ctrl ${repeat !== 'off' ? 'on' : ''}`} onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')} aria-label="Repeat">
            {repeat === 'one' ? <I.RepeatOne size={20} /> : <I.Repeat size={20} />}
          </button>
        </div>

        <div className="m-np-secondary">
          <button className={`m-np-heart ${isLiked ? 'liked' : ''}`} onClick={() => current && toggleLike(current)} aria-label={isLiked ? 'Unlike' : 'Like'}>
            <I.Heart size={20} liked={isLiked} />
          </button>
          <button className="m-np-round" onClick={toggleQueue} aria-label="Queue"><I.Queue size={19} /></button>
          <button className="m-np-round" onClick={toggleLyrics} aria-label="Lyrics"><I.Lyrics size={19} /></button>
          <button className={`m-np-round ${devicesOpen ? 'on' : ''}`} onClick={cast} aria-label="Devices">
            {syncConnected ? <I.Cast size={18} /> : <I.Phone size={18} />}
          </button>
        </div>
      </div>

      {devicesOpen && (
        <div className="m-sheet-backdrop" onClick={() => setDevicesOpen(false)}>
          <div className="m-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="m-sheet-handle" />
            <h3 className="m-sheet-title">Playback devices</h3>
            {(syncDevices || []).map((d) => (
              <button className="m-device-row" key={d.id} onClick={() => { if (!d.isActive) transferDevice(d.id); setDevicesOpen(false) }}>
                <span className="m-device-icon">{d.type === 'mobile' ? <I.Phone size={16} /> : <I.Monitor size={16} />}</span>
                <div className="m-device-meta">
                  <div>{d.name}</div>
                  <div className="dim small">{d.isActive ? 'playing here' : 'hand off playback'}</div>
                </div>
                {d.isActive && <I.Check size={16} />}
              </button>
            ))}
            {(!syncDevices || !syncDevices.length) && <div className="dim pad">No other devices online. Open Track on your phone and sign in with the same account.</div>}
            {!syncAccount && <button className="m-wide-btn" onClick={() => { setDevicesOpen(false); setView('account') }}><I.Link size={14} />Sign in to sync</button>}
          </div>
        </div>
      )}
    </div>
  )
}
