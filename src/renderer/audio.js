// playback engine outside React state — position ticks must never re-render the app tree.
// two elements: `audio` is the live one, `standby` preloads the next stream so a
// track switch is an element swap, not a fetch.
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
  extra.push({ type, fn })
  a.addEventListener(type, fn)
  b.addEventListener(type, fn)
}
export function removeListener(type, fn) {
  a.removeEventListener(type, fn)
  b.removeEventListener(type, fn)
  const i = extra.findIndex((x) => x.type === type && x.fn === fn)
  if (i >= 0) extra.splice(i, 1)
}

export function subscribe(fn) {
  subs.add(fn)
  return () => subs.delete(fn)
}
export function getTick() {
  return tick
}

export function setVolume(v) {
  vol = Math.min(1, Math.max(0, v))
  a.volume = vol
  b.volume = vol
}
export function getVolume() {
  return vol
}

// resolved stream URLs, cached by track id — replays start instantly
const urlCache = new Map()

export async function resolveCached(track) {
  if (urlCache.has(track.id)) return urlCache.get(track.id)
  const res = await window.polaris.resolve(track.id, track.url)
  urlCache.set(track.id, res)
  if (urlCache.size > 120) urlCache.delete(urlCache.keys().next().value)
  return res
}

function waitEvent(el, evt, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => { el.removeEventListener(evt, done); resolve(false) }, ms)
    const done = () => { clearTimeout(t); el.removeEventListener(evt, done); resolve(true) }
    el.addEventListener(evt, done)
  })
}

// resolve + load this track onto the standby element; ready=true means swapping is instant
export async function standbyLoad(track) {
  const seq = ++loadSeq
  const res = await resolveCached(track)
  const url = res?.url || ''
  if (seq !== loadSeq) return { url, res, ready: false, stale: true }
  const el = audio === a ? b : a
  if (standbyId !== track.id) {
    standbyId = track.id
    el.src = url
    el.load()
    await waitEvent(el, 'canplay', 4000)
  }
  if (seq !== loadSeq) return { url, res, ready: false, stale: true }
  return { url, res, ready: standbyId === track.id && !el.error }
}

// swap the loaded standby element in — returns true when the track was preloaded
export function takeover(trackId) {
  if (standbyId !== trackId) return false
  const old = a
  a = a === audio ? b : a
  b = old
  standbyId = null
  audio = a
  emit()
  return true
}

export function standbyHolds(trackId) {
  return standbyId === trackId
}
