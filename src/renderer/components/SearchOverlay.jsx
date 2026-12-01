import React, { useEffect, useRef, useState, useCallback } from 'react'
import { useApp } from '../app'
import * as I from './icons'

const SOURCES = [
  { id: 'all', label: 'All' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'soundcloud', label: 'SoundCloud' },
]

// songs only — mirrors the backend filter so a non-song can never render,
// even if an older backend returns one. Remixes, covers, lyric videos and
// official music videos are songs; vlogs/mixes/compilations/news/speeches
// are not.
const NON_SONG_TITLE = /\b(mix(es|ed|ing)?|compilation|playlist|full\s*album|album|vlog|podcast|episode|interview|reaction|tutorial|trailer|teaser|gameplay|let'?s\s*play|livestream|live\s*stream|documentary|movie|film|karaoke|nightcore|slowed|sped\s*up|8d|1\s*hour|10\s*hours|mashup|medley|megamix|mixtape|news|headlines|speech|press\s*conference|presser|statement|address|sermon|lecture|keynote|debate|hearing|testimony|announcement|briefing|monologue|talk\s*show|stand\s*-?\s*up|q\s*&\s*a|town\s*hall|rally|inauguration|swearing\s*-?\s*in|breaking\s*news|coverage|report|conference|summit|panel|discussion|commentary|analysis|explainer)\b/i
const NON_MUSIC_CHANNEL = /\b(news|broadcast|podcast|press|network|parliament|congress|senate|hearing|cspan|c-span|cnn|bbc|fox|msnbc|sky\s*news|npr|pbs|reuters|ap\s*archive|bloomberg|guardian|telegraph|times\s*radio|talk\s*radio|radio\s*station|live\s*stream|debate|interview|town\s*hall|official\s*channel\s*of)\b/i

// shared with the dedicated mobile search view — one filter, both surfaces
export const isSong = (t) => {
  if (!t?.id) return false
  const s = Number(t.seconds) || 0
  if (s < 15 || s > 1200) return false
  if (NON_SONG_TITLE.test(String(t.title || ''))) return false
  const ch = String(t.channel || '')
  if (ch && !/topic|vevo/i.test(ch) && NON_MUSIC_CHANNEL.test(ch)) return false
  return true
}

export default function SearchOverlay() {
  const { setSearchOpen, playFromSearch, preheat, addToQueue, library, notify, openArtist, openTrackMenu } = useApp()
  const [q, setQ] = useState('')
  const [source, setSource] = useState('all')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [recent, setRecent] = useState([])
  const [closing, setClosing] = useState(false)
  const inputRef = useRef(null)
  const controllerRef = useRef(null)
  const debounceRef = useRef(null)
  const requestSeq = useRef(0)
  const recentRef = useRef(recent)
  const skipAutoRef = useRef('')
  recentRef.current = recent

  const cancelPending = useCallback(() => {
    clearTimeout(debounceRef.current)
    debounceRef.current = null
    controllerRef.current?.abort()
    controllerRef.current = null
  }, [])

  const close = () => {
    if (closing) return
    cancelPending()
    setClosing(true)
    setTimeout(() => setSearchOpen(false), 180)
  }

  useEffect(() => {
    window.polaris.library.get().then((lib) => setRecent(lib.recentSearches || [])).catch(() => {})
    inputRef.current?.focus()
    const onOpen = () => inputRef.current?.focus()
    window.addEventListener('polaris:open-search', onOpen)
    return () => {
      cancelPending()
      window.removeEventListener('polaris:open-search', onOpen)
    }
  }, [cancelPending])

  const saveRecent = useCallback((term) => {
    const next = [term, ...recentRef.current.filter((r) => r !== term)].slice(0, 6)
    recentRef.current = next
    setRecent(next)
    window.polaris.library.get().then((lib) => {
      window.polaris.library.set({ ...lib, recentSearches: next })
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

  useEffect(() => {
    let cancelled = false
    const timers = results.slice(0, 5).map((track, i) => setTimeout(() => {
      if (!cancelled) preheat(track)
    }, i * 180))
    return () => {
      cancelled = true
      timers.forEach(clearTimeout)
    }
  }, [preheat, results])

  const runNow = (term, src = source) => {
    const key = `${src}:${term.trim().toLowerCase()}`
    skipAutoRef.current = key
    runSearch(term, src)
  }

  const doubleClick = (t) => {
    window.polaris.settings.get().then((s) => {
      if (s.doubleClick === 'queue') addToQueue(t)
      else playFromSearch(t, [t])
    }).catch(() => playFromSearch(t, [t]))
  }

  return (
    <div className={`overlay search-overlay ${closing ? 'closing' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className={`search-modal ${closing ? 'closing' : ''}`}>
        <div className="search-input-row">
          <I.Search size={20} />
          <input
            ref={inputRef}
            placeholder="Search"
            value={q}
            onChange={(e) => { controllerRef.current?.abort(); controllerRef.current = null; setQ(e.target.value) }}
            onKeyDown={(e) => { if (e.key === 'Enter') runNow(q) }}
          />
          {q && <button className="icon-btn" onClick={() => { cancelPending(); setQ(''); setResults([]); setSearching(false) }}><I.X size={16} /></button>}
        </div>

        <div className="source-pills">
          {SOURCES.map((s) => (
            <button key={s.id} className={`pill ${source === s.id ? 'active' : ''}`}
              onClick={() => { setSource(s.id); if (q.trim()) runNow(q, s.id) }}>
              {s.label}
            </button>
          ))}
        </div>

        {!results.length && !searching && (
          <div className="recent-block">
            <div className="recent-head">
              <span>Recent searches</span>
              {recent.length > 0 && <button className="link-btn" onClick={() => { setRecent([]); window.polaris.library.get().then((lib) => window.polaris.library.set({ ...lib, recentSearches: [] })) }}>Clear</button>}
            </div>
            {recent.map((r) => (
              <div className="recent-row" key={r} onClick={() => { setQ(r); runNow(r) }}>
                <I.Clock size={15} /><span>{r}</span>
              </div>
            ))}
            {!recent.length && <div className="dim pad">nothing searched yet</div>}
          </div>
        )}

        {searching && <div className="dim pad">digging through {source === 'all' ? 'youtube + soundcloud' : source}…</div>}

        {results.length > 0 && (
          <div className="result-list">
            {results.map((t, i) => (
              <div className="result-row" key={t.id + i}
                onMouseEnter={() => preheat(t)}
                onContextMenu={(e) => { e.preventDefault(); openTrackMenu(t, e.clientX, e.clientY) }}
                onDoubleClick={() => doubleClick(t)}>
                <img className="r-thumb" src={t.thumb || ''} alt="" onClick={() => playFromSearch(t, results)} onError={(e) => { e.target.style.visibility = 'hidden' }} />
                <div className="r-meta" onClick={() => playFromSearch(t, results)}>
                  <div className="r-title">{t.title} {t.explicit ? <span className="explicit">E</span> : null}</div>
                  <div className="r-artist">
                    <button className="artist-link" title={`Open ${t.artist}`} onMouseEnter={() => window.polaris.artistPreheat?.(t.artist)} onClick={(e) => { e.stopPropagation(); openArtist(t.artist, t.thumb) }}>{t.artist}</button>
                    <span className="src-tag">{t.source}</span>
                  </div>
                </div>
                <span className="r-dur">{t.duration}</span>
                <button className="icon-btn" title="Add to queue" onClick={() => addToQueue(t)}><I.Plus size={16} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
