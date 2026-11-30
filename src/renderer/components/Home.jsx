import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../app'
import * as I from './icons'

// fallback when there's no listening history yet
const FALLBACK_MIXES = [
  { n: 1, query: 'ian MGK666 amuly aeroze', g: ['#1db954', '#191414'], tag: 'A' },
  { n: 2, query: 'petre stefan gorby trap', g: ['#e11d48', '#4c0519'], tag: 'II' },
  { n: 3, query: 'blanco kodak black drill', g: ['#3b82f6', '#0c4a6e'], tag: 'III' },
  { n: 4, query: 'offset tussin lucea rap', g: ['#7c3aed', '#2e1065'], tag: 'IV' },
]

const GRADS = [
  ['#1db954', '#191414'],
  ['#e11d48', '#4c0519'],
  ['#3b82f6', '#0c4a6e'],
  ['#7c3aed', '#2e1065'],
]

// history -> four mix queries built from the user's top artists
function buildMixes(history) {
  if (!history?.length) return null
  const counts = new Map()
  for (const h of history) {
    const a = (h.track?.artist || '').split(',')[0].trim()
    if (!a) continue
    counts.set(a, (counts.get(a) || 0) + 1)
  }
  const top = [...counts.entries()].sort((x, y) => y[1] - x[1]).map(([a]) => a)
  if (!top.length) return null
  const a1 = top[0]
  const a2 = top[1] || a1
  const a3 = top[2] || a1
  const a4 = top[3] || top[2] || a1
  const defs = [
    { n: 1, query: `${a1} best of`, sub: `Based on ${a1}`, tag: 'I' },
    { n: 2, query: `${a2} full album`, sub: `Based on ${a2}`, tag: 'II' },
    { n: 3, query: `${a1} ${a3} mix`, sub: `${a1} + ${a3}`, tag: 'III' },
    { n: 4, query: `${a4} songs`, sub: `More like ${a4}`, tag: 'IV' },
  ]
  return defs.map((d, i) => ({ ...d, g: GRADS[i] }))
}

const ALBUM_QUERIES = [
  'Arctic Monkeys AM', 'Rebel EsDeeKid', 'TV Girl Who Really Cares',
  'Juice WRLD Goodbye Good Riddance', 'ONDA ANDAR KIDSCRY2DAY', 'Tame Impala Currents'
]

function Art({ track, mix }) {
  if (mix) {
    return (
      <div className="mix-art" style={{ background: `linear-gradient(135deg, ${mix.g[0]}, ${mix.g[1]})` }}>
        {track?.thumb ? <img className="mix-thumb" src={track.thumb} alt="" loading="lazy" onError={(e) => { e.target.style.display = 'none' }} /> : null}
        <span className="mix-tag">{mix.tag}</span>
        <I.Play size={30} />
      </div>
    )
  }
  if (track?.thumb) return <img src={track.thumb} alt="" loading="lazy" onError={(e) => { e.target.style.display = 'none' }} />
  return <div className="mix-art" style={{ background: 'linear-gradient(135deg,#333,#111)' }}><I.Mic size={26} /></div>
}

export default function Home() {
  const { playFromSearch, notify, settings, history } = useApp()
  const [mixes, setMixes] = useState({})
  const [albums, setAlbums] = useState([])
  const [loading, setLoading] = useState(true)
  const [mixFailed, setMixFailed] = useState(false)

  const sig = history.slice(0, 50).map((h) => h.track?.artist).join('|')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mixDefs = useMemo(() => buildMixes(history) || FALLBACK_MIXES, [sig])

  useEffect(() => {
    let dead = false
    ;(async () => {
      // daily mixes: one search each, keyed by mix number; retry once if all fail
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
      // top albums: one search per album
      const out = []
      for (const q of ALBUM_QUERIES) {
        const r = await window.polaris.search(q, 'youtube', 2).catch(() => [])
        if (r[0]) out.push(r[0])
      }
      if (!dead) { setAlbums(out); setLoading(false) }
    })()
    return () => { dead = true }
  }, [mixDefs])

  const playMix = (n) => {
    const list = mixes[n]
    if (!list?.length) return
    playFromSearch(list[0], list)
  }

  const playAlbum = (t) => {
    const rest = albums.filter((a) => a.artist === t.artist)
    playFromSearch(t, rest.length > 1 ? rest : [t])
  }

  return (
    <div className="home">
      <section className="section">
        <div className="section-head">
          <span className="section-icon blue"><I.Snowflake size={18} /></span>
          <h2>{history?.length ? 'Made For You' : 'Your Mixes'}</h2>
        </div>
        <div className="card-row">
          {mixDefs.map((m) => {
            const list = mixes[m.n] || []
            const first = list[0]
            return (
              <div className="card mix-card" key={m.n} onClick={() => playMix(m.n)}>
                <div className="card-art"><Art track={first} mix={m} /></div>
                <div className="card-title">Daily Mix {m.n}</div>
                <div className="card-sub">
                  {m.sub || (first
                    ? list.slice(0, 3).map((t) => t.artist).join(', ') + '...'
                    : (mixFailed ? 'couldn\'t load — check connection' : 'loading…'))}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <span className="section-icon green"><I.Clock size={18} /></span>
          <h2>Top Albums</h2>
        </div>
        <div className="card-row albums">
          {albums.length === 0 && loading ? (
            <div className="dim">pulling the shelf… (needs yt-dlp, install: winget install yt-dlp)</div>
          ) : albums.map((t) => (
            <div className="card album-card" key={t.id} onClick={() => playAlbum(t)}>
              <div className="card-art">
                <Art track={t} />
                <button className="card-play" title="Play album"
                  onClick={(e) => { e.stopPropagation(); playAlbum(t) }}>
                  <I.Play size={16} />
                </button>
              </div>
              <div className="card-title">{t.title.length > 22 ? t.title.slice(0, 22) + '…' : t.title}</div>
              <div className="card-sub">{t.artist}</div>
            </div>
          ))}
        </div>
      </section>

      {settings?.pro && (
        <section className="pro-banner">
          <div className="pro-left">
            <span className="pro-badge">PRO</span>
            <div>
              <div className="pro-title">Polaris Pro is active</div>
              <div className="dim">every cap lifted. liked songs, playlists, rooms — unlimited.</div>
            </div>
          </div>
          <ul className="pro-list">
            <li><I.Check size={14} /> Doubled library limits, 5,000 liked tracks</li>
            <li><I.Check size={14} /> Animated avatar and profile banner</li>
            <li><I.Check size={14} /> Avatar frames and the Plus badge</li>
            <li><I.Check size={14} /> Full profile editor and Plus-only modules</li>
            <li><I.Check size={14} /> Host listening rooms for up to 50 friends</li>
            <li><I.Check size={14} /> Animated Pro sticker pack</li>
          </ul>
        </section>
      )}
    </div>
  )
}
