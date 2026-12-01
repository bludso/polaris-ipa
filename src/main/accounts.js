const { app } = require('electron')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

let cache = null
let activeId = null

function file() { return path.join(app.getPath('userData'), 'polaris-accounts.json') }

function load() {
  if (cache) return cache
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), 'utf8'))
    cache = { version: 1, users: Array.isArray(parsed.users) ? parsed.users : [] }
  } catch {
    cache = { version: 1, users: [] }
  }
  return cache
}

function save() {
  fs.mkdirSync(path.dirname(file()), { recursive: true })
  fs.writeFileSync(file(), JSON.stringify(cache, null, 2))
}

function cleanName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ')
}

function handleFor(name) {
  const slug = name.toLocaleLowerCase('en-US').replace(/[^a-z0-9]+/g, '')
  return '@' + (slug || 'listener')
}

function validName(name) {
  const len = Array.from(name).length
  return len >= 2 && len <= 24 && !/[\u0000-\u001f\u007f]/.test(name)
}

function validatePassword(password) {
  const value = String(password || '')
  if (value.length < 6) throw new Error('Password must be at least 6 characters.')
  if (value.length > 256) throw new Error('Password is too long.')
  return value
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex')
}

function publicUser(user) {
  if (!user) return null
  return {
    id: user.id,
    name: user.name,
    handle: user.handle,
    avatar: user.avatar || '',
    banner: user.banner || '',
    createdAt: user.createdAt
  }
}

function scopedDir(id) { return path.join(app.getPath('userData'), 'accounts', id) }

function syncSettingsProfile(user) {
  if (!user) return
  const dir = scopedDir(user.id)
  fs.mkdirSync(dir, { recursive: true })
  const target = path.join(dir, 'polaris-settings.json')
  let current = {}
  try { current = JSON.parse(fs.readFileSync(target, 'utf8')) } catch {}
  const profile = { name: user.name, handle: user.handle, avatar: user.avatar || '', banner: user.banner || '' }
  fs.writeFileSync(target, JSON.stringify({ ...current, profile }, null, 2))
  require('./settings').invalidate()
}

function migrateLegacy(user) {
  const dataDir = app.getPath('userData')
  const dir = scopedDir(user.id)
  fs.mkdirSync(dir, { recursive: true })
  for (const name of ['polaris-library.json', 'polaris-settings.json']) {
    const source = path.join(dataDir, name)
    const target = path.join(dir, name)
    try {
      if (fs.existsSync(source) && !fs.existsSync(target)) fs.copyFileSync(source, target)
    } catch {}
  }
  syncSettingsProfile(user)
}

function register(name, password) {
  const display = cleanName(name)
  if (!validName(display)) throw new Error('Name must be 2–24 characters.')
  const pass = validatePassword(password)
  const data = load()
  const key = display.toLocaleLowerCase('en-US')
  if (data.users.some((u) => u.key === key)) throw new Error('That name is already registered on this device.')
  const id = crypto.randomUUID()
  const salt = crypto.randomBytes(16).toString('hex')
  const user = {
    id, key, name: display,
    handle: handleFor(display),
    salt, hash: hashPassword(pass, salt),
    avatar: '', banner: '', createdAt: Date.now()
  }
  if (!data.users.length) migrateLegacy(user)
  else syncSettingsProfile(user)
  data.users.push(user)
  save()
  activeId = id
  return publicUser(user)
}

function login(name, password) {
  const display = cleanName(name)
  const pass = String(password || '')
  const user = load().users.find((u) => u.key === display.toLocaleLowerCase('en-US'))
  if (!user) throw new Error('No account with that name on this device.')
  const expected = Buffer.from(user.hash, 'hex')
  const actual = Buffer.from(hashPassword(pass, user.salt), 'hex')
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw new Error('Wrong password.')
  }
  activeId = user.id
  syncSettingsProfile(user)
  return publicUser(user)
}

function logout() {
  activeId = null
  return true
}

function current() { return publicUser(load().users.find((u) => u.id === activeId) || null) }
function getActiveId() { return activeId }

function list() {
  return load().users.map((u) => ({ id: u.id, name: u.name, avatar: u.avatar || '' }))
}

function status() {
  return { account: current(), accounts: list(), hasAccounts: load().users.length > 0 }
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

function update(patch) {
  const user = load().users.find((u) => u.id === activeId)
  if (!user) throw new Error('Sign in first.')
  if (patch.name !== undefined) {
    const name = cleanName(patch.name)
    if (!validName(name)) throw new Error('Name must be 2–24 characters.')
    const key = name.toLocaleLowerCase('en-US')
    if (load().users.some((u) => u.id !== user.id && u.key === key)) throw new Error('That name is already registered.')
    user.name = name
    user.key = key
    if (patch.handle === undefined) user.handle = handleFor(name)
  }
  if (patch.handle !== undefined) {
    const handle = String(patch.handle || '').trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24)
    user.handle = '@' + (handle || user.name.toLocaleLowerCase('en-US').replace(/[^a-z0-9]+/g, '') || 'listener')
  }
  if (patch.avatar !== undefined) user.avatar = validImage(patch.avatar, 'Avatar')
  if (patch.banner !== undefined) user.banner = validImage(patch.banner, 'Banner')
  syncSettingsProfile(user)
  save()
  return publicUser(user)
}

function changePassword(currentPassword, nextPassword) {
  const user = load().users.find((u) => u.id === activeId)
  if (!user) throw new Error('Sign in first.')
  const expected = Buffer.from(user.hash, 'hex')
  const actual = Buffer.from(hashPassword(String(currentPassword || ''), user.salt), 'hex')
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) throw new Error('Current password is wrong.')
  const pass = validatePassword(nextPassword)
  const salt = crypto.randomBytes(16).toString('hex')
  user.salt = salt
  user.hash = hashPassword(pass, salt)
  save()
  return true
}

module.exports = {
  register, login, logout, current, getActiveId, list, status, update, changePassword
}
