import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '../app'
import { PlaybackSeek } from './PlaybackUI'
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
    setShuffle, setRepeat, liked, toggleQueue, toggleLyrics, queueOpen, lyricsOpen,
    room, openArtist,
    syncConnected, syncDevices, transferDevice
  } = useApp()

  const isLiked = current && liked.some((t) => t.id === current.id)
  const [volOpen, setVolOpen] = useState(false)
  const [volPos, setVolPos] = useState({ left: 0, bottom: 90 })
  const volBtnRef = useRef(null)
  const flashTimer = useRef(null)
  const closeTimer = useRef(null)
  const hoverRef = useRef(false)
  const [castOpen, setCastOpen] = useState(false)
  const castRef = useRef(null)

  const positionHud = () => {
    const r = volBtnRef.current?.getBoundingClientRect()
    if (r) setVolPos({ left: r.left + r.width / 2, bottom: window.innerHeight - r.top + 8 })
  }

  const openVol = () => {
    hoverRef.current = true
    clearTimeout(closeTimer.current)
    positionHud()
    setVolOpen(true)
  }
  const closeVol = () => {
    hoverRef.current = false
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => { if (!hoverRef.current) setVolOpen(false) }, 300)
  }

  useEffect(() => {
    if (!castOpen) return
    const close = (e) => {
      if (castRef.current?.contains(e.target)) return
      if (e.target.closest('.cast-pop')) return
      setCastOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [castOpen])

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

  useEffect(() => {
    if (!volOpen) return
    const reposition = () => positionHud()
    window.addEventListener('resize', reposition)
    return () => window.removeEventListener('resize', reposition)
  }, [volOpen])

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
    <>
      <footer className={`playerbar ${lyricsOpen ? 'lyrics-open' : ''}`}>
      <div className="pb-left">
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
        <PlaybackSeek onSeek={seek} fallbackDuration={Number(current?.seconds || current?.duration) || 0} />
      </div>

      <div className="pb-right">
        <button className="icon-btn hide-mobile" onClick={() => setShuffle(!shuffle)} title="Shuffle"><I.Shuffle size={16} /></button>
        <button className={`icon-btn hide-mobile ${repeat !== 'off' ? 'on' : ''}`} onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')} title="Repeat">
          {repeat === 'one' ? <I.RepeatOne size={16} /> : <I.Repeat size={16} />}
        </button>
        <button className={`icon-btn hide-mobile ${lyricsOpen ? 'on' : ''}`} onClick={toggleLyrics} title="Lyrics"><I.Lyrics size={16} /></button>
        <button className={`icon-btn ${queueOpen ? 'on' : ''}`} onClick={toggleQueue} title="Queue"><I.Queue size={16} /></button>
        <div className="vol-wrap hide-mobile" onMouseEnter={openVol} onMouseLeave={closeVol}>
          <button ref={volBtnRef} className="icon-btn" onClick={openVol} title="Volume">
            {volume === 0 ? <I.VolumeMute size={16} /> : <I.Volume size={16} />}
          </button>
        </div>
        <button className={`icon-btn hide-mobile ${castOpen ? 'on' : ''}`} ref={castRef} onClick={() => setCastOpen((o) => !o)} title="Devices">
          <I.Cast size={16} />
        </button>
        <button className="icon-btn hide-mobile" onClick={() => togglePiP(current)} title="Picture in picture"><I.PiP size={16} /></button>
      </div>
      </footer>
      {castOpen && createPortal(
        <div className="cast-pop" style={{ right: 16, bottom: 92 }} onClick={(e) => e.stopPropagation()}>
          <div className="cast-head">
            <div className="cast-title">Track Connect</div>
            <div className="dim small">{syncConnected ? 'your devices' : 'not signed in'}</div>
          </div>
          {(syncDevices || []).map((d) => (
            <div key={d.id} className={`cast-device ${d.isActive ? 'active' : ''}`}>
              <span className="cast-device-icon">{d.type === 'mobile' ? <I.Phone size={15} /> : <I.Monitor size={15} />}</span>
              <div className="cast-device-meta">
                <div>{d.name}</div>
                <div className="dim small">{d.isActive ? 'active output' : 'standby'}</div>
              </div>
              {!d.isActive && (
                <button className="cast-transfer" onClick={() => { transferDevice(d.id); setCastOpen(false) }}>Play here</button>
              )}
            </div>
          ))}
          {syncDevices.length <= 1 && (
            <div className="dim small cast-empty">
              {syncConnected ? 'No other devices online. Sign in on your phone with the same account.' : 'Sign in to a Track account in Settings → Track Connect to sync playback across devices.'}
            </div>
          )}
        </div>,
        document.body
      )}
      {volOpen && createPortal(
        <div className="vol-hud" style={{ left: volPos.left, bottom: volPos.bottom }}
          onMouseEnter={openVol} onMouseLeave={closeVol}>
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
        </div>,
        document.body
      )}
    </>
  )
}
