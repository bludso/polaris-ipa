const { app } = require('electron')
const fs = require('fs')
const path = require('path')

const DEFAULTS = {
  autoplaySimilar: true,
  doubleClick: 'play', // 'play' | 'queue'
  playbackContext: 'resume', // 'resume' | 'empty'
  pauseOnDeviceChange: true,
  integrations: { youtube: true, discordRpc: true, discordClientId: '' },
  appearance: { theme: 'dark', blurBackground: true },
  overlay: { enabled: false, position: 'top-right' },
  cache: { maxMb: 2048 },
  profile: { name: 'bludso', handle: '@bludso', avatar: 'B' },
  pro: true // Polaris Pro is always on: no library caps, unlimited playlists
}

let cache = null

function file() { return path.join(app.getPath('userData'), 'polaris-settings.json') }

function get() {
  if (cache) return cache
  try {
    cache = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file(), 'utf8')) }
  } catch {
    cache = { ...DEFAULTS }
  }
  return cache
}

function set(patch) {
  const cur = get()
  for (const [k, v] of Object.entries(patch || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && cur[k] && typeof cur[k] === 'object') {
      cur[k] = { ...cur[k], ...v }
    } else {
      cur[k] = v
    }
  }
  cache = cur
  try { fs.writeFileSync(file(), JSON.stringify(cur, null, 2)) } catch {}
  return cur
}

module.exports = { get, set, DEFAULTS }
