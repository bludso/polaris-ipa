const http = require('http')
const os = require('os')
const { URL } = require('url')
const express = require('express')
const { WebSocketServer, WebSocket } = require('ws')

let server = null
let port = 0
const clients = new Set()

// media endpoints proxy to the Polaris cloud backend — the LAN server never
// runs local yt-dlp for search/resolve, by design (songs-only, no fallback)
const CLOUD_BASE = 'https://92-5-175-78.nip.io'

async function cloudPost(p, body) {
  let res
  try {
    res = await fetch(CLOUD_BASE + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
  } catch (err) {
    const e = new Error(`cloud unreachable (${CLOUD_BASE}): ${err?.message || err}`)
    e.status = 502
    throw e
  }
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const e = new Error(json.error ? `HTTP ${res.status}: ${json.error}` : `HTTP ${res.status} ${res.statusText}`)
    e.status = res.status
    throw e
  }
  return json
}

// room state on this host
const rooms = new Map() // code -> { host: true, code, name, members: [], queue: [], current: null, playing, position }
let myRoom = null // this app's current room (host side or joined side)
let clientWs = null // websocket when we JOINED someone else's room

function getLocalIPs() {
  const out = []
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address)
    }
  }
  return out
}

function getPort() {
  return new Promise((resolve) => {
    const s = http.createServer()
    s.listen(0, () => { port = s.address().port; s.close(() => resolve(port)) })
  })
}

function makeCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  let c = ''
  for (let i = 0; i < 6; i++) c += chars[Math.floor(Math.random() * chars.length)]
  return c
}

function startServer(usePort) {
  const app = express()
  app.use(express.json())
  app.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', '*')
    res.set('Access-Control-Allow-Headers', '*')
    res.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    if (req.method === 'OPTIONS') return res.status(204).end()
    next()
  })

  app.get('/room-info', (req, res) => {
    res.json({
      app: 'polaris',
      port,
      rooms: [...rooms.keys()],
      ips: getLocalIPs()
    })
  })

  // ---- remote control API (token = room code) ----
  function authorized(req, res) {
    const token = req.headers['x-polaris-token'] || req.query.token
    if (!token || !rooms.has(String(token).toUpperCase())) {
      res.status(401).json({ error: 'bad token' })
      return null
    }
    return rooms.get(String(token).toUpperCase())
  }

  app.get('/state', (req, res) => {
    const room = authorized(req, res)
    if (!room) return
    res.json({
      code: room.code,
      name: room.name,
      members: room.members,
      queue: room.queue,
      current: room.current,
      playing: room.playing,
      position: room.position,
      updatedAt: Date.now()
    })
  })

  app.post('/control', (req, res) => {
    const room = authorized(req, res)
    if (!room) return
    const action = req.body?.action
    if (!action || typeof action.kind !== 'string') return res.status(400).json({ error: 'bad action' })
    applyAction(room, action)
    if (room.host && actionListener) actionListener(action)
    broadcast(room, { type: 'action', action, from: 'remote' }, null)
    res.json({ ok: true, playing: room.playing, position: room.position, current: room.current })
  })

  app.post('/search', async (req, res) => {
    const room = authorized(req, res)
    if (!room) return
    const q = String(req.body?.query || '').slice(0, 200)
    if (!q) return res.status(400).json({ error: 'no query' })
    try {
      const j = await cloudPost('/v1/search', { query: q, source: req.body?.source || 'youtube', limit: Math.min(Number(req.body?.limit) || 10, 20), songsOnly: true })
      res.json({ tracks: j.tracks || [] })
    } catch (e) {
      res.status(e.status || 502).json({ error: e.message })
    }
  })

  app.post('/v1/search', async (req, res) => {
    if (!authorized(req, res)) return
    const q = String(req.body?.query || '').trim().slice(0, 200)
    if (!q) return res.status(400).json({ error: 'no query' })
    const controller = new AbortController()
    res.on('close', () => { if (!res.writableEnded) controller.abort() })
    try {
      const j = await fetch(CLOUD_BASE + '/v1/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, source: req.body?.source || 'youtube', limit: Math.min(Number(req.body?.limit) || 15, 20), songsOnly: req.body?.songsOnly !== false }),
        signal: controller.signal
      }).then(async (r) => ({ r, j: await r.json().catch(() => ({})) }))
      if (!j.r.ok) return res.status(j.r.status).json({ error: j.j.error || j.r.statusText })
      res.json({ tracks: j.j.tracks || [] })
    } catch (e) {
      if (!res.headersSent) res.status(e.name === 'AbortError' ? 499 : 502).json({ error: e.message })
    }
  })

  app.post('/v1/resolve', async (req, res) => {
    if (!authorized(req, res)) return
    const id = String(req.body?.id || '').slice(0, 200)
    const url = String(req.body?.url || '').slice(0, 2000)
    if (!id && !url) return res.status(400).json({ error: 'nothing to resolve' })
    try {
      const result = await cloudPost('/v1/resolve', { id, url, fresh: !!req.body?.fresh })
      if (id) cacheStream(id, result.url)
      res.json(result)
    } catch (e) {
      res.status(e.status || 502).json({ error: e.message })
    }
  })

  app.post('/v1/lyrics', async (req, res) => {
    if (!authorized(req, res)) return
    const title = String(req.body?.title || '').trim().slice(0, 300)
    const artist = String(req.body?.artist || '').trim().slice(0, 300)
    if (!title) return res.status(400).json({ error: 'no title' })
    try {
      const lyrics = require('./lyrics')
      const result = await lyrics.get(title, artist, String(req.body?.album || '').slice(0, 300), Number(req.body?.duration) || 0, '')
      res.json(result)
    } catch (e) {
      res.status(502).json({ error: e.message })
    }
  })

  // peers ask the host to resolve a stream id -> playable url
  app.get('/stream/:id', (req, res) => {
    const s = streamCache.get(req.params.id)
    if (!s) return res.status(404).json({ error: 'unknown stream' })
    res.json({ url: s })
  })

  // proxy thumbnails so remote peers don't hit CORS
  app.get('/img', async (req, res) => {
    try {
      const u = req.query.u
      if (!u || !/^https?:\/\//.test(u)) return res.status(400).end()
      const r = await fetch(u, { signal: AbortSignal.timeout(8000) })
      if (!r.ok) return res.status(502).end()
      const buf = Buffer.from(await r.arrayBuffer())
      res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg')
      res.set('Cache-Control', 'public, max-age=86400')
      res.send(buf)
    } catch { res.status(502).end() }
  })

  server = http.createServer(app)
  const wss = new WebSocketServer({ server })

  // Polaris Connect: REST auth/account API + /sync websocket branch
  require('./accountApi').attach(app)
  require('./syncHub').attachSync(wss)

  wss.on('connection', (ws, req) => {
    if (req && String(req.url || '').startsWith('/sync')) return // syncHub owns these
    clients.add(ws)
    ws.on('message', (raw) => {
      let msg
      try { msg = JSON.parse(raw) } catch { return }
      if (msg.type === 'join') {
        if (!rooms.has(msg.code)) return ws.send(JSON.stringify({ type: 'reject', reason: 'bad code' }))
        const room = rooms.get(msg.code)
        const member = { id: 'm' + Math.random().toString(36).slice(2, 8), name: msg.name || 'guest' }
        ws.memberId = member.id
        ws.roomCode = msg.code
        room.members.push(member)
        ws.send(JSON.stringify({
          type: 'welcome',
          code: msg.code,
          me: member.id,
          members: room.members,
          queue: room.queue,
          current: room.current,
          playing: room.playing,
          position: room.position
        }))
        broadcast(room, { type: 'members', members: room.members }, null)
      } else if (msg.type === 'action' && ws.roomCode && rooms.has(ws.roomCode)) {
        const room = rooms.get(ws.roomCode)
        applyAction(room, msg.action)
        if (room.host && actionListener) actionListener(msg.action)
        broadcast(room, { type: 'action', action: msg.action, from: ws.memberId }, ws)
      }
    })
    ws.on('close', () => {
      clients.delete(ws)
      if (!ws.roomCode || !rooms.has(ws.roomCode)) return
      const room = rooms.get(ws.roomCode)
      room.members = room.members.filter((m) => m.id !== ws.memberId)
      broadcast(room, { type: 'members', members: room.members }, null)
    })
  })

  return new Promise((resolve, reject) => {
    server.listen(usePort, '0.0.0.0', () => {
      port = usePort
      resolve(port)
    })
    server.on('error', reject)
  })
}

function stopServer() {
  return new Promise((resolve) => {
    try { clientWs?.close() } catch {}
    clientWs = null
    myRoom = null
    if (server) server.close(() => resolve())
    else resolve()
  })
}

// stream cache: streamId -> direct audio url (shared so peers can resolve)
const streamCache = new Map()
function cacheStream(id, url) {
  streamCache.set(id, url)
  if (streamCache.size > 200) {
    const first = streamCache.keys().next().value
    streamCache.delete(first)
  }
}

function applyAction(room, action) {
  if (!action) return
  switch (action.kind) {
    case 'play': room.playing = true; break
    case 'pause': room.playing = false; break
    case 'seek': if (typeof action.position === 'number') room.position = action.position; break
    case 'track':
      room.current = action.track || null
      room.playing = true
      room.position = 0
      break
    case 'queue': room.queue = action.queue || []; break
    case 'add': if (action.track && !room.queue.some((t) => t.id === action.track.id)) room.queue.push(action.track); break
    case 'remove': room.queue = room.queue.filter((t) => t.id !== action.trackId); break
    case 'clearQueue': room.queue = []; break
  }
}

let actionListener = null
function setActionListener(fn) { actionListener = fn }

function broadcast(room, msg, except) {
  for (const ws of serverClients()) {
    if (ws.roomCode === room.code && ws !== except && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg))
    }
  }
}

function serverClients() {
  return clients
}

// ---- host side ----
async function hostRoom(name) {
  if (myRoom) return { ...myRoom, ips: getLocalIPs(), port }
  const code = makeCode()
  const room = { code, name: name || 'Track room', members: [], queue: [], current: null, playing: false, position: 0, host: true }
  rooms.set(code, room)
  myRoom = room
  return { code, ips: getLocalIPs(), port }
}

// ---- client side ----
function openJoin(wsUrl, code, name, onUpdate, onFail) {
  try {
    clientWs = new WebSocket(wsUrl)
  } catch { onFail(); return }

  clientWs.on('open', () => clientWs.send(JSON.stringify({ type: 'join', code, name: name || 'guest' })))
  clientWs.on('message', (raw) => {
    let msg
    try { msg = JSON.parse(raw) } catch { return }
    if (msg.type === 'reject') { clientWs.close(); clientWs = null; onFail(); return }
    if (msg.type === 'welcome') {
      onUpdate({ joined: true, code: msg.code, me: msg.me, members: msg.members, queue: msg.queue, current: msg.current, playing: msg.playing, position: msg.position })
    } else {
      onUpdate({ joined: true, code: msg.code || code, ...msg })
    }
  })
  clientWs.on('error', () => { clientWs = null; onFail() })
}

function joinRoom(host, rport, code, name, onUpdate, onFail) {
  openJoin(`ws://${host}:${rport}`, code, name, (info) => {
    onUpdate({ ...info, host, port: rport, scheme: 'http' })
  }, onFail)
}

// join through a public URL (cloudflared tunnel or bare host:port) — wss when https
function joinRoomUrl(urlStr, code, name, onUpdate, onFail) {
  let u
  try {
    const raw = String(urlStr || '').trim().split('#')[0]
    u = new URL(/^wss?:\/\//i.test(raw) ? raw.replace(/^ws:/i, 'http:').replace(/^wss:/i, 'https:') : (/^https?:\/\//i.test(raw) ? raw : 'http://' + raw))
  } catch { onFail(); return }
  const wsProto = u.protocol === 'https:' ? 'wss' : 'ws'
  const host = u.hostname
  const port = u.port ? Number(u.port) : (u.protocol === 'https:' ? 443 : 80)
  const scheme = u.protocol === 'https:' ? 'https' : 'http'
  openJoin(`${wsProto}://${u.host}`, code, name, (info) => {
    onUpdate({ ...info, host, port, scheme })
  }, onFail)
}

function leaveRoom() {
  if (clientWs) { try { clientWs.close() } catch {}; clientWs = null }
  if (myRoom) {
    broadcast(myRoom, { type: 'closed' }, null)
    for (const ws of [...clients]) {
      if (ws.roomCode === myRoom.code) { try { ws.close() } catch {} }
    }
    rooms.delete(myRoom.code)
    myRoom = null
  }
}

function sendRoomAction(action) {
  if (clientWs && clientWs.readyState === WebSocket.OPEN) {
    clientWs.send(JSON.stringify({ type: 'action', action }))
    return true
  }
  if (myRoom) {
    applyAction(myRoom, action)
    broadcast(myRoom, { type: 'action', action, from: 'host' }, null)
    return true
  }
  return false
}

// renderer pushes live playback state (only relevant while hosting)
function updateRoomState(state) {
  if (!myRoom || !state) return
  if (state.current) myRoom.current = state.current
  myRoom.playing = !!state.playing
  if (typeof state.position === 'number') myRoom.position = state.position
  if (state.queue) myRoom.queue = state.queue
}

module.exports = { getPort, startServer, stopServer, hostRoom, joinRoom, joinRoomUrl, leaveRoom, sendRoomAction, updateRoomState, cacheStream, getLocalIPs, streamCache, setActionListener }
