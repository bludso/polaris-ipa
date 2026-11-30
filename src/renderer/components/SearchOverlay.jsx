import React, { useEffect, useRef, useState } from 'react'
import { useApp, fmtTime } from '../app'
import * as I from './icons'

const SOURCES = [
  { id: 'all', label: 'All' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'soundcloud', label: 'SoundCloud' },
]

export default function SearchOverlay() {
  const { setSearchOpen, playFromSearch, preheat, addToQueue, library, notify, openArtist } = useApp()
  const [q, setQ] = useState('')
  const [source, setSource] = useState('all')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [recent, setRecent] = useState([])
  const [closing, setClosing] = useState(false)
  const inputRef = useRef(null)

  const close = () => {
    if (closing) return
    setClosing(true)
    setTimeout(() => setSearchOpen(false), 180)
  }

  useEffect(() => {
    window.polaris.library.get().then((lib) => setRecent(lib.recentSearches || [])).catch(() => {})
    inputRef.current?.focus()
    const onOpen = () => inputRef.current?.focus()
    window.addEventListener('polaris:open-search', onOpen)
    return () => window.removeEventListener('polaris:open-search', onOpen)
  }, [])

  const saveRecent = (term) => {
    const next = [term, ...recent.filter((r) => r !== term)].slice(0, 6)
    setRecent(next)
    window.polaris.library.get().then((lib) => {
      window.polaris.library.set({ ...lib, recentSearches: next })
    }).catch(() => {})
  }

  const runSearch = async (term, src = source) => {
    if (!term.trim()) { setResults([]); return }
    setSearching(true)
    setQ(term)
    try {
      const r = await window.polaris.search(term, src, 15)
      setResults(r)
      saveRecent(term)
      if (!r.length) notify('nothing came back for that one')
    } catch (e) {
      setResults([])
      notify('search failed: ' + e.message)
    } finally {
      setSearching(false)
    }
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
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') runSearch(q) }}
          />
          {q && <button className="icon-btn" onClick={() => { setQ(''); setResults([]) }}><I.X size={16} /></button>}
        </div>

        <div className="source-pills">
          {SOURCES.map((s) => (
            <button key={s.id} className={`pill ${source === s.id ? 'active' : ''}`}
              onClick={() => { setSource(s.id); if (q.trim()) runSearch(q, s.id) }}>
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
              <div className="recent-row" key={r} onClick={() => runSearch(r)}>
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
                onDoubleClick={() => doubleClick(t)}>
                <img className="r-thumb" src={t.thumb || ''} alt="" onClick={() => playFromSearch(t, results)} onError={(e) => { e.target.style.visibility = 'hidden' }} />
                <div className="r-meta" onClick={() => playFromSearch(t, results)}>
                  <div className="r-title">{t.title} {t.explicit ? <span className="explicit">E</span> : null}</div>
                  <div className="r-artist">
                    <button className="artist-link" title={`Open ${t.artist}`} onClick={(e) => { e.stopPropagation(); openArtist(t.artist, t.thumb) }}>{t.artist}</button>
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
