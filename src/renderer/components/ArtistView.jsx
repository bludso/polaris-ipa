import React, { useEffect, useState } from 'react'
import { useApp, fmtTime } from '../app'
import * as I from './icons'

export default function ArtistView({ artist }) {
  const { setView, playFromSearch, addToQueue, preheat, notify } = useApp()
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
        setPage({ albums: [], singles: [] })
        notify('artist page failed: ' + e.message)
      })
    return () => { dead = true }
  }, [artist.name])

  const albums = page?.albums || []
  const singles = page?.singles || []

  const playAlbum = async (a) => {
    try {
      const r = await window.polaris.search(`${a.title} ${artist.name}`, 'youtube', 1)
      if (r.length) playFromSearch(r[0], r)
      else notify('nothing playable came back for this album')
    } catch {
      notify('album play failed')
    }
  }

  return (
    <div className="artist-view">
      <div className="artist-head">
        <button className="icon-btn" onClick={() => setView('home')} title="Back"><I.Back size={18} /></button>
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

      {loading && <div className="dim pad">digging through the catalog…</div>}

      {!loading && albums.length === 0 && singles.length === 0 && (
        <div className="dim pad">nothing came back for this artist</div>
      )}

      {albums.length > 0 && (
        <section className="artist-section">
          <div className="section-head">
            <h2>Albums</h2>
          </div>
          <div className="card-row">
            {albums.map((a) => (
              <div className="card" key={a.id || a.title} onClick={() => playAlbum(a)}>
                <div className="card-art pl-art">
                  {a.thumb ? <img src={a.thumb} alt="" onError={(e) => { e.target.style.display = 'none' }} /> : <I.Library size={30} />}
                  <button className="card-play" title="Play album"
                    onClick={(e) => { e.stopPropagation(); playAlbum(a) }}>
                    <I.Play size={16} />
                  </button>
                </div>
                <div className="card-title">{a.title}</div>
                <div className="card-sub">Album</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {singles.length > 0 && (
        <section className="artist-section">
          <div className="section-head">
            <h2>Singles</h2>
            {singles.length > 0 && (
              <button className="create-btn" onClick={() => playFromSearch(singles[0], singles)}>Play all</button>
            )}
          </div>
          <div className="track-list">
            {singles.map((t) => (
              <div className="track-row" key={t.id} onMouseEnter={() => preheat(t)} onDoubleClick={() => playFromSearch(t, singles)}>
                <img src={t.thumb || ''} alt="" className="r-thumb" onError={(e) => { e.target.style.visibility = 'hidden' }} />
                <div className="r-meta">
                  <div className="r-title">{t.title} {t.explicit ? <span className="explicit">E</span> : null}</div>
                  <div className="r-artist">{t.artist}</div>
                </div>
                <span className="r-dur">{t.duration || fmtTime(t.seconds)}</span>
                <button className="icon-btn" title="Add to queue" onClick={() => addToQueue(t)}><I.Plus size={15} /></button>
                <button className="icon-btn" title="Play" onClick={() => playFromSearch(t, singles)}><I.Play size={15} /></button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
