// Polaris Connect real-time hub. Lives on the same WebSocketServer as the room
// protocol, branched by path: /sync connections are authenticated devices for
// one user. Enforces a single active output per user, transfers playback at
// the exact position, and persists playback state to the local SQLite store.
const { WebSocket } = require('ws')
const auth = require('./auth')
const db = require('./db')
const { setDevicesProvider } = require('./accountApi')

const devices = new Map()   // deviceId -> { id, userId, name, type, volume, ws, lastSeen, lastThrottle }
const activeByUser = new Map() // userId -> deviceId
const CMD_THROTTLE_MS = 120   // seek/volume flood guard (spec: 100–150 ms)

let heartbeatTimer = null

function attachSync(wss) {
  setDevicesProvider(devicesFor)

  wss.on('connection', (ws, req) => {
    if (!req || !String(req.url || '').startsWith('/sync')) return
    ws.isSync = true
    ws.on('message', (raw) => {
      let msg
      try { msg = JSON.parse(raw) } catch { return }
      handleMessage(ws, msg)
    })
    ws.on('close', () => removeDevice(ws))
    ws.on('error', () => removeDevice(ws))
  })

  if (!heartbeatTimer) {
    heartbeatTimer = setInterval(() => {
      const cutoff = Date.now() - 90 * 1000
      for (const d of [...devices.values()]) {
        if (d.lastSeen < cutoff) removeDevice(d.ws)
      }
    }, 30 * 1000)
    heartbeatTimer.unref?.()
  }
}

function send(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj))
}

function handleMessage(ws, msg) {
  switch (msg.type) {
    case 'auth': {
      const claims = auth.verifyAccessToken(String(msg.accessToken || ''))
      if (!claims?.sub) {
        send(ws, { type: 'auth_error', error: 'Not signed in.' })
        ws.close()
        return
      }
      const user = db.getUserById(claims.sub)
      if (!user) {
        send(ws, { type: 'auth_error', error: 'Account gone.' })
        ws.close()
        return
      }
      ws.userId = user.id
      send(ws, { type: 'authed', user: auth.publicUser(user) })
      break
    }
    case 'hello': {
      if (!ws.userId) return
      const dev = msg.device || {}
      const id = String(dev.id || '').slice(0, 64)
      if (!id) return
      ws.deviceId = id
      devices.set(id, {
        id,
        userId: ws.userId,
        name: String(dev.name || 'device').slice(0, 64),
        type: String(dev.type || 'desktop').slice(0, 24),
        volume: clampVolume(dev.volume),
        ws,
        lastSeen: Date.now(),
        lastThrottle: 0
      })
      db.touchDevice({ id, userId: ws.userId, name: String(dev.name || 'device'), type: String(dev.type || 'desktop') })
      if (dev.isActive || devices.size === 1) {
        const prev = activeByUser.get(ws.userId)
        if (prev && prev !== id) {
          const old = devices.get(prev)
          if (old) send(old.ws, { type: 'command', command: { kind: 'pause' } })
        }
        activeByUser.set(ws.userId, id)
      }
      send(ws, { type: 'hello_ok', deviceId: id })
      pushPlaybackTo(ws)
      broadcastDevices(ws.userId)
      break
    }
    case 'state': {
      if (!ws.userId || !msg.state) return
      ws.lastSeen = Date.now()
      const d = devices.get(ws.deviceId)
      if (d) { d.lastSeen = Date.now(); if (msg.state.volume !== undefined) d.volume = clampVolume(msg.state.volume) }
      const s = msg.state
      db.savePlayback(ws.userId, {
        activeDeviceId: activeByUser.get(ws.userId) || '',
        currentTrack: s.currentTrack || null,
        queue: s.queue || [],
        positionMs: s.positionMs || 0,
        isPlaying: !!s.isPlaying,
        volume: s.volume
      })
      for (const d of devicesFor(ws.userId)) {
        if (d.id !== ws.deviceId && d.ws) send(d.ws, { type: 'state', state: s, fromDeviceId: ws.deviceId })
      }
      break
    }
    case 'command': {
      if (!ws.userId || !msg.command) return
      routeCommand(ws.userId, ws.deviceId, msg.command)
      break
    }
    case 'ping': {
      ws.lastSeen = Date.now()
      send(ws, { type: 'pong' })
      break
    }
  }
}

function clampVolume(v) {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.8
}

function routeCommand(userId, fromDeviceId, cmd) {
  switch (cmd.kind) {
    case 'transfer': {
      const target = devices.get(String(cmd.toDeviceId || ''))
      if (!target || target.userId !== userId) return
      const state = db.getPlayback(userId)
      const prev = activeByUser.get(userId)
      if (prev && prev !== target.id) {
        const old = devices.get(prev)
        if (old) send(old.ws, { type: 'command', command: { kind: 'pause' } })
      }
      activeByUser.set(userId, target.id)
      db.savePlayback(userId, {
        ...state,
        activeDeviceId: target.id,
        positionMs: Number(cmd.positionMs) || (state?.positionMs || 0)
      })
      if (state?.currentTrack) {
        send(target.ws, {
          type: 'command',
          command: {
            kind: 'play_at',
            track: state.currentTrack,
            queue: state.queue,
            positionMs: Number(cmd.positionMs) || (state.positionMs || 0)
          }
        })
      }
      broadcastDevices(userId)
      break
    }
    case 'play':
    case 'pause':
    case 'next':
    case 'prev':
    case 'play_track':
    case 'set_queue':
    case 'play_at': {
      const targetId = String(cmd.deviceId || activeByUser.get(userId) || '')
      const target = devices.get(targetId)
      if (!target || target.userId !== userId) return
      if (cmd.kind === 'play_track' && cmd.track) {
        const state = db.getPlayback(userId)
        db.savePlayback(userId, { ...state, currentTrack: cmd.track, queue: cmd.queue || state?.queue || [], positionMs: Number(cmd.positionMs) || 0, isPlaying: true })
      }
      send(target.ws, { type: 'command', command: cmd, fromDeviceId })
      break
    }
    case 'set_volume': {
      const d = devices.get(String(cmd.deviceId || activeByUser.get(userId) || ''))
      if (!d || d.userId !== userId) return
      const now = Date.now()
      if (now - d.lastThrottle < CMD_THROTTLE_MS) return
      d.lastThrottle = now
      d.volume = clampVolume(cmd.volume)
      send(d.ws, { type: 'command', command: cmd, fromDeviceId })
      break
    }
    case 'seek': {
      const d = devices.get(String(cmd.deviceId || activeByUser.get(userId) || ''))
      if (!d || d.userId !== userId) return
      const now = Date.now()
      if (now - d.lastThrottle < CMD_THROTTLE_MS) return
      d.lastThrottle = now
      send(d.ws, { type: 'command', command: cmd, fromDeviceId })
      break
    }
  }
}

function pushPlaybackTo(ws) {
  if (!ws.userId) return
  const state = db.getPlayback(ws.userId)
  if (state) send(ws, { type: 'playback', state })
}

function devicesFor(userId) {
  const out = []
  for (const d of devices.values()) {
    if (d.userId !== userId) continue
    out.push({
      id: d.id,
      name: d.name,
      type: d.type,
      volume: d.volume,
      isActive: activeByUser.get(userId) === d.id,
      lastSeen: d.lastSeen
    })
  }
  return out
}

function broadcastDevices(userId) {
  const list = devicesFor(userId)
  for (const d of devices.values()) {
    if (d.userId === userId && d.ws) send(d.ws, { type: 'devices', devices: list })
  }
}

function removeDevice(ws) {
  if (!ws?.isSync) return
  ws.isSync = false
  if (!ws.deviceId) return
  const d = devices.get(ws.deviceId)
  if (d && d.ws === ws) devices.delete(ws.deviceId)
  if (ws.userId && activeByUser.get(ws.userId) === ws.deviceId) activeByUser.delete(ws.userId)
  if (ws.userId) broadcastDevices(ws.userId)
}

module.exports = { attachSync, devicesFor }
