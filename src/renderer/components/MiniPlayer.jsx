import React, { useEffect, useState } from 'react'
import * as I from './icons'

export default function MiniPlayer() {
  const [st, setSt] = useState({ current: null, playing: false, liked: false })

  useEffect(() => {
    document.body.classList.add('mini-body')
    window.polaris.mini.getState().then((s) => { if (s) setSt(s) }).catch(() => {})
    const off = window.polaris.onEvent('mini:state', (s) => { if (s) setSt(s) })
    return () => off()
  }, [])

  const cmd = (c) => window.polaris.mini.command(c).catch(() => {})
  const { current, playing, liked } = st

  return (
    <div className="mini">
      <div className="mini-drag">
        {current ? (
          <>
            <img className="mini-thumb" src={current.thumb || ''} alt="" onError={(e) => { e.target.style.visibility = 'hidden' }} />
            <div className="mini-meta">
              <div className="mini-title">{current.title}</div>
              <div className="mini-artist">{current.artist}</div>
            </div>
            <div className="mini-controls">
              <button className={`mini-btn heart ${liked ? 'liked' : ''}`} onClick={() => cmd('like')}><I.Heart size={15} liked={liked} /></button>
              <button className="mini-btn" onClick={() => cmd('prev')}><I.Prev size={18} /></button>
              <button className="mini-play" onClick={() => cmd(playing ? 'pause' : 'play')}>
                {playing ? <I.Pause size={16} /> : <I.Play size={16} style={{ marginLeft: 1 }} />}
              </button>
              <button className="mini-btn" onClick={() => cmd('next')}><I.Next size={18} /></button>
              <button className="mini-btn" onClick={() => window.polaris.mini.close().catch(() => {})}><I.X size={14} /></button>
            </div>
          </>
        ) : (
          <div className="mini-meta dim">nothing playing</div>
        )}
      </div>
    </div>
  )
}
