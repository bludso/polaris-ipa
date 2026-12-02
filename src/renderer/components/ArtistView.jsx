import React, { useEffect, useState } from 'react'
import { useApp } from '../app'
import * as I from './icons'

export default function ArtistView({ artist }) {
  const { setView, playFromSearch, preheat, notify, openTrackMenu, openAlbum } = useApp()
  const [page, setPage] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let dead = false
    setLoading(true)
    window.polaris.artistPage(artist.name)
      .then((r) => { if (!dead) { setPage(r || { albums: [], singles: [] }); setLoading(false) } })
      .catch((e) => {
        if (dead) return
        setLoading(false)
        setPage((p) => p || { albums: [], singles: [] })
        notify('artist page failed: ' + e.message)
      })
    // background refreshes of a stale cache entry land here
    const off = window.polaris.onEvent('artist:update', (payload) => {
      if (!dead && payload?.name === artist.name.trim().toLowerCase() && payload.page) {
        setPage(payload.page)
        setLoading(false)
      }
    })
    return () => { dead = true; off() }
  }, [artist.name])

  const albums = page?.albums || []
  const singles = page?.singles || []

  const playAlbum = async (a) => {
    // structured play: the real tracklist first, full-album video as last resort
    try {
      const ap = await window.polaris.albumPage(a.id, a.title, artist.name)
      const playable = ap.tracks.filter((t) => t.url)
      if (playable.length) return playFromSearch(playable[0], playable)
    } catch {}
    try {
      const r = await window.polaris.search(`${a.title} ${artist.name}`, 'youtube', 1)
      if (r.length) playFromSearch(r[0], r)
      else notify('nothing playable came back for this album')
    } catch {
      notify('album play failed')
    }
  }

  const playSingle = async (t) => {
    const playable = singles.filter((s) => s.url)
    if (t.url) return playFromSearch(t, playable)
    try {
      const r = await window.polaris.search(`${t.title} ${artist.name}`, 'youtube', 1)
      if (r.length) playFromSearch(r[0], r)
      else notify('nothing playable came back for that one')
    } catch {
      notify('play failed')
    }
  }

  return (
    <div className="artist-view">
      <div className="artist-head">
        <button className="icon-btn" onClick={() => setView(artist.back || 'home')} title="Back"><I.Back size={18} /></button>
        <div className="artist-avatar">
          {artist.thumb
            ? <img src={artist.thumb} alt="" onError={(e) => { e.target.style.display = 'none' }} />
            : <div className="avatar-circle">{artist.name[0]?.toUpperCase()}</div>}
        </div>
        <div className="artist-meta">
          <h1>{artist.name}</h1>
          <span className="dim">{albums.length} albums • {singles.length} singles</span>
        </div>
      </div>

      {loading && !page && <div className="dim pad">digging through the catalog…</div>}

      {!loading && albums.length === 0 && singles.length === 0 && (
        <div className="dim pad">nothing came back for this artist</div>
      )}

      {albums.length > 0 && (
        <section className="artist-section">
          <div className="section-head">
            <h2>Albums</h2>
          </div>
          <div className="h-row">
            {albums.map((a) => (
              <div className="card h-card" key={a.id || a.title}
                onMouseEnter={() => window.polaris.albumPreheat?.(a.id, a.title, artist.name)}
                onClick={() => openAlbum(a)}>
                <div className="card-art pl-art">
                  {a.thumb ? <img src={a.thumb} alt="" onError={(e) => { e.target.style.display = 'none' }} /> : <I.Library size={30} />}
                  <button className="card-play" title="Play album"
                    onClick={(e) => { e.stopPropagation(); playAlbum(a) }}>
                    <I.Play size={16} />
                  </button>
                </div>
                <div className="card-title">{a.title}</div>
                <div className="card-sub">{a.explicit ? <span className="explicit">E</span> : null}{a.explicit ? ' • ' : ''}{a.year || 'Album'}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {singles.length > 0 && (
        <section className="artist-section">
          <div className="section-head">
            <h2>Singles</h2>
            <button className="create-btn" onClick={() => { const playable = singles.filter((s) => s.url); playable.length ? playFromSearch(playable[0], playable) : notify('nothing playable here') }}>Play all</button>
          </div>
          <div className="h-row">
            {singles.map((t) => (
              <div className="card h-card" key={t.id}
                onMouseEnter={() => preheat(t)}
                onClick={() => playSingle(t)}
                onContextMenu={(e) => { e.preventDefault(); openTrackMenu(t, e.clientX, e.clientY) }}>
                <div className="card-art pl-art">
                  {t.thumb ? <img src={t.thumb} alt="" onError={(e) => { e.target.style.display = 'none' }} /> : <I.Library size={30} />}
                  <button className="card-play" title="Play"
                    onClick={(e) => { e.stopPropagation(); playFromSearch(t, singles) }}>
                    <I.Play size={16} />
                  </button>
                </div>
                <div className="card-title">{t.title} {t.explicit ? <span className="explicit">E</span> : null}</div>
                <div className="card-sub">{t.year ? `Single • ${t.year}` : 'Single'}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
