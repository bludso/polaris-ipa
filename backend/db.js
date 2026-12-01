// Polaris persistence layer. sql.js (WASM SQLite) keeps the whole database
// in memory; scheduleWrite() debounces a full export to
// <POLARIS_DATA_DIR>/polaris.db so a crash loses at most the debounce window.
// Rows keep snake_case column names; JSON columns are parsed on read.
const fs = require('fs')
const path = require('path')
const { DATA_DIR } = require('./config')

let db = null
let readyPromise = null
let writeTimer = null
let writeBusy = false
let pendingWrite = false
let handlersInstalled = false

function dbFile() {
  return path.join(DATA_DIR, 'polaris.db')
}

function all(sql, params = []) {
  const stmt = db.prepare(sql)
  try {
    stmt.bind(params)
    const rows = []
    while (stmt.step()) rows.push(stmt.getAsObject())
    return rows
  } finally {
    stmt.free()
  }
}

function get(sql, params = []) {
  return all(sql, params)[0] || null
}

function run(sql, params = []) {
  db.run(sql, params)
}

function createTables() {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      username_key TEXT NOT NULL UNIQUE,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      avatar TEXT NOT NULL DEFAULT '',
      banner TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS liked_tracks (
      user_id TEXT NOT NULL,
      track_id TEXT NOT NULL,
      track_json TEXT NOT NULL,
      added_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, track_id)
    );
    CREATE TABLE IF NOT EXISTS playlists (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS playlist_tracks (
      playlist_id TEXT NOT NULL,
      track_id TEXT NOT NULL,
      track_json TEXT NOT NULL,
      position INTEGER NOT NULL,
      PRIMARY KEY (playlist_id, track_id)
    );
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      last_seen INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS playback_state (
      user_id TEXT PRIMARY KEY,
      state_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      user_id TEXT PRIMARY KEY,
      settings_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `)
}

function init() {
  if (readyPromise) return readyPromise
  readyPromise = (async () => {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    const initSqlJs = require('sql.js')
    const wasmFile = path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm')
    const SQL = await initSqlJs({ locateFile: () => wasmFile })
    if (fs.existsSync(dbFile())) {
      db = new SQL.Database(fs.readFileSync(dbFile()))
    } else {
      db = new SQL.Database()
    }
    createTables()
    installExitHandlers()
    return true
  })()
  return readyPromise
}

function installExitHandlers() {
  if (handlersInstalled) return
  handlersInstalled = true
  process.on('exit', () => {
    try { writeNow() } catch {}
  })
}

function writeNow() {
  if (!db) return
  const data = Buffer.from(db.export())
  const target = dbFile()
  const tmp = target + '.tmp'
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, target)
}

function scheduleWrite() {
  pendingWrite = true
  if (writeTimer) return
  writeTimer = setTimeout(() => {
    writeTimer = null
    if (writeBusy) { pendingWrite = true; return }
    writeBusy = true
    try {
      writeNow()
      pendingWrite = false
    } catch (e) {
      console.error('[polaris] db write failed:', e.message)
    } finally {
      writeBusy = false
    }
    if (pendingWrite) scheduleWrite()
  }, 300)
  if (writeTimer.unref) writeTimer.unref()
}

function flush() {
  if (writeTimer) { clearTimeout(writeTimer); writeTimer = null }
  if (db) writeNow()
}

// ---- users ----
function getUserById(id) {
  return get('SELECT * FROM users WHERE id = ?', [String(id)])
}

function getUserByKey(key) {
  return get('SELECT * FROM users WHERE username_key = ?', [String(key)])
}

function insertUser(u) {
  run('INSERT INTO users (id, username, username_key, password_salt, password_hash, avatar, banner, created_at) VALUES (?,?,?,?,?,?,?,?)',
    [String(u.id), String(u.username), String(u.usernameKey), String(u.salt), String(u.hash), String(u.avatar || ''), String(u.banner || ''), Number(u.createdAt) || Date.now()])
  scheduleWrite()
  return getUserById(u.id)
}

function updateUser(id, patch) {
  const row = getUserById(id)
  if (!row) return null
  const next = {
    username: patch.username !== undefined ? String(patch.username) : row.username,
    username_key: patch.username_key !== undefined ? String(patch.username_key) : row.username_key,
    avatar: patch.avatar !== undefined ? String(patch.avatar) : row.avatar,
    banner: patch.banner !== undefined ? String(patch.banner) : row.banner
  }
  run('UPDATE users SET username = ?, username_key = ?, avatar = ?, banner = ? WHERE id = ?',
    [next.username, next.username_key, next.avatar, next.banner, String(id)])
  scheduleWrite()
  return getUserById(id)
}

// ---- sessions (refresh tokens) ----
function insertSession(s) {
  run('INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?,?,?,?,?)',
    [String(s.id), String(s.userId), String(s.tokenHash), Number(s.createdAt) || Date.now(), Number(s.expiresAt)])
  scheduleWrite()
}

function getSessionByHash(hash) {
  return get('SELECT * FROM sessions WHERE token_hash = ?', [String(hash)])
}

function deleteSession(id) {
  run('DELETE FROM sessions WHERE id = ?', [String(id)])
  scheduleWrite()
}

function deleteExpiredSessions(now) {
  run('DELETE FROM sessions WHERE expires_at <= ?', [Number(now) || Date.now()])
  scheduleWrite()
}

// ---- devices (presence rows, live state stays in syncHub) ----
function touchDevice(dev) {
  run('INSERT OR REPLACE INTO devices (id, user_id, name, type, last_seen) VALUES (?,?,?,?,?)',
    [String(dev.id), String(dev.userId), String(dev.name || 'device'), String(dev.type || 'desktop'), Date.now()])
  scheduleWrite()
}

// ---- playback state ----
function getPlayback(userId) {
  const row = get('SELECT state_json FROM playback_state WHERE user_id = ?', [String(userId)])
  if (!row) return null
  try { return JSON.parse(row.state_json) } catch { return null }
}

function savePlayback(userId, state) {
  run('INSERT OR REPLACE INTO playback_state (user_id, state_json, updated_at) VALUES (?,?,?)',
    [String(userId), JSON.stringify(state), Date.now()])
  scheduleWrite()
}

// ---- liked tracks ----
function parseTracks(rows) {
  const out = []
  for (const r of rows) {
    try { out.push(JSON.parse(r.track_json)) } catch {}
  }
  return out
}

function getLiked(userId) {
  return parseTracks(all('SELECT track_json FROM liked_tracks WHERE user_id = ? ORDER BY added_at ASC', [String(userId)]))
}

function addLiked(userId, track) {
  run('INSERT OR REPLACE INTO liked_tracks (user_id, track_id, track_json, added_at) VALUES (?,?,?,?)',
    [String(userId), String(track.id), JSON.stringify(track), Date.now()])
  scheduleWrite()
}

function removeLiked(userId, trackId) {
  run('DELETE FROM liked_tracks WHERE user_id = ? AND track_id = ?', [String(userId), String(trackId)])
  scheduleWrite()
}

// ---- playlists ----
function getPlaylists(userId) {
  const rows = all('SELECT * FROM playlists WHERE user_id = ? ORDER BY created_at ASC', [String(userId)])
  const out = []
  for (const p of rows) {
    out.push({
      id: p.id,
      name: p.name,
      created: p.created_at,
      tracks: parseTracks(all('SELECT track_json FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC', [String(p.id)]))
    })
  }
  return out
}

// ---- settings ----
function getSettings(userId) {
  const row = get('SELECT settings_json FROM settings WHERE user_id = ?', [String(userId)])
  if (!row) return {}
  try { return JSON.parse(row.settings_json) } catch { return {} }
}

function saveSettings(userId, settings) {
  const json = JSON.stringify(settings || {})
  run('INSERT OR REPLACE INTO settings (user_id, settings_json, updated_at) VALUES (?,?,?)',
    [String(userId), json, Date.now()])
  scheduleWrite()
  return JSON.parse(json)
}

module.exports = {
  init, flush,
  getUserById, getUserByKey, insertUser, updateUser,
  insertSession, getSessionByHash, deleteSession, deleteExpiredSessions,
  touchDevice,
  getPlayback, savePlayback,
  getLiked, addLiked, removeLiked,
  getPlaylists,
  getSettings, saveSettings
}

// ---- liked tracks (client syncs its full list; server replaces) ----
function replaceLiked(userId, tracks) {
  db.run('BEGIN')
  try {
    db.run('DELETE FROM liked_tracks WHERE user_id = ?', [userId])
    const now = Date.now()
    const seen = new Set()
    for (const t of tracks || []) {
      if (!t?.id) continue
      const tid = String(t.id)
      if (seen.has(tid)) continue
      seen.add(tid)
      db.run('INSERT INTO liked_tracks (user_id, track_id, track_json, added_at) VALUES (?,?,?,?)',
        [userId, tid, JSON.stringify(t), now])
    }
    db.run('COMMIT')
    scheduleWrite()
  } catch (e) {
    try { db.run('ROLLBACK') } catch {}
    throw e
  }
}

// ---- playlists (client syncs its full set) ----
function replacePlaylists(userId, playlists) {
  db.run('BEGIN')
  try {
    const mine = all('SELECT id FROM playlists WHERE user_id = ?', [userId]).map((r) => r.id)
    for (const pid of mine) db.run('DELETE FROM playlist_tracks WHERE playlist_id = ?', [pid])
    db.run('DELETE FROM playlists WHERE user_id = ?', [userId])

    const seenPlaylists = new Set()
    for (const p of playlists || []) {
      if (!p?.id || !p.name) continue
      const pid = String(p.id)
      if (seenPlaylists.has(pid)) continue
      seenPlaylists.add(pid)

      // Clear any leftover row/tracks with the same primary key ID before inserting
      db.run('DELETE FROM playlist_tracks WHERE playlist_id = ?', [pid])
      db.run('DELETE FROM playlists WHERE id = ?', [pid])
      db.run('INSERT INTO playlists (id, user_id, name, created_at) VALUES (?,?,?,?)',
        [pid, userId, String(p.name).slice(0, 100), Number(p.created) || Date.now()])

      let pos = 0
      const seenTracks = new Set()
      for (const t of p.tracks || []) {
        if (!t?.id) continue
        const tid = String(t.id)
        if (seenTracks.has(tid)) continue
        seenTracks.add(tid)
        db.run('INSERT INTO playlist_tracks (playlist_id, track_id, track_json, position) VALUES (?,?,?,?)',
          [pid, tid, JSON.stringify(t), pos++])
      }
    }
    db.run('COMMIT')
    scheduleWrite()
  } catch (e) {
    try { db.run('ROLLBACK') } catch {}
    throw e
  }
}

module.exports.replaceLiked = replaceLiked
module.exports.replacePlaylists = replacePlaylists
