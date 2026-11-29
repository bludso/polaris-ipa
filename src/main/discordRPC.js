// Discord Rich Presence — client id is editable in Settings > Discord,
// falls back to the built-in application id. Connect lives in the main
// process so the IPC transport survives renderer reloads.
const BUILTIN_CLIENT_ID = '1576708299909501069'
const settings = require('./settings')

let RPC = null
let client = null
let enabled = false
let connected = false
let sendFn = () => {}
let lastActivity = null
let connectTimer = null
let currentClientId = BUILTIN_CLIENT_ID

function clientId() {
  const s = settings.get() || {}
  const v = (s.integrations?.discordClientId || '').trim()
  return v || BUILTIN_CLIENT_ID
}

function setSend(fn) {
  sendFn = typeof fn === 'function' ? fn : () => {}
}

function status() {
  return {
    enabled,
    connected,
    clientId: currentClientId
  }
}

function emit(extra = {}) {
  sendFn('rpc:status', { ...status(), ...extra })
}

function clearReconnectTimer() {
  if (connectTimer) {
    clearTimeout(connectTimer)
    connectTimer = null
  }
}

function scheduleReconnect() {
  clearReconnectTimer()
  if (!enabled || connected) return
  connectTimer = setTimeout(() => {
    connect()
  }, 5000)
}

function cleanupClient() {
  clearReconnectTimer()
  connected = false
  if (client) {
    try { client.removeAllListeners() } catch {}
    try { client.destroy() } catch {}
    client = null
  }
}

function setEnabled(on) {
  enabled = !!on
  const id = clientId()
  if (id !== currentClientId) {
    // client id changed in settings — reconnect under the new id
    cleanupClient()
    currentClientId = id
  }
  if (enabled) {
    if (!client) connect()
    else if (connected && lastActivity) setActivity(lastActivity)
  } else {
    if (client && connected) {
      try { client.clearActivity().catch(() => {}) } catch {}
    }
    cleanupClient()
  }
  emit()
  return status()
}

function connect() {
  if (!enabled) return
  clearReconnectTimer()

  try {
    RPC = RPC || require('discord-rpc')

    if (!client) {
      client = new RPC.Client({ transport: 'ipc' })

      client.on('ready', () => {
        connected = true
        clearReconnectTimer()
        emit()
        if (lastActivity) setActivity(lastActivity)
      })

      client.on('disconnected', () => {
        connected = false
        emit()
        scheduleReconnect()
      })
    }

    client.login({ clientId: currentClientId }).catch(() => {
      connected = false
      emit()
      scheduleReconnect()
    })
  } catch (e) {
    connected = false
    emit({ error: e.message })
    scheduleReconnect()
  }
}

function buildActivity(act) {
  if (!act) return null

  const details = act.title ? String(act.title).trim().slice(0, 128) : ''
  const state = act.artist ? String(act.artist).trim().slice(0, 128) : ''
  const activity = { instance: false }

  if (details) activity.details = details
  if (state) activity.state = state

  // discord desktop renders url-type image keys as blank — sent anyway,
  // harmless when the client ignores it
  if (act.thumb) {
    activity.largeImageKey = String(act.thumb).slice(0, 256)
    if (act.album) {
      activity.largeImageText = String(act.album).trim().slice(0, 128)
    }
  }

  if (act.playing) {
    const posSec = Math.max(0, Number(act.position) || 0)
    activity.startTimestamp = Math.floor((Date.now() - posSec * 1000) / 1000)
  }

  return activity
}

function setActivity(act) {
  lastActivity = act
  if (!enabled || !client || !connected) return

  try {
    const payload = buildActivity(act)
    if (!payload) {
      client.clearActivity().catch(() => {})
      return
    }
    client.setActivity(payload).catch(() => {})
  } catch (e) {
    emit({ error: e.message })
  }
}

function clear() {
  enabled = false
  lastActivity = null
  if (client && connected) {
    try { client.clearActivity().catch(() => {}) } catch {}
  }
  cleanupClient()
  emit()
}

module.exports = { setSend, setEnabled, setActivity, clear, status }
