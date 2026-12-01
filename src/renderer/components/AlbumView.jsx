import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../app'
import * as I from './icons'

function fmtTotal(seconds) {
  if (!seconds || !isFinite(seconds)) return ''
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.round(seconds % 60)
  if (h) return `${h} hr ${m} min`
  return `${m} min ${s} sec`
}

// mirrors ytdlp.albumKey's token normalization so album:update payloads match
function normKey(albumId, title, artist) {
  const tokens = String(`${title} ${artist}`).toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(Boolean).join(' ')
  return `${String(albumId || '').trim()}:${tokens}`.toLowerCase()
}

export default function AlbumView({ album, onBack }) {
  const { playFromSearch, addToQueue, preheat, prewarm, notify, openTrackMenu, openArtist } = useApp()
  const [page, setPage] = useState(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState('')
  const [sortMode, setSortMode] = useState('default') // default | title | duration
  const [menuOpen, setMenuOpen] = useState(false)

  // pre-warm the first few album tracks so the top row plays fast
  useEffect(() => {
    if (page?.tracks?.length) prewarm(page.tracks, 3)
  }, [page, prewarm])

  useEffect(() => {
    let dead = false
    setLoading(true)
    setFailed(false)
    const key = normKey(album.id, album.title, album.artist)
    window.polaris.albumPage(album.id, album.title, album.artist)
      .then((r) => { if (!dead) { setPage(r); setLoading(false) } })
      .catch((e) => {
        if (dead) return
        setLoading(false)
        setFailed(true)
        notify('album failed: ' + e.message)
      })
    const off = window.polaris.onEvent('album:update', (payload) => {
      if (!dead && payload?.key === key && payload.page) {
        setPage(payload.page)
        setLoading(false)
      }
    })
    return () => { dead = true; off() }
  }, [album.id, album.title, album.artist])

  const tracks = useMemo(() => {
    let list = (page?.tracks || []).slice()
    if (filter.trim()) {
      const q = filter.trim().toLowerCase()
      list = list.filter((t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q))
    }
    if (sortMode === 'title') list = list.slice().sort((a, b) => a.title.localeCompare(b.title))
    if (sortMode === 'duration') list = list.slice().sort((a, b) => a.seconds - b.seconds)
    return list
  }, [page, filter, sortMode])

  const playable = useMemo(() => (page?.tracks || []).filter((t) => t.url), [page])

  const playAt = (t) => {
    // play the clicked track, queue the whole album in order after it
    playFromSearch(t, playable)
  }

  const playTrackFallback = async (t) => {
    if (t.url) return playAt(t)
    try {
      const r = await window.polaris.search(`${t.title} ${t.artist}`, 'youtube', 1)
      if (r.length) playFromSearch(r[0], playable)
      else notify('nothing playable came back for that one')
    } catch {
      notify('play failed')
    }
  }

  const playAll = () => {
    if (playable.length) playFromSearch(playable[0], playable)
    else notify('nothing playable on this album')
  }

  const playShuffled = () => {
    if (!playable.length) return notify('nothing playable on this album')
    const shuffled = playable.slice().sort(() => Math.random() - 0.5)
    playFromSearch(shuffled[0], shuffled)
  }

  // bootleg compilations aren't on Deezer — fall back to one full-album stream
  const playFullFallback = async () => {
    try {
      const r = await window.polaris.search(`${album.title} ${album.artist || ''}`, 'youtube', 1)
      if (r.length) playFromSearch(r[0], r)
      else notify('nothing playable came back for this album')
    } catch {
      notify('album play failed')
    }
  }

  const cycleSort = () => {
    setSortMode((m) => (m === 'default' ? 'title' : m === 'title' ? 'duration' : 'default'))
  }

  const year = page?.year || album.year || ''
  const count = page?.count || 0
  const total = fmtTotal(page?.totalSeconds || 0)

  return (
    <div className="album-view">
      <div className="album-head">
        <button className="icon-btn" onClick={onBack} title="Back"><I.Back size={18} /></button>
        <div className="album-cover">
          {(page?.thumb || album.thumb)
            ? <img src={page?.thumb || album.thumb} alt="" onError={(e) => { e.target.style.display = 'none' }} />
            : <I.Library size={40} />}
        </div>
        <div className="album-meta">
          <h1>{page?.title || album.title}</h1>
          <div className="album-sub">
            <button className="artist-link" onClick={() => openArtist(page?.artist || album.artist, page?.thumb || album.thumb)}>
              <span className="avatar-circle sm">{(page?.artist || album.artist || '?')[0]?.toUpperCase()}</span>
              {page?.artist || album.artist}
            </button>
            {year ? ` • ${year}` : ''}
            {count ? ` • ${count} tracks` : ''}
            {total ? ` • ${total}` : ''}
          </div>
        </div>
      </div>

      {loading && !page && <div className="dim pad">loading the tracklist…</div>}

      {!loading && page && (
        <>
          <div className="album-actions">
            <div className="album-actions-left">
              <button className="playall-btn" onClick={playAll}><I.Play size={16} />Play all</button>
              <button className="icon-btn" title="Shuffle play" onClick={playShuffled}><I.Shuffle size={16} /></button>
            </div>
            <div className="album-actions-right">
              <div className="album-filter">
                <I.Search size={14} />
                <input
                  placeholder="Search in album"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </div>
              <button className="icon-btn" title="Add all to queue" onClick={() => { if (playable.length) addToQueue(playable) }}><I.Plus size={16} /></button>
              <button className="icon-btn" title={`Sort: ${sortMode}`} onClick={cycleSort}><I.Sort size={16} /></button>
              <div className="album-menu-wrap">
                <button className="icon-btn" title="More" onClick={() => setMenuOpen((o) => !o)}><I.More size={16} /></button>
                {menuOpen && (
                  <div className="ctx-menu album-menu">
                    <button className="ctx-item" onClick={() => { setMenuOpen(false); playAll() }}><I.Play size={14} /><span className="ctx-name">Play all</span></button>
                    <button className="ctx-item" onClick={() => { setMenuOpen(false); playShuffled() }}><I.Shuffle size={14} /><span className="ctx-name">Shuffle play</span></button>
                    <button className="ctx-item" onClick={() => { setMenuOpen(false); if (playable.length) addToQueue(playable) }}><I.Plus size={14} /><span className="ctx-name">Add to queue</span></button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="album-tracks">
            <div className="album-tracks-head">
              <span className="at-num">#</span>
              <span className="at-title">Title</span>
              <span className="at-dur"><I.Clock size={13} /></span>
              <span className="at-more" />
            </div>
            {tracks.map((t, i) => (
              <div
                className={`album-row ${t.id === '' ? 'unplayable' : ''}`}
                key={t.id + '-' + t.position + '-' + i}
                onMouseEnter={() => t.url && preheat(t)}
                onClick={() => playTrackFallback(t)}
                onContextMenu={(e) => { e.preventDefault(); openTrackMenu(t, e.clientX, e.clientY) }}
              >
                <span className="at-num">
                  <span className="at-idx">{sortMode === 'default' ? t.position || i + 1 : i + 1}</span>
                  <span className="at-play"><I.Play size={12} /></span>
                </span>
                <span className="at-title">
                  {t.title}
                  {t.explicit ? <span className="explicit">E</span> : null}
                  {!t.url && <span className="dim small"> (no stream found — click to search)</span>}
                </span>
                <span className="at-dur">{t.duration}</span>
                <span className="at-more">
                  <button className="icon-btn tiny" title="More"
                    onClick={(e) => { e.stopPropagation(); openTrackMenu(t, e.clientX, e.clientY) }}>
                    <I.More size={14} />
                  </button>
                </span>
              </div>
            ))}
            {!tracks.length && <div className="dim pad">nothing matches "{filter}"</div>}
          </div>
        </>
      )}

      {!loading && !page && (
        <div className="pad album-fallback">
          <div className="dim">{failed ? 'no structured tracklist found for this one' : 'no tracklist found'}</div>
          <button className="playall-btn" onClick={playFullFallback}><I.Play size={16} />Play full album</button>
        </div>
      )}
    </div>
  )
}
