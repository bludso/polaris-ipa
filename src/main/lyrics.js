// synced lyrics via LRCLIB, plain-text fallbacks via lyrics.ovh and Genius
const cache = new Map()

async function get(title, artist, album, duration, geniusToken) {
  const clean = (s) => (s || '').replace(/\s*\(feat[^)]*\)/i, '').replace(/\s*\[[^\]]*\]/g, '').trim()
  const t = clean(title)
  const a = clean(artist)
  const al = clean(album || '')
  const key = (t + '|' + a + '|' + al + '|' + (duration || '')).toLowerCase()
  if (cache.has(key)) return cache.get(key)

  const tryJson = async (u) => {
    const r = await fetch(u, {
      headers: { 'User-Agent': 'Polaris/0.1.0 (desktop music app)' },
      signal: AbortSignal.timeout(8000)
    })
    if (!r.ok) return null
    return r.json()
  }

  const pick = (cand, hits) => {
    if (!hits?.length) return cand
    // prefer a synced hit within ±5s of the known duration, else first synced hit
    const synced = hits.filter((d) => d.syncedLyrics)
    if (duration) {
      const near = synced.find((d) => Math.abs((d.duration || 0) - duration) <= 5)
      if (near) return near
    }
    return synced[0] || hits[0]
  }

  let data = null
  let hit = null
  if (t && a) {
    data = await tryJson(`https://lrclib.net/api/search?track_name=${encodeURIComponent(t)}&artist_name=${encodeURIComponent(a)}${al ? '&album_name=' + encodeURIComponent(al) : ''}`).catch(() => null)
    hit = pick(null, data)
  }
  if ((!hit) && t) {
    data = await tryJson(`https://lrclib.net/api/search?track_name=${encodeURIComponent(t)}`).catch(() => null)
    hit = pick(null, data)
  }
  // search hits sometimes omit syncedLyrics even when the canonical record has it — ask the get endpoint directly
  if (t && a && !(hit?.syncedLyrics)) {
    const q = new URLSearchParams()
    q.set('track_name', t); q.set('artist_name', a)
    if (al) q.set('album_name', al)
    if (duration) q.set('duration', String(Math.round(duration)))
    const exact = await tryJson(`https://lrclib.net/api/get?${q.toString()}`).catch(() => null)
    if (exact?.syncedLyrics) hit = exact
  }

  let result = null
  if (hit) {
    const synced = hit.syncedLyrics
    const lines = parseLrc(synced || hit.plainLyrics || '')
    const plain = hit.plainLyrics || lines.map((l) => l.text).join('\n')
    if (plain) {
      result = {
        lines,
        plain,
        source: synced ? 'lrclib' : 'lrclib-plain'
      }
    }
  }
  if (!result) {
    result = await ovh(t, a)
    if (result.source === 'none' && geniusToken) result = await genius(t, a, geniusToken)
    if (result.source === 'none') result = await genius(t, a, null)
  }
  cache.set(key, result)
  if (cache.size > 100) cache.delete(cache.keys().next().value)
  return result
}

async function ovh(t, a) {
  try {
    const u = `https://api.lyrics.ovh/v1/${encodeURIComponent(a || t)}/${encodeURIComponent(t)}`
    const r = await fetch(u, { signal: AbortSignal.timeout(8000) })
    if (!r.ok) return { lines: [], plain: '', source: 'none' }
    const j = await r.json()
    if (!j?.lyrics) return { lines: [], plain: '', source: 'none' }
    return { lines: [], plain: j.lyrics.trim(), source: 'ovh' }
  } catch {
    return { lines: [], plain: '', source: 'none' }
  }
}

const stripTags = (html) => (html || '')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<\/p>/gi, '\n')
  .replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#x27;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/\n{3,}/g, '\n\n').trim()

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

async function genius(t, a, token) {
  try {
    let path = null
    if (token) {
      const s = await fetch(`https://api.genius.com/search?q=${encodeURIComponent(`${t} ${a || ''}`.trim())}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000)
      })
      if (s.ok) {
        const j = await s.json()
        const hit = j?.response?.hits?.[0]?.result
        if (hit?.path) path = hit.path
      }
    }
    // no token: guess the slug from title + artist
    if (!path) {
      const slug = `${t} ${a || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      path = `/${slug}-lyrics`
    }
    const html = await geniusPage(path)
    if (!html) return { lines: [], plain: '', source: 'none' }

    // modern pages embed lyrics in __PRELOADED_STATE__ json
    const m = html.match(/"html":"([\s\S]*?)","children"/)
    let plain = ''
    if (m) {
      plain = stripTags(m[1]
        .replace(/\\n/g, '\n')
        .replace(/\\"/g, '"')
        .replace(/\\u0026/g, '&')
        .replace(/\\u0027/g, "'"))
    } else {
      const blocks = [...html.matchAll(/<div[^>]*data-lyrics-container="true"[^>]*>([\s\S]*?)<\/div>/g)].map((x) => x[1])
      plain = blocks.map(stripTags).join('\n\n')
    }
    if (!plain) return { lines: [], plain: '', source: 'none' }
    return { lines: [], plain, source: 'genius' }
  } catch {
    return { lines: [], plain: '', source: 'none' }
  }
}

async function geniusPage(path) {
  const url = `https://genius.com${path}`
  // direct first (works in some regions), public proxy second (Cloudflare is hostile to plain fetches)
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) })
    if (r.ok) return await r.text()
  } catch {}
  try {
    const r = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(15000)
    })
    if (r.ok) return await r.text()
  } catch {}
  return null
}

function parseLrc(lrc) {
  const out = []
  for (const raw of (lrc || '').split('\n')) {
    const m = raw.match(/\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]\s*(.*)/)
    if (!m) continue
    const time = Number(m[1]) * 60 + Number(m[2]) + Number(m[3] || 0) / (m[3] && m[3].length === 3 ? 1000 : 100)
    const text = m[4].trim()
    if (text) out.push({ time, text })
  }
  return out.sort((x, y) => x.time - y.time)
}

module.exports = { get, parseLrc }
