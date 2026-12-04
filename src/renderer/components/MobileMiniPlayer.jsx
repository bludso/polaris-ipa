import React, { useEffect, useState } from 'react'
import { useApp } from '../app'
import { subscribe, getTick } from '../audio'
import * as I from './icons'

// compact player docked above the tab bar — tap it to open the full sheet
export default function MobileMiniPlayer({ onOpen }) {
  const { current, playing, resolving, togglePlay, playNext, openArtist } = useApp()
  const [progress, setProgress] = useState(0)

  useEffect(() => subscribe(() => {
    const { position, duration } = getTick()
    const d = duration || Number(current?.seconds || current?.duration) || 0
    setProgress(d > 0 ? Math.min(1, position / d) : 0)
  }), [current?.id, current?.seconds, current?.duration])

  return (
    <div className="m-mini" onClick={onOpen} role="button" aria-label="Open player">
      <div className="m-mini-progress"><div className="m-mini-progress-fill" style={{ transform: `scaleX(${progress})` }} /></div>
      <img className="m-mini-art" src={current.thumb || ''} alt="" onError={(e) => { e.target.style.visibility = 'hidden' }} />
      <div className="m-mini-meta">
        <div className="m-mini-title">{current.title}{current.explicit ? <span className="explicit">E</span> : null}</div>
        <div className="m-mini-artist">
          <button className="artist-link" onClick={(e) => { e.stopPropagation(); openArtist(current.artist, current.thumb) }}>{current.artist}</button>
        </div>
      </div>
      <button className="m-mini-btn" onClick={(e) => { e.stopPropagation(); togglePlay() }} aria-label={playing ? 'Pause' : 'Play'}>
        {resolving ? <span className="spin" /> : playing ? <I.Pause size={19} /> : <I.Play size={19} />}
      </button>
      <button className="m-mini-btn" onClick={(e) => { e.stopPropagation(); playNext(false) }} aria-label="Next track">
        <I.Next size={19} />
      </button>
    </div>
  )
}
