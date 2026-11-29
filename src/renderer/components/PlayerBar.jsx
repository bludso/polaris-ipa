import React, { useEffect, useRef, useState } from 'react'
import { useApp, useAudioTick, fmtTime } from '../app'
import * as I from './icons'

const pipCanvas = document.createElement('canvas')
pipCanvas.width = 640
pipCanvas.height = 360
let pipVideo = null

function startPiP(track) {
  const ctx = pipCanvas.getContext('2d')
  ctx.fillStyle = '#111114'
  ctx.fillRect(0, 0, 640, 360)
  const draw = () => {
    ctx.fillStyle = '#fff'
    ctx.font = '600 30px system-ui'
    ctx.fillText(String(track.title || '').slice(0, 34), 360, 150)
    ctx.fillStyle = '#9a9aa5'
    ctx.font = '22px system-ui'
    ctx.fillText(String(track.artist || '').slice(0, 40), 360, 190)
  }
  if (track?.thumb) {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const s = Math.min(280 / img.width, 280 / img.height)
        ctx.drawImage(img, 40, 40, img.width * s, img.height * s)
      } catch {}
      draw()
    }
    img.onerror = draw
    img.src = track.thumb
  } else draw()
}

async function togglePiP(track) {
  if (!pipVideo) {
    pipVideo = document.createElement('video')
    pipVideo.muted = true
    pipVideo.playsInline = true
  }
  try {
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture()
      return
    }
    startPiP(track)
    const stream = pipCanvas.captureStream(30)
    pipVideo.srcObject = stream
    await pipVideo.play()
    await pipVideo.requestPictureInPicture()
  } catch (e) {
    console.error('pip:', e)
  }
}

export default function PlayerBar() {
  const {
    current, playing, resolving, volume, volFlash, shuffle, repeat,
    togglePlay, playNext, playPrev, seek, changeVolume, toggleLike,
    setShuffle, setRepeat, liked, setQueueOpen, setLyricsOpen, setView,
    room, openArtist, openSidebar
  } = useApp()
  const { position, duration } = useAudioTick()

  const isLiked = current && liked.some((t) => t.id === current.id)
  const barRef = useRef(null)
  const [volOpen, setVolOpen] = useState(false)
  const flashTimer = useRef(null)
  const closeTimer = useRef(null)
  const hoverRef = useRef(false)

  const openVol = () => {
    hoverRef.current = true
    clearTimeout(closeTimer.current)
    setVolOpen(true)
  }
  const closeVol = () => {
    hoverRef.current = false
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => { if (!hoverRef.current) setVolOpen(false) }, 300)
  }

  useEffect(() => {
    const t = (e) => togglePlay()
    window.addEventListener('polaris:toggle-play', t)
    return () => window.removeEventListener('polaris:toggle-play', t)
  }, [togglePlay])

  // volume changed somewhere (media keys, remote, hotkeys) — flash the HUD
  useEffect(() => {
    if (!volFlash) return
    setVolOpen(true)
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(closeVol, 1400)
    return () => clearTimeout(flashTimer.current)
  }, [volFlash])

  const seekFromEvent = (e) => {
    const rect = barRef.current.getBoundingClientRect()
    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    seek(pct * (duration || 0))
  }

  const volPct = Math.round(volume * 100)

  // drag-to-set on the HUD slider (vertical: top = 100%, bottom = 0%)
  const volFromEvent = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    changeVolume(Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height)))
  }
  const dragVol = (e) => {
    if (e.buttons !== 1) return
    volFromEvent(e)
  }

  return (
    <footer className="playerbar">
      <div className="pb-left">
        <button className="icon-btn" onClick={() => setView('settings')} title="Settings"><I.Gear size={16} /></button>
        {current ? (
          <>
            <img className="pb-thumb" src={current.thumb || ''} alt="" onError={(e) => { e.target.style.visibility = 'hidden' }} />
            <div className="pb-meta">
              <div className="pb-title">
                {current.title}
                {current.explicit ? <span className="explicit">E</span> : null}
              </div>
              <div className="pb-artist">
                <button className="artist-link" onClick={() => openArtist(current.artist, current.thumb)} title={`Open ${current.artist}`}>{current.artist}</button>
                {room ? (
                  <span className="room-badge"><I.Dot size={7} />{room.code}</span>
                ) : (
                  <span className="src-tag">{current.source}</span>
                )}
              </div>
            </div>
            <button className={`icon-btn heart ${isLiked ? 'liked' : ''}`} onClick={() => toggleLike(current)}>
              <I.Heart size={17} liked={isLiked} />
            </button>
          </>
        ) : (
          <div className="pb-meta dim">nothing playing</div>
        )}
      </div>

      <div className="pb-center">
        <div className="pb-controls">
          <button className="icon-btn" onClick={playPrev} title="Previous"><I.Prev size={22} /></button>
          <button className="play-btn" onClick={togglePlay} title={playing ? 'Pause' : 'Play'}>
            {resolving ? <span className="spin" /> : playing ? <I.Pause size={20} /> : <I.Play size={20} style={{ marginLeft: 2 }} />}
          </button>
          <button className="icon-btn" onClick={() => playNext(false)} title="Next"><I.Next size={22} /></button>
        </div>
        <div className="pb-seek">
          <span className="t">{fmtTime(position)}</span>
          <div className="seek-bar" ref={barRef} onClick={seekFromEvent}>
            <div className="seek-fill" style={{ width: `${duration ? (position / duration) * 100 : 0}%` }} />
            <div className="seek-knob" style={{ left: `${duration ? (position / duration) * 100 : 0}%` }} />
          </div>
          <span className="t">{fmtTime(duration)}</span>
        </div>
      </div>

      <div className="pb-right">
        <button className={`icon-btn ${shuffle ? 'on' : ''}`} onClick={() => setShuffle(!shuffle)} title="Shuffle"><I.Shuffle size={16} /></button>
        <button className={`icon-btn ${repeat !== 'off' ? 'on' : ''}`} onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')} title="Repeat">
          {repeat === 'one' ? <I.RepeatOne size={16} /> : <I.Repeat size={16} />}
        </button>
        <button className="icon-btn" onClick={() => setLyricsOpen(true)} title="Lyrics"><I.Lyrics size={16} /></button>
        <button className="icon-btn" onClick={() => setQueueOpen(true)} title="Queue"><I.Queue size={16} /></button>
        <div className="vol-wrap" onMouseEnter={openVol} onMouseLeave={closeVol}>
          <button className="icon-btn" onClick={() => setVolOpen((o) => !o)} title="Volume">
            {volume === 0 ? <I.VolumeMute size={16} /> : <I.Volume size={16} />}
          </button>
          {volOpen && (
            <div className="vol-hud">
              <div className="vol-card">
                <I.Volume size={18} />
                <div className="vol-pct">{volPct}%</div>
                <div className="vol-slider"
                  onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); volFromEvent(e) }}
                  onPointerMove={dragVol}>
                  <div className="vol-fill" style={{ height: `${volPct}%` }} />
                </div>
              </div>
              <button className="vol-mute" onClick={() => changeVolume(volume > 0 ? 0 : 0.8)} title="Mute">
                {volume === 0 ? <I.VolumeMute size={14} /> : <I.Volume size={14} />}
              </button>
            </div>
          )}
        </div>
        <button className="icon-btn" onClick={() => togglePiP(current)} title="Picture in picture"><I.PiP size={16} /></button>
        <button className="icon-btn" onClick={openSidebar} title="Menu"><I.Menu size={17} /></button>
      </div>
    </footer>
  )
}
