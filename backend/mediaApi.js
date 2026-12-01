// Music API for the mobile app: search, stream resolution, lyrics, and the
// similar-track radio feed. Auth is optional — a Bearer token rides along
// when the device is signed in, but guest devices still get the same music
// API (the mobile app can no longer reach innertube directly; WebView CORS
// blocks it, so the cloud must serve guests too).
const auth = require('./auth')
const ytdlp = require('./ytdlp')
const lyrics = require('./lyrics')

function optionalAuth(req, res, next) {
  const header = String(req.headers.authorization || '')
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (token) {
    const claims = auth.verifyAccessToken(token)
    req.user = claims?.sub ? claims : null
  }
  next()
}

let searchSeq = 0

// the audio proxy endpoint clients actually play from — googlevideo URLs are
// IP-bound to this server, so direct playback 403s on every client
const PROXY_UA = 'Track/1.0 (audio proxy)'
const MIME_BY_EXT = { m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'audio/webm', opus: 'audio/webm', mp3: 'audio/mpeg', aac: 'audio/aac', ogg: 'audio/ogg' }

function attachMedia(app) {
  app.post('/v1/search', optionalAuth, async (req, res) => {
    const q = String(req.body?.query || '').trim().slice(0, 200)
    if (!q) return res.status(400).json({ error: 'no query' })
    // songsOnly defaults true: the search bar returns song tracks only.
    // Home's Top Albums shelf passes songsOnly:false to fetch album videos.
    const songsOnly = req.body?.songsOnly !== false
    const requestId = `mobile-search-${Date.now()}-${++searchSeq}`
    res.on('close', () => {
      if (!res.writableEnded) ytdlp.cancelSearch(requestId)
    })
    try {
      const tracks = await ytdlp.search(q, req.body?.source || 'youtube', Math.min(Number(req.body?.limit) || 15, 20), requestId, { songsOnly, priority: req.body?.priority === 'low' ? 'low' : 'high' })
      res.json({ tracks })
    } catch (e) {
      if (!res.headersSent) res.status(e.name === 'AbortError' ? 499 : 502).json({ error: e.message })
    }
  })

  app.post('/v1/resolve', optionalAuth, async (req, res) => {
    const id = String(req.body?.id || '').slice(0, 200)
    const url = String(req.body?.url || '').slice(0, 2000)
    if (!id && !url) return res.status(400).json({ error: 'nothing to resolve' })
    try {
      const value = await ytdlp.resolve(id, url, !!req.body?.fresh, { priority: req.body?.priority === 'low' ? 'low' : 'high' })
      // hand the client a URL to THIS server, never the raw googlevideo one —
      // the raw URL only works from the backend's own IP
      const proto = req.protocol === 'http' && req.headers['x-forwarded-proto'] === 'https' ? 'https' : req.protocol
      const vid = value.track?.id || id || 'unknown'
      res.json({
        ...value,
        rawUrl: value.url,
        url: `${proto}://${req.get('host')}/v1/stream/${encodeURIComponent(vid)}`
      })
    } catch (e) {
      res.status(502).json({ error: e.message })
    }
  })

  // audio stream proxy with Range passthrough — mobile <audio> seeks via
  // 206 Partial Content; the upstream URL is never exposed to the client
  app.get('/v1/stream/:id', optionalAuth, async (req, res) => {
    const id = String(req.params.id || '').slice(0, 2000)
    if (!id) return res.status(400).json({ error: 'no stream id' })
    let upstream
    const ac = new AbortController()
    try {
      const source = await ytdlp.streamSource(decodeURIComponent(id))
      upstream = await fetch(source.url, {
        headers: {
          Range: req.headers.range,
          'User-Agent': PROXY_UA,
          'Accept': '*/*'
        },
        redirect: 'follow',
        signal: ac.signal
      })
    } catch (e) {
      return res.status(502).json({ error: 'stream unavailable: ' + e.message })
    }
    if (upstream.status !== 200 && upstream.status !== 206) {
      const text = await upstream.text().catch(() => '')
      return res.status(502).json({ error: `upstream ${upstream.status}: ${text.slice(0, 200)}` })
    }
    const headers = upstream.headers
    res.status(upstream.status)
    res.set('Content-Type', headers.get('content-type') || MIME_BY_EXT[String(req.query?.ext || '').toLowerCase()] || 'audio/mp4')
    const len = headers.get('content-length')
    if (len) res.set('Content-Length', len)
    const range = headers.get('content-range')
    if (range) res.set('Content-Range', range)
    res.set('Accept-Ranges', 'bytes')
    res.set('Cache-Control', 'public, max-age=3600')
    // stop pulling upstream bytes when the client hangs up (seek, skip, abort)
    res.on('close', () => ac.abort())
    const { Readable } = require('stream')
    Readable.fromWeb(upstream.body).on('error', () => { try { res.destroy() } catch {} }).pipe(res)
  })

  app.post('/v1/lyrics', optionalAuth, async (req, res) => {
    const title = String(req.body?.title || '').trim().slice(0, 300)
    const artist = String(req.body?.artist || '').trim().slice(0, 300)
    if (!title) return res.status(400).json({ error: 'no title' })
    try {
      const result = await lyrics.get(title, artist, String(req.body?.album || '').slice(0, 300), Number(req.body?.duration) || 0)
      res.json(result)
    } catch (e) {
      res.status(502).json({ error: e.message })
    }
  })

  app.post('/v1/related', optionalAuth, async (req, res) => {
    const id = String(req.body?.id || '').slice(0, 200)
    if (!id) return res.status(400).json({ error: 'no track id' })
    try {
      res.json({ tracks: await ytdlp.related(id, Number(req.body?.limit) || 12) })
    } catch (e) {
      res.status(502).json({ error: e.message })
    }
  })
}

module.exports = { attachMedia }
