// playback engine outside React state — position ticks must never re-render the app tree.
// two elements: `audio` is the live one, `standby` preloads the next stream so a
// track switch is an element swap, not a fetch.
// Chromium (desktop Electron + Android WebView) cannot play HLS manifests —
// only iOS WKWebView gets native m3u8. The backend prefers direct audio, but
// when a video is HLS-only the result is tagged and refused here with a clear
// error instead of a silent MEDIA_ERR_SRC_NOT_SUPPORTED.
const CAN_HLS = /iphone|ipad|ipod/i.test(typeof navigator !== 'undefined' ? navigator.userAgent : '')
let a = new Audio()
let b = new Audio()
let vol = 0.8
for (const el of [a, b]) {
  el.preload = 'auto'
  el.volume = vol
}
export let audio = a // live ESM binding — swapped on instant track change

let standbyId = null
let loadSeq = 0

let tick = { position: 0, duration: 0 }
const subs = new Set()

const emit = () => {
  // fresh object every tick — useSyncExternalStore only re-renders on reference change
  tick = { position: audio.currentTime, duration: audio.duration || 0 }
  for (const f of subs) f()
}
for (const el of [a, b]) {
  el.addEventListener('timeupdate', emit)
  el.addEventListener('durationchange', emit)
  el.addEventListener('seeked', emit)
  el.addEventListener('ended', emit)
  el.addEventListener('pause', emit)
}

// app-level listeners (ended/error) must survive element swaps
const extra = []
export function addListener(type, fn) {
  const handler = (event) => { if (event.target === audio) fn(event) }
  extra.push({ type, fn, handler })
  a.addEventListener(type, handler)
  b.addEventListener(type, handler)
}
export function removeListener(type, fn) {
  const entry = extra.find((x) => x.type === type && x.fn === fn)
  if (!entry) return
  a.removeEventListener(type, entry.handler)
  b.removeEventListener(type, entry.handler)
  extra.splice(extra.indexOf(entry), 1)
}

export function subscribe(fn) {
  subs.add(fn)
  return () => subs.delete(fn)
}
export function getTick() {
  return tick
}
export function readPlaybackFrame() {
  return { position: audio.currentTime || 0, duration: audio.duration || 0 }
}

export function setVolume(v) {
  vol = Math.min(1, Math.max(0, v))
  a.volume = vol
  b.volume = vol
}
export function getVolume() {
  return vol
}

// 30s: the backend's cold-start PO token mint runs 15-24s, so a manual
// play's single attempt must outlive it (the auto lane retries instead)
const RESOLVE_TIMEOUT_MS = 30000
const RESOLVE_RETRY_DELAY_MS = 4000
const RESOLVE_MAX_RETRIES = 6

const timeout = (ms, msg) => new Promise((_, reject) => setTimeout(() => reject(new Error(msg)), ms))

// resolved stream URLs, cached by track id — replays start instantly
const urlCache = new Map()
const resolvePending = new Map()
const pendingKind = new Map()
const resolveQueue = []
const URL_TTL = 90 * 60 * 1000
const URL_CACHE_LIMIT = 120
const RESOLVE_CONCURRENCY = 2
let activeResolves = 0

function touchUrl(key, value) {
  urlCache.delete(key)
  urlCache.set(key, value)
  if (urlCache.size > URL_CACHE_LIMIT) urlCache.delete(urlCache.keys().next().value)
}

// two lanes: user taps ('high') take both slots and skip ahead of any
// queued background work; prefetch/warm-up ('low') runs one at a time and
// only when nothing user-driven is in flight or queued
function pumpResolveQueue() {
  for (let i = 0; i < resolveQueue.length; i++) {
    const job = resolveQueue[i]
    const highAhead = job.priority === 'high' ? activeResolves >= RESOLVE_CONCURRENCY : null
    if (job.priority === 'high') {
      if (highAhead) break
    } else {
      const highQueuedBehind = resolveQueue.some((j, k) => k > i && j.priority === 'high')
      if (highQueuedBehind || activeResolves > 0) continue
    }
    resolveQueue.splice(i, 1)
    activeResolves++
    job.run().then(job.resolve, job.reject).finally(() => {
      activeResolves--
      pumpResolveQueue()
    })
    return
  }
}

export function resolveCached(track, { fresh = false, priority = 'low' } = {}) {
  const kind = priority === 'high' ? 'high' : 'low'
  const key = track.id || track.url
  const cached = urlCache.get(key)
  if (!fresh && cached && cached.expiresAt > Date.now()) {
    touchUrl(key, cached)
    return Promise.resolve(cached)
  }
  if (cached) urlCache.delete(key)
  if (resolvePending.has(key)) {
    if (kind === 'high' && pendingKind.get(key) === 'low') {
      // a tap landed while the prefetch was chewing — race a fresh high job
      pendingKind.set(key, 'high')
    } else {
      return resolvePending.get(key)
    }
  }

  const promise = new Promise((resolve, reject) => {
    const job = {
      priority: kind,
      run: async () => {
        const res = await window.polaris.resolve(track.id, track.url, fresh, kind)
        const remoteExpiry = Number(res?.expiresAt) || Infinity
        const value = { ...res, expiresAt: Math.min(remoteExpiry, Date.now() + URL_TTL) }
        touchUrl(key, value)
        return value
      },
      resolve,
      reject
    }
    if (kind === 'high') resolveQueue.unshift(job)
    else resolveQueue.push(job)
  })
  resolvePending.set(key, promise)
  pendingKind.set(key, kind)
  const cleanup = () => { if (resolvePending.get(key) === promise) { resolvePending.delete(key); pendingKind.delete(key) } }
  promise.then(cleanup, cleanup)
  pumpResolveQueue()
  return promise
}

export function invalidateCached(track) {
  if (track?.id) urlCache.delete(track.id)
  if (track?.url) urlCache.delete(track.url)
}

// pre-warm guard: true when the track already has a live URL or one in flight
export function hasCachedUrl(track) {
  const key = track?.id || track?.url
  if (!key) return false
  const c = urlCache.get(key)
  return !!(c && c.expiresAt > Date.now()) || resolvePending.has(key)
}

// a stream that died mid-play: drop the cached URL so the retry re-resolves
export function markStreamFailed(track) {
  invalidateCached(track)
}

function waitEvent(el, evt, ms) {
  if (el.readyState >= 3) return Promise.resolve(true)
  return new Promise((resolve) => {
    const t = setTimeout(() => { el.removeEventListener(evt, done); resolve(false) }, ms)
    const done = () => { clearTimeout(t); el.removeEventListener(evt, done); resolve(true) }
    el.addEventListener(evt, done)
  })
}

const MEDIA_ERR = {
  1: 'MEDIA_ERR_ABORTED',
  2: 'MEDIA_ERR_NETWORK',
  3: 'MEDIA_ERR_DECODE',
  4: 'MEDIA_ERR_SRC_NOT_SUPPORTED'
}

// full diagnostic state of both elements — the standby one is where a bad
// resolve url dies first, before any swap
export function snapshotAudioState() {
  const snap = (el, name) => ({
    element: name,
    src: el.src || '',
    networkState: el.networkState,
    readyState: el.readyState,
    errorCode: el.error?.code ?? null,
    errorName: el.error ? (MEDIA_ERR[el.error.code] || `ERROR_${el.error.code}`) : null,
    errorMessage: el.error?.message || ''
  })
  return { active: snap(audio, 'active'), standby: snap(audio === a ? b : a, 'standby') }
}

// a stream URL must be absolute http(s) before it touches <audio> — an empty
// or relative src fails as SRC_NOT_SUPPORTED with no request ever made
function assertStreamUrl(url, track) {
  if (!url) {
    throw new Error(`no stream url for "${track?.title || track?.id || '?'}" — backend returned nothing playable`)
  }
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(`invalid stream url for "${track?.title || track?.id || '?'}": ${String(url).slice(0, 120)}`)
  }
  if (!CAN_HLS && /\.m3u8($|\?)/i.test(url)) {
    throw new Error(`hls-only stream for "${track?.title || track?.id || '?'}" — this device has no HLS support`)
  }
  return url
}

// one resolve attempt, bounded — a hung fetch (iOS suspends background
// fetches mid-flight) must never freeze the swap forever
function resolveOnce(track, { priority, fresh }) {
  return Promise.race([
    resolveCached(track, { priority, fresh }),
    timeout(RESOLVE_TIMEOUT_MS, 'resolve timed out')
  ])
}

// auto-advance lane: retries until the network comes back instead of
// erroring out of a backgrounded song change. Resolve failures leave the
// pending/cache state clean, so each attempt re-drives from scratch.
function resolveWithRetry(track, { priority, fresh, auto, isStale }) {
  if (!auto) return resolveOnce(track, { priority, fresh })
  let attempts = 0
  return (async () => {
    for (;;) {
      if (isStale()) return null
      attempts++
      try {
        return await resolveOnce(track, { priority, fresh })
      } catch (e) {
        if (isStale()) return null
        if (attempts >= RESOLVE_MAX_RETRIES) throw e
        await timeout(RESOLVE_RETRY_DELAY_MS, 'retry delay')
      }
    }
  })()
}

// resolve + load this track onto the standby element; ready=true means swapping is instant
export async function standbyLoad(track, { fresh = false, priority = 'high', auto = false } = {}) {
  const seq = ++loadSeq
  const res = await resolveWithRetry(track, { priority, fresh, auto, isStale: () => seq !== loadSeq })
  if (res === null || seq !== loadSeq) return { url: null, res: null, ready: false, stale: true }
  if (!CAN_HLS && (res?.hls || /^m3u8/.test(res?.protocol || ''))) {
    throw new Error(`hls-only stream for "${track?.title || track?.id || '?'}" — this device has no HLS support`)
  }
  const url = assertStreamUrl(res?.url, track)
  if (seq !== loadSeq) return { url, res, ready: false, stale: true }
  const el = audio === a ? b : a
  if (standbyId !== track.id || el.src !== url) {
    standbyId = track.id
    el.src = url
    el.load()
    // the standby element is outside addListener's active-element filter —
    // a bad stream url dies HERE first and silently, so catch it directly
    const onStandbyError = () => {
      const s = snapshotAudioState().standby
      console.log(`[polaris] standby <audio> error: src=${s.src} networkState=${s.networkState} readyState=${s.readyState} error=${s.errorCode} ${s.errorName}${s.errorMessage ? ` (${s.errorMessage})` : ''}`)
    }
    el.addEventListener('error', onStandbyError, { once: true })
    const ready = await waitEvent(el, 'canplay', 4000)
    if (!ready || el.error) {
      const s = snapshotAudioState().standby
      console.log(`[polaris] standbyLoad failed id=${track.id} src=${s.src} networkState=${s.networkState} readyState=${s.readyState} error=${s.errorCode} ${s.errorName || ''}`.trim())
    }
    el.removeEventListener('error', onStandbyError)
  }
  if (seq !== loadSeq) return { url, res, ready: false, stale: true }
  return { url, res, ready: standbyId === track.id && !el.error }
}

// swap the loaded standby element in — returns true when the track was preloaded
export function takeover(trackId) {
  if (standbyId !== trackId) return false
  const old = audio
  const next = audio === a ? b : a
  if (next.error) return false
  old.pause()
  // a reused element must never carry the previous track's position into
  // the new track (seek before HAVE_METADATA throws, so guard on readyState)
  if (next.readyState >= 1) next.currentTime = 0
  a = next
  b = old
  standbyId = null
  audio = a
  emit()
  return true
}

export function standbyHolds(trackId) {
  return standbyId === trackId
}

// ---------- media session (iOS lock screen / Android notification / SMTC) ----------
// without this, iOS shows only a bare track name in the lock screen — the
// metadata below is what puts the title, artist and cover art up there
const artworkCache = new Map()
let lastMetaTrack = null
let lastMetaPlaying = false

export function setMediaMetadata(track, playing) {
  const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : null
  if (!ms) return
  lastMetaTrack = track || null
  lastMetaPlaying = !!playing
  if (!track) {
    try { ms.metadata = null } catch {}
    try { ms.playbackState = 'none' } catch {}
    return
  }
  const apply = (artwork) => {
    if (lastMetaTrack !== track) return
    try {
      ms.metadata = new MediaMetadata({
        title: String(track.title || ''),
        artist: String(track.artist || ''),
        album: String(track.album || ''),
        artwork
      })
    } catch {}
    try { ms.playbackState = lastMetaPlaying ? 'playing' : 'paused' } catch {}
  }
  const thumb = String(track.thumb || '')
  const base = thumb ? [{ src: thumb, sizes: '512x512', type: 'image/jpeg' }] : []
  // iOS paints lock-screen artwork from a fetched blob; the remote URL alone
  // is the fallback that still works for Android notifications
  if (thumb && !artworkCache.has(thumb)) {
    artworkCache.set(thumb, null) // in-flight marker
    fetch(thumb)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('http ' + r.status))))
      .then((b) => {
        const list = [{ src: URL.createObjectURL(b), sizes: '512x512', type: b.type || 'image/jpeg' }]
        artworkCache.set(thumb, list)
        apply(list)
      })
      .catch(() => { artworkCache.set(thumb, base) })
  }
  apply(artworkCache.get(thumb) || base)
}

let sessionHandlers = {}
export function setMediaSessionHandlers(h) {
  const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : null
  if (!ms) return
  sessionHandlers = h || {}
  const wire = (action, key) => {
    try { ms.setActionHandler(action, sessionHandlers[key] || null) } catch {}
  }
  wire('play', 'play')
  wire('pause', 'pause')
  wire('previoustrack', 'prev')
  wire('nexttrack', 'next')
}

// long-pause recovery: the idle stream connection dies server-side while
// paused (googlevideo/proxy closes it), leaving the element in error state.
// Reload at the saved position — cached URL first, fresh resolve when the
// cache expired. Returns false when a newer load superseded this one.
export async function resumeAfterError(track, position) {
  const { url, stale } = await standbyLoad(track, { priority: 'high' })
  if (stale) return false
  if (standbyHolds(track.id) && takeover(track.id)) {
    audio.currentTime = Math.max(0, position)
  } else {
    audio.pause()
    audio.src = url
    audio.load()
    await new Promise((resolve) => {
      if (audio.readyState >= 1) return resolve()
      audio.addEventListener('loadedmetadata', resolve, { once: true })
      setTimeout(resolve, 4000)
    })
    audio.currentTime = Math.max(0, position)
  }
  await audio.play()
  return true
}
