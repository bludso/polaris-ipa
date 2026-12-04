// yt-dlp wrapper for the cloud backend. Binary resolution: POLARIS_YTDLP_PATH,
// then ./bin, ~/bin, /usr/local/bin, /usr/bin, then yt-dlp on PATH. If none
// exist, downloads the latest release into <POLARIS_DATA_DIR>/yt-dlp.
const { spawn, spawnSync } = require('child_process')
const path = require('path')
const fs = require('fs')
const os = require('os')
const { DATA_DIR } = require('./config')

const EXE = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'
const candidates = [
  process.env.POLARIS_YTDLP_PATH,
  path.join(__dirname, 'bin', EXE),
  path.join(os.homedir(), 'bin', EXE),
  path.join('/usr/local/bin', EXE),
  path.join('/usr/bin', EXE),
  EXE
].filter(Boolean)

function findBinary() {
  for (const c of candidates) {
    try {
      if (c === EXE) {
        const r = spawnSync(EXE, ['--version'], { timeout: 5000 })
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
  const dir = path.join(DATA_DIR, 'yt-dlp')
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

// strict fast-fail cap: a stalled or challenged search must die in ~30s,
// never hang for minutes. SIGTERM lands at the cap, SIGKILL 1.5s later.
const RUN_TIMEOUT = Number(process.env.POLARIS_RUN_TIMEOUT_MS) || 30000
// resolve() pays a PO-token mint cost (~18s) on the first lookup of a video
// when a pot provider is installed, so the resolve lane gets a longer cap,
// but a wedged resolve must never hold the lane for 60s+.
const RESOLVE_TIMEOUT = Number(process.env.POLARIS_RESOLVE_TIMEOUT_MS) || 45000

// concurrency gate: never more than 2 yt-dlp processes at once — parallel
// searches/resolves/prefetches on the VM were the 502 spike source and two
// concurrent runs already saturate a 952 MiB box.
// Two lanes: user plays/search types run 'high' (jump the queue, and when the
// pool is full they abort the oldest running background job to take its slot);
// prefetch/warm-up jobs run 'low' (max 1 concurrent, always yield).
const MAX_RUNS = 2
const LOW_MAX = 1
let activeRuns = 0
let activeLow = 0
const highWaiters = []
const lowWaiters = []
const lowJobs = [] // running low-priority leases, abortable for slot-steal

function acquireSlot(signal, priority) {
  if (signal?.aborted) return Promise.reject(Object.assign(new Error('search cancelled'), { name: 'AbortError' }))
  if (priority === 'high') {
    if (activeRuns < MAX_RUNS) {
      activeRuns++
      return Promise.resolve({ stolen: false })
    }
    const victim = lowJobs.shift()
    if (victim) {
      // steal the slot: SIGTERM the background job, its release won't decrement
      victim.stolen = true
      victim.ctrl.abort()
      activeRuns++
      return Promise.resolve({ stolen: false })
    }
    return new Promise((resolve) => highWaiters.push(resolve))
  }
  if (activeRuns < MAX_RUNS && activeLow < LOW_MAX) {
    activeRuns++
    activeLow++
    const lease = { stolen: false, ctrl: new AbortController() }
    lowJobs.push(lease)
    return Promise.resolve(lease)
  }
  return new Promise((resolve) => lowWaiters.push(resolve))
}

function releaseSlot(lease) {
  if (lease?.stolen) { serveNext(); return }
  if (lease?.ctrl) {
    activeLow--
    const i = lowJobs.indexOf(lease)
    if (i >= 0) lowJobs.splice(i, 1)
  }
  activeRuns--
  serveNext()
}

function serveNext() {
  if (highWaiters.length) {
    const next = highWaiters.shift()
    activeRuns++
    next({ stolen: false })
    return
  }
  if (lowWaiters.length && activeLow < LOW_MAX) {
    const next = lowWaiters.shift()
    const lease = { stolen: false, ctrl: new AbortController() }
    lowJobs.push(lease)
    activeRuns++
    activeLow++
    next(lease)
  }
}

function run(args, timeoutMs = RUN_TIMEOUT, signal, opts = {}) {
  const priority = opts.priority === 'high' ? 'high' : 'low'
  return acquireSlot(signal, priority).then((lease) =>
    runOnce(args, timeoutMs, signal, lease).finally(() => releaseSlot(lease))
  )
}

function runOnce(args, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    const bin = getBinary()
    if (!bin) return reject(new Error('yt-dlp not found. Install it on the server (see README).'))
    if (signal?.aborted) return reject(Object.assign(new Error('search cancelled'), { name: 'AbortError' }))
    const startedAt = Date.now()
    const target = args[args.length - 1]
    let out = ''
    let err = ''
    let done = false
    let killed = false
    let exitCode = null
    let forceKill = null
    // detached on Linux so the child gets its own process group — kills below
    // hit -pid and take down any grandchildren instead of orphaning them
    const child = spawn(bin, args, { windowsHide: true, detached: process.platform !== 'win32' })
    const killChild = (sig = 'SIGTERM') => {
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, sig)
        else child.kill(sig)
      } catch {}
    }
    const finish = (error, value) => {
      if (done) return
      done = true
      clearTimeout(timer)
      clearTimeout(forceKill)
      signal?.removeEventListener('abort', onAbort)
      const ms = Date.now() - startedAt
      if (error) {
        console.error(`[yt-dlp] failed exit=${exitCode ?? '?'} ${ms}ms args=${args.join(' ').slice(0, 220)}`)
        if (err) {
          const tail = err.trim().split('\n').slice(-5).join(' | ').slice(0, 600)
          console.error(`[yt-dlp] stderr tail: ${tail}`)
          if (CHALLENGE_RE.test(err)) {
            console.error('[yt-dlp] bot-challenge in stderr — datacenter IP or missing PO token provider; resolve retries with fallback clients')
          }
        }
      } else if (ms >= 10000) {
        console.error(`[yt-dlp] slow run ${ms}ms: ${target}`)
      }
      if (error) reject(error)
      else resolve(value)
    }
    const onAbort = () => {
      killChild()
      // clean teardown: SIGTERM now, SIGKILL if it ignores the tap
      forceKill = setTimeout(() => {
        if (!done) killChild('SIGKILL')
      }, 1500)
      finish(Object.assign(new Error('search cancelled'), { name: 'AbortError' }))
    }
    const timer = setTimeout(() => {
      killed = true
      console.error(`[yt-dlp] timeout after ${timeoutMs}ms: ${target}`)
      killChild()
      // clean teardown: SIGTERM first, SIGKILL if it ignores the tap
      forceKill = setTimeout(() => {
        if (!done) killChild('SIGKILL')
      }, 1500)
      finish(new Error(`yt-dlp timeout after ${timeoutMs / 1000}s`))
    }, timeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { err += d })
    child.on('error', (e) => finish(e))
    child.on('close', (code) => {
      if (code === 0) { exitCode = 0; finish(null, out) }
      else if (killed) return // finish() already ran on the timer
      else {
        exitCode = code
        const tail = err.trim().split('\n').slice(-5).join(' | ').slice(0, 600)
        finish(new Error(tail || `yt-dlp exit ${code}`))
      }
    })
  })
}

function parseLines(out) {
  return out.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
}

const COMMON_ARGS = [
  '--no-warnings', '--no-playlist', '--no-check-certificate',
  '--extractor-args', 'youtube:player_client=web_safari,tv,default;-1',
  '--socket-timeout', '10', '--retries', '2'
]

// resolve() fetches the player response, so it is the only path that trips
// YouTube's bot check. On datacenter IPs web_safari/tv players come back
// "The page needs to be reloaded." or HTTP 403. The resolve chain below is
// server-safe: `default` (web) carries PO tokens when a provider
// (bgutil-ytdlp-pot-provider) is installed, android_vr and web_embedded need
// no PO token and are the standard server-side fallbacks. Override per-VM
// with POLARIS_YTDLP_CLIENTS / POLARIS_YTDLP_FALLBACK_CLIENTS.
const RESOLVE_CLIENTS = process.env.POLARIS_YTDLP_CLIENTS || 'default,android_vr,web_embedded'
const RESOLVE_FALLBACK_CLIENTS = process.env.POLARIS_YTDLP_FALLBACK_CLIENTS || 'android_vr,web_embedded,tv_embedded'
// bgutil POT server (youtubepot-bgutilhttp plugin). Empty string disables the
// arg entirely; on hosts without the plugin yt-dlp ignores unknown namespaces.
const POT_BASEURL = process.env.POLARIS_POT_BASEURL || 'http://127.0.0.1:4416'
const STREAM_PROXY = (process.env.POLARIS_STREAM_PROXY || '').trim()
// linked YouTube account (ytAccount.js) writes DATA_DIR/yt-cookies.txt; the
// env var overrides for alternate cookie stores
const YTDLP_COOKIES = (process.env.POLARIS_YTDLP_COOKIES || path.join(DATA_DIR, 'yt-cookies.txt')).trim()
// yt-dlp writes the cookie jar back after every run and drops cookies it can't
// carry, so a logged-in file decays into a third-party-only stub (that is how
// the old root cookies.txt lost its session). Each run reads a fresh copy;
// the linked master is never written to.
const YTDLP_COOKIES_RUN = YTDLP_COOKIES ? `${YTDLP_COOKIES}.run` : ''
function freshCookieCopy() {
  if (!YTDLP_COOKIES_RUN || !fs.existsSync(YTDLP_COOKIES)) return
  try { fs.copyFileSync(YTDLP_COOKIES, YTDLP_COOKIES_RUN) } catch {}
}

function resolveArgs(target, clients) {
  freshCookieCopy()
  return [
    '--no-warnings', '--no-playlist', '--no-check-certificate',
    '--extractor-args', `youtube:player_client=${clients}`,
    ...(POT_BASEURL ? ['--extractor-args', `youtubepot-bgutilhttp:base_url=${POT_BASEURL}`] : []),
    ...(STREAM_PROXY ? ['--proxy', STREAM_PROXY] : []),
    ...(YTDLP_COOKIES_RUN && fs.existsSync(YTDLP_COOKIES_RUN) ? ['--cookies', YTDLP_COOKIES_RUN] : []),
    '--socket-timeout', '10', '--retries', '2',
    '-4', // force IPv4 — datacenter IPv6 egress gets flagged more often
    '-j', '--no-playlist',
    '-f', 'bestaudio[protocol^=http][ext=m4a]/bestaudio[protocol^=http]/best[protocol^=http]/bestaudio/best',
    target
  ]
}

const CHALLENGE_RE = /page needs to be reloaded|sign in to confirm|not a bot|HTTP Error 403|status code 403/i
const BOT_WALL_RE = /sign in to confirm|not a bot|page needs to be reloaded/i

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
    channel: e.channel || e.uploader || '',
    album: e.album || '',
    thumb: e.thumbnail || e.thumbnails?.[0]?.url || '',
    duration: fmtDuration(e.duration),
    seconds: e.duration || 0,
    url,
    source: source || (url.includes('soundcloud') ? 'soundcloud' : url.includes('spotify') ? 'spotify' : 'youtube'),
    explicit: /explicit/i.test(e.title || '')
  }
}

// search returns SONGS only — no vlogs, podcasts, mixes, compilations,
// full-album videos, karaoke, news, speeches, pressers, sermons or other
// non-song uploads. Remixes, covers, lyric videos and official music
// videos are songs and stay.
const NON_SONG_TITLE = /\b(mix(es|ed|ing)?|compilation|playlist|full\s*album|album|vlog|podcast|episode|interview|reaction|tutorial|trailer|teaser|gameplay|let'?s\s*play|livestream|live\s*stream|documentary|movie|film|karaoke|nightcore|slowed|sped\s*up|8d|1\s*hour|10\s*hours|mashup|medley|megamix|mixtape|news|headlines|speech|press\s*conference|presser|statement|address|sermon|lecture|keynote|debate|hearing|testimony|announcement|briefing|monologue|talk\s*show|stand\s*-?\s*up|q\s*&\s*a|town\s*hall|rally|inauguration|swearing\s*-?\s*in|breaking\s*news|coverage|report|conference|summit|panel|discussion|commentary|analysis|explainer)\b/i
// channels that only host non-music: news desks, broadcasters, parliaments,
// podcast networks, talk/variety shows. - Topic / VEVO auto channels pass.
const NON_MUSIC_CHANNEL = /\b(news|broadcast|podcast|press|network|parliament|congress|senate|hearing|cspan|c-span|cnn|bbc|fox|msnbc|sky\s*news|npr|pbs|reuters|ap\s*archive|bloomberg|guardian|telegraph|times\s*radio|talk\s*radio|radio\s*station|live\s*stream|debate|interview|town\s*hall|official\s*channel\s*of)\b/i
const MIN_SONG_SECONDS = 15
const MAX_SONG_SECONDS = 1200 // 20 min — long tracks pass, podcasts and album rips don't

function isSong(row) {
  if (!row || !row.id) return false
  const s = Number(row.seconds) || 0
  if (s < MIN_SONG_SECONDS || s > MAX_SONG_SECONDS) return false
  if (NON_SONG_TITLE.test(String(row.title || ''))) return false
  const ch = String(row.channel || '')
  // auto-generated Topic/VEVO channels host real songs; flag only the rest.
  // empty channel (e.g. music-catalog rows) skips the check — artist names
  // like Newsboys are real bands, not news desks.
  if (ch && !/topic|vevo/i.test(ch) && NON_MUSIC_CHANNEL.test(ch)) return false
  return true
}

const SEARCH_CACHE_LIMIT = 60
const SEARCH_TTL = 20 * 60 * 1000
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
  // songs-only searches over-fetch, filter out non-songs, then slice back to n
  const songsOnly = opts.songsOnly !== false
  const priority = opts.priority === 'low' ? 'low' : 'high'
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

  const ytFetch = songsOnly ? Math.min(n * 2, 16) : n
  const scFetch = songsOnly ? Math.min(n * 2, 24) : Math.min(n, 8)
  // merge order ytm → yt → sc: the music catalog first, then general search
  if (songsOnly && (source === 'all' || source === 'youtube')) {
    targets.push({ src: 'ytm', promise: musicSearch(query, ytFetch) })
  }
  if (source === 'all' || source === 'youtube') targets.push({ src: 'youtube', q: `ytsearch${ytFetch}:${query}` })
  if (source === 'all' || source === 'soundcloud') targets.push({ src: 'soundcloud', q: `scsearch${scFetch}:${query}` })

  try {
    const batches = await Promise.all(targets.map(async (t) => {
      if (t.promise) {
        try {
          const rows = await t.promise
          return { source: t.src, rows: songsOnly ? rows.filter(isSong) : rows }
        } catch (error) {
          return { source: t.src, error }
        }
      }
      try {
        // flat-playlist returns lightweight per-item metadata for ytsearchN in
        // one pass — no per-video extraction; quiet keeps the JSON line clean
        freshCookieCopy()
        const out = await run([...COMMON_ARGS, ...(YTDLP_COOKIES_RUN && fs.existsSync(YTDLP_COOKIES_RUN) ? ['--cookies', YTDLP_COOKIES_RUN] : []), '-j', '--flat-playlist', '--skip-download', '--quiet', t.q], RUN_TIMEOUT, controller.signal, { priority })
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

// music-native search via YouTube Music innertube (WEB_REMIX). Rows come
// from the catalog with real artist metadata, so no channel-name guessing.
// Any parse miss skips the row; a dead endpoint returns [] so the yt/sc
// fallbacks still run.
const YTM_SEARCH_TTL = 20 * 60 * 1000
const ytmSearchCache = new Map()

function runsText(runs) {
  return (runs || []).map((x) => x?.text || '').join('').trim()
}

async function musicSearch(query, limit = 45) {
  const q = String(query || '').trim()
  if (!q) return []
  const n = Math.min(Math.max(Number(limit) || 12, 4), 45)
  const key = `${n}:${q.toLowerCase()}`
  const cached = ytmSearchCache.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.value
  if (cached) ytmSearchCache.delete(key)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  let rows = []
  try {
    const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20241118.01.00', hl: 'en', gl: 'US' } },
        query: q,
        // innertube filter param: songs only
        params: 'EgWKAQIIAWoKEAoQCRADEAUQAw%3D%3D'
      }),
      signal: controller.signal
    })
    if (!res.ok) throw new Error(`ytm search http ${res.status}`)
    const j = await res.json()
    const shelves = j.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer
      ?.content?.sectionListRenderer?.contents || []
    for (const shelf of shelves) {
      const items = shelf.musicShelfRenderer?.contents || []
      for (const it of items) {
        const r = it.musicResponsiveListItemRenderer
        if (!r) continue
        const flex = (r.flexColumns || []).map((c) => c.musicResponsiveListItemFlexColumnRenderer)
        const title = runsText(flex[0]?.text?.runs)
        const artist = runsText(flex[1]?.text?.runs).replace(/\s*•.*$/, '').trim()
        const fixed = (r.fixedColumns || []).map((c) => c.musicResponsiveListItemFixedColumnRenderer)
        const seconds = parseClock(runsText(fixed[0]?.text?.runs))
        const videoId = r.playlistItemData?.videoId
          || r.navigationEndpoint?.watchEndpoint?.videoId
          || r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer
            ?.text?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId
          || ''
        if (!videoId || !title) continue
        rows.push({
          id: videoId,
          title,
          artist: artist || 'Unknown',
          channel: '',
          album: '',
          thumb: r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.[0]?.url || '',
          duration: fmtDuration(seconds),
          seconds,
          url: `https://www.youtube.com/watch?v=${videoId}`,
          source: 'ytm',
          explicit: /explicit/i.test(title)
        })
      }
    }
  } catch {
    rows = [] // music pool down — yt/sc fallbacks carry the search
  } finally {
    clearTimeout(timer)
  }

  const dedup = rows.filter(isSong).filter((r, i, a) =>
    a.findIndex((x) => (x.title + '|' + x.artist).toLowerCase() === (r.title + '|' + r.artist).toLowerCase()) === i
  ).slice(0, n)
  ytmSearchCache.set(key, { value: dedup, expiresAt: Date.now() + YTM_SEARCH_TTL })
  return dedup
}

// resolved streams — server-side cache so replays skip the yt-dlp spawn
const resolveCache = new Map()
const resolveInflight = new Map()
const RESOLVE_TTL = 90 * 60 * 1000
// googlevideo URLs carry expire= ~6h out; an entry lives as long as its URL
// does, so a bot wall never costs a track that already resolved
const RESOLVE_MAX_TTL = Number(process.env.POLARIS_RESOLVE_MAX_TTL_MS) || 6 * 60 * 60 * 1000
// the cache is banked to disk so a restart never sends an already-played track
// back into the wall. Entries are bound to the egress that resolved them
// (googlevideo URLs are IP-locked), so a proxy change discards the bank.
const RESOLVE_BANK = path.join(DATA_DIR, 'resolve-bank.json')
const BANK_TAG = STREAM_PROXY || 'direct'

function urlExpiryMs(url, now) {
  const m = /[?&]expire=(\d{3,})/.exec(String(url || ''))
  if (!m) return now + RESOLVE_TTL
  const at = Number(m[1]) * 1000
  return at > now && isFinite(at) ? Math.min(at, now + RESOLVE_MAX_TTL) : now + RESOLVE_TTL
}

let bankTimer = null
function bankResolveCache() {
  if (bankTimer) return
  bankTimer = setTimeout(() => {
    bankTimer = null
    const rows = []
    const now = Date.now()
    for (const [key, entry] of resolveCache) {
      if (entry?.value?.url && entry.expiresAt > now) rows.push({ key, entry })
    }
    fs.writeFile(RESOLVE_BANK, JSON.stringify({ tag: BANK_TAG, rows }), () => {})
  }, 500)
}

function loadResolveBank() {
  try {
    const data = JSON.parse(fs.readFileSync(RESOLVE_BANK, 'utf8'))
    if (data?.tag !== BANK_TAG) return
    const now = Date.now()
    for (const { key, entry } of data.rows || []) {
      if (key && entry?.value?.url && entry.expiresAt > now) cacheValue(resolveCache, key, entry, 200)
    }
    console.log(`[yt-dlp] resolve bank loaded: ${resolveCache.size} entries`)
  } catch {}
}
loadResolveBank()

// wall circuit breaker: after a burst of bot walls, low-priority prefetch
// resolves fast-fail instead of feeding the wall; user taps still run so a
// banked entry can serve
const WALL_HITS = Number(process.env.POLARIS_WALL_HITS) || 3
const WALL_WINDOW = Number(process.env.POLARIS_WALL_WINDOW_MS) || 10 * 60 * 1000
const wallHits = []
function wallHot() {
  const now = Date.now()
  while (wallHits.length && now - wallHits[0] > WALL_WINDOW) wallHits.shift()
  return wallHits.length >= WALL_HITS
}

function invalidateResolve(idOrUrl) {
  const vid = videoIdOf(idOrUrl)
  const key = vid || String(idOrUrl || '')
  if (resolveCache.delete(key)) bankResolveCache()
}

function videoIdOf(target) {
  if (!target) return ''
  const m = /[?&]v=([A-Za-z0-9_-]{6,})/.exec(target)
  if (m) return m[1]
  if (/^[A-Za-z0-9_-]{6,}$/.test(target)) return target
  return ''
}

async function resolve(id, url, fresh = false, opts = {}) {
  await ensureBinary().catch(() => {})
  // prefer the direct watch URL when the track carries one — skips the
  // ytsearch1 lookup entirely; a bare id becomes the same URL.
  const target = url || (id ? `https://www.youtube.com/watch?v=${id}` : null)
  if (!target) throw new Error('nothing to resolve')

  const priority = opts.priority === 'low' ? 'low' : 'high'
  const vid = videoIdOf(target) || id
  const key = vid || target
  const cached = resolveCache.get(key)
  if (!fresh && cached && cached.expiresAt > Date.now()) {
    cacheValue(resolveCache, key, cached, 200)
    return cached.value
  }

  if (priority === 'low' && wallHot()) throw new Error('bot wall hot — prefetch skipped')

  const existing = resolveInflight.get(key)
  if (existing) {
    if (priority === 'high' && existing.priority === 'low' && !existing.settled) {
      // a user tap landed on the track a background prefetch is chewing on —
      // kill the prefetch resolve and run a fresh one so the tap never waits
      existing.ctrl.abort()
      resolveInflight.delete(key)
    } else {
      return existing.task
    }
  }

  const ctrl = new AbortController()
  const entry = { priority, ctrl, settled: false, task: null }
  entry.task = (async () => {
    // try the primary client chain, then the no-PO-token fallback chain —
    // one retry, never a loop; aborts still propagate immediately
    let out = null
    let lastErr = null
    const attempts = [RESOLVE_CLIENTS, RESOLVE_FALLBACK_CLIENTS]
    for (let i = 0; i < attempts.length; i++) {
      try {
        out = await run(resolveArgs(target, attempts[i]), RESOLVE_TIMEOUT, ctrl.signal, { priority })
        break
      } catch (error) {
        lastErr = error
        if (error.name === 'AbortError' || ctrl.signal.aborted) throw error
        if (BOT_WALL_RE.test(String(error.message))) { wallHits.push(Date.now()); break } // bot wall: a fallback retry just re-arms it
        if (i < attempts.length - 1) {
          console.error(`[yt-dlp] resolve clients "${attempts[i]}" failed for ${key} — retrying with "${attempts[i + 1]}"`)
        }
      }
    }
    if (!out) {
      if (cached && cached.expiresAt > Date.now() && BOT_WALL_RE.test(String(lastErr?.message))) {
        console.error(`[yt-dlp] bot wall on ${key} — serving cached resolve`)
        return cached.value
      }
      throw lastErr
    }
    const e = JSON.parse(out.trim().split('\n').pop())
    const meta = normalize(e, target.includes('soundcloud') ? 'soundcloud' : 'youtube')
    // resolve is for songs — refuse long-form video and non-song uploads so a
    // search hit can never fall back to playing a vlog or a 2-hour mix
    if (!isSong({ ...meta, id: meta.id || 'x' })) {
      const why = (Number(meta.seconds) || 0) > MAX_SONG_SECONDS
        ? `duration ${fmtDuration(meta.seconds)} is not a song (max ${fmtDuration(MAX_SONG_SECONDS)})`
        : `"${meta.title}" is not a song`
      throw new Error(why)
    }
    const chosen = e.requested_formats?.[0] || e
    const direct = chosen.url || e.url || (e.formats?.find((f) => f.url)?.url)
    if (!direct) throw new Error('no audio url resolved')
    const value = {
      track: meta,
      url: direct,
      // format extension for the stream proxy's Content-Type fallback
      ext: chosen.ext || e.ext || (chosen.url?.includes('mime=audio/mp4') ? 'm4a' : ''),
      expiresAt: urlExpiryMs(direct, Date.now())
    }
    cacheValue(resolveCache, key, { value, expiresAt: value.expiresAt }, 200)
    bankResolveCache()
    return value
  })()
  resolveInflight.set(key, entry)
  entry.task.finally(() => { entry.settled = true }).catch(() => {})
  try {
    return await entry.task
  } finally {
    if (resolveInflight.get(key) === entry) resolveInflight.delete(key)
  }
}

// cache-first accessor for the audio stream proxy — returns the raw upstream
// URL (googlevideo etc.) that /v1/stream must relay to the client. The URL is
// bound to THIS server's IP, so clients can never fetch it directly.
async function streamSource(idOrUrl, fresh = false) {
  await ensureBinary().catch(() => {})
  const vid = videoIdOf(idOrUrl)
  const key = vid || String(idOrUrl || '')
  const cached = resolveCache.get(key)
  if (!fresh && cached && cached.expiresAt > Date.now()) return cached.value
  const value = await resolve(vid, key !== vid ? String(idOrUrl) : undefined, fresh)
  return value
}

// playlist import — flat-list a YouTube/SoundCloud playlist URL into
// queue-shaped tracks. No filter here: the caller pasted THEIR playlist and
// expects it back whole — flat entries carry no duration anyway. Host gating
// happens in mediaApi.
const PLAYLIST_CACHE_LIMIT = 20
const PLAYLIST_TTL = 30 * 60 * 1000
const playlistCache = new Map()
const MAX_PLAYLIST_TRACKS = 200

async function playlist(url) {
  await ensureBinary().catch(() => {})
  const key = String(url).trim()
  const cached = playlistCache.get(key)
  if (cached && cached.expiresAt > Date.now()) {
    cacheValue(playlistCache, key, cached, PLAYLIST_CACHE_LIMIT)
    return cached.value
  }
  if (cached) playlistCache.delete(key)

  // COMMON_ARGS carries --no-playlist (it kills playlist extraction), so this
  // builds its own args with --flat-playlist instead
  const out = await run([
    '--no-warnings', '--no-check-certificate',
    '--extractor-args', 'youtube:player_client=web_safari,tv,default;-1',
    '--socket-timeout', '10', '--retries', '2',
    ...(YTDLP_COOKIES_RUN && fs.existsSync(YTDLP_COOKIES_RUN) ? ['--cookies', YTDLP_COOKIES_RUN] : []),
    '--flat-playlist', '--skip-download', '--quiet', '-J', key
  ], 90000, undefined, { priority: 'high' })
  const meta = JSON.parse(out.trim() || '{}')
  const rows = (meta.entries || []).slice(0, MAX_PLAYLIST_TRACKS)
    // flat entries often lack extractor_key — let normalize() read the source
    // off the entry's own URL, with extractor_key as the tiebreaker only
    .map((e) => normalize(e, /soundcloud/i.test(e.extractor_key || '') ? 'soundcloud' : undefined))
    .filter((t) => t.id)
  const value = {
    title: meta.title || '',
    count: rows.length,
    truncated: (meta.entries || []).length > MAX_PLAYLIST_TRACKS,
    tracks: rows
  }
  cacheValue(playlistCache, key, { value, expiresAt: Date.now() + PLAYLIST_TTL }, PLAYLIST_CACHE_LIMIT)
  return value
}

module.exports = { search, cancelSearch, resolve, related, playlist, ensureBinary, getBinary, fmtDuration, streamSource, invalidateResolve }
