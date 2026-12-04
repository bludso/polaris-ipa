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
// datacenter IPs can be delivery-blocked by googlevideo even with valid
// resolves; route the stream hop through an egress proxy when configured:
// POLARIS_STREAM_PROXY=http://user:pass@host:port (or socks5h://...)
const STREAM_PROXY = process.env.POLARIS_STREAM_PROXY || ''
let proxyAgent = null
function streamDispatcher() {
  if (!STREAM_PROXY) return undefined
  if (!proxyAgent) {
    const { ProxyAgent } = require('undici')
    proxyAgent = new ProxyAgent(STREAM_PROXY)
  }
  return proxyAgent
}

// burst guard: space yt-dlp resolves per account so rapid taps never
// re-arm YouTube's datacenter bot check. Slots are reserved per key;
// the wait caps so a wedge can never hold a lane hostage.
const RESOLVE_MIN_INTERVAL = Number(process.env.POLARIS_RESOLVE_MIN_INTERVAL_MS) || 1500
const RESOLVE_MAX_WAIT = Number(process.env.POLARIS_RESOLVE_MAX_WAIT_MS) || 8000
const resolveSlots = new Map()
function spaceResolve(userId) {
  const key = userId || 'guest'
  const now = Date.now()
  const slot = resolveSlots.get(key) || 0
  const wait = Math.min(Math.max(0, slot + RESOLVE_MIN_INTERVAL - now), RESOLVE_MAX_WAIT)
  resolveSlots.set(key, now + wait)
  if (resolveSlots.size > 500) resolveSlots.clear()
  return new Promise((r) => setTimeout(r, wait))
}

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
      await spaceResolve(req.user?.sub)
      const value = await ytdlp.resolve(id, url, !!req.body?.fresh, { priority: req.body?.priority === 'low' ? 'low' : 'high' })
      console.log(`[polaris] resolve id=${id.slice(0, 40)} videoId=${value.track?.id || '?'} ext=${value.ext || '?'} expiresAt=${value.expiresAt || '?'}`)
      // hand the client a URL to THIS server, never the raw googlevideo one —
      // the raw URL only works from the backend's own IP
      const proto = req.protocol === 'http' && req.headers['x-forwarded-proto'] === 'https' ? 'https' : req.protocol
      const vid = value.track?.id || id || 'unknown'
      const extQ = value.ext ? `?ext=${encodeURIComponent(value.ext)}` : ''
      res.json({
        ...value,
        rawUrl: value.url,
        url: `${proto}://${req.get('host')}/v1/stream/${encodeURIComponent(vid)}${extQ}`
      })
    } catch (e) {
      console.error(`[polaris] resolve failed id=${id.slice(0, 40)}: ${e.message.slice(0, 400)}`)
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
    const upstreamHeaders = { 'User-Agent': PROXY_UA, 'Accept': '*/*' }
    // Range only rides along when the client sent one — an absent client
    // Range must stay absent upstream (a literal "undefined" header value
    // makes googlevideo answer 416)
    if (req.headers.range) upstreamHeaders.Range = req.headers.range
    let lastStatus = 0
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        // googlevideo edges vary per resolve: a 403 on one edge can pass on
        // another, so retry once with a fresh (uncached) resolve
        const source = await ytdlp.streamSource(decodeURIComponent(id), attempt === 1)
        upstream = await fetch(source.url, {
          headers: upstreamHeaders,
          redirect: 'follow',
          signal: ac.signal,
          dispatcher: streamDispatcher()
        })
        lastStatus = upstream.status
        if (upstream.status !== 403 || attempt === 1 || STREAM_PROXY) break
        console.warn(`[polaris] stream id=${id.slice(0, 40)} upstream 403 on first edge, re-resolving fresh`)
      } catch (e) {
        console.error(`[polaris] stream id=${id.slice(0, 40)} upstream fetch failed: ${e.message.slice(0, 300)}`)
        return res.status(502).json({ error: 'stream unavailable: ' + e.message })
      }
    }
    if (upstream.status !== 200 && upstream.status !== 206) {
      // a 403 on a still-unexpired URL means it was revoked early — drop the
      // entry so the next play re-resolves instead of replaying the dead URL
      if (upstream.status === 403) ytdlp.invalidateResolve(decodeURIComponent(id))
      const text = await upstream.text().catch(() => '')
      console.error(`[polaris] stream id=${id.slice(0, 40)} upstream ${upstream.status} ct=${upstream.headers.get('content-type') || '?'} body=${text.slice(0, 120).replace(/\s+/g, ' ')}`)
      const hint = upstream.status === 403 && !STREAM_PROXY ? ' — googlevideo delivery blocked for this IP, set POLARIS_STREAM_PROXY' : ''
      return res.status(502).json({ error: `upstream ${upstream.status}: ${text.slice(0, 200)}${hint}` })
    }
    // a 200 with an HTML/JSON body is an error page, not audio — piping it to
    // an <audio> element ends as MEDIA_ERR_SRC_NOT_SUPPORTED with no retry path
    const upCt = String(upstream.headers.get('content-type') || '').toLowerCase()
    if (upCt && !/audio\/|video\/|application\/octet-stream|application\/fmp4|binary\/octet-stream/.test(upCt)) {
      const text = await upstream.text().catch(() => '')
      console.error(`[polaris] stream id=${id.slice(0, 40)} upstream returned non-media body ct=${upCt} body=${text.slice(0, 120).replace(/\s+/g, ' ')}`)
      return res.status(502).json({ error: `upstream returned non-audio content (${upCt || 'no content-type'})` })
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

  // playlist import — flat-lists a YouTube or SoundCloud playlist (or single
  // track) URL into queue-shaped tracks. Host whitelist is the SSRF guard:
  // yt-dlp's generic extractor would happily fetch anything, so only music
  // hosts ever reach the binary.
  const PLAYLIST_HOSTS = /^(www\.|m\.|music\.)?(youtube\.com|youtu\.be|soundcloud\.com|on\.soundcloud\.com)$/i
  app.post('/v1/playlist', optionalAuth, async (req, res) => {
    const url = String(req.body?.url || '').trim().slice(0, 2000)
    if (!url) return res.status(400).json({ error: 'no playlist url' })
    let host
    try { host = new URL(url).host } catch { return res.status(400).json({ error: 'bad url' }) }
    if (!PLAYLIST_HOSTS.test(host)) return res.status(400).json({ error: 'unsupported host — youtube and soundcloud playlists only' })
    try {
      res.json(await ytdlp.playlist(url))
    } catch (e) {
      console.error('[polaris] playlist import failed url=' + url.slice(0, 120) + ': ' + String(e?.message || e).slice(0, 300))
      res.status(502).json({ error: e.message })
    }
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

  // non-blocking queue prefetch: answers 202 immediately, resolves in the
  // background at LOW priority (never competes with a user tap), and warms
  // the first bytes of the stream so a later /v1/stream starts instantly.
  // Background rejections/aborts are swallowed — a prefetch must never error.
  app.post('/v1/prefetch', optionalAuth, (req, res) => {
    const id = String(req.body?.id || '').slice(0, 200)
    const url = String(req.body?.url || '').slice(0, 2000)
    if (!id && !url) return res.status(400).json({ error: 'nothing to prefetch' })
    res.status(202).json({ queued: true })
    ytdlp.resolve(id, url, false, { priority: 'low' }).then(async (value) => {
      try {
        const ac = new AbortController()
        const t = setTimeout(() => ac.abort(), 8000)
        await fetch(value.url, {
          headers: { 'User-Agent': PROXY_UA, Range: 'bytes=0-1023' },
          redirect: 'follow',
          signal: ac.signal,
          dispatcher: streamDispatcher()
        })
        clearTimeout(t)
      } catch { /* warm is best-effort — a dead edge here must not matter */ }
    }).catch((e) => {
      if (e?.name !== 'AbortError') console.log(`[polaris] prefetch id=${id.slice(0, 40)} failed: ${String(e?.message || e).slice(0, 120)}`)
    })
  })
}

module.exports = { attachMedia }
