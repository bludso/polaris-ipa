// Polaris iOS shim — native stand-in for the Electron preload.
// The renderer only ever talks to window.polaris; on iPhone that surface is
// implemented here: the Polaris cloud backend for accounts, sync, search and
// stream resolution (innertube is CORS-blocked inside WKWebView/Android
// WebView, so the cloud proxies it), lrclib/ovh/Genius for lyrics,
// localStorage for library and settings, and a WebSocket client for the
// sync hub and listening rooms.

// Side-effect import registers the Preferences proxy on Capacitor.Plugins —
// without it window.Capacitor.Plugins.Preferences is never populated.
import '@capacitor/preferences'
import { BackgroundMode } from '@anuradev/capacitor-background-mode'
import { registerPlugin } from '@capacitor/core'

const VERSION = '0.12.12'
const IS_ANDROID = /Android/i.test(navigator.userAgent || '')
const PLATFORM = IS_ANDROID ? 'android' : 'ios'
// Every Polaris call — search, mixes, top albums, stream resolution, auth,
// account sync — goes to the cloud backend. Album tracklists come from the
// public Deezer API; lyrics from lrclib/ovh. No other providers.
const CLOUD_BASE = 'https://92-5-175-78.nip.io'
const CLOUD_WS = 'wss://92-5-175-78.nip.io/sync'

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

// ---- background playback ----
// WebView audio dies when the app backgrounds; the background-mode plugin
// pins a mediaPlayback foreground service so playback continues and shows
// a persistent "Track is playing" notification.
let bgConfigured = false
async function bgSetEnabled(on) {
  try {
    if (on) {
      if (!bgConfigured) {
        await BackgroundMode.setSettings({
          title: 'Track',
          text: 'Playing in the background',
          silent: false,
          // the media notification carries the controls; demote this
          // keep-alive entry so the shade shows one player, not two
          hidden: true,
          icon: 'ic_launcher',
          closeIcon: 'ic_launcher',
          channelName: 'Playback',
          channelDescription: 'Keeps your music playing',
          // the plugin only keeps the WebView awake on background if this is
          // set — default false means audio still dies when the app stops
          disableWebViewOptimization: true
        }).catch(() => {})
        bgConfigured = true
      }
      // Android 13+ hides the notification without this — request once
      BackgroundMode.requestNotificationsPermission().catch(() => {})
      await BackgroundMode.enable()
      // the plugin's onStop gate bails entirely unless the app is exempt
      // from battery optimizations — ask once, then the service can start
      const bat = await BackgroundMode.checkBatteryOptimizations().catch(() => null)
      if (bat && !bat.disabled) {
        await BackgroundMode.requestDisableBatteryOptimizations().catch(() => {})
      }
    } else {
      await BackgroundMode.disable().catch(() => {})
    }
  } catch {}
}

// ---- media notification controls (native Android service, iOS no-op) ----
// The native MediaControlService renders the player notification (prev /
// play-pause / next + seek bar). Button presses come back as 'control'
// events and are re-dispatched to the renderer as 'polaris:mediacontrol'.
const MediaControls = registerPlugin('PolarisMediaControls')
try {
  MediaControls.addListener('control', (e) => {
    window.dispatchEvent(new CustomEvent('polaris:mediacontrol', { detail: e || {} }))
  }).catch(() => {})
} catch {}
function mcSafe(p) {
  return p.catch(() => {})
}
function mcStart() {
  return mcSafe(MediaControls.start())
}
function mcUpdateTrack(track) {
  return mcSafe(MediaControls.updateTrack({
    title: String(track?.title || ''),
    artist: String(track?.artist || ''),
    art: String(track?.art || ''),
    duration: Number(track?.duration || 0)
  }))
}
function mcUpdateState(state) {
  return mcSafe(MediaControls.updateState({
    playing: !!state?.playing,
    position: Number(state?.position || 0),
    duration: Number(state?.duration || 0)
  }))
}
function mcStop() {
  return mcSafe(MediaControls.stop())
}

// keyboardResize is 'none' in capacitor.config (resizing the webview around
// the keyboard is what left iOS taps offset after dismiss) — so keep the
// focused field scrolled above the keyboard instead
document.addEventListener('focusin', (e) => {
  const t = e.target
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
    setTimeout(() => { try { t.scrollIntoView({ block: 'center', behavior: 'smooth' }) } catch {} }, 250)
  }
})

// ---------- storage ----------
const LS_LIB = 'polaris-ios-library'
const LS_RECENT = 'polaris-ios-recent'
const LS_SET = 'polaris-ios-settings'
const LS_SYNC = 'polaris-connect'
const LS_DEVICE = 'polaris-device'
const DEFAULT_SETTINGS = {
  autoplaySimilar: true, doubleClick: 'play', playbackContext: 'empty',
  pauseOnDeviceChange: true, integrations: { youtube: true, discordRpc: false },
  appearance: { theme: 'dark', themeId: '', blurBackground: true },
  overlay: { enabled: false, position: 'top-right' },
  cache: { maxMb: 2048 }, profile: null, pro: false
}
function prefStore() {
  return window.Capacitor?.Plugins?.Preferences || null
}
function lsGet(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback } catch { return fallback }
}
function lsSet(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)) } catch {}
  // write-through to native storage — Android/iOS can reclaim WebView data
  // when the OS kills the process, native Preferences survives that
  try { prefStore()?.set({ key, value: JSON.stringify(val) }) } catch {}
}
// restore from native Preferences when WebView localStorage came back empty
function prefRestore() {
  const store = prefStore()
  if (!store) return
  for (const key of [LS_LIB, LS_RECENT, LS_SET]) {
    try {
      if (localStorage.getItem(key)) continue
      store.get({ key }).then((r) => {
        if (r?.value != null && !localStorage.getItem(key)) localStorage.setItem(key, r.value)
      }).catch(() => {})
    } catch {}
  }
}
prefRestore()

// ---------- polaris connect: cloud accounts + sync hub (ports connectClient.js) ----------
let syncTokens = null // { accessToken, refreshToken, expiresAt, user }
let syncWs = null
let syncStopping = false
let syncReconnectTimer = null

function syncDeviceId() {
  let meta = lsGet(LS_DEVICE, null)
  if (!meta?.id) {
    meta = { id: 'mobile-' + (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)) }
    lsSet(LS_DEVICE, meta)
  }
  return meta.id
}

async function cloudFetch(p, { method = 'GET', body, auth = true, retry = true } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (auth && syncTokens?.accessToken) headers.Authorization = 'Bearer ' + syncTokens.accessToken
  let res
  try {
    res = await fetch(CLOUD_BASE + p, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  } catch (err) {
    throw new Error(`cloud unreachable (${CLOUD_BASE}): ${err?.message || err}`)
  }
  const json = await res.json().catch(() => ({}))
  if (res.status === 401 && auth && syncTokens?.refreshToken && p !== '/auth/login' && p !== '/auth/refresh') {
    if (await syncRefresh()) return cloudFetch(p, { method, body, auth })
  }
  // transient backend 502/503: one quiet retry after 800ms — non-blocking,
  // so a busy yt-dlp queue never freezes or loops the mobile UI
  if ((res.status === 502 || res.status === 503) && retry) {
    await new Promise((r) => setTimeout(r, 800))
    return cloudFetch(p, { method, body, auth, retry: false })
  }
  if (!res.ok) throw new Error(json.error ? `HTTP ${res.status}: ${json.error}` : `HTTP ${res.status} ${res.statusText}`)
  return json
}

function syncSave() {
  if (syncTokens) lsSet(LS_SYNC, syncTokens)
  else { try { localStorage.removeItem(LS_SYNC) } catch {} }
}

function syncApplyPair(pair) {
  syncTokens = { accessToken: pair.accessToken, refreshToken: pair.refreshToken, expiresAt: pair.expiresAt, user: pair.user }
  syncSave()
  emit('sync:account', syncTokens.user)
}

async function syncRefresh() {
  if (!syncTokens?.refreshToken) return false
  try {
    const res = await fetch(CLOUD_BASE + '/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: syncTokens.refreshToken })
    })
    if (!res.ok) return false
    syncApplyPair(await res.json())
    return true
  } catch { return false }
}

function syncScheduleReconnect() {
  if (syncStopping || !syncTokens || syncReconnectTimer) return
  syncReconnectTimer = setTimeout(() => { syncReconnectTimer = null; syncConnectWs() }, 5000)
}

function syncConnectWs() {
  if (!syncTokens || syncStopping) return
  try {
    syncWs = new WebSocket(CLOUD_WS)
  } catch { syncScheduleReconnect(); return }

  syncWs.onopen = () => {
    syncWs.send(JSON.stringify({ type: 'auth', accessToken: syncTokens.accessToken }))
    syncWs.send(JSON.stringify({
      type: 'hello',
      device: {
        id: syncDeviceId(),
        name: IS_ANDROID ? 'Android Phone' : 'iPhone',
        type: 'mobile',
        volume: 0.8,
        isActive: true
      }
    }))
  }
  syncWs.onmessage = (ev) => {
    let msg
    try { msg = JSON.parse(ev.data) } catch { return }
    if (msg.type === 'authed') emit('sync:status', { connected: true, user: msg.user })
    else if (msg.type === 'auth_error') {
      syncTokens = null; syncSave()
      try { syncWs?.close() } catch {}
      syncWs = null
      emit('sync:status', { connected: false, error: msg.error })
    } else if (msg.type === 'devices') emit('sync:devices', msg.devices)
    else if (msg.type === 'command') emit('sync:command', msg.command)
    else if (msg.type === 'playback') emit('sync:playback', msg.state)
  }
  syncWs.onclose = () => { syncWs = null; emit('sync:status', { connected: false }); syncScheduleReconnect() }
  syncWs.onerror = () => { try { syncWs?.close() } catch {} }
}

function syncDisconnectWs() {
  syncStopping = true
  if (syncReconnectTimer) { clearTimeout(syncReconnectTimer); syncReconnectTimer = null }
  try { syncWs?.close() } catch {}
  syncWs = null
  syncStopping = false
}

async function syncLogin(username, password) {
  const pair = await cloudFetch('/auth/login', { method: 'POST', body: { username, password }, auth: false })
  syncApplyPair(pair)
  syncConnectWs()
  return pair.user
}

async function syncRegister(username, password) {
  const pair = await cloudFetch('/auth/register', { method: 'POST', body: { username, password }, auth: false })
  syncApplyPair(pair)
  syncConnectWs()
  return pair.user
}

async function syncLogout() {
  if (syncTokens?.refreshToken) cloudFetch('/auth/logout', { method: 'POST', body: { refreshToken: syncTokens.refreshToken }, auth: false }).catch(() => {})
  syncTokens = null
  syncSave()
  syncDisconnectWs()
  emit('sync:status', { connected: false })
  return true
}

function syncStatus() {
  return {
    connected: !!(syncWs && syncWs.readyState === WebSocket.OPEN),
    user: syncTokens?.user || null
  }
}

function syncState(state) {
  if (syncWs && syncWs.readyState === WebSocket.OPEN) {
    syncWs.send(JSON.stringify({ type: 'state', state }))
  }
  return Promise.resolve(true)
}

function syncCommand(command) {
  if (syncWs && syncWs.readyState === WebSocket.OPEN) {
    syncWs.send(JSON.stringify({ type: 'command', command }))
  }
  return Promise.resolve(true)
}

function syncTransfer(deviceId, positionMs) {
  syncCommand({ kind: 'transfer', toDeviceId: deviceId, positionMs })
  return Promise.resolve(true)
}

function syncApi(method, path, body) {
  // wrap to the desktop IPC shape ({ok, data}) so the shared renderer
  // pull/merge logic works identically on both platforms
  return cloudFetch(path, { method, body }).then((data) => ({ ok: true, data }))
}

async function syncBoot() {
  syncTokens = lsGet(LS_SYNC, null)
  if (syncTokens) {
    const ok = await syncRefresh().catch(() => false)
    if (ok) syncConnectWs()
    else { syncTokens = null; syncSave() }
  }
  emit('sync:status', syncStatus())
}

// ---------- music api (cloud-only) ----------
const NON_SONG_TITLE = /\b(mix(es|ed|ing)?|compilation|playlist|full\s*album|album|vlog|podcast|episode|interview|reaction|tutorial|trailer|teaser|gameplay|let'?s\s*play|livestream|live\s*stream|documentary|movie|film|karaoke|nightcore|slowed|sped\s*up|8d|1\s*hour|10\s*hours|mashup|medley|megamix|mixtape|news|headlines|speech|press\s*conference|presser|statement|address|sermon|lecture|keynote|debate|hearing|testimony|announcement|briefing|monologue|talk\s*show|stand\s*-?\s*up|q\s*&\s*a|town\s*hall|rally|inauguration|swearing\s*-?\s*in|breaking\s*news|coverage|report|conference|summit|panel|discussion|commentary|analysis|explainer)\b/i
const NON_MUSIC_CHANNEL = /\b(news|broadcast|podcast|press|network|parliament|congress|senate|hearing|cspan|c-span|cnn|bbc|fox|msnbc|sky\s*news|npr|pbs|reuters|ap\s*archive|bloomberg|guardian|telegraph|times\s*radio|talk\s*radio|radio\s*station|live\s*stream|debate|interview|town\s*hall|official\s*channel\s*of)\b/i
const isSong = (t) => {
  if (!t?.id) return false
  const s = Number(t.seconds) || 0
  if (s < 15 || s > 1200) return false
  if (NON_SONG_TITLE.test(String(t.title || ''))) return false
  const ch = String(t.channel || '')
  if (ch && !/topic|vevo/i.test(ch) && NON_MUSIC_CHANNEL.test(ch)) return false
  return true
}

function maskUrl(u) {
  // yt signature params never leave the log; the host + route is the diagnostic
  return String(u || '').replace(/([?&](sig|lsig|expire|ei|ip|ipbits|mn|ms|mv|pl|sp|itag|source|requiressl|xpc|alr|c|id|rn|rbuf|keepalive|ratebypass|initcwndbps|lmt|mt|range)=)[^&]*/gi, '$1…')
}

// a resolve value's url must be an absolute stream URL on CLOUD_BASE before
// it reaches <audio>. empty/relative values and raw provider URLs
// (googlevideo/manifest — IP-bound to the backend's own network) get rebuilt
// onto the /v1/stream proxy instead of failing inside the media element.
function normalizeStreamUrl(value, id) {
  const vid = value?.track?.id || id || ''
  const raw = typeof value?.url === 'string' ? value.url.trim() : ''
  let url = raw
  let normalized = null
  try {
    const cloudHost = new URL(CLOUD_BASE).host
    if (!raw) {
      url = `${CLOUD_BASE}/v1/stream/${encodeURIComponent(vid)}`
      normalized = 'empty'
    } else if (!/^https?:\/\//i.test(raw)) {
      url = `${CLOUD_BASE}${raw.startsWith('/') ? '' : '/'}${raw}`
      normalized = 'relative'
    } else if (new URL(raw).host !== cloudHost && vid) {
      url = `${CLOUD_BASE}/v1/stream/${encodeURIComponent(vid)}`
      normalized = 'foreign-host'
    }
  } catch {
    if (vid) {
      url = `${CLOUD_BASE}/v1/stream/${encodeURIComponent(vid)}`
      normalized = 'unparseable'
    }
  }
  return { url, normalized }
}

async function resolve(id, url, fresh, priority = 'high') {
  // stream resolution always goes through the cloud backend — yt-dlp on the
  // server hands back a direct, CORS-clean stream url. Prefetches ride 'low'
  // so a user tap can jump the queue and steal a slot server-side.
  const value = await cloudFetch('/v1/resolve', { method: 'POST', body: { id: id || '', url: url || '', fresh: !!fresh, priority: priority === 'low' ? 'low' : 'high' } })
  const { url: streamUrl, normalized } = normalizeStreamUrl(value, id)
  console.log(`[polaris] resolve id=${id || value?.track?.id || '?'} videoId=${value?.track?.id || id || '?'} url=${maskUrl(streamUrl)} rawUrl=${maskUrl(value?.rawUrl || value?.url || '')} normalized=${normalized || 'none'} expiresAt=${value?.expiresAt ?? 'n/a'}`)
  return { ...value, url: streamUrl }
}

// fire-and-forget queue prefetch — the backend answers 202 immediately and
// resolves at LOW priority in the background; errors are the backend's to log
function prefetch(id, url) {
  cloudFetch('/v1/prefetch', { method: 'POST', body: { id: String(id || '').slice(0, 200), url: String(url || '').slice(0, 2000) }, retry: false }).catch(() => {})
}

// playlist import — the cloud flat-lists the URL (host-whitelisted there) and
// hands back queue-shaped tracks
async function playlist(url) {
  return cloudFetch('/v1/playlist', { method: 'POST', body: { url: String(url || '').slice(0, 2000) } })
}

async function search(query, source = 'all', limit = 12) {
  const n = Math.min(Math.max(Number(limit) || 12, 1), 30)
  const j = await cloudFetch('/v1/search', {
    method: 'POST',
    body: { query: String(query).slice(0, 200), source, limit: n }
  })
  return (j.tracks || []).filter(isSong).slice(0, n)
}

// album shelves need full-album videos — the only songsOnly:false caller
async function searchAlbums(query, limit = 2) {
  const n = Math.min(Math.max(Number(limit) || 2, 1), 30)
  const j = await cloudFetch('/v1/search', {
    method: 'POST',
    body: { query: String(query).slice(0, 200), source: 'youtube', limit: n, songsOnly: false }
  })
  return (j.tracks || []).slice(0, n)
}

async function related(id, limit = 12) {
  const j = await cloudFetch('/v1/related', {
    method: 'POST',
    body: { id: String(id || '').slice(0, 200), limit: Math.min(Math.max(Number(limit) || 12, 1), 20) }
  })
  return (j.tracks || []).filter((t) => t && t.id && t.id !== String(id))
}

function cancelSearch() {
  // cloud searches are short-lived fetches; nothing long-running to abort
}

async function artistPage(artist, limit = 24) {
  const n = Math.min(Math.max(Number(limit) || 24, 8), 40)
  // both pools in PARALLEL with a hard cap — sequential cold searches each
  // ran up to 15-25s (PO token mint) and the page looked like it never loads
  const cap = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('artist fetch timed out')), ms))])
  const [albums, singles] = await Promise.all([
    cap(searchAlbums(`${artist} full album`, 12).catch(() => []), 30000).catch(() => []),
    cap(search(artist, 'youtube', 20).catch(() => []), 30000).catch(() => [])
  ])
  return { artist, albums: (albums || []).slice(0, 12), singles: (singles || []).slice(0, n) }
}

// ---------- structured album pages (deezer tracklist + cloud matching) ----------
const DEEZER = 'https://api.deezer.com'
const albumCache = new Map() // key -> { page, at }
const ALBUM_TTL = 6 * 60 * 60 * 1000

async function deezerGet(p) {
  const r = await fetch(DEEZER + p, {
    signal: AbortSignal.timeout(8000),
    headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Track/0.12.12' }
  })
  if (!r.ok) throw new Error('deezer http ' + r.status)
  const j = await r.json()
  if (j.error) throw new Error('deezer api: ' + j.error.message)
  return j
}

function normTokens(s) {
  return String(s).toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(Boolean)
}
const FEAT_WORDS = new Set(['feat', 'ft', 'featuring'])
function titleMatches(singleTokens, videoTokens) {
  const req = singleTokens.filter((w) => !FEAT_WORDS.has(w))
  return req.length > 0 && req.every((w) => videoTokens.includes(w))
}
function albumKey(albumId, title, artist) {
  const ta = normTokens(`${title} ${artist}`).join(' ')
  return `${String(albumId || '').trim()}:${ta}`.toLowerCase()
}
function fmtDur(seconds) {
  if (!seconds || !isFinite(seconds)) return ''
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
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

async function albumPage(albumId, title, artist) {
  const key = albumKey(albumId, title, artist)
  const cached = albumCache.get(key)
  if (cached && cached.at > Date.now() - ALBUM_TTL) return cached.page
  if (cached) albumCache.delete(key)

  let meta
  if (String(albumId || '').startsWith('dz-')) meta = await deezerAlbum(String(albumId).slice(3))
  else {
    const base = String(title).split(/[(\[]/)[0]
      .replace(/\b(full album|official (video|audio)|album)\b/gi, ' ')
      .trim()
    const tries = [`${base} ${artist}`, base].filter((q) => normTokens(q).length)
    meta = null
    for (const q of tries) {
      const sr = await deezerGet('/search/album?q=' + encodeURIComponent(q) + '&limit=10')
      const rows = sr.data || []
      if (!rows.length) continue
      const clean = (s) => normTokens(String(s).split(/[(\[]/)[0]).join(' ')
      const exact = rows.find((a) => clean(a.title) === clean(base)) || rows[0]
      meta = await deezerAlbum(exact.id)
      break
    }
    if (!meta) throw new Error('album not found on deezer')
  }

  const [p1, p2] = await Promise.all([
    search(meta.artist || artist, 'youtube', 30).catch(() => []),
    search(`${meta.artist || artist} songs`, 'youtube', 15).catch(() => [])
  ])
  const seen = new Set()
  const pool = []
  for (const p of [...p1, ...p2]) {
    if (seen.has(p.id)) continue
    seen.add(p.id)
    pool.push(p)
  }
  const used = new Set()
  const matched = meta.tracks.map((t) => {
    const base = t.title.split(/[(\[]/)[0].trim()
    const st = normTokens(base || t.title)
    const m = pool.find((p) => !used.has(p.id) && titleMatches(st, normTokens(p.title)))
    if (m) used.add(m.id)
    return { ...t, yt: m || null }
  })
  // per-track fallback for misses, 4 concurrent, 20 cap
  const missing = matched.filter((t) => !t.yt).slice(0, 20)
  let i = 0
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < missing.length) {
      const t = missing[i++]
      try {
        const base = t.title.split(/[(\[]/)[0].trim()
        const r = await search(`${meta.artist || artist} ${base}`, 'youtube', 1)
        if (r.length) t.yt = r[0]
      } catch {}
    }
  }))

  const page = {
    id: meta.id,
    title: meta.title,
    artist: meta.artist,
    thumb: meta.thumb,
    year: meta.year,
    totalSeconds: meta.totalSeconds,
    count: meta.tracks.length,
    tracks: matched.map((t) => ({
      id: t.yt?.id || `dz-${t.position || 0}`,
      title: t.title,
      artist: t.artist || meta.artist,
      album: meta.title,
      thumb: t.yt?.thumb || meta.thumb,
      duration: fmtDur(t.yt?.seconds || t.seconds),
      seconds: t.yt?.seconds || t.seconds,
      url: t.yt?.url || '',
      source: t.yt ? 'YouTube' : 'deezer',
      explicit: t.explicit || !!t.yt?.explicit,
      position: t.position
    }))
  }
  albumCache.set(key, { page, at: Date.now() })
  if (albumCache.size > 40) albumCache.delete(albumCache.keys().next().value)
  return page
}

async function albumPreheat(albumId, title, artist) {
  try { await albumPage(albumId, title, artist) } catch {}
  return true
}

// ---------- lyrics (ported from src/main/lyrics.js — pure fetch, portable) ----------
const lyricCache = new Map()
const cleanLyric = (s) => (s || '')
  .replace(/\s*[\[(](?:feat\.?|ft\.?|with)\b[^\])]*[\])]/gi, '')
  .replace(/\s*[\[(][^\])]*[\])]\s*/g, ' ')
  .replace(/\s*[-–—]\s*(?:official\s+)?(?:video|audio|lyrics?|visualizer)\s*$/i, '')
  .replace(/\s+/g, ' ')
  .trim()
const compactMeta = (s) => cleanLyric(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

async function tryJsonLyrics(u) {
  const r = await fetch(u, { headers: { 'User-Agent': 'Track/0.12.12 (iOS)' }, signal: AbortSignal.timeout(8000) })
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
  let t = cleanLyric(title)
  const a = cleanLyric(artist).replace(/VEVO$/i, '').trim()
  const al = cleanLyric(album || '')
  const titleParts = t.split(/\s+[-–—]\s+/)
  if (titleParts.length > 1 && compactMeta(titleParts[0]) === compactMeta(a)) t = titleParts.slice(1).join(' - ')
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
  if (!hit?.syncedLyrics && t) {
    const data = await tryJsonLyrics(`https://lrclib.net/api/search?track_name=${encodeURIComponent(t)}`).catch(() => null)
    const synced = (data || []).filter((d) => d.syncedLyrics)
    hit = (duration && synced.find((d) => Math.abs((d.duration || 0) - duration) <= 5)) || synced[0] || data?.[0] || hit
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
document.body.classList.add(PLATFORM, 'mobile')

window.polaris = {
  caps: () => ({ mobile: true, ios: !IS_ANDROID, android: IS_ANDROID, canHost: false }),
  win: {
    min: () => Promise.resolve(true),
    max: () => Promise.resolve(true),
    close: () => Promise.resolve(true)
  },
  app: {
    info: () => Promise.resolve({ version: VERSION, name: 'Track', port: 0, ios: !IS_ANDROID, android: IS_ANDROID, platform: PLATFORM, dataDir: 'local' }),
    openExternal: () => Promise.resolve(true)
  },
  settings: {
    // pro has no real entitlement on mobile (it was a seeded mock) — always
    // report it off so no "Pro is active" state survives from old installs
    get: () => Promise.resolve({ ...DEFAULT_SETTINGS, ...lsGet(LS_SET, {}), pro: false }),
    set: (patch) => { lsSet(LS_SET, { ...lsGet(LS_SET, {}), ...(patch || {}) }); return Promise.resolve(true) }
  },
  library: {
    // recent searches live in their own key — a cloud library pull (whole-
    // object replace) can never wipe them, and they survive WebView reloads
    // via the native Preferences write-through
    get: () => {
      const lib = lsGet(LS_LIB, { liked: [], playlists: [], history: [] })
      return Promise.resolve({ ...lib, recentSearches: lsGet(LS_RECENT, lib.recentSearches || []) })
    },
    set: (data) => {
      const recents = Array.isArray(data?.recentSearches) ? data.recentSearches : undefined
      if (recents) lsSet(LS_RECENT, recents)
      const { recentSearches, ...rest } = data || {}
      lsSet(LS_LIB, { ...lsGet(LS_LIB, {}), ...rest })
      return Promise.resolve(true)
    }
  },
  search,
  searchAlbums,
  artistPage,
  albumPage,
  albumPreheat,
  resolve,
  prefetch,
  playlist,
  related,
  cancelSearch,
  lyrics: (title, artist, album, duration) => getLyrics(title, artist, album, duration),
  setupYtdlp: () => Promise.resolve({ ok: true, installed: true }),
  ytAccount: {
    status: () => cloudFetch('/v1/ytaccount'),
    link: (cookies) => cloudFetch('/v1/ytaccount', { method: 'POST', body: { cookies: String(cookies || '') } }),
    unlink: () => cloudFetch('/v1/ytaccount', { method: 'DELETE' })
  },
  bgMode: {
    setEnabled: (on) => bgSetEnabled(!!on),
    enabled: () => BackgroundMode.isEnabled().then((r) => r.enabled).catch(() => false)
  },
  mediaControls: {
    start: mcStart,
    updateTrack: mcUpdateTrack,
    updateState: mcUpdateState,
    stop: mcStop
  },
  sync: {
    status: () => Promise.resolve(syncStatus()),
    login: syncLogin,
    register: syncRegister,
    logout: syncLogout,
    refresh: () => syncRefresh(),
    state: syncState,
    command: syncCommand,
    transfer: syncTransfer,
    api: syncApi
  },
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

// restore the token pair, refresh, and join the sync hub — the renderer
// expects window.polaris.sync.status() to exist and resolve at boot
syncBoot()

