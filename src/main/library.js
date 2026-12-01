const { app } = require('electron')
const fs = require('fs')
const path = require('path')
const accounts = require('./accounts')

const DEFAULTS = {
  liked: [],      // [{...track}]
  playlists: [],  // [{ id, name, tracks: [...track], created }]
  history: [],    // [{ track: {...}, at: timestamp }] — drives the daily mixes
  recentSearches: [] // [string]
}

let cache = null
let cacheFile = null

function file() {
  const id = accounts.getActiveId()
  return id
    ? path.join(app.getPath('userData'), 'accounts', id, 'polaris-library.json')
    : path.join(app.getPath('userData'), 'polaris-library.json')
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

function set(data) {
  const target = file()
  // a cloud pull replaces the library wholesale but carries no recents —
  // keep the local recent searches unless the caller explicitly set them
  const prev = cacheFile === target ? cache : get()
  const merged = data && !('recentSearches' in data) && Array.isArray(prev?.recentSearches)
    ? { ...data, recentSearches: prev.recentSearches }
    : data
  cache = merged
  cacheFile = target
  try { fs.writeFileSync(target, JSON.stringify(merged, null, 2)) } catch {}
  return cache
}

module.exports = { get, set, DEFAULTS }
