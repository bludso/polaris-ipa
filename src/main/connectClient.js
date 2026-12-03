// Desktop side of Polaris Connect. Holds the JWT pair in userData (never in
// the renderer), talks REST to the Polaris cloud backend over HTTPS, and
// registers this machine as a device on /sync so other devices can control
// it (Spotify Connect style).
const { app } = require('electron')
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const os = require('os')
const { WebSocket } = require('ws')

let tokens = null // { accessToken, refreshToken, expiresAt, user }
let ws = null
let port = 0
let deviceId = null
let deviceName = 'Windows Desktop'
let sendFn = () => {}
// every internal call site uses bare send() — route it through the
// renderer-bound fn injected by boot(); no-op until boot runs
function send(event, payload) { sendFn(event, payload) }
let reconnectTimer = null
let stopping = false

// Accounts, sync and playback state live on the Polaris cloud backend only.
// No localhost, no http, no port fallback — rooms still use the embedded LAN
// server, but nothing account-related ever touches 127.0.0.1.
const CLOUD_BASE = 'https://92-5-175-78.nip.io'
const CLOUD_WS = 'wss://92-5-175-78.nip.io/sync'
const BASE = () => CLOUD_BASE

function storeFile() {
  return path.join(app.getPath('userData'), 'polaris-connect.json')
}

function load() {
  try {
    tokens = JSON.parse(fs.readFileSync(storeFile(), 'utf8'))
  } catch {
    tokens = null
  }
}

function save() {
  if (tokens) fs.writeFileSync(storeFile(), JSON.stringify(tokens))
  else { try { fs.unlinkSync(storeFile()) } catch {} }
}

function getDeviceId() {
  if (!deviceId) {
    const meta = path.join(app.getPath('userData'), 'polaris-device.json')
    try { deviceId = JSON.parse(fs.readFileSync(meta, 'utf8')).id } catch {}
    if (!deviceId) {
      deviceId = 'desktop-' + crypto.randomUUID()
      fs.writeFileSync(meta, JSON.stringify({ id: deviceId }))
    }
  }
  return deviceId
}

async function api(method, p, body, retry = true, signal) {
  let res
  try {
    res = await fetch(BASE() + p, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(tokens?.accessToken ? { Authorization: 'Bearer ' + tokens.accessToken } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal
    })
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    throw new Error(`cloud unreachable (${BASE()}): ${err?.message || err}`)
  }
  const json = await res.json().catch(() => ({}))
  if (res.status === 401 && retry && tokens?.refreshToken && p !== '/auth/login' && p !== '/auth/refresh') {
    const ok = await refresh()
    if (ok) return api(method, p, body, false, signal)
  }
  // transient backend 502/503 (yt-dlp queue, deploy, nginx): one quiet retry
  // after 800ms — never blocks the renderer, never loops
  if ((res.status === 502 || res.status === 503) && retry) {
    await new Promise((r) => setTimeout(r, 800))
    return api(method, p, body, false, signal)
  }
  if (!res.ok) throw new Error(json.error ? `HTTP ${res.status}: ${json.error}` : `HTTP ${res.status} ${res.statusText}`)
  return json
}

// ---- cloud music API: desktop search/resolve go through the backend ----
// (songs-only filtering and yt-dlp both live on the server; local yt-dlp
// remains only for artist/album page generation)
let cloudSearchSeq = 0
const pendingSearches = new Map() // requestId -> AbortController

async function cloudSearch(query, source, limit, requestId, opts = {}) {
  const controller = new AbortController()
  const id = requestId || `desktop-search-${++cloudSearchSeq}`
  pendingSearches.set(id, controller)
  try {
    const j = await api('POST', '/v1/search', {
      query: String(query || '').slice(0, 200),
      source: source || 'all',
      limit: Math.min(Math.max(Number(limit) || 12, 1), 30),
      songsOnly: opts.songsOnly !== false
    }, true, controller.signal)
    return (j.tracks || []).slice(0, Number(limit) || 12)
  } finally {
    if (pendingSearches.get(id) === controller) pendingSearches.delete(id)
  }
}

function cancelCloudSearch(requestId) {
  if (!requestId) return false
  const controller = pendingSearches.get(requestId)
  if (!controller) return false
  controller.abort()
  return true
}

async function cloudSearchAlbums(query, limit) {
  return cloudSearch(query, 'youtube', limit, null, { songsOnly: false })
}

// fire-and-forget queue prefetch — the backend answers 202 immediately and
// resolves at LOW priority in the background; errors are the backend's to log
function cloudPrefetch(id, url) {
  api('POST', '/v1/prefetch', {
    id: String(id || '').slice(0, 200),
    url: String(url || '').slice(0, 2000)
  }, false).catch(() => {})
}

async function cloudPlaylist(url) {
  return api('POST', '/v1/playlist', { url: String(url || '').slice(0, 2000) })
}

function maskUrl(u) {
  return String(u || '').replace(/([?&](sig|lsig|expire|ei|ip|ipbits|mn|ms|mv|pl|sp|itag|source|requiressl|xpc|alr|c|id|rn|rbuf|keepalive|ratebypass|initcwndbps|lmt|mt|range)=)[^&]*/gi, '$1…')
}

// ---- linked YouTube account (server-wide cookies.txt) ----
function ytAccountStatus() {
  return api('GET', '/v1/ytaccount')
}

function ytAccountLink(cookies) {
  return api('POST', '/v1/ytaccount', { cookies: String(cookies || '') })
}

function ytAccountUnlink() {
  return api('DELETE', '/v1/ytaccount')
}

// a resolve value's url must be an absolute stream URL on CLOUD_BASE before
// it reaches the renderer's <audio>. empty/relative values and raw provider
// URLs (IP-bound to the backend's own network) get rebuilt onto the
// /v1/stream proxy instead.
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

async function cloudResolve(id, url, fresh, priority = 'high') {
  const value = await api('POST', '/v1/resolve', {
    id: String(id || '').slice(0, 200),
    url: String(url || '').slice(0, 2000),
    fresh: !!fresh,
    priority: priority === 'low' ? 'low' : 'high'
  })
  const { url: streamUrl, normalized } = normalizeStreamUrl(value, id)
  console.log(`[polaris] resolve id=${id || value?.track?.id || '?'} videoId=${value?.track?.id || id || '?'} url=${maskUrl(streamUrl)} rawUrl=${maskUrl(value?.rawUrl || value?.url || '')} normalized=${normalized || 'none'} expiresAt=${value?.expiresAt ?? 'n/a'}`)
  return { ...value, url: streamUrl }
}

function applyPair(pair) {
  tokens = { accessToken: pair.accessToken, refreshToken: pair.refreshToken, expiresAt: pair.expiresAt, user: pair.user }
  save()
  send('sync:account', tokens.user)
}

async function refresh() {
  if (!tokens?.refreshToken) return false
  try {
    const res = await fetch(BASE() + '/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: tokens.refreshToken })
    })
    if (!res.ok) return false
    applyPair(await res.json())
    return true
  } catch { return false }
}

function connectWs() {
  if (!tokens || stopping) return
  try {
    ws = new WebSocket(CLOUD_WS)
  } catch { scheduleReconnect(); return }

  ws.on('open', () => {
    ws.send(JSON.stringify({ type: 'auth', accessToken: tokens.accessToken }))
    ws.send(JSON.stringify({
      type: 'hello',
      device: {
        id: getDeviceId(),
        name: deviceName,
        type: 'desktop',
        volume: 0.8,
        isActive: true
      }
    }))
  })
  ws.on('message', (raw) => {
    let msg
    try { msg = JSON.parse(raw) } catch { return }
    if (msg.type === 'authed') send('sync:status', { connected: true, user: msg.user })
    else if (msg.type === 'auth_error') { tokens = null; save(); ws = null; send('sync:status', { connected: false, error: msg.error }) }
    else if (msg.type === 'devices') send('sync:devices', msg.devices)
    else if (msg.type === 'command') send('sync:command', msg.command)
    else if (msg.type === 'playback') send('sync:playback', msg.state)
  })
  ws.on('close', () => { ws = null; send('sync:status', { connected: false }); scheduleReconnect() })
  ws.on('error', () => { try { ws?.close() } catch {} })
}

function scheduleReconnect() {
  if (stopping || !tokens || reconnectTimer) return
  reconnectTimer = setTimeout(() => { reconnectTimer = null; connectWs() }, 5000)
}

async function login(username, password) {
  const pair = await api('POST', '/auth/login', { username, password }, false)
  applyPair(pair)
  connectWs()
  return pair.user
}

async function register(username, password) {
  const pair = await api('POST', '/auth/register', { username, password }, false)
  applyPair(pair)
  connectWs()
  return pair.user
}

async function logout() {
  if (tokens?.refreshToken) api('POST', '/auth/logout', { refreshToken: tokens.refreshToken }, false).catch(() => {})
  tokens = null
  save()
  disconnectWs()
  send('sync:status', { connected: false })
}

function disconnectWs() {
  stopping = true
  clearTimeout(reconnectTimer)
  reconnectTimer = null
  try { ws?.close() } catch {}
  ws = null
  stopping = false
}

function sendState(state) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'state', state }))
  }
}

function sendCommand(command) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'command', command }))
  }
}

function transfer(toDeviceId, positionMs) {
  sendCommand({ kind: 'transfer', toDeviceId, positionMs })
}

function status() {
  return {
    connected: !!(ws && ws.readyState === WebSocket.OPEN),
    user: tokens?.user || null
  }
}

async function boot(p, send) {
  port = p
  sendFn = send
  load()
  const s = require('./settings').get()
  if (s?.profile?.name) deviceName = s.profile.name + ' — Desktop'
  if (tokens) {
    const ok = await refresh().catch(() => false)
    if (ok) connectWs()
    else { tokens = null; save() }
  }
  send('sync:status', status())
}

function setPort(p) { port = p }

module.exports = {
  boot, setPort, login, register, logout, refresh,
  sendState, sendCommand, transfer, status, api,
  cloudSearch, cloudSearchAlbums, cloudResolve, cancelCloudSearch, cloudPrefetch, cloudPlaylist,
  ytAccountStatus, ytAccountLink, ytAccountUnlink,
  getDeviceId, disconnectWs
}
