const { app } = require('electron')
const fs = require('fs')
const path = require('path')

const DEFAULTS = {
  liked: [],      // [{...track}]
  playlists: [],  // [{ id, name, tracks: [...track], created }]
  history: [],    // [{ track: {...}, at: timestamp }] — drives the daily mixes
  recentSearches: [] // [string]
}

let cache = null

function file() { return path.join(app.getPath('userData'), 'polaris-library.json') }

function get() {
  if (cache) return cache
  try {
    cache = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file(), 'utf8')) }
  } catch {
    cache = { ...DEFAULTS }
  }
  return cache
}

function set(data) {
  cache = data
  try { fs.writeFileSync(file(), JSON.stringify(data, null, 2)) } catch {}
  return cache
}

module.exports = { get, set, DEFAULTS }
