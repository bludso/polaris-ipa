// Synced lyrics via LRCLIB (with multi-query & album-fallback matching),
// plain-text fallbacks via lyrics.ovh and Genius.

const cache = new Map()
const MAX_CACHE = 200

const LRCLIB_BASES = [
  'https://lrclib.net',
  // Add self-hosted or mirror base URLs here if needed (no trailing slash)
]

const USER_AGENT = 'Track/0.1.0 (desktop music app; +https://github.com/lrclib)'
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

// Preserve Unicode letters/numbers (so non-Latin titles/artists work across regions)
const cleanMeta = (s) =>
  (s || '')
    .replace(/\s*[\[(](?:feat\.?|ft\.?|with)\b[^\])]*[\])]/gi, '')
    .replace(/\s+/g, ' ')
    .trim()

// Strip trailing YouTube-style noise groups for matching only —
// "(Official Video)", "[4K Remaster]" — display text is never touched
const queryTitle = (s) =>
  (s || '')
    .replace(
      /\s*[\[(][^)\]]*(?:official|music video|video|audio|lyrics?|visualizer|performance|remaster|4k|uhd|hd|clean|explicit|edit|version|slowed|sped|reverb)[^)\]]*[\])]\s*$/gi,
      ''
    )
    .replace(/\s*[-–—]\s*(?:official\s+)?(?:music\s+)?(?:video|audio|lyrics?|visualizer|performance)\s*$/gi, '')
    .trim()

// Looser variant for fallback search when exact punctuation/subtitles mismatch
const looseMeta = (s) =>
  cleanMeta(s)
    .replace(/\s*[\[(][^)\]]*[\])]\s*/g, ' ')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

function setCache(key, value) {
  if (cache.has(key)) cache.delete(key)
  cache.set(key, value)
  while (cache.size > MAX_CACHE) {
    cache.delete(cache.keys().next().value)
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// 3 attempts on 429/5xx/network with backoff — track-skip bursts trip
// lrclib's rate limiter and previously surfaced as "no lyrics found"
async function fetchJson(url, headers = {}, timeoutMs = 10000, attempts = 3) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, ...headers },
        signal: AbortSignal.timeout(timeoutMs)
      })
      if (res.ok) return res.json()
      if ((res.status === 429 || res.status >= 500) && attempt < attempts) {
        await sleep(attempt === 1 ? 700 : 1400)
        continue
      }
      return null
    } catch {
      if (attempt < attempts) {
        await sleep(attempt === 1 ? 700 : 1400)
        continue
      }
      return null
    }
  }
  return null
}

function pickBestLrclibHit(hits, duration) {
  if (!Array.isArray(hits) || hits.length === 0) return null

  const withSynced = hits.filter((d) => typeof d?.syncedLyrics === 'string' && d.syncedLyrics.trim().length > 0)
  const pool = withSynced.length > 0 ? withSynced : hits

  if (duration && Number.isFinite(duration) && duration > 0) {
    const scored = [...pool].sort((a, b) => {
      const da = Math.abs((Number(a?.duration) || 0) - duration)
      const db = Math.abs((Number(b?.duration) || 0) - duration)
      return da - db
    })
    // Prefer a match within ±6 seconds if available
    const close = scored.find((d) => Math.abs((Number(d?.duration) || 0) - duration) <= 6)
    if (close) return close
    return scored[0]
  }

  return pool[0]
}

async function queryLrclib(title, artist, album, duration) {
  const cleanT = cleanMeta(queryTitle(title))
  const cleanA = cleanMeta(artist)
  const cleanAl = cleanMeta(album || '')
  const looseT = looseMeta(title)
  const looseA = looseMeta(artist)

  for (const base of LRCLIB_BASES) {
    let best = null

    // 1. Direct /api/get (with album, then without album — album mismatches often hide syncedLyrics)
    if (cleanT && cleanA) {
      const combos = cleanAl
        ? [
            { track_name: cleanT, artist_name: cleanA, album_name: cleanAl },
            { track_name: cleanT, artist_name: cleanA }
          ]
        : [{ track_name: cleanT, artist_name: cleanA }]

      for (const params of combos) {
        const q = new URLSearchParams(params)
        if (duration && Number.isFinite(duration) && duration > 0) {
          q.set('duration', String(Math.round(duration)))
        }
        let exact = await fetchJson(`${base}/api/get?${q.toString()}`).catch(() => null)
        // lrclib 404s /api/get when the duration param is off by a few
        // seconds — retry once without it before falling back to search
        if (!exact && q.has('duration')) {
          q.delete('duration')
          exact = await fetchJson(`${base}/api/get?${q.toString()}`).catch(() => null)
        }
        if (exact?.syncedLyrics) return exact
        if (!best && (exact?.syncedLyrics || exact?.plainLyrics)) best = exact
      }
    }

    // 2. Structured /api/search queries (exact-ish first, then loose/title-only)
    const searchQueries = []
    if (cleanT && cleanA) {
      searchQueries.push(
        `track_name=${encodeURIComponent(cleanT)}&artist_name=${encodeURIComponent(cleanA)}${
          cleanAl ? `&album_name=${encodeURIComponent(cleanAl)}` : ''
        }`
      )
      searchQueries.push(`track_name=${encodeURIComponent(cleanT)}&artist_name=${encodeURIComponent(cleanA)}`)
    }
    if (looseT && looseA && (looseT !== cleanT || looseA !== cleanA)) {
      searchQueries.push(`track_name=${encodeURIComponent(looseT)}&artist_name=${encodeURIComponent(looseA)}`)
    }
    if (cleanT) {
      searchQueries.push(`track_name=${encodeURIComponent(cleanT)}`)
    }
    if (looseT && looseT !== cleanT) {
      searchQueries.push(`q=${encodeURIComponent(`${looseT} ${looseA}`.trim())}`)
    }

    for (const qs of searchQueries) {
      const hits = await fetchJson(`${base}/api/search?${qs}`).catch(() => null)
      const candidate = pickBestLrclibHit(hits, duration)
      if (candidate?.syncedLyrics) return candidate
      if (!best && candidate) best = candidate
    }

    if (best) return best
  }

  return null
}

async function get(title, artist, album, duration, geniusToken) {
  const rawT = (title || '').trim()
  const rawA = (artist || '').trim()
  const rawAl = (album || '').trim()
  const key = `${rawT}|${rawA}|${rawAl}|${duration || ''}`.toLowerCase()

  if (cache.has(key)) {
    const cached = cache.get(key)
    setCache(key, cached) // refresh recency
    return cached
  }

  let result = null
  const hit = await queryLrclib(rawT, rawA, rawAl, duration)

  if (hit) {
    const synced = typeof hit.syncedLyrics === 'string' && hit.syncedLyrics.trim() ? hit.syncedLyrics : ''
    const lines = parseLrc(synced || hit.plainLyrics || '')
    const plain =
      (typeof hit.plainLyrics === 'string' && hit.plainLyrics.trim()) ||
      lines.map((l) => l.text).join('\n')

    if (plain) {
      result = {
        lines,
        plain,
        source: synced ? 'lrclib' : 'lrclib-plain'
      }
    }
  }

  if (!result) {
    const t = cleanMeta(rawT) || rawT
    const a = cleanMeta(rawA) || rawA
    result = await ovh(t, a)
    if (result.source === 'none') {
      result = await genius(t, a, geniusToken || null)
    }
  }

  setCache(key, result)
  return result
}

async function ovh(t, a) {
  if (!t) return { lines: [], plain: '', source: 'none' }
  try {
    const artistParam = encodeURIComponent(a || t)
    const titleParam = encodeURIComponent(t)
    const u = `https://api.lyrics.ovh/v1/${artistParam}/${titleParam}`
    const r = await fetch(u, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(8000)
    })
    if (!r.ok) return { lines: [], plain: '', source: 'none' }
    const j = await r.json()
    if (!j?.lyrics || typeof j.lyrics !== 'string') return { lines: [], plain: '', source: 'none' }
    const plain = j.lyrics.replace(/\r\n/g, '\n').trim()
    if (!plain) return { lines: [], plain: '', source: 'none' }
    return { lines: [], plain, source: 'ovh' }
  } catch {
    return { lines: [], plain: '', source: 'none' }
  }
}

const stripTags = (html) =>
  (html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|section|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&nbsp;/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

function extractLyricsContainers(html) {
  const marker = 'data-lyrics-container="true"'
  const results = []
  let idx = 0

  while ((idx = html.indexOf(marker, idx)) !== -1) {
    const openTagEnd = html.indexOf('>', idx)
    if (openTagEnd === -1) break

    // Walk nested <div>...</div> tags so inner wrappers don't truncate lyrics
    let depth = 1
    let pos = openTagEnd + 1
    const tagRegex = /<\/?div\b[^>]*>/gi
    tagRegex.lastIndex = pos

    let match
    let endPos = -1
    while ((match = tagRegex.exec(html)) !== null) {
      if (match[0].startsWith('</')) {
        depth--
        if (depth === 0) {
          endPos = match.index
          break
        }
      } else {
        depth++
      }
    }

    if (endPos !== -1) {
      results.push(html.slice(openTagEnd + 1, endPos))
      idx = endPos + 6
    } else {
      idx = openTagEnd + 1
    }
  }

  return results
}

async function genius(t, a, token) {
  try {
    let path = null
    if (token) {
      const q = encodeURIComponent(`${t} ${a || ''}`.trim())
      const s = await fetch(`https://api.genius.com/search?q=${q}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'User-Agent': USER_AGENT
        },
        signal: AbortSignal.timeout(8000)
      })
      if (s.ok) {
        const j = await s.json()
        const hit = j?.response?.hits?.find((h) => h?.result?.path)?.result
        if (hit?.path) path = hit.path
      }
    }

    if (!path) {
      const slug = `${t} ${a || ''}`
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
      if (!slug) return { lines: [], plain: '', source: 'none' }
      path = `/${slug}-lyrics`
    }

    const html = await geniusPage(path)
    if (!html) return { lines: [], plain: '', source: 'none' }

    let plain = ''
    const containers = extractLyricsContainers(html)
    if (containers.length > 0) {
      plain = containers.map(stripTags).filter(Boolean).join('\n\n')
    } else {
      const m = html.match(/"html":"((?:\\.|[^"\\])*)"\s*,\s*"children"/)
      if (m) {
        const decoded = JSON.parse(`"${m[1]}"`)
        plain = stripTags(decoded)
      }
    }

    if (!plain) return { lines: [], plain: '', source: 'none' }
    return { lines: [], plain, source: 'genius' }
  } catch {
    return { lines: [], plain: '', source: 'none' }
  }
}

async function geniusPage(path) {
  const url = `https://genius.com${path.startsWith('/') ? path : `/${path}`}`
  const proxies = [
    url,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
    `https://r.jina.ai/http://genius.com${path.startsWith('/') ? path : `/${path}`}`
  ]

  for (const target of proxies) {
    try {
      const r = await fetch(target, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9'
        },
        signal: AbortSignal.timeout(12000)
      })
      if (r.ok) {
        const text = await r.text()
        if (text && (text.includes('data-lyrics-container') || text.includes('__PRELOADED_STATE__'))) {
          return text
        }
      }
    } catch {
      // try next endpoint
    }
  }

  return null
}

function parseLrc(lrc) {
  const out = []
  const tagRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g

  for (const rawLine of (lrc || '').replace(/\r\n/g, '\n').split('\n')) {
    const timestamps = []
    tagRegex.lastIndex = 0
    let lastIndex = 0
    let m

    while ((m = tagRegex.exec(rawLine)) !== null) {
      const mins = Number(m[1])
      const secs = Number(m[2])
      const fracRaw = m[3] || '0'
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length)
      timestamps.push(mins * 60 + secs + frac)
      lastIndex = tagRegex.lastIndex
    }

    if (timestamps.length === 0) continue
    const text = rawLine.slice(lastIndex).trim()
    if (!text) continue

    for (const time of timestamps) {
      out.push({ time, text })
    }
  }

  return out.sort((x, y) => x.time - y.time)
}

module.exports = { get, parseLrc }