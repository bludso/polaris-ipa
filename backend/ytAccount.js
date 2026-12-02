// YouTube account link for the backend's yt-dlp runs. The linked account's
// cookies.txt (Netscape format) rides every search/resolve, giving account
// rate limits and access to age-restricted / members-only content.
// OAuth is not an option: YouTube killed yt-dlp OAuth (June 2025), cookies
// are the supported route — export them from an incognito session so the
// browser never rotates them.
const fs = require('fs')
const path = require('path')
const { DATA_DIR } = require('./config')
const auth = require('./auth')

const COOKIES_PATH = process.env.POLARIS_YT_COOKIES_PATH || path.join(DATA_DIR, 'yt-cookies.txt')
const MAX_COOKIES_BYTES = 128 * 1024

// managing the server-wide YouTube session is a signed-in-user action only —
// guest devices can read nothing here
function requireAuth(req, res, next) {
  const header = String(req.headers.authorization || '')
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  const claims = token ? auth.verifyAccessToken(token) : null
  if (!claims?.sub) return res.status(401).json({ error: 'sign in to manage the linked YouTube account' })
  next()
}

function parseCookies(text) {
  const cookies = []
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const fields = line.split('\t')
    if (fields.length < 7) continue
    const domain = fields[0].replace(/^#HttpOnly_/, '')
    if (!/^\.?youtube\.com$/i.test(domain)) continue
    // Netscape expiry is epoch seconds
    const expirySeconds = Number(fields[4])
    const expiry = Number.isFinite(expirySeconds) && expirySeconds > 0 ? expirySeconds * 1000 : null
    cookies.push({ domain, expiry })
  }
  return cookies
}

function status() {
  let linked = false
  let expiresAt = null
  let cookieCount = 0
  try {
    const cookies = parseCookies(fs.readFileSync(COOKIES_PATH, 'utf8'))
    cookieCount = cookies.length
    linked = cookieCount > 0
    const expiries = cookies.map((c) => c.expiry).filter(Boolean)
    if (expiries.length) expiresAt = Math.min(...expiries)
  } catch {}
  return { linked, expiresAt, cookieCount }
}

function attach(app) {
  app.get('/v1/ytaccount', requireAuth, (req, res) => {
    res.json(status())
  })

  app.post('/v1/ytaccount', requireAuth, (req, res) => {
    const text = String(req.body?.cookies || '')
    if (!text) return res.status(400).json({ error: 'no cookies' })
    if (Buffer.byteLength(text, 'utf8') > MAX_COOKIES_BYTES) {
      return res.status(413).json({ error: 'cookies file too large' })
    }
    const cookies = parseCookies(text)
    if (cookies.length === 0) {
      return res.status(400).json({ error: 'no youtube.com cookies found — export a Netscape cookies.txt' })
    }
    fs.mkdirSync(path.dirname(COOKIES_PATH), { recursive: true })
    fs.writeFileSync(COOKIES_PATH, text, { mode: 0o600 })
    res.json(status())
  })

  app.delete('/v1/ytaccount', requireAuth, (req, res) => {
    try { fs.unlinkSync(COOKIES_PATH) } catch {}
    res.json(status())
  })
}

module.exports = { attach, status, parseCookies, COOKIES_PATH }
