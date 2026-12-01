import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../app'
import { isSong } from './SearchOverlay'
import * as I from './icons'

const SOURCES = [
  { id: 'all', label: 'All' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'soundcloud', label: 'SoundCloud' },
]

const BROWSE = ['Top hits', 'Lo-fi beats', 'New releases', 'Acoustic', 'Workout', 'Chill pop']

// dedicated mobile search — sticky bar, source pills, tap-to-play rows
export default function MobileSearch() {
  const { playFromSearch, addToQueue, addToQueueNext, notify, openArtist, openTrackMenu } = useApp()
  const [q, setQ] = useState('')
  const [source, setSource] = useState('all')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [recent, setRecent] = useState([])
  const inputRef = useRef(null)
  const controllerRef = useRef(null)
  const debounceRef = useRef(null)
  const requestSeq = useRef(0)
  const recentRef = useRef(recent)
  const skipAutoRef = useRef('')
  recentRef.current = recent

  useEffect(() => {
    window.polaris.library.get().then((lib) => setRecent(lib.recentSearches || [])).catch(() => {})
  }, [])

  const cancelPending = useCallback(() => {
    clearTimeout(debounceRef.current)
    debounceRef.current = null
    controllerRef.current?.abort()
    controllerRef.current = null
  }, [])

  const saveRecent = useCallback((term) => {
    const next = [term, ...recentRef.current.filter((r) => r !== term)].slice(0, 6)
    recentRef.current = next
    setRecent(next)
    window.polaris.library.get().then((lib) => {
      window.polaris.library.set({ ...lib, recentSearches: next })
    }).catch(() => {})
  }, [])

  const removeRecent = useCallback((term) => {
    const next = recentRef.current.filter((r) => r !== term)
    recentRef.current = next
    setRecent(next)
    window.polaris.library.get().then((lib) => {
      window.polaris.library.set({ ...lib, recentSearches: next })
    }).catch(() => {})
  }, [])

  const clearRecent = useCallback(() => {
    recentRef.current = []
    setRecent([])
    window.polaris.library.get().then((lib) => {
      window.polaris.library.set({ ...lib, recentSearches: [] })
    }).catch(() => {})
  }, [])

  const runSearch = useCallback(async (term, src = source) => {
    cancelPending()
    const clean = term.trim()
    if (!clean) { setResults([]); setSearching(false); return }
    const controller = new AbortController()
    const requestId = `search-${Date.now()}-${++requestSeq.current}`
    controllerRef.current = controller
    controller.signal.addEventListener('abort', () => window.polaris.cancelSearch?.(requestId), { once: true })
    setSearching(true)
    try {
      const r = await window.polaris.search(clean, src, 15, requestId)
      if (controller.signal.aborted) return
      const songs = (r || []).filter(isSong)
      setResults(songs)
      saveRecent(clean)
      if (!songs.length) notify('no songs came back for that one')
    } catch (e) {
      if (controller.signal.aborted || e.name === 'AbortError') return
      setResults([])
      notify('search failed: ' + e.message)
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
        setSearching(false)
      }
    }
  }, [cancelPending, notify, saveRecent, source])

  useEffect(() => {
    const clean = q.trim()
    if (!clean) {
      cancelPending()
      setSearching(false)
      return
    }
    const key = `${source}:${clean.toLowerCase()}`
    if (skipAutoRef.current === key) {
      skipAutoRef.current = ''
      return
    }
    debounceRef.current = setTimeout(() => runSearch(q, source), 250)
    return () => clearTimeout(debounceRef.current)
  }, [cancelPending, q, runSearch, source])

  const runNow = (term, src = source) => {
    const key = `${src}:${term.trim().toLowerCase()}`
    skipAutoRef.current = key
    runSearch(term, src)
  }

  const overflow = (t, e) => {
    e.stopPropagation()
    openTrackMenu(t, e.clientX, e.clientY)
  }

  return (
    <div className="m-search">
      <header className="m-search-head">
        <div className="m-search-bar">
          <I.Search size={18} />
          <input
            ref={inputRef}
            placeholder="Songs, artists, albums"
            value={q}
            onChange={(e) => { controllerRef.current?.abort(); controllerRef.current = null; setQ(e.target.value) }}
            onKeyDown={(e) => { if (e.key === 'Enter') runNow(q) }}
            enterKeyHint="search"
          />
          {q && <button className="icon-btn" onClick={() => { cancelPending(); setQ(''); setResults([]); setSearching(false) }} aria-label="Clear search"><I.X size={16} /></button>}
        </div>
        <div className="m-source-pills">
          {SOURCES.map((s) => (
            <button key={s.id} className={`m-pill ${source === s.id ? 'active' : ''}`}
              onClick={() => { setSource(s.id); if (q.trim()) runNow(q, s.id) }}>
              {s.label}
            </button>
          ))}
        </div>
      </header>

      {!results.length && !searching && !q.trim() && (
        <div className="m-recent">
          <div className="m-recent-head">
            <h2 className="m-sec-title">Recent searches</h2>
            {recent.length > 0 && (
              <button className="link-btn" onClick={clearRecent}>Clear</button>
            )}
          </div>
          <div className="m-chips">
            {recent.map((r) => (
              <span className="m-chip" key={r}>
                <button className="m-chip-main" onClick={() => { setQ(r); runNow(r) }}><I.Clock size={13} />{r}</button>
                <button className="m-chip-x" aria-label={`Remove ${r}`} onClick={() => removeRecent(r)}><I.X size={11} /></button>
              </span>
            ))}
          </div>
          {!recent.length && (
            <div className="m-browse">
              <h2 className="m-sec-title">Browse</h2>
              <div className="m-chips">
                {BROWSE.map((b) => (
                  <button className="m-chip" key={b} onClick={() => { setQ(b); runNow(b) }}><I.Search size={13} />{b}</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {searching && <div className="dim pad">digging through {source === 'all' ? 'youtube + soundcloud' : source}…</div>}

      {results.length > 0 && (
        <div className="m-results">
          {results.map((t, i) => (
            <div className="m-result-row" key={t.id + i} onClick={() => playFromSearch(t, results)}>
              <img className="m-result-thumb" src={t.thumb || ''} alt="" onError={(e) => { e.target.style.visibility = 'hidden' }} />
              <div className="m-result-meta">
                <div className="m-result-title">{t.title} {t.explicit ? <span className="explicit">E</span> : null}</div>
                <div className="m-result-sub">
                  <button className="artist-link" onClick={(e) => { e.stopPropagation(); openArtist(t.artist, t.thumb) }}>{t.artist}</button>
                  <span className="src-tag">{t.source}</span>
                </div>
              </div>
              <span className="m-result-dur">{t.duration}</span>
              <button className="icon-btn" aria-label="Track actions" onClick={(e) => overflow(t, e)}><I.More size={16} /></button>
            </div>
          ))}
          {results.length > 0 && (
            <div className="m-results-actions">
              <button className="m-wide-btn" onClick={() => addToQueue(results)}><I.Plus size={15} />Add all to queue</button>
              <button className="m-wide-btn" onClick={() => addToQueueNext(results)}><I.Next size={15} />Play next</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
