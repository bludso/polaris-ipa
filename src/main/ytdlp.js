const { spawn, execFile } = require('child_process')
const path = require('path')
const fs = require('fs')
const os = require('os')

const EXE = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'
const candidates = [
  path.join(process.resourcesPath || '', 'bin', EXE), // packaged: resources/bin
  path.join(__dirname, '..', '..', 'bin', EXE),
  path.join(__dirname, '..', '..', '..', 'bin', EXE),
  path.join(os.homedir(), 'bin', EXE),
  path.join(process.env.APPDATA || '', 'yt-dlp', EXE),
  EXE // on PATH
]

function findBinary() {
  for (const c of candidates) {
    try {
      if (c === EXE) {
        // test PATH availability quickly
        const r = require('child_process').spawnSync(EXE, ['--version'], { timeout: 5000 })
        if (r.status === 0) return EXE
      } else if (fs.existsSync(c)) {
        return c
      }
    } catch {}
  }
  return null
}

let binary = null
function getBinary() { if (!binary) binary = findBinary(); return binary }

async function ensureBinary() {
  if (getBinary()) return { ok: true, path: getBinary(), installed: true }
  const dir = path.join(process.env.APPDATA || os.homedir(), 'yt-dlp')
  fs.mkdirSync(dir, { recursive: true })
  const target = path.join(dir, EXE)
  const url = process.platform === 'win32'
    ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
    : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp'
  try {
    const r = await fetch(url)
    if (!r.ok) throw new Error('http ' + r.status)
    const buf = Buffer.from(await r.arrayBuffer())
    fs.writeFileSync(target, buf)
    if (process.platform !== 'win32') fs.chmodSync(target, 0o755)
    binary = target
    return { ok: true, path: target, installed: false }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

function run(args, timeoutMs = 30000, signal) {
  return new Promise((resolve, reject) => {
    const bin = getBinary()
    if (!bin) return reject(new Error('yt-dlp not found. winget install yt-dlp, or put yt-dlp.exe in the bin folder.'))
    if (signal?.aborted) return reject(Object.assign(new Error('search cancelled'), { name: 'AbortError' }))
    let out = ''
    let err = ''
    let done = false
    const child = spawn(bin, args, { windowsHide: true })
    const finish = (error, value) => {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else resolve(value)
    }
    const onAbort = () => {
      try { child.kill() } catch {}
      finish(Object.assign(new Error('search cancelled'), { name: 'AbortError' }))
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      finish(new Error('yt-dlp timeout'))
    }, timeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { err += d })
    child.on('error', (e) => finish(e))
    child.on('close', (code) => {
      if (code === 0) finish(null, out)
      else finish(new Error(err.trim() || `yt-dlp exit ${code}`))
    })
  })
}

function parseLines(out) {
  return out.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
}

const COMMON_ARGS = [
  '--no-warnings', '--no-playlist', '--no-check-certificate',
  // web_safari and tv both dodge most throttle triggers; default is the last resort
  '--extractor-args', 'youtube:player_client=web_safari,tv,default;-1',
  '--socket-timeout', '10', '--retries', '2'
]

function fmtDuration(seconds) {
  if (!seconds || !isFinite(seconds)) return ''
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

function normalize(e, source) {
  const id = e.id || e.videoId || e.display_id
  let url = e.webpage_url || e.url || (e.id ? `https://www.youtube.com/watch?v=${e.id}` : '')
  return {
    id,
    title: e.title || 'Unknown',
    artist: (e.artist || e.channel || e.uploader || 'Unknown').replace(/\s*-\s*Topic$/i, ''),
    album: e.album || '',
    thumb: e.thumbnail || e.thumbnails?.[0]?.url || '',
    duration: fmtDuration(e.duration),
    seconds: e.duration || 0,
    year: String(e.release_year || (e.release_date || e.upload_date || '').slice(0, 4) || ''),
    url,
    source: source || (url.includes('soundcloud') ? 'soundcloud' : url.includes('spotify') ? 'spotify' : 'youtube'),
    explicit: /explicit/i.test(e.title || '')
  }
}

// songs only — same filter as the cloud backend. Internal pools (artist
// singles, album track matching) want songs; "full album" top-ups opt out.
const NON_SONG_TITLE = /\b(mix(es|ed|ing)?|compilation|playlist|full\s*album|album|vlog|podcast|episode|interview|reaction|tutorial|trailer|teaser|gameplay|let'?s\s*play|livestream|live\s*stream|documentary|movie|film|karaoke|nightcore|slowed|sped\s*up|8d|1\s*hour|10\s*hours|mashup|medley|megamix|mixtape|news|headlines|speech|press\s*conference|presser|statement|address|sermon|lecture|keynote|debate|hearing|testimony|announcement|briefing|monologue|talk\s*show|stand\s*-?\s*up|q\s*&\s*a|town\s*hall|rally|inauguration|swearing\s*-?\s*in|breaking\s*news|coverage|report|conference|summit|panel|discussion|commentary|analysis|explainer)\b/i
const NON_MUSIC_CHANNEL = /\b(news|broadcast|podcast|press|network|parliament|congress|senate|hearing|cspan|c-span|cnn|bbc|fox|msnbc|sky\s*news|npr|pbs|reuters|ap\s*archive|bloomberg|guardian|telegraph|times\s*radio|talk\s*radio|radio\s*station|live\s*stream|debate|interview|town\s*hall|official\s*channel\s*of)\b/i
const MIN_SONG_SECONDS = 15
const MAX_SONG_SECONDS = 1200

function isSong(row) {
  if (!row || !row.id) return false
  const s = Number(row.seconds) || 0
  if (s < MIN_SONG_SECONDS || s > MAX_SONG_SECONDS) return false
  if (NON_SONG_TITLE.test(String(row.title || ''))) return false
  const ch = String(row.channel || '')
  if (ch && !/topic|vevo/i.test(ch) && NON_MUSIC_CHANNEL.test(ch)) return false
  return true
}

const SEARCH_CACHE_LIMIT = 60
const SEARCH_TTL = 5 * 60 * 1000
const searchCache = new Map()
const searchControllers = new Map()
let searchRequestSeq = 0

function searchKey(query, source, limit) {
  return `${source}:${limit}:${query.trim().toLowerCase().replace(/\s+/g, ' ')}`
}

function cacheValue(cache, key, value, limit) {
  cache.delete(key)
  cache.set(key, value)
  if (cache.size > limit) cache.delete(cache.keys().next().value)
}

function cancelSearch(requestId) {
  const controller = searchControllers.get(requestId)
  if (!controller) return false
  controller.abort()
  return true
}

async function search(query, source = 'all', limit = 12, requestId, opts = {}) {
  await ensureBinary().catch(() => {})
  const n = Math.min(Math.max(Number(limit) || 12, 1), 30)
  const songsOnly = opts.songsOnly !== false
  const key = searchKey(query, source, n) + (songsOnly ? '' : ':raw')
  const cached = searchCache.get(key)
  if (cached && cached.expiresAt > Date.now()) {
    cacheValue(searchCache, key, cached, SEARCH_CACHE_LIMIT)
    return cached.value
  }
  if (cached) searchCache.delete(key)

  const controller = new AbortController()
  const id = requestId || `internal-search-${++searchRequestSeq}`
  searchControllers.set(id, controller)
  const results = []
  const targets = []

  const ytFetch = songsOnly ? Math.min(n * 3, 45) : n
  const scFetch = songsOnly ? Math.min(n * 2, 24) : Math.min(n, 8)
  if (source === 'all' || source === 'youtube') targets.push({ src: 'youtube', q: `ytsearch${ytFetch}:${query}` })
  if (source === 'all' || source === 'soundcloud') targets.push({ src: 'soundcloud', q: `scsearch${scFetch}:${query}` })

  try {
    const batches = await Promise.all(targets.map(async (t) => {
      try {
        const out = await run([...COMMON_ARGS, '-j', '--flat-playlist', t.q], 25000, controller.signal)
        const rows = parseLines(out).map((e) => normalize(e, t.src))
        return { source: t.src, rows: songsOnly ? rows.filter(isSong) : rows }
      } catch (error) {
        return { source: t.src, error }
      }
    }))

    for (const batch of batches) {
      if (batch.error) {
        if (batch.error.name === 'AbortError') throw batch.error
        if (targets.length === 1) throw batch.error
        continue
      }
      results.push(...batch.rows)
    }

    // dedupe by title+artist, stable order
    const seen = new Set()
    const dedup = results.filter((r) => {
      const k = (r.title + '|' + r.artist).toLowerCase()
      if (seen.has(k)) return false
      seen.add(k)
      return true
    }).slice(0, n)
    cacheValue(searchCache, key, { value: dedup, expiresAt: Date.now() + SEARCH_TTL }, SEARCH_CACHE_LIMIT)
    return dedup
  } finally {
    if (searchControllers.get(id) === controller) searchControllers.delete(id)
  }
}

// related tracks via YouTube Music's "Up next" radio feed (innertube WEB_REMIX).
// yt-dlp cannot read RDAMVM mix playlists, so this hits the same API ytmusicapi uses.
const RELATED_CACHE_LIMIT = 40
const RELATED_TTL = 30 * 60 * 1000
const relatedCache = new Map()

function parseClock(text) {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(String(text || '').trim())
  if (!m) return 0
  return (Number(m[1] || 0) * 3600) + (Number(m[2]) * 60) + Number(m[3])
}

async function related(id, limit = 12) {
  await ensureBinary().catch(() => {})
  const videoId = String(id || '').trim().replace(/[^A-Za-z0-9_-]/g, '')
  if (!videoId) throw new Error('nothing to relate')
  const n = Math.min(Math.max(Number(limit) || 12, 4), 40)
  const key = `${videoId}:${n}`
  const cached = relatedCache.get(key)
  if (cached && cached.expiresAt > Date.now()) {
    cacheValue(relatedCache, key, cached, RELATED_CACHE_LIMIT)
    return cached.value
  }
  if (cached) relatedCache.delete(key)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  let rows = []
  try {
    const res = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20241118.01.00', hl: 'en', gl: 'US' } },
        videoId,
        playlistId: `RDAMVM${videoId}`
      }),
      signal: controller.signal
    })
    if (!res.ok) throw new Error(`related http ${res.status}`)
    const j = await res.json()
    const tab = j.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
      ?.watchNextTabbedResultsRenderer?.tabs?.find((t) => t.tabRenderer?.title === 'Up next')?.tabRenderer
    const items = tab?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents || []
    rows = items.map((it) => {
      const p = it.playlistPanelVideoRenderer
      if (!p?.videoId) return null
      const title = (p.title?.runs || []).map((x) => x.text).join('').trim()
      const artist = (p.longBylineText?.runs?.[0]?.text || p.shortBylineText?.runs?.[0]?.text || '').trim()
      const seconds = parseClock((p.lengthText?.runs || []).map((x) => x.text).join(''))
      return {
        id: p.videoId,
        title: title || 'Unknown',
        artist: artist || 'Unknown',
        album: (p.album?.runs || []).map((x) => x.text).join('') || '',
        thumb: p.thumbnail?.thumbnails?.[0]?.url || '',
        duration: fmtDuration(seconds),
        seconds,
        url: `https://www.youtube.com/watch?v=${p.videoId}`,
        source: 'youtube',
        explicit: /explicit/i.test(title)
      }
    }).filter(Boolean)
  } finally {
    clearTimeout(timer)
  }

  const seen = new Set([videoId])
  const dedup = rows.filter((r) => {
    if (seen.has(r.id)) return false
    const k = (r.title + '|' + r.artist).toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  }).slice(0, n)
  if (!dedup.length) throw new Error('no related tracks found')
  cacheValue(relatedCache, key, { value: dedup, expiresAt: Date.now() + RELATED_TTL }, RELATED_CACHE_LIMIT)
  return dedup
}

// resolved streams now come from the cloud backend (/v1/resolve) — the
// desktop main process has no local resolve path anymore, by design.

// artist page: albums and singles off YouTube Music, youtube search as fallback
// ---- deezer discography (yt-dlp dropped ytmsearch; deezer gives real
// albums/singles with release dates, square covers and explicit flags) ----
const DEEZER = 'https://api.deezer.com'

async function deezerGet(p, timeoutMs = 8000) {
  const controller = new AbortController()
  const t = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const r = await fetch(DEEZER + p, {
      signal: controller.signal,
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Track/0.7' }
    })
    if (!r.ok) throw new Error('deezer http ' + r.status)
    const j = await r.json()
    if (j.error) throw new Error('deezer api: ' + j.error.message)
    return j
  } finally {
    clearTimeout(t)
  }
}

function normTokens(s) {
  return String(s).toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(Boolean)
}

const FEAT_WORDS = new Set(['feat', 'ft', 'featuring'])

// every meaningful token of the single title appears in the video title
function titleMatches(singleTokens, videoTokens) {
  const req = singleTokens.filter((w) => !FEAT_WORDS.has(w))
  return req.length > 0 && req.every((w) => videoTokens.includes(w))
}

async function artistPage(artist, limit = 24) {
  await ensureBinary().catch(() => {})
  const n = Math.min(Math.max(Number(limit) || 24, 8), 40)
  const albums = []
  const singles = []
  let gotDeezer = false

  try {
    const sr = await deezerGet('/search/artist?q=' + encodeURIComponent(artist) + '&limit=10')
    const q = artist.trim().toLowerCase()
    const hit = (sr.data || []).find((a) => String(a.name).toLowerCase() === q) || sr.data?.[0]
    if (hit) {
      const disc = await deezerGet(`/artist/${hit.id}/albums?limit=100`)
      const rows = disc.data || []
      const uniq = (arr) => {
        const seen = new Set()
        return arr.filter((x) => {
          const k = normTokens(x.title).join(' ')
          if (!k || seen.has(k)) return false
          seen.add(k)
          return true
        })
      }
      const asAlbum = (d) => ({
        id: 'dz-' + d.id,
        title: d.title,
        thumb: d.cover_big || d.cover || '',
        artist,
        url: '',
        duration: '',
        seconds: 0,
        year: String(d.release_date || '').slice(0, 4),
        explicit: !!d.explicit_lyrics
      })
      const albumRows = uniq(rows.filter((d) => d.record_type === 'album' || d.record_type === 'ep'))
      const singleRows = uniq(rows.filter((d) => d.record_type === 'single'))
      for (const d of albumRows) albums.push(asAlbum(d))

      if (singleRows.length) {
        // two parallel pools (plain artist + "songs") give playable ids
        // for most singles; noisy artist names need the second query
        const [p1, p2] = await Promise.all([
          search(artist, 'youtube', Math.min(n + 10, 30)).catch(() => []),
          search(`${artist} songs`, 'youtube', 15).catch(() => [])
        ])
        const seen = new Set()
        const pool = []
        for (const p of [...p1, ...p2]) {
          if (seen.has(p.id)) continue
          seen.add(p.id)
          pool.push(p)
        }
        const used = new Set()
        for (const d of singleRows) {
          // deezer titles carry album context in parens ("Fantasy (From "X")")
          const base = d.title.split(/[(\[]/)[0].trim()
          const st = normTokens(base || d.title)
          const match = pool.find((p) => !used.has(p.id) && titleMatches(st, normTokens(p.title)))
          if (match) used.add(match.id)
          singles.push({
            id: match?.id || 'dz-' + d.id,
            title: d.title,
            artist,
            album: d.title,
            thumb: d.cover_big || d.cover || match?.thumb || '',
            duration: match?.duration || '',
            seconds: match?.seconds || 0,
            url: match?.url || '',
            source: 'YouTube',
            explicit: !!d.explicit_lyrics || !!match?.explicit,
            year: String(d.release_date || '').slice(0, 4)
          })
        }
      }
      if (albums.length || singles.length) gotDeezer = true

      // sparse deezer catalogs (e.g. romanian artists): top up albums
      // with youtube full-album results, deduped by title tokens
      if (gotDeezer && albums.length < 6) {
        try {
          const albumRes = await search(`${artist} full album`, 'youtube', 10, undefined, { songsOnly: false })
          const existing = new Set(albums.map((a) => normTokens(a.title).join(' ')))
          for (const r of albumRes) {
            const k = normTokens(r.title).join(' ')
            if (existing.has(k)) continue
            albums.push({
              id: r.id, title: r.title, thumb: r.thumb, artist, url: r.url,
              duration: r.duration, seconds: r.seconds, year: r.year || '', explicit: r.explicit
            })
            existing.add(k)
            if (albums.length >= 12) break
          }
        } catch {}
      }
    }
  } catch {}

  // fallback when deezer returns nothing usable: plain youtube searches
  if (!gotDeezer) {
    try {
      const albumRes = await search(`${artist} full album`, 'youtube', 10, undefined, { songsOnly: false })
      for (const r of albumRes) {
        albums.push({
          id: r.id, title: r.title, thumb: r.thumb, artist, url: r.url,
          duration: r.duration, seconds: r.seconds, year: r.year || '', explicit: r.explicit
        })
      }
    } catch {}
    try {
      singles.push(...await search(artist, 'youtube', 15))
    } catch {}
  }

  return {
    artist,
    albums: albums.slice(0, 12),
    singles: singles.slice(0, 20)
  }
}

// ---- structured album pages: deezer tracklist + youtube id matching ----
// Deezer /album gives the real tracklist (positions, durations, explicit
// flags); each track is matched to a playable YouTube id from search pools,
// with per-track fallback searches for misses. No full-album video involved.
const ALBUM_CACHE_LIMIT = 50
const ALBUM_TTL = 6 * 60 * 60 * 1000
const albumCache = new Map()

function albumKey(albumId, title, artist) {
  const ta = normTokens(`${title} ${artist}`).join(' ')
  return `${String(albumId || '').trim()}:${ta}`.toLowerCase()
}

async function deezerAlbum(dzId) {
  const j = await deezerGet(`/album/${dzId}`)
  const artist = j.artist?.name || ''
  // deezer sometimes returns track_position 0 for every row — index it then
  const tracks = (j.tracks?.data || []).map((t, i) => ({
    position: t.track_position || i + 1,
    title: t.title || 'Unknown',
    seconds: t.duration || 0,
    explicit: !!t.explicit_lyrics,
    artist: t.artist?.name || artist
  }))
  return {
    id: 'dz-' + j.id,
    title: j.title,
    artist,
    thumb: j.cover_big || j.cover || '',
    year: String(j.release_date || '').slice(0, 4),
    totalSeconds: j.duration || 0,
    tracks
  }
}

async function resolveDeezerAlbum(albumId, title, artist) {
  if (String(albumId || '').startsWith('dz-')) return deezerAlbum(String(albumId).slice(3))
  // youtube top-up album: find its deezer counterpart by title+artist.
  // strip compilation noise ("(Full Album)", "Official", ...) first.
  const base = String(title).split(/[(\[]/)[0]
    .replace(/\b(full album|official (video|audio)|album)\b/gi, ' ')
    .trim()
  const tries = [`${base} ${artist}`, base].filter((q) => normTokens(q).length)
  for (const q of tries) {
    const sr = await deezerGet('/search/album?q=' + encodeURIComponent(q) + '&limit=10')
    const rows = sr.data || []
    if (!rows.length) continue
    const clean = (s) => normTokens(String(s).split(/[(\[]/)[0]).join(' ')
    const exact = rows.find((a) => clean(a.title) === clean(base)) || rows[0]
    return deezerAlbum(exact.id)
  }
  throw new Error('album not found on deezer')
}

async function matchAlbumTracks(albumTracks, artist) {
  const [p1, p2] = await Promise.all([
    search(artist, 'youtube', 30).catch(() => []),
    search(`${artist} songs`, 'youtube', 15).catch(() => [])
  ])
  const seen = new Set()
  const pool = []
  for (const p of [...p1, ...p2]) {
    if (seen.has(p.id)) continue
    seen.add(p.id)
    pool.push(p)
  }
  const used = new Set()
  const out = albumTracks.map((t) => {
    const base = t.title.split(/[(\[]/)[0].trim()
    const st = normTokens(base || t.title)
    const m = pool.find((p) => !used.has(p.id) && titleMatches(st, normTokens(p.title)))
    if (m) used.add(m.id)
    return { ...t, yt: m || null }
  })
  // bounded per-track fallback for misses — 4 concurrent, 20 cap
  const missing = out.filter((t) => !t.yt).slice(0, 20)
  let i = 0
  const workers = Array.from({ length: 4 }, async () => {
    while (i < missing.length) {
      const t = missing[i++]
      try {
        const base = t.title.split(/[(\[]/)[0].trim()
        const r = await search(`${artist} ${base}`, 'youtube', 1)
        if (r.length) t.yt = r[0]
      } catch {}
    }
  })
  await Promise.all(workers)
  return out
}

async function albumPage(albumId, title, artist, fresh = false) {
  await ensureBinary().catch(() => {})
  const key = albumKey(albumId, title, artist)
  if (!key) throw new Error('nothing to open')
  const cached = albumCache.get(key)
  if (!fresh && cached && cached.expiresAt > Date.now()) return cached.value
  if (cached) albumCache.delete(key)

  const meta = await resolveDeezerAlbum(albumId, title, artist)
  const matched = await matchAlbumTracks(meta.tracks, meta.artist || artist)
  const tracks = matched.map((t) => ({
    id: t.yt?.id || `dz-${t.position || 0}`,
    title: t.title,
    artist: t.artist || meta.artist,
    album: meta.title,
    thumb: t.yt?.thumb || meta.thumb,
    duration: fmtDuration(t.yt?.seconds || t.seconds),
    seconds: t.yt?.seconds || t.seconds,
    url: t.yt?.url || '',
    source: t.yt ? 'YouTube' : 'deezer',
    explicit: t.explicit || !!t.yt?.explicit,
    position: t.position
  }))
  const page = {
    id: meta.id,
    title: meta.title,
    artist: meta.artist,
    thumb: meta.thumb,
    year: meta.year,
    totalSeconds: meta.totalSeconds,
    count: tracks.length,
    tracks
  }
  cacheValue(albumCache, key, { value: page, expiresAt: Date.now() + ALBUM_TTL }, ALBUM_CACHE_LIMIT)
  return page
}

module.exports = { search, cancelSearch, artistPage, related, albumPage, albumKey, ensureBinary, getBinary, fmtDuration }
