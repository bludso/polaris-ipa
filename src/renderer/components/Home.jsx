import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../app'
import trackLogo from '../assets/track-logo.png'
import * as I from './icons'

// fallback when there's no listening history yet (shared with mobile home)
export const FALLBACK_MIXES = [
  { n: 1, query: 'petre stefan gorby trap songs', g: ['#1db954', '#191414'], tag: 'A', label: 'Trap & Hip-Hop', sub: 'Petre Stefan, MGK666 + more' },
  { n: 2, query: 'ian amuly aeroze rap songs', g: ['#e11d48', '#4c0519'], tag: 'II', label: 'Rap & Drill', sub: 'IAN, Amuly + more' },
  { n: 3, query: 'blanco kodak black drill songs', g: ['#3b82f6', '#0c4a6e'], tag: 'III', label: 'UK Drill', sub: 'Blanco, Kodak Black + more' },
  { n: 4, query: 'offset tussin lucea rap songs', g: ['#7c3aed', '#2e1065'], tag: 'IV', label: 'Hip-Hop', sub: 'Offset, Tussin + more' },
]

const GRADS = [
  ['#1db954', '#191414'],
  ['#e11d48', '#4c0519'],
  ['#3b82f6', '#0c4a6e'],
  ['#7c3aed', '#2e1065'],
]

// genre buckets — an artist lands in the bucket that matches most of its
// track titles + its own name, so mixes stay sonicly coherent (trap with
// trap, rock with rock) instead of lumping unrelated artists together
const GENRE_BUCKETS = [
  { genre: 'Trap & Hip-Hop', words: ['trap', 'hip hop', 'hip-hop', 'rap', 'drill', 'gang', 'hustle', 'flex', 'grime', 'thug', 'plug', 'lean', 'glock', 'bando'] },
  { genre: 'Rock & Metal', words: ['rock', 'metal', 'punk', 'grunge', 'emo', 'alternative', 'indie rock', 'garage', 'hardcore', 'riff', 'nu metal'] },
  { genre: 'Pop', words: ['pop', 'love', 'heart', 'baby', 'dance', 'party', 'summer', 'kiss', 'girl', 'boy'] },
  { genre: 'Electronic', words: ['edm', 'house', 'techno', 'dubstep', 'dnb', 'drum and bass', 'trance', 'synthwave', 'electro', 'bass', 'dj'] },
  { genre: 'R&B & Soul', words: ['r&b', 'rnb', 'soul', 'slow jam', 'croon', 'smooth'] },
  { genre: 'Lo-Fi & Chill', words: ['lofi', 'lo-fi', 'chill', 'relax', 'sleep', 'study', 'ambient', 'rain', 'beats to'] },
  { genre: 'Latin', words: ['reggaeton', 'latin', 'salsa', 'bachata', 'cumbia', 'despacito', 'corrido', 'trap latino'] },
]

function normArtist(a) {
  return String(a || '').split(',')[0].trim().toLowerCase()
}

function classifyArtist(artist, titles) {
  const text = (artist + ' ' + titles.join(' ')).toLowerCase()
  let best = null
  let bestScore = 0
  for (const b of GENRE_BUCKETS) {
    let score = 0
    for (const w of b.words) {
      if (text.includes(w)) score += text.includes(' ' + w) || text.startsWith(w) ? 2 : 1
    }
    if (score > bestScore) { bestScore = score; best = b.genre }
  }
  return best
}

// history + liked + playlist tracks -> up to four genre-coherent mixes.
// artists are clustered by genre first and affinity second (playlist
// co-occurrence), so each mix features related artists, not a genre salad.
export function buildMixes(history, liked = [], playlists = []) {
  const pool = new Map() // artist -> { count, titles:Set, friends:Set, recency }
  const addArtist = (a, title, weight, friends = []) => {
    const key = normArtist(a)
    if (!key || key === 'unknown') return
    const e = pool.get(key) || { count: 0, titles: new Set(), friends: new Set(), last: 0 }
    e.count += weight
    e.titles.add(String(title || '').slice(0, 80))
    for (const f of friends) {
      const fk = normArtist(f)
      if (fk && fk !== key) e.friends.add(fk)
    }
    pool.set(key, e)
  }
  // recency-weighted history
  const h = history || []
  for (let i = 0; i < Math.min(h.length, 120); i++) {
    const t = h[i].track
    if (t?.artist) addArtist(t.artist, t.title, 3 - Math.floor(i / 40))
  }
  for (const t of (liked || []).slice(0, 300)) {
    if (t?.artist) addArtist(t.artist, t.title, 2)
  }
  for (const p of (playlists || []).slice(0, 20)) {
    const artists = (p.tracks || []).map((t) => t?.artist).filter(Boolean)
    const uniq = [...new Set(artists.map(normArtist))].slice(0, 12)
    for (const t of p.tracks || []) {
      if (t?.artist) addArtist(t.artist, t.title, 2, uniq)
    }
  }
  if (!pool.size) return null

  const ranked = [...pool.entries()]
    .map(([artist, e]) => ({
      artist,
      score: e.count + Math.min(e.friends.size, 4),
      genre: classifyArtist(artist, [...e.titles].slice(0, 10)),
      friends: e.friends
    }))
    .sort((x, y) => y.score - x.score)

  // greedy clustering: biggest artist seeds a mix, same-genre and
  // affinity-friend artists join it; repeat until four mixes or no artists
  const mixes = []
  const used = new Set()
  for (const seed of ranked) {
    if (mixes.length >= 4) break
    if (used.has(seed.artist)) continue
    const members = ranked.filter((r) => !used.has(r.artist) && (r.genre === seed.genre || seed.friends?.has(r.artist) || r.friends?.has(seed.artist)))
    const cluster = [seed, ...members.filter((r) => r.artist !== seed.artist)].slice(0, 4)
    cluster.forEach((r) => used.add(r.artist))
    const featured = cluster.map((r) => r.artist).slice(0, 2)
    const genre = seed.genre || 'Songs you like'
    mixes.push({
      n: mixes.length + 1,
      query: `${featured.join(' ')} ${genre.toLowerCase().includes('rock') ? 'rock songs' : 'songs'}`,
      label: genre,
      sub: `Based on ${featured.map((f) => f.replace(/\b\w/g, (c) => c.toUpperCase())).join(' + ')}`,
      tag: ['I', 'II', 'III', 'IV'][mixes.length],
      g: GRADS[mixes.length]
    })
  }
  return mixes.length ? mixes : null
}

export const ALBUM_QUERIES = [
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
  const { playFromSearch, openAlbum, settings, history, liked, playlists } = useApp()
  const [mixes, setMixes] = useState({})
  const [albums, setAlbums] = useState([])
  const [loading, setLoading] = useState(true)
  const [mixFailed, setMixFailed] = useState(false)

  const sig = history.slice(0, 50).map((h) => h.track?.artist).join('|') + '|' + (liked || []).length + '|' + (playlists || []).length
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mixDefs = useMemo(() => buildMixes(history, liked, playlists) || FALLBACK_MIXES, [sig])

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
      // top albums: one search per album, videos allowed (full albums are not songs)
      const out = []
      for (const q of ALBUM_QUERIES) {
        const r = await window.polaris.searchAlbums(q, 2).catch(() => [])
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
    openAlbum({ id: t.id, title: t.title, artist: t.artist, thumb: t.thumb, from: 'home' })
  }

  return (
    <div className="home">
      <section className="section">
        <div className="section-head">
          <span className="section-icon"><img className="t-logo" src={trackLogo} alt="" /></span>
          <h2>{history?.length ? 'Made For You' : 'Your Mixes'}</h2>
        </div>
        <div className="card-row">
          {mixDefs.map((m) => {
            const list = mixes[m.n] || []
            const first = list[0]
            return (
              <div className="card mix-card" key={m.n} onClick={() => playMix(m.n)}>
                <div className="card-art"><Art track={first} mix={m} /></div>
                <div className="card-title">{m.label || `Daily Mix ${m.n}`}</div>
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
            <div className="dim">pulling the shelf…</div>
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
              <div className="pro-title">Track Pro is active</div>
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
