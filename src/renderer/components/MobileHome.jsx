import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../app'
import { buildMixes, FALLBACK_MIXES, ALBUM_QUERIES } from './Home'
import * as I from './icons'
import trackLogo from '../assets/track-logo.png'

// mobile home — swipeable carousels, quick-pick grid, no desktop tables
export default function MobileHome() {
  const { playFromSearch, openAlbum, openArtist, history, liked, playlists, settings } = useApp()
  const [mixes, setMixes] = useState({})
  const [albums, setAlbums] = useState([])
  const [mixFailed, setMixFailed] = useState(false)

  const sig = history.slice(0, 50).map((h) => h.track?.artist).join('|') + '|' + (liked || []).length + '|' + (playlists || []).length
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mixDefs = useMemo(() => buildMixes(history, liked, playlists) || FALLBACK_MIXES, [sig])

  useEffect(() => {
    let dead = false
    ;(async () => {
      const loadMixes = async () => {
        const next = {}
        await Promise.all(mixDefs.map(async (m) => {
          try {
            const r = await window.polaris.search(m.query, 'youtube', 12)
            if (r.length) next[m.n] = r
          } catch {}
        }))
        return next
      }
      let next = await loadMixes()
      if (!Object.keys(next).length) {
        next = await loadMixes()
        if (!dead && !Object.keys(next).length) setMixFailed(true)
      }
      if (dead) return
      setMixes(next)
      const out = []
      for (const q of ALBUM_QUERIES) {
        const r = await window.polaris.searchAlbums(q, 2).catch(() => [])
        if (r[0]) out.push(r[0])
      }
      if (!dead) setAlbums(out)
    })()
    return () => { dead = true }
  }, [mixDefs])

  const recents = useMemo(() => {
    const seen = new Set()
    const out = []
    for (const h of history || []) {
      const t = h.track
      if (t?.id && !seen.has(t.id)) { seen.add(t.id); out.push(t) }
      if (out.length >= 12) break
    }
    return out
  }, [history])

  const quickPicks = useMemo(() => {
    const picks = liked.slice(0, 6)
    if (picks.length) return picks
    return playlists.flatMap((p) => p.tracks).filter((t, i, a) => t?.id && a.findIndex((x) => x.id === t.id) === i).slice(0, 6)
  }, [liked, playlists])

  const playMix = (n) => {
    const list = mixes[n]
    if (list?.length) playFromSearch(list[0], list)
  }

  const name = settings?.profile?.name || ''

  const greeting = () => {
    const h = new Date().getHours()
    if (h < 5) return 'Still up?'
    if (h < 12) return 'Good morning'
    if (h < 18) return 'Good afternoon'
    return 'Good evening'
  }

  return (
    <div className="m-home">
      <header className="m-home-head">
        <div>
          <h1>{greeting()}</h1>
          <span className="m-head-sub">{name ? `hey, ${name}` : 'welcome to Track'}</span>
        </div>
        <span className="m-home-logo">
          <img className="m-logo-img" src={trackLogo} alt="Track" />
          <span className="m-logo-word">Track</span>
        </span>
      </header>

      <section className="m-carousel-sec">
        <h2 className="m-sec-title">{history?.length ? 'Made For You' : 'Your Mixes'}</h2>
        <div className="m-carousel">
          {mixDefs.map((m) => {
            const list = mixes[m.n] || []
            const first = list[0]
            return (
              <button className="m-mix-card" key={m.n} onClick={() => playMix(m.n)}>
                <span className="m-mix-art" style={{ background: `linear-gradient(135deg, ${m.g[0]}, ${m.g[1]})` }}>
                  {first?.thumb ? <img src={first.thumb} alt="" loading="lazy" onError={(e) => { e.target.style.display = 'none' }} /> : null}
                  <span className="m-mix-tag">{m.tag}</span>
                  <span className="m-mix-play"><I.Play size={20} /></span>
                </span>
                <span className="m-card-label">{m.label || `Daily Mix ${m.n}`}</span>
                <span className="m-card-sub">
                  {first ? `${m.sub || list.length + ' songs'}` : mixFailed ? 'couldn\'t load' : 'loading…'}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {recents.length > 0 && (
        <section className="m-carousel-sec">
          <h2 className="m-sec-title">Recently played</h2>
          <div className="m-carousel">
            {recents.map((t) => (
              <button className="m-rc-card" key={t.id} onClick={() => playFromSearch(t, recents)}>
                <span className="m-rc-art">
                  {t.thumb ? <img src={t.thumb} alt="" loading="lazy" onError={(e) => { e.target.style.display = 'none' }} /> : <I.Mic size={22} />}
                  <span className="m-rc-play"><I.Play size={16} /></span>
                </span>
                <span className="m-card-label">{t.title.length > 20 ? t.title.slice(0, 20) + '…' : t.title}</span>
                <button className="artist-link" onClick={(e) => { e.stopPropagation(); openArtist(t.artist, t.thumb) }}>{t.artist}</button>
              </button>
            ))}
          </div>
        </section>
      )}

      {quickPicks.length > 0 && (
        <section className="m-carousel-sec">
          <h2 className="m-sec-title">Quick picks</h2>
          <div className="m-grid">
            {quickPicks.map((t) => (
              <button className="m-grid-card" key={t.id} onClick={() => playFromSearch(t, quickPicks)}>
                <span className="m-grid-art">
                  {t.thumb ? <img src={t.thumb} alt="" loading="lazy" onError={(e) => { e.target.style.display = 'none' }} /> : <I.Heart size={20} liked />}
                  <span className="m-grid-play"><I.Play size={15} /></span>
                </span>
                <span className="m-grid-meta">
                  <span className="m-card-label">{t.title.length > 22 ? t.title.slice(0, 22) + '…' : t.title}</span>
                  <button className="artist-link" onClick={(e) => { e.stopPropagation(); openArtist(t.artist, t.thumb) }}>{t.artist}</button>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="m-carousel-sec">
        <h2 className="m-sec-title">Top Albums</h2>
        <div className="m-carousel">
          {albums.length === 0 && <span className="dim">pulling the shelf…</span>}
          {albums.map((t) => (
            <button className="m-album-card" key={t.id} onClick={() => openAlbum({ id: t.id, title: t.title, artist: t.artist, thumb: t.thumb, from: 'home' })}>
              <span className="m-rc-art">
                {t.thumb ? <img src={t.thumb} alt="" loading="lazy" onError={(e) => { e.target.style.display = 'none' }} /> : <I.Library size={22} />}
              </span>
              <span className="m-card-label">{t.title.length > 20 ? t.title.slice(0, 20) + '…' : t.title}</span>
              <button className="artist-link" onClick={(e) => { e.stopPropagation(); openArtist(t.artist, t.thumb) }}>{t.artist}</button>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
