// Polaris account + user-data REST API. Auth: Bearer JWT (15 min) from
// /auth/login|register|refresh. Refresh tokens rotate on use, stored hashed.
// Secrets never reach clients.
const auth = require('./auth')
const db = require('./db')

const dbReady = db.init()
let devicesProvider = null // set by syncHub: (userId) => device rows

function setDevicesProvider(fn) { devicesProvider = fn }

// light per-IP rate limit for credential endpoints (behind nginx, req.ip is
// the real client thanks to trust proxy)
const attempts = new Map()
const WINDOW_MS = 10 * 60 * 1000
const MAX_ATTEMPTS = 30

function rateLimit(req, res, next) {
  const now = Date.now()
  const ip = req.ip || req.socket.remoteAddress || 'unknown'
  let entry = attempts.get(ip)
  if (!entry || now > entry.reset) entry = { count: 0, reset: now + WINDOW_MS }
  entry.count += 1
  attempts.set(ip, entry)
  if (attempts.size > 10000) {
    for (const [k, v] of attempts) if (v.reset < now) attempts.delete(k)
  }
  if (entry.count > MAX_ATTEMPTS) return res.status(429).json({ error: 'Too many attempts. Try again later.' })
  next()
}

function requireAuth(req, res, next) {
  const header = String(req.headers.authorization || '')
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  const claims = auth.verifyAccessToken(token)
  if (!claims?.sub) return res.status(401).json({ error: 'Not signed in.' })
  const user = db.getUserById(claims.sub)
  if (!user) return res.status(401).json({ error: 'Account gone.' })
  req.user = user
  next()
}

function attach(app) {
  app.post('/auth/register', rateLimit, async (req, res) => {
    await dbReady
    try {
      const user = auth.register(req.body?.username, req.body?.password)
      res.status(201).json(auth.tokenPair(user))
    } catch (e) {
      const dup = /already registered/i.test(e.message)
      res.status(dup ? 409 : 400).json({ error: e.message })
    }
  })

  app.post('/auth/login', rateLimit, async (req, res) => {
    await dbReady
    try {
      const user = auth.login(req.body?.username, req.body?.password)
      res.json(auth.tokenPair(user))
    } catch (e) {
      res.status(401).json({ error: e.message })
    }
  })

  app.post('/auth/refresh', rateLimit, async (req, res) => {
    await dbReady
    const rotated = auth.rotateRefreshToken(req.body?.refreshToken)
    if (!rotated) return res.status(401).json({ error: 'Session expired. Sign in again.' })
    const user = db.getUserById(rotated.userId)
    if (!user) return res.status(401).json({ error: 'Account gone.' })
    res.json({
      user: auth.publicUser(user),
      accessToken: auth.signAccessToken(user),
      refreshToken: rotated.refreshToken,
      expiresAt: rotated.expiresAt
    })
  })

  app.post('/auth/logout', rateLimit, async (req, res) => {
    await dbReady
    auth.revokeRefreshToken(req.body?.refreshToken)
    res.json({ ok: true })
  })

  // ---- profile ----
  app.get('/auth/me', requireAuth, (req, res) => {
    res.json({ user: auth.publicUser(req.user) })
  })

  app.put('/auth/me', requireAuth, (req, res) => {
    try {
      const patch = {}
      if (req.body?.avatar !== undefined) patch.avatar = auth.validImage(req.body.avatar, 'Avatar')
      if (req.body?.banner !== undefined) patch.banner = auth.validImage(req.body.banner, 'Banner')
      if (req.body?.username !== undefined) {
        const name = auth.cleanUsername(req.body.username)
        const key = name.toLocaleLowerCase('en-US')
        if (key !== req.user.username_key && db.getUserByKey(key)) {
          return res.status(409).json({ error: 'That name is already registered.' })
        }
        patch.username = name
        patch.username_key = key
      }
      const user = db.updateUser(req.user.id, patch)
      res.json({ user: auth.publicUser(user) })
    } catch (e) {
      res.status(400).json({ error: e.message })
    }
  })

  // ---- liked tracks: client syncs its full list ----
  app.get('/me/liked', requireAuth, (req, res) => {
    res.json({ tracks: db.getLiked(req.user.id) })
  })

  app.put('/me/liked', requireAuth, (req, res) => {
    const tracks = Array.isArray(req.body?.tracks) ? req.body.tracks.slice(0, 5000) : []
    db.replaceLiked(req.user.id, tracks)
    res.json({ count: tracks.length })
  })

  app.post('/me/liked/toggle', requireAuth, (req, res) => {
    const track = req.body?.track
    if (!track?.id) return res.status(400).json({ error: 'no track' })
    const exists = db.getLiked(req.user.id).some((t) => t.id === String(track.id))
    if (exists) db.removeLiked(req.user.id, track.id)
    else db.addLiked(req.user.id, track)
    res.json({ liked: !exists })
  })

  // ---- playlists: client syncs its full set ----
  app.get('/me/playlists', requireAuth, (req, res) => {
    res.json({ playlists: db.getPlaylists(req.user.id) })
  })

  app.put('/me/playlists', requireAuth, (req, res) => {
    const playlists = Array.isArray(req.body?.playlists) ? req.body.playlists.slice(0, 200) : []
    db.replacePlaylists(req.user.id, playlists)
    res.json({ count: playlists.length })
  })

  // ---- playback state ----
  app.get('/me/playback', requireAuth, (req, res) => {
    res.json({ state: db.getPlayback(req.user.id) })
  })

  app.put('/me/playback', requireAuth, (req, res) => {
    const s = req.body?.state
    if (!s) return res.status(400).json({ error: 'no state' })
    db.savePlayback(req.user.id, s)
    res.json({ ok: true })
  })

  // ---- devices (live presence from the sync hub) ----
  app.get('/me/devices', requireAuth, (req, res) => {
    res.json({ devices: devicesProvider ? devicesProvider(req.user.id) : [] })
  })

  // ---- settings: appearance/theme etc., shallow-merged server-side ----
  app.get('/me/settings', requireAuth, (req, res) => {
    res.json({ settings: db.getSettings(req.user.id) })
  })

  app.put('/me/settings', requireAuth, (req, res) => {
    const patch = req.body?.settings
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return res.status(400).json({ error: 'settings must be an object' })
    }
    const flat = JSON.parse(JSON.stringify(patch))
    if (JSON.stringify(flat).length > 32768) {
      return res.status(400).json({ error: 'settings too large' })
    }
    res.json({ settings: db.saveSettings(req.user.id, flat) })
  })
}

module.exports = { attach, setDevicesProvider }
