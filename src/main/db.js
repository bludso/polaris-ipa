// relational store for Polaris accounts + sync state, on top of sql.js (SQLite
// compiled to WASM — no native module, so electron-builder needs no rebuild).
// Persisted to userData/polaris-sync.sqlite; exports are debounced and flushed on quit.
const initSqlJs = require('sql.js')
const { app } = require('electron')
const fs = require('fs')
const path = require('path')

let db = null
let writeTimer = null
let dirty = false

function file() {
  return path.join(app.getPath('userData'), 'polaris-sync.sqlite')
}

async function init() {
  if (db) return db
  const SQL = await initSqlJs()
  let buf = null
  try { buf = fs.readFileSync(file()) } catch {}
  db = buf && buf.length ? new SQL.Database(buf) : new SQL.Database()
  db.exec(`
    PRAGMA journal_mode = MEMORY;
    PRAGMA synchronous = OFF;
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
      token_hash TEXT NOT NULL,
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
    CREATE TABLE IF NOT EXISTS playback_state (
      user_id TEXT PRIMARY KEY,
      active_device_id TEXT NOT NULL DEFAULT '',
      current_track_json TEXT NOT NULL DEFAULT '',
      queue_json TEXT NOT NULL DEFAULT '[]',
      position_ms INTEGER NOT NULL DEFAULT 0,
      is_playing INTEGER NOT NULL DEFAULT 0,
      volume REAL NOT NULL DEFAULT 0.8,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      last_seen INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
    CREATE INDEX IF NOT EXISTS idx_liked_user ON liked_tracks (user_id);
    CREATE INDEX IF NOT EXISTS idx_playlists_user ON playlists (user_id);
  `)
  scheduleWrite()
  return db
}

function scheduleWrite() {
  dirty = true
  clearTimeout(writeTimer)
  writeTimer = setTimeout(flush, 400)
}

function flush() {
  clearTimeout(writeTimer)
  if (!db || !dirty) return
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    fs.writeFileSync(file(), Buffer.from(db.export()))
    dirty = false
  } catch (e) {
    console.error('polaris db write failed:', e.message)
  }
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
  scheduleWrite()
}

// ---- users ----
function insertUser(user) {
  run('INSERT INTO users (id, username, username_key, password_salt, password_hash, avatar, banner, created_at) VALUES (?,?,?,?,?,?,?,?)',
    [user.id, user.username, user.usernameKey, user.salt, user.hash, user.avatar || '', user.banner || '', user.createdAt])
  return getUserById(user.id)
}

function getUserByKey(key) {
  return get('SELECT * FROM users WHERE username_key = ?', [key])
}

function getUserById(id) {
  return get('SELECT * FROM users WHERE id = ?', [id])
}

function updateUser(id, patch) {
  const fields = []
  const params = []
  for (const col of ['username', 'username_key', 'password_salt', 'password_hash', 'avatar', 'banner']) {
    if (patch[col] !== undefined) { fields.push(`${col} = ?`); params.push(patch[col]) }
  }
  if (!fields.length) return getUserById(id)
  params.push(id)
  run(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, params)
  return getUserById(id)
}

// ---- sessions (refresh tokens) ----
function insertSession(s) {
  run('INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?,?,?,?,?)',
    [s.id, s.userId, s.tokenHash, s.createdAt, s.expiresAt])
}

function getSessionByHash(hash) {
  return get('SELECT * FROM sessions WHERE token_hash = ?', [hash])
}

function deleteSession(id) {
  run('DELETE FROM sessions WHERE id = ?', [id])
}

function deleteExpiredSessions(now) {
  db.run('DELETE FROM sessions WHERE expires_at < ?', [now])
  scheduleWrite()
}

// ---- liked tracks (client pushes its full list; server replaces) ----
function replaceLiked(userId, tracks) {
  db.run('BEGIN')
  try {
    db.run('DELETE FROM liked_tracks WHERE user_id = ?', [userId])
    const now = Date.now()
    for (const t of tracks || []) {
      if (!t?.id) continue
      db.run('INSERT INTO liked_tracks (user_id, track_id, track_json, added_at) VALUES (?,?,?,?)',
        [userId, String(t.id), JSON.stringify(t), now])
    }
    db.run('COMMIT')
    scheduleWrite()
  } catch (e) {
    db.run('ROLLBACK')
    throw e
  }
}

function getLiked(userId) {
  return all('SELECT track_json FROM liked_tracks WHERE user_id = ? ORDER BY added_at DESC', [userId])
    .map((r) => { try { return JSON.parse(r.track_json) } catch { return null } })
    .filter(Boolean)
}

function addLiked(userId, track) {
  if (!track?.id) return
  run('INSERT OR REPLACE INTO liked_tracks (user_id, track_id, track_json, added_at) VALUES (?,?,?,?)',
    [userId, String(track.id), JSON.stringify(track), Date.now()])
}

function removeLiked(userId, trackId) {
  run('DELETE FROM liked_tracks WHERE user_id = ? AND track_id = ?', [userId, String(trackId)])
}

// ---- playlists (client pushes full set) ----
function replacePlaylists(userId, playlists) {
  db.run('BEGIN')
  try {
    const mine = all('SELECT id FROM playlists WHERE user_id = ?', [userId]).map((r) => r.id)
    for (const pid of mine) db.run('DELETE FROM playlist_tracks WHERE playlist_id = ?', [pid])
    db.run('DELETE FROM playlists WHERE user_id = ?', [userId])
    for (const p of playlists || []) {
      if (!p?.id || !p.name) continue
      db.run('INSERT INTO playlists (id, user_id, name, created_at) VALUES (?,?,?,?)',
        [String(p.id), userId, String(p.name).slice(0, 100), Number(p.created) || Date.now()])
      let pos = 0
      for (const t of p.tracks || []) {
        if (!t?.id) continue
        db.run('INSERT INTO playlist_tracks (playlist_id, track_id, track_json, position) VALUES (?,?,?,?)',
          [String(p.id), String(t.id), JSON.stringify(t), pos++])
      }
    }
    db.run('COMMIT')
    scheduleWrite()
  } catch (e) {
    db.run('ROLLBACK')
    throw e
  }
}

function getPlaylists(userId) {
  const ps = all('SELECT * FROM playlists WHERE user_id = ? ORDER BY created_at ASC', [userId])
  return ps.map((p) => ({
    id: p.id,
    name: p.name,
    created: p.created_at,
    tracks: all('SELECT track_json FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC', [p.id])
      .map((r) => { try { return JSON.parse(r.track_json) } catch { return null } })
      .filter(Boolean)
  }))
}

// ---- playback state (periodic persistence from the sync hub) ----
function savePlayback(userId, state) {
  run('INSERT OR REPLACE INTO playback_state (user_id, active_device_id, current_track_json, queue_json, position_ms, is_playing, volume, updated_at) VALUES (?,?,?,?,?,?,?,?)',
    [userId, String(state.activeDeviceId || ''), JSON.stringify(state.currentTrack || null),
      JSON.stringify(state.queue || []), Math.round(Number(state.positionMs) || 0),
      state.isPlaying ? 1 : 0, Number(state.volume) || 0, Date.now()])
}

function getPlayback(userId) {
  const r = get('SELECT * FROM playback_state WHERE user_id = ?', [userId])
  if (!r) return null
  return {
    userId: r.user_id,
    activeDeviceId: r.active_device_id,
    currentTrack: JSON.parse(r.current_track_json || 'null'),
    queue: JSON.parse(r.queue_json || '[]'),
    positionMs: r.position_ms,
    isPlaying: !!r.is_playing,
    volume: r.volume,
    updatedAt: r.updated_at
  }
}

function touchDevice(device) {
  run('INSERT OR REPLACE INTO devices (id, user_id, name, type, last_seen) VALUES (?,?,?,?,?)',
    [String(device.id), String(device.userId), String(device.name || 'device'), String(device.type || 'desktop'), Date.now()])
}

module.exports = {
  init, flush, all, get, run,
  insertUser, getUserByKey, getUserById, updateUser,
  insertSession, getSessionByHash, deleteSession, deleteExpiredSessions,
  replaceLiked, getLiked, addLiked, removeLiked,
  replacePlaylists, getPlaylists,
  savePlayback, getPlayback,
  touchDevice
}
