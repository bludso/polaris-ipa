import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../app'
import { buildTimedLines } from '../lyricsTiming'
import { LyricText, PlaybackSeek } from './PlaybackUI'
import * as I from './icons'

export default function LyricsView({ overlay = false }) {
  const {
    current, setLyricsOpen, setView, seek, playing, togglePlay, playNext, playPrev,
    shuffle, setShuffle, repeat, setRepeat, liked, toggleLike, settings
  } = useApp()
  const [lines, setLines] = useState([])
  const [plain, setPlain] = useState('')
  const [source, setSource] = useState('')
  const [loading, setLoading] = useState(false)
  const [closing, setClosing] = useState(false)
  const [offset, setOffset] = useState(0)
  const closeTimer = useRef(null)
  const offsetKey = `polaris:lyricsoffset:${current?.id || 'x'}`

  // per-track lyric offset — the same LRC can sit early or late against a
  // different YouTube master, so the user locks it once per track
  useEffect(() => {
    setOffset(Number(localStorage.getItem(offsetKey)) || 0)
  }, [offsetKey])

  const nudgeOffset = (delta) => () => {
    setOffset((prev) => {
      const next = Math.max(-5, Math.min(5, Math.round((prev + delta) * 100) / 100))
      if (next) localStorage.setItem(offsetKey, String(next))
      else localStorage.removeItem(offsetKey)
      return next
    })
  }

  const resetOffset = () => {
    setOffset(0)
    localStorage.removeItem(offsetKey)
  }

  const trackDuration = Number(current?.seconds || current?.duration) || 0
  const timedLines = useMemo(() => buildTimedLines(lines, trackDuration, offset), [lines, trackDuration, offset])
  const isLiked = !!current && liked.some((track) => track.id === current.id)
  const blurBackground = settings?.appearance?.blurBackground !== false

  const closeOverlay = () => {
    if (closing) return
    setClosing(true)
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setLyricsOpen(false), 180)
  }

  useEffect(() => () => clearTimeout(closeTimer.current), [])

  useEffect(() => {
    let alive = true
    setLines([])
    setPlain('')
    setSource('')
    if (!current) { setLoading(false); return }
    setLoading(true)
    window.polaris.lyrics(current.title, current.artist, current.album, current.seconds || trackDuration)
      .then((result) => {
        if (!alive) return
        setLines(result?.lines || [])
        setPlain(result?.plain || '')
        setSource(result?.source || '')
      })
      .catch(() => { if (alive) setPlain('') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [current?.id, current?.title, current?.artist, current?.album, current?.seconds])

  if (!current) {
    return (
      <div className={overlay ? `overlay lyrics-overlay ${closing ? 'closing' : ''}` : 'lyrics-view'}>
        <div className="lyrics-panel lyrics-empty">
          <div className="lyrics-empty-inner">
            <span className="lyrics-empty-icon"><I.Lyrics size={30} /></span>
            <h2>Nothing on the rail</h2>
            <p>Play something to see its lyrics here.</p>
            {overlay && <button className="lyrics-empty-close" onClick={closeOverlay}>Close lyrics</button>}
          </div>
        </div>
      </div>
    )
  }

  const back = () => { if (overlay) closeOverlay(); else setView('home') }

  return (
    <div
      className={overlay ? `overlay lyrics-overlay ${closing ? 'closing' : ''}` : 'lyrics-view'}
      onClick={(event) => { if (overlay && event.target === event.currentTarget) closeOverlay() }}
    >
      <div className={`lyrics-panel ${closing ? 'closing' : ''} ${blurBackground ? '' : 'no-blur'}`}>
        {current.thumb ? <div className="lyrics-backdrop" style={{ backgroundImage: `url("${current.thumb.replace(/"/g, '%22')}")` }} /> : null}
        <div className="lyrics-shade" />

        <header className="lyrics-topbar">
          <button className="lyrics-round-btn" onClick={back} title={overlay ? 'Close lyrics' : 'Back home'}><I.Back size={19} /></button>
          <div className="lyrics-top-label"><I.Lyrics size={15} /> Lyrics</div>
          <div className="lyrics-sync" role="group" aria-label="Lyrics sync offset">
            <button className="lyrics-sync-btn" onClick={nudgeOffset(-0.25)} title="Lyrics 0.25s earlier">−</button>
            <button
              className={`lyrics-sync-val ${offset !== 0 ? 'set' : ''}`}
              onClick={resetOffset}
              title={offset !== 0 ? 'Reset sync' : 'In sync'}
            >
              {offset === 0 ? '0.0s' : `${offset > 0 ? '+' : ''}${offset.toFixed(2)}s`}
            </button>
            <button className="lyrics-sync-btn" onClick={nudgeOffset(0.25)} title="Lyrics 0.25s later">+</button>
          </div>
          {overlay && <button className="lyrics-round-btn" onClick={closeOverlay} title="Close lyrics"><I.X size={18} /></button>}
        </header>

        <aside className="lyrics-sidebar">
          <div className="lyrics-art-wrap">
            {current.thumb ? <img src={current.thumb} alt="" onError={(event) => { event.currentTarget.style.display = 'none' }} /> : <I.Mic size={52} />}
            <div className="lyrics-art-gloss" />
          </div>
          <div className="lyrics-meta">
            <div className="lyrics-title">{current.title} {current.explicit ? <span className="explicit">E</span> : null}</div>
            <div className="lyrics-artist">{current.artist}</div>
            <div className="lyrics-meta-actions">
              <span className="lyrics-source"><span />{source || 'lyrics'}</span>
              <button className={`lyrics-like ${isLiked ? 'liked' : ''}`} onClick={() => toggleLike(current)} title={isLiked ? 'Unlike' : 'Like'}>
                <I.Heart size={18} liked={isLiked} />
              </button>
            </div>
          </div>

          <PlaybackSeek lyrics onSeek={seek} fallbackDuration={trackDuration} />

          <div className="lyrics-controls">
            <button className={`lyrics-control ${shuffle ? 'on' : ''}`} onClick={() => setShuffle(!shuffle)} title="Shuffle"><I.Shuffle size={18} /></button>
            <button className="lyrics-control" onClick={playPrev} title="Previous"><I.Prev size={22} /></button>
            <button className="lyrics-play" onClick={togglePlay} title={playing ? 'Pause' : 'Play'}>
              {playing ? <I.Pause size={22} /> : <I.Play size={22} style={{ marginLeft: 2 }} />}
            </button>
            <button className="lyrics-control" onClick={() => playNext(false)} title="Next"><I.Next size={22} /></button>
            <button className={`lyrics-control ${repeat !== 'off' ? 'on' : ''}`} onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')} title="Repeat">
              {repeat === 'one' ? <I.RepeatOne size={18} /> : <I.Repeat size={18} />}
            </button>
          </div>
        </aside>

        <section className="lyrics-scroll">
          <div className="lyrics-lines">
            {loading && <div className="lyrics-loading"><span className="spin" /> finding the words…</div>}
            {!loading && timedLines.length === 0 && (
              <pre className="plain-lyrics">{plain || 'no lyrics found for this one'}</pre>
            )}
            <LyricText lines={timedLines} onSeek={seek} />
          </div>
        </section>
      </div>
    </div>
  )
}
