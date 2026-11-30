// Polaris iOS shim — native stand-in for the Electron preload.
// The renderer only ever talks to window.polaris; on iPhone that surface is
// implemented here: YouTube Innertube for search/resolve (no yt-dlp binary
// can run on iOS), lrclib/ovh/Genius for lyrics, localStorage for library
// and settings, and a WebSocket client for listening rooms.

const VERSION = '0.5.7'
const INNERTUBE_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8'
const API_BASE = 'https://www.youtube.com/youtubei/v1'

// ---------- tiny event emitter (mirrors ipcRenderer.on('app:event')) ----------
const listeners = new Map()
function onEvent(name, cb) {
  if (!listeners.has(name)) listeners.set(name, new Set())
  listeners.get(name).add(cb)
  return () => listeners.get(name)?.delete(cb)
}
function emit(name, payload) {
  listeners.get(name)?.forEach((f) => { try { f(payload) } catch {} })
}

// ---------- storage ----------
const LS_LIB = 'polaris-ios-library'
const LS_SET = 'polaris-ios-settings'
const DEFAULT_SETTINGS = {
  autoplaySimilar: true, doubleClick: 'play', playbackContext: 'empty',
  pauseOnDeviceChange: true, integrations: { youtube: true, discordRpc: false },
  appearance: { theme: 'dark', blurBackground: true },
  overlay: { enabled: false, position: 'top-right' },
  cache: { maxMb: 2048 }, profile: { name: 'bludso', handle: '@bludso', avatar: 'B' }, pro: true
}
function lsGet(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback } catch { return fallback }
}
function lsSet(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)) } catch {}
}

// ---------- innertube ----------
// Client pair verified live 2026-11: VISIONOS passes search (ANDROID/others
// now 400), IOS_PRODUCER returns OK playability with direct stream urls.
function innertubeContext(clientName, clientVersion) {
  if (clientName === 'VISIONOS') {
    return {
      client: {
        clientName, clientVersion,
        deviceMake: 'Apple', deviceModel: 'RealityDevice17,1',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
        osName: 'visionOS', osVersion: '26.5.23O471',
        hl: 'en', gl: 'US', utcOffsetMinutes: 0
      },
      user: { lockedSafetyMode: false }
    }
  }
  return {
    client: {
      clientName, clientVersion,
      deviceMake: 'Apple', deviceModel: 'iPhone16,2',
      userAgent: 'com.google.ios.youtubeproducer/' + clientVersion + ' (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
      osName: 'iPhone', osVersion: '18.3.2.22D82',
      hl: 'en', gl: 'US', utcOffsetMinutes: 0
    },
    user: { lockedSafetyMode: false }
  }
}

async function innertubePost(endpoint, body) {
  const r = await fetch(`${API_BASE}/${endpoint}?key=${INNERTUBE_KEY}&prettyPrint=false`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  })
  if (!r.ok) throw new Error('innertube http ' + r.status)
  return r.json()
}

function fmtDuration(seconds) {
  if (!seconds || !isFinite(seconds)) return ''
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

function parseDuration(text) {
  if (!text) return 0
  const parts = String(text).split(':').map(Number)
  let sec = 0
  for (const p of parts) sec = sec * 60 + (p || 0)
  return sec
}

// deep-traverse for renderer objects carrying a videoId + title — covers
// videoRenderer (search) and musicResponsiveListItemRenderer (music shelves)
function walk(obj, fn) {
  if (!obj || typeof obj !== 'object') return
  if (Array.isArray(obj)) { for (const x of obj) walk(x, fn); return }
  fn(obj)
  for (const k of Object.keys(obj)) walk(obj[k], fn)
}

const textOf = (runs) => (runs || []).map((r) => r.text || '').join('').trim()

function collectTracks(json) {
  const seen = new Set()
  const out = []
  walk(json, (o) => {
    if (!o.videoId || !o.title?.runs) return
    const id = o.videoId
    if (seen.has(id)) return
    const title = textOf(o.title.runs)
    if (!title || /^https?:/.test(title)) return
    seen.add(id)
    const seconds = o.lengthText?.simpleText ? parseDuration(o.lengthText.simpleText) : (o.lengthSeconds ? Number(o.lengthSeconds) : 0)
    let artist = ''
    if (o.ownerText?.runs) artist = textOf(o.ownerText.runs)
    if (!artist && o.longBylineText?.runs) artist = textOf(o.longBylineText.runs)
    if (!artist && o.shortBylineText?.runs) artist = textOf(o.shortBylineText.runs)
    if (!artist) {
      // music items nest the artist under flexColumns secondary text
      const sec = o.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
      if (sec) artist = textOf(sec)
    }
    artist = (artist || 'Unknown').replace(/\s*-\s*Topic$/i, '').replace(/^\s*[\u2022·]\s*/, '')
    const thumbs = o.thumbnail?.thumbnails || o.thumbnails || []
    const thumb = thumbs.length ? thumbs[thumbs.length - 1].url : ''
    const album = textOf(o.album?.runs || o.albumName?.runs || [])
    out.push({
      id,
      title,
      artist,
      album,
      thumb,
      duration: fmtDuration(seconds),
      seconds,
      url: `https://www.youtube.com/watch?v=${id}`,
      source: 'youtube',
      explicit: /explicit/i.test(title)
    })
  })
  return out
}

// ---------- player / stream resolve ----------
async function fetchPlayer(videoId) {
  return innertubePost('player', {
    context: innertubeContext('IOS', '19.09.3'),
    videoId,
    contentCheckOk: true,
    racyCheckOk: true
  })
}

// the standard 3-op cipher (splice/swap/reverse) — used only when the
// player response hands back signatureCipher instead of a plain url
async function decipher(cipheredUrl) {
  const sp = new URL(cipheredUrl).searchParams.get('s') || ''
  if (!sp) return cipheredUrl
  // need base.js: the caller passes the watch url
  const watchUrl = decipher._watchUrl || ''
  if (!watchUrl) throw new Error('no watch url for decipher')
  const html = await (await fetch(watchUrl, { signal: AbortSignal.timeout(10000) })).text()
  const jsMatch = html.match(/"jsUrl":"([^"]+)"/) || html.match(/src="(\/s\/player\/[^"]+\.js)"/)
  if (!jsMatch) throw new Error('base.js not found')
  const jsUrl = jsMatch[1].startsWith('http') ? jsMatch[1] : 'https://www.youtube.com' + jsMatch[1]
  const base = await (await fetch(jsUrl, { signal: AbortSignal.timeout(10000) })).text()
  // find the deobfuscation entry: NAME=function(a){a=a.split("")
  const entry = base.match(/([a-zA-Z0-9$_]{2,})\s*=\s*function\s*\(\s*a\s*\)\s*\{\s*a\s*=\s*a\.split\(""\)/)
  if (!entry) throw new Error('decipher entry not found')
  const name = entry[1]
  const objRe = new RegExp(`var\\s+${name}\\s*=\\s*\\{([\\s\\S]*?)\\};`)
  const objMatch = base.match(objRe) || base.match(new RegExp(`${name}\\s*=\\s*\\{([\\s\\S]*?)\\};`))
  if (!objMatch) throw new Error('decipher table not found')
  // full op bodies so splice/swap/reverse are distinguishable
  const opBodies = new Map()
  for (const m of objMatch[1].matchAll(/([a-zA-Z0-9$_]+)\s*:\s*function\s*\([^)]*\)\s*\{([\s\S]*?)\}/g)) {
    opBodies.set(m[1], m[2])
  }
  // the caller sequence: NAME.op(a[,N]) in execution order
  const calls = [...base.matchAll(new RegExp(`${name}\\.([a-zA-Z0-9$_]+)\\(a(?:,(\\d+))?\\)`, 'g'))]
    .map((m) => ({ op: m[1], n: m[2] ? Number(m[2]) : 0 }))
  let sig = sp.split('')
  for (const c of calls) {
    const body = opBodies.get(c.op) || ''
    if (!body) continue
    if (body.includes('splice')) {
      sig.splice(0, c.n)
    } else if (body.includes('reverse')) {
      sig.reverse()
    } else if (body.includes('%')) {
      const b = sig[0]
      sig[0] = sig[c.n % sig.length]
      sig[c.n] = b
    }
  }
  sig = sig.join('')
  const u = new URL(cipheredUrl)
  u.searchParams.set('sig', sig)
  u.searchParams.delete('s')
  return u.toString()
}

async function resolve(id, url) {
  const videoId = id || (url && new URL(url).searchParams.get('v')) || null
  if (!videoId) throw new Error('nothing to resolve')
  const watchUrl = url || `https://www.youtube.com/watch?v=${videoId}`
  decipher._watchUrl = watchUrl

  // ANDROID client first (most reliable format list), IOS as fallback
  let json
  try {
    json = await innertubePost('player', {
      context: innertubeContext('ANDROID', '19.09.37'),
      videoId,
      contentCheckOk: true,
      racyCheckOk: true
    })
  } catch {
    json = await fetchPlayer(videoId)
  }
  if (json?.playabilityStatus?.status && !['OK', 'LIVE_STREAM_OFFLINE'].includes(json.playabilityStatus.status)) {
    throw new Error(json.playabilityStatus.reason || 'not playable')
  }
  const sd = json?.streamingData
  const formats = [...(sd?.adaptiveFormats || []), ...(sd?.formats || [])]
  const audio = formats.filter((f) => /^audio\//.test(f.mimeType || ''))
  if (!audio.length) throw new Error('no audio format returned')
  // WKWebView plays m4a natively; opus/webm support is spotty — prefer mp4
  audio.sort((a, b) => {
    const score = (f) => ((/audio\/mp4/.test(f.mimeType) ? 0 : 1)) * 1000 - (f.bitrate || 0)
    return score(a) - score(b)
  })
  let streamUrl = null
  for (const f of audio) {
    if (f.url) { streamUrl = f.url; break }
    if (f.signatureCipher) {
      const params = new URLSearchParams(f.signatureCipher)
      const u = params.get('url')
      if (u) {
        const ciphered = new URL(u)
        ciphered.searchParams.set('s', params.get('s') || '')
        streamUrl = await decipher(ciphered.toString()).catch(() => null)
        if (streamUrl) break
      }
    }
  }
  if (!streamUrl) throw new Error('could not build stream url')

  const vd = json?.videoDetails || {}
  const track = {
    id: videoId,
    title: vd.title || 'Unknown',
    artist: (vd.author || 'Unknown').replace(/\s*-\s*Topic$/i, ''),
    album: '',
    thumb: vd.thumbnail?.thumbnails?.length ? vd.thumbnail.thumbnails[vd.thumbnail.thumbnails.length - 1].url : '',
    duration: fmtDuration(Number(vd.lengthSeconds) || 0),
    seconds: Number(vd.lengthSeconds) || 0,
    url: watchUrl,
    source: 'youtube',
    explicit: /explicit/i.test(vd.title || '')
  }
  return { track, url: streamUrl }
}

async function search(query, source = 'all', limit = 12) {
  const n = Math.min(Math.max(Number(limit) || 12, 1), 30)
  const out = []
  if (source === 'all' || source === 'youtube') {
    const json = await innertubePost('search', {
      context: innertubeContext('ANDROID', '19.09.37'),
      query: String(query).slice(0, 200)
    })
    out.push(...collectTracks(json))
  }
  // dedupe by title+artist, stable order — same shape as the desktop path
  const seen = new Set()
  return out.filter((t) => {
    const k = (t.title + '|' + t.artist).toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  }).slice(0, n)
}

async function artistPage(artist, limit = 24) {
  const n = Math.min(Math.max(Number(limit) || 24, 8), 40)
  let albums = []
  let singles = []
  try { albums = await search(`${artist} full album`, 'youtube', 12) } catch {}
  try { singles = await search(artist, 'youtube', 20) } catch {}
  return {
    artist,
    albums: albums.slice(0, 12),
    singles: singles.slice(0, n)
  }
}

// ---------- lyrics (ported from src/main/lyrics.js — pure fetch, portable) ----------
const lyricCache = new Map()
const cleanLyric = (s) => (s || '').replace(/\s*\(feat[^)]*\)/i, '').replace(/\s*\[[^\]]*\]/g, '').trim()

async function tryJsonLyrics(u) {
  const r = await fetch(u, { headers: { 'User-Agent': 'Polaris/0.5.7 (iOS)' }, signal: AbortSignal.timeout(8000) })
  if (!r.ok) return null
  return r.json()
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

async function getLyrics(title, artist, album, duration) {
  const t = cleanLyric(title)
  const a = cleanLyric(artist)
  const al = cleanLyric(album || '')
  const key = (t + '|' + a + '|' + al + '|' + (duration || '')).toLowerCase()
  if (lyricCache.has(key)) return lyricCache.get(key)

  let hit = null
  if (t && a) {
    const data = await tryJsonLyrics(`https://lrclib.net/api/search?track_name=${encodeURIComponent(t)}&artist_name=${encodeURIComponent(a)}${al ? '&album_name=' + encodeURIComponent(al) : ''}`).catch(() => null)
    const synced = (data || []).filter((d) => d.syncedLyrics)
    hit = (duration && synced.find((d) => Math.abs((d.duration || 0) - duration) <= 5)) || synced[0] || data?.[0] || null
  }
  if (!hit?.syncedLyrics && t && a) {
    const q = new URLSearchParams()
    q.set('track_name', t); q.set('artist_name', a)
    if (al) q.set('album_name', al)
    if (duration) q.set('duration', String(Math.round(duration)))
    const exact = await tryJsonLyrics(`https://lrclib.net/api/get?${q.toString()}`).catch(() => null)
    if (exact?.syncedLyrics) hit = exact
  }

  let result
  if (hit) {
    const lines = parseLrc(hit.syncedLyrics || hit.plainLyrics || '')
    const plain = hit.plainLyrics || lines.map((l) => l.text).join('\n')
    if (plain) result = { lines, plain, source: hit.syncedLyrics ? 'lrclib' : 'lrclib-plain' }
  }
  if (!result) {
    try {
      const u = `https://api.lyrics.ovh/v1/${encodeURIComponent(a || t)}/${encodeURIComponent(t)}`
      const r = await fetch(u, { signal: AbortSignal.timeout(8000) })
      const j = r.ok ? await r.json() : null
      if (j?.lyrics) result = { lines: [], plain: j.lyrics.trim(), source: 'ovh' }
    } catch {}
  }
  if (!result) result = { lines: [], plain: '', source: 'none' }
  lyricCache.set(key, result)
  if (lyricCache.size > 100) lyricCache.delete(lyricCache.keys().next().value)
  return result
}

// ---------- listening rooms (WebSocket client of the desktop server) ----------
let roomWs = null

function roomJoin(host, port, code, name, scheme) {
  return new Promise((resolvePromise, reject) => {
    const hostClean = String(host || '').replace(/^https?:\/\//, '').split('/')[0].trim()
    if (!hostClean) { reject(new Error('no host')); return }
    const proto = scheme === 'https' || String(port) === '443' ? 'wss' : 'ws'
    const wsUrl = `${proto}://${hostClean}:${port || 47200}`
    let ws
    try { ws = new WebSocket(wsUrl) } catch (e) { reject(e); return }
    const timer = setTimeout(() => { try { ws.close() } catch {}; reject(new Error('join timeout')) }, 8000)
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'join', code: String(code || '').toUpperCase(), name: name || 'guest' }))
    }
    ws.onmessage = (ev) => {
      let msg
      try { msg = JSON.parse(ev.data) } catch { return }
      if (msg.type === 'welcome') {
        clearTimeout(timer)
        roomWs = ws
        const info = {
          code: msg.code, host: hostClean, port: Number(port) || 47200,
          scheme: scheme || 'http', joined: true, hosting: false,
          current: msg.current || null, playing: !!msg.playing,
          members: msg.members || [], position: msg.position || 0
        }
        emit('room:update', info)
        resolvePromise(info)
      } else if (msg.type === 'reject') {
        clearTimeout(timer)
        try { ws.close() } catch {}
        reject(new Error(msg.reason || 'bad code'))
      } else if (msg.type === 'action') {
        emit('room:action', msg.action)
      } else if (msg.type === 'members') {
        emit('room:update', { joined: true, members: msg.members })
      } else if (msg.type === 'closed') {
        emit('room:update', { closed: true })
      }
    }
    ws.onerror = () => { clearTimeout(timer); reject(new Error('host unreachable')) }
    ws.onclose = () => {
      if (roomWs === ws) roomWs = null
      emit('room:update', { closed: true })
    }
  })
}

function roomJoinUrl(url, code, name) {
  const m = String(url || '').match(/^(https?):\/\/([^/:?#]+)(?::(\d+))?/)
  if (!m) return Promise.reject(new Error('bad link'))
  const jam = String(url || '').match(/#jam=([A-Za-z0-9]+)/i)
  const c = (code || (jam ? jam[1] : '')).toUpperCase()
  if (!c) return Promise.reject(new Error('no jam code'))
  return roomJoin(m[2], m[3] || 47200, c, name, m[1])
}

function roomAction(action) {
  if (roomWs && roomWs.readyState === WebSocket.OPEN) {
    roomWs.send(JSON.stringify({ type: 'action', action }))
    // desktop main forwards a peer's own action back to its renderer — mirror that
    emit('room:action', action)
  }
  return Promise.resolve(true)
}

function roomLeave() {
  try { roomWs?.close() } catch {}
  roomWs = null
  return Promise.resolve(true)
}

// ---------- the surface ----------
document.body.classList.add('ios')

window.polaris = {
  caps: () => ({ ios: true, canHost: false }),
  win: {
    min: () => Promise.resolve(true),
    max: () => Promise.resolve(true),
    close: () => Promise.resolve(true)
  },
  app: {
    info: () => Promise.resolve({ version: VERSION, name: 'Polaris', port: 0, ios: true, dataDir: 'local' }),
    openExternal: () => Promise.resolve(true)
  },
  settings: {
    get: () => Promise.resolve({ ...DEFAULT_SETTINGS, ...lsGet(LS_SET, {}) }),
    set: (patch) => { lsSet(LS_SET, { ...lsGet(LS_SET, {}), ...(patch || {}) }); return Promise.resolve(true) }
  },
  library: {
    get: () => Promise.resolve(lsGet(LS_LIB, { liked: [], playlists: [], history: [], recentSearches: [] })),
    set: (data) => { lsSet(LS_LIB, data); return Promise.resolve(true) }
  },
  search,
  artistPage,
  resolve,
  lyrics: (title, artist, album, duration) => getLyrics(title, artist, album, duration),
  setupYtdlp: () => Promise.resolve({ ok: true, installed: true }),
  rpc: {
    setEnabled: () => Promise.resolve(true),
    activity: () => Promise.resolve(true),
    status: () => Promise.resolve({ enabled: false, connected: false })
  },
  room: {
    host: () => Promise.reject(new Error('hosting needs the desktop app — join a room instead')),
    join: (host, port, code, name) => roomJoin(host, port, code, name, 'http'),
    joinUrl: (url, code, name) => roomJoinUrl(url, code, name),
    leave: roomLeave,
    action: roomAction,
    state: () => Promise.resolve(true)
  },
  tunnel: {
    start: () => Promise.reject(new Error('tunnels run on the desktop host')),
    stop: () => Promise.resolve(true),
    status: () => Promise.resolve(null)
  },
  streamCache: () => Promise.resolve(true),
  mini: {
    command: () => Promise.resolve(true),
    state: () => Promise.resolve(true),
    getState: () => Promise.resolve({}),
    toggle: () => Promise.resolve(true),
    close: () => Promise.resolve(true)
  },
  onEvent,
  offEvent: (name, cb) => listeners.get(name)?.delete(cb)
}
