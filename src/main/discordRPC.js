// Discord Rich Presence — client id is editable in Settings > Discord,
// falls back to the built-in application id. Connect lives in the main
// process so the IPC transport survives renderer reloads.
const crypto = require('crypto')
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

// Cover art: Discord desktop renders url-type image keys blank on many
// hosts, so with a bot token configured the cover gets uploaded to the
// application's own Rich Presence assets and referenced by asset name.
const ASSET_API = 'https://discord.com/api/v10/oauth2/applications/@me/assets'
const assetCache = new Map()   // thumb url -> asset name
const assetPending = new Map() // thumb url -> Promise<string|null>
const knownAssets = new Set()  // asset names already on the app
let assetMode = 'auto'         // 'auto' | 'off' (off after auth failure)
let assetListLoaded = false

function clientId() {
  const s = settings.get() || {}
  const v = (s.integrations?.discordClientId || '').trim()
  return v || BUILTIN_CLIENT_ID
}

function botToken() {
  const s = settings.get() || {}
  return (s.integrations?.discordBotToken || '').trim()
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

function assetNameFor(url) {
  return 'pol-' + crypto.createHash('sha1').update(String(url)).digest('hex').slice(0, 24)
}

async function fetchAssetList() {
  const token = botToken()
  if (!token) return null
  const res = await fetch(ASSET_API, {
    headers: { Authorization: `Bot ${token}` }
  })
  if (!res.ok) return null
  const all = await res.json()
  return (Array.isArray(all) ? all : []).filter((a) => a.type === 1 && /^pol-/.test(a.name || ''))
}

async function pruneAssets() {
  // keep the newest 100 pol- assets; Discord caps the app at 150 total
  const token = botToken()
  if (!token) return
  const mine = await fetchAssetList()
  if (!mine || mine.length <= 100) return
  for (const a of mine.slice(100)) {
    await fetch(`${ASSET_API}/${a.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bot ${token}` }
    }).catch(() => {})
  }
}

async function uploadCover(url) {
  if (assetMode === 'off') return null
  const token = botToken()
  if (!token || !url) return null
  if (assetCache.has(url)) return assetCache.get(url)
  if (assetPending.has(url)) return assetPending.get(url)

  const p = (async () => {
    try {
      const name = assetNameFor(url)
      if (!assetListLoaded) {
        assetListLoaded = true
        const existing = await fetchAssetList()
        if (!existing) {
          // token rejected — URL keys from here on
          assetMode = 'off'
          return null
        }
        for (const a of existing) knownAssets.add(a.name)
        if (knownAssets.has(name)) return name
      }
      const img = await fetch(url, {
        headers: { 'User-Agent': 'Track (Discord rich presence cover upload)' }
      })
      if (!img.ok) return null
      const buf = Buffer.from(await img.arrayBuffer())
      if (!buf.length || buf.length > 256 * 1024) return null // discord asset cap
      const mime = (img.headers.get('content-type') || 'image/jpeg').split(';')[0]
      const fd = new FormData()
      fd.append('name', name)
      fd.append('type', '1')
      fd.append('image', `data:${mime};base64,${buf.toString('base64')}`)
      const up = await fetch(ASSET_API, {
        method: 'POST',
        headers: { Authorization: `Bot ${token}` },
        body: fd
      })
      if (up.status === 401 || up.status === 403) {
        assetMode = 'off'
        return null
      }
      if (!up.ok) return null
      const body = await up.json().catch(() => null)
      const assetName = body?.name || name
      knownAssets.add(assetName)
      assetCache.set(url, assetName)
      pruneAssets().catch(() => {})
      return assetName
    } catch {
      return null
    }
  })()

  assetPending.set(url, p)
  p.finally(() => assetPending.delete(url))
  return p
}

function buildActivity(act, imageKey) {
  if (!act) return null

  const title = act.title ? String(act.title).trim().slice(0, 128) : ''
  const artist = act.artist ? String(act.artist).trim().slice(0, 128) : ''
  const album = act.album ? String(act.album).trim().slice(0, 128) : ''
  if (!title && !artist) return null

  // listening-type presence: bold title, "artist — album" state line,
  // cover art with album as its caption — no buttons, no branding
  const activity = { type: 2, instance: false }
  if (title) activity.details = title
  const state = [artist, album && album !== artist && album].filter(Boolean).join(' — ')
  if (state) activity.state = state.slice(0, 128)

  if (imageKey) {
    activity.assets = {
      large_image: String(imageKey).slice(0, 256),
      large_text: (album || artist).slice(0, 128)
    }
  }

  if (act.playing) {
    const posSec = Math.max(0, Number(act.position) || 0)
    const durSec = Math.max(0, Number(act.duration) || 0)
    const start = Math.floor((Date.now() - posSec * 1000) / 1000)
    // end caps the bar: discord then renders "01:24 / 02:53"
    const timestamps = { start }
    if (durSec > posSec && durSec - posSec < 86400) {
      timestamps.end = start + Math.ceil(durSec)
    }
    activity.timestamps = timestamps
  }

  return activity
}

function send(act, imageKey) {
  const activity = buildActivity(act, imageKey)
  if (!activity) {
    client.clearActivity().catch(() => {})
    return
  }
  // raw request, not client.setActivity — the library whitelists fields
  // and silently drops `type`, which is what makes it "Listening to"
  client.request('SET_ACTIVITY', { pid: process.pid, activity }).catch(() => {})
}

function setActivity(act) {
  lastActivity = act
  if (!enabled || !client || !connected) return

  try {
    const thumb = act && act.thumb ? String(act.thumb) : ''
    send(act, thumb)

    // async swap to the uploaded asset once it lands
    if (thumb && assetMode !== 'off' && botToken()) {
      uploadCover(thumb)
        .then((assetName) => {
          if (assetName && lastActivity && lastActivity.thumb === thumb) {
            send(lastActivity, assetName)
          }
        })
        .catch(() => {})
    }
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
