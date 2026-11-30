import React, { useEffect, useRef, useState } from 'react'
import { useApp, useAudioTick, fmtTime } from '../app'
import * as I from './icons'

export default function LyricsView({ overlay }) {
  const { current, setLyricsOpen, setView, view, seek } = useApp()
  const { position } = useAudioTick()
  const [lines, setLines] = useState([])
  const [plain, setPlain] = useState('')
  const [source, setSource] = useState('')
  const [closing, setClosing] = useState(false)
  const listRef = useRef(null)
  const activeRef = useRef(null)

  const closeOverlay = () => {
    if (closing) return
    setClosing(true)
    setTimeout(() => setLyricsOpen(false), 180)
  }

  useEffect(() => {
    if (!current) { setLines([]); setPlain(''); setSource(''); return }
    window.polaris.lyrics(current.title, current.artist, current.album, current.seconds).then((r) => {
      setLines(r?.lines || [])
      setPlain(r?.plain || '')
      setSource(r?.source || '')
    }).catch(() => {})
  }, [current?.id])

  const activeIdx = (() => {
    let idx = -1
    for (let i = 0; i < lines.length; i++) {
      if (position >= lines[i].time) idx = i
      else break
    }
    return idx
  })()

  useEffect(() => {
    if (activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [activeIdx])

  if (!current) {
    return overlay ? (
      <div className={`overlay ${closing ? 'closing' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) closeOverlay() }}>
        <div className="lyrics-panel"><div className="dim pad">play something to see lyrics</div></div>
      </div>
    ) : <div className="dim pad">play something to see lyrics</div>
  }

  const back = () => { if (overlay) closeOverlay(); else setView('home') }

  return (
    <div className={overlay ? `overlay ${closing ? 'closing' : ''}` : 'lyrics-view'}>
      <div className={`lyrics-panel ${closing ? 'closing' : ''}`}>
        <div className="lyrics-head">
          <button className="icon-btn" onClick={back}><I.Back size={18} /></button>
          <div className="lyrics-art">
            <img src={current.thumb || ''} alt="" onError={(e) => { e.target.style.display = 'none' }} />
          </div>
          <div className="lyrics-meta">
            <div className="lyrics-title">{current.title} {current.explicit ? <span className="explicit">E</span> : null}</div>
            <div className="lyrics-artist">{current.artist}{source && <span className="src-tag"> · {source}</span>}</div>
            <button className="plus-btn" title="Like"><I.Plus size={16} /></button>
          </div>
        </div>
        <div className="lyrics-scroll" ref={listRef}>
          {lines.length === 0 && <pre className="plain-lyrics dim">{plain || 'no lyrics found for this one'}</pre>}
          {lines.map((l, i) => (
            <div key={i}
              ref={i === activeIdx ? activeRef : null}
              className={`lyric-line clickable ${i === activeIdx ? 'active' : ''} ${i < activeIdx ? 'past' : ''}`}
              title={`jump to ${fmtTime(l.time)}`}
              onClick={() => seek(l.time)}>
              {l.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
