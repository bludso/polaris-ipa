const { app } = require('electron')
const fs = require('fs')
const path = require('path')
const accounts = require('./accounts')

const DEFAULTS = {
  autoplaySimilar: true,
  doubleClick: 'play', // 'play' | 'queue'
  playbackContext: 'resume', // 'resume' | 'empty'
  pauseOnDeviceChange: true,
  integrations: { youtube: true, discordRpc: true, discordClientId: '', discordBotToken: '' },
  appearance: { theme: 'dark', themeId: '', blurBackground: true },
  overlay: { enabled: false, position: 'top-right' },
  cache: { maxMb: 2048 },
  profile: { name: 'bludso', handle: '@bludso', avatar: 'B', banner: '' },
  pro: true // Polaris Pro is always on: no library caps, unlimited playlists
}

let cache = null
let cacheFile = null

function file() {
  const id = accounts.getActiveId()
  return id
    ? path.join(app.getPath('userData'), 'accounts', id, 'polaris-settings.json')
    : path.join(app.getPath('userData'), 'polaris-settings.json')
}

function get() {
  const target = file()
  if (cache && cacheFile === target) return cache
  try {
    cache = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(target, 'utf8')) }
  } catch {
    cache = { ...DEFAULTS }
  }
  cacheFile = target
  return cache
}

function set(patch) {
  const target = file()
  if (!cache || cacheFile !== target) get()
  const cur = get()
  for (const [k, v] of Object.entries(patch || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && cur[k] && typeof cur[k] === 'object') {
      cur[k] = { ...cur[k], ...v }
    } else {
      cur[k] = v
    }
  }
  cache = cur
  cacheFile = target
  try { fs.writeFileSync(target, JSON.stringify(cur, null, 2)) } catch {}
  return cur
}

function invalidate() { cache = null; cacheFile = null }

module.exports = { get, set, invalidate, DEFAULTS }
