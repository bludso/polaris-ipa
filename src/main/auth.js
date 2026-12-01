// Polaris Connect auth: scrypt password hashing (matches local accounts.js),
// JWT access tokens (15 min) + opaque refresh tokens (30 days, stored hashed).
// The JWT secret lives ONLY server-side: POLARIS_JWT_SECRET env var, or a
// generated file under userData/polaris-secrets.json. Never ships to clients.
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const jwt = require('jsonwebtoken')
const { app } = require('electron')
const db = require('./db')

const ACCESS_TTL = 15 * 60          // 15 min
const REFRESH_TTL = 30 * 24 * 3600  // 30 days

let secret = null

function secretFile() {
  return path.join(app.getPath('userData'), 'polaris-secrets.json')
}

function loadSecret() {
  if (secret) return secret
  if (process.env.POLARIS_JWT_SECRET) {
    secret = process.env.POLARIS_JWT_SECRET
    return secret
  }
  const target = secretFile()
  try {
    const parsed = JSON.parse(fs.readFileSync(target, 'utf8'))
    if (parsed.jwtSecret) { secret = parsed.jwtSecret; return secret }
  } catch {}
  secret = crypto.randomBytes(48).toString('hex')
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, JSON.stringify({ jwtSecret: secret }), { mode: 0o600 })
  return secret
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex')
}

function newSalt() {
  return crypto.randomBytes(16).toString('hex')
}

function verifyPassword(password, salt, expectedHex) {
  const expected = Buffer.from(expectedHex, 'hex')
  const actual = Buffer.from(hashPassword(password, salt), 'hex')
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function signAccessToken(user) {
  return jwt.sign({ sub: user.id, username: user.username }, loadSecret(), { expiresIn: ACCESS_TTL })
}

function verifyAccessToken(token) {
  try {
    return jwt.verify(token, loadSecret())
  } catch {
    return null
  }
}

function issueRefreshToken(userId) {
  const token = crypto.randomBytes(48).toString('hex')
  db.insertSession({
    id: crypto.randomUUID(),
    userId,
    tokenHash: sha256(token),
    createdAt: Date.now(),
    expiresAt: Date.now() + REFRESH_TTL * 1000
  })
  return { token, expiresAt: Date.now() + REFRESH_TTL * 1000 }
}

function rotateRefreshToken(token) {
  const hash = sha256(String(token || ''))
  const session = db.getSessionByHash(hash)
  if (!session) return null
  if (session.expires_at <= Date.now()) { db.deleteSession(session.id); return null }
  const next = issueRefreshToken(session.user_id)
  db.deleteSession(session.id)
  db.deleteExpiredSessions(Date.now())
  return { userId: session.user_id, refreshToken: next.token, expiresAt: next.expiresAt }
}

function revokeRefreshToken(token) {
  const hash = sha256(String(token || ''))
  const session = db.getSessionByHash(hash)
  if (session) db.deleteSession(session.id)
}

function publicUser(user) {
  if (!user) return null
  return {
    id: user.id,
    username: user.username,
    avatar: user.avatar || '',
    banner: user.banner || '',
    createdAt: user.created_at
  }
}

function cleanUsername(value) {
  return String(value || '').trim().replace(/\s+/g, ' ')
}

function validUsername(name) {
  const len = Array.from(name).length
  return len >= 2 && len <= 24 && !/[\u0000-\u001f\u007f]/.test(name)
}

function validatePassword(password) {
  const value = String(password || '')
  if (value.length < 6) throw new Error('Password must be at least 6 characters.')
  if (value.length > 256) throw new Error('Password is too long.')
  return value
}

function register(username, password) {
  const name = cleanUsername(username)
  if (!validUsername(name)) throw new Error('Name must be 2–24 characters.')
  const pass = validatePassword(password)
  if (db.getUserByKey(name.toLocaleLowerCase('en-US'))) throw new Error('That name is already registered.')
  const salt = newSalt()
  const user = db.insertUser({
    id: crypto.randomUUID(),
    username: name,
    usernameKey: name.toLocaleLowerCase('en-US'),
    salt,
    hash: hashPassword(pass, salt),
    avatar: '',
    banner: '',
    createdAt: Date.now()
  })
  return user
}

function login(username, password) {
  const user = db.getUserByKey(cleanUsername(username).toLocaleLowerCase('en-US'))
  if (!user || !verifyPassword(String(password || ''), user.password_salt, user.password_hash)) {
    throw new Error('Wrong name or password.')
  }
  return user
}

function tokenPair(user) {
  const refresh = issueRefreshToken(user.id)
  return {
    user: publicUser(user),
    accessToken: signAccessToken(user),
    refreshToken: refresh.token,
    expiresAt: refresh.expiresAt
  }
}

function validImage(value, label) {
  const image = String(value || '')
  if (!image) return ''
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) {
    throw new Error(label + ' must be a PNG, JPEG, or WebP image.')
  }
  if (image.length > 6 * 1024 * 1024) throw new Error(label + ' is too large. Choose an image under 4 MB.')
  return image
}

module.exports = {
  register, login, tokenPair, rotateRefreshToken, revokeRefreshToken,
  verifyAccessToken, publicUser, validImage, cleanUsername,
  ACCESS_TTL, REFRESH_TTL
}
