import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import Sidebar from './components/Sidebar'
import MobileNav from './components/MobileNav'
import PlayerBar from './components/PlayerBar'
import { PlaybackTimecode } from './components/PlaybackUI'
import Home from './components/Home'
import SearchOverlay from './components/SearchOverlay'
import Library from './components/Library'
import QueuePanel from './components/QueuePanel'
import LyricsView from './components/LyricsView'
import Settings from './components/Settings'
import Rooms from './components/Rooms'
import ArtistView from './components/ArtistView'
import AlbumView from './components/AlbumView'
import TrackContextMenu from './components/TrackContextMenu'
import MobileShell from './components/MobileShell'
import BackgroundGradient from './components/BackgroundGradient'
import AuthScreen from './components/AuthScreen'
import * as I from './components/icons'
import { audio, subscribe, getTick, resolveCached, hasCachedUrl, standbyLoad, standbyHolds, takeover, setVolume as setAudioVolume, addListener, removeListener, markStreamFailed, snapshotAudioState } from './audio'

const AppCtx = createContext(null)
export const useApp = () => useContext(AppCtx)

// the shim marks the body before React boots; on desktop the class is absent.
// also treat narrow touch viewports (phone browsers) as mobile
const IS_MOBILE = document.body.classList.contains('mobile') || (
  window.matchMedia?.('(max-width: 768px)').matches &&
  window.matchMedia?.('(pointer: coarse)').matches
)

function SessionRoot() {
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState({ account: null, accounts: [], hasAccounts: false })
  const [account, setAccount] = useState(null)
  const [cloudSession, setCloudSession] = useState(null)
  const [guest, setGuest] = useState(false)

  useEffect(() => {
    let alive = true
    const done = () => { if (alive) setReady(true) }
    if (!window.polaris.account) { done(); return }
    window.polaris.account.status().then((s) => {
      if (!alive) return
      setStatus(s)
      setAccount(s.account || null)
      setReady(true)
    }).catch(() => { if (alive) setReady(true) })
    // a persisted cloud session (polaris-connect.json refreshed at boot) skips
    // the sign-in screen entirely — auto-reconnect without retyping the password
    window.polaris.sync.status().then((s) => {
      if (!alive) return
      if (s?.user) setCloudSession(s.user)
      setReady(true)
    }).catch(() => { if (alive) setReady(true) })
    return () => { alive = false }
  }, [])

  const changeAccount = useCallback((next) => {
    setGuest(false)
    if (!next) { setAccount(null); setCloudSession(null); return }
    if (next.username) { setCloudSession(next); setAccount(null); return }
    setAccount(next)
    setStatus((s) => ({ ...s, account: next, hasAccounts: true }))
  }, [])

  if (!ready) return <div className="session-loading"><span className="spin" /></div>
  if (!window.polaris.account || guest || account || cloudSession) {
    return <App account={account} onAccountChange={changeAccount} />
  }
  return <AuthScreen status={status} onAccountChange={changeAccount} onGuest={() => setGuest(true)} />
}

function App({ account, onAccountChange }) {
  const [view, setViewState] = useState('home')
  const [searchOpen, setSearchOpenState] = useState(false)
  const [panel, setPanel] = useState(null)
  const queueOpen = panel === 'queue'
  const lyricsOpen = panel === 'lyrics'
  const [queue, setQueue] = useState([])
  const [current, setCurrent] = useState(null)
  const [playing, setPlaying] = useState(false)
  const [resolving, setResolving] = useState(false)
  const [volume, setVolume] = useState(0.8)
  const [volFlash, setVolFlash] = useState(0)
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState('off') // off | all | one
  const [liked, setLiked] = useState([])
  const [playlists, setPlaylists] = useState([])
  // stays false until the first cloud pull settles — blocks the debounced
  // push from PUTting empty local state over a non-empty cloud library
  const pulledRef = useRef(false)
  const [history, setHistory] = useState([])
  const [settings, setSettings] = useState(null)
  const [room, setRoom] = useState(null)
  const [toast, setToast] = useState(null)
  const [trackMenu, setTrackMenu] = useState(null)
  const [artistView, setArtistView] = useState(null)
  const [albumView, setAlbumView] = useState(null)
  const [syncAccount, setSyncAccount] = useState(null)
  const [syncConnected, setSyncConnected] = useState(false)
  const [syncDevices, setSyncDevices] = useState([])

  const queueRef = useRef(queue); queueRef.current = queue
  const currentRef = useRef(current); currentRef.current = current
  const shuffleRef = useRef(shuffle); shuffleRef.current = shuffle
  const repeatRef = useRef(repeat); repeatRef.current = repeat
  const roomRef = useRef(room); roomRef.current = room
  const playingRef = useRef(playing); playingRef.current = playing
  const historyRef = useRef(history); historyRef.current = history
  const settingsRef = useRef(settings); settingsRef.current = settings
  const cloudSettingsRef = useRef(false)
  const freshRetryRef = useRef(null)
  const playSeqRef = useRef(0)
  const toastTimer = useRef(null)
  // stream-death guard: per-track retry budget + a session-wide failure
  // window so a broken backend can never turn into an endless retry loop
  const retryBudgetRef = useRef({ id: null, tries: 0, lastTry: 0 })
  const failWindowRef = useRef([])
  const STREAM_RETRY_MAX = 2
  const STREAM_RETRY_COOLDOWN = 5000
  // similar-song radio: rotating seed list + session-wide dedupe
  const radioRotationRef = useRef({ list: [], i: 0 })
  const radioSeenRef = useRef(new Set())
  const radioBusyRef = useRef(false)
  // connect sync: connected flag + last state push timestamp
  const syncConnectedRef = useRef(false); syncConnectedRef.current = syncConnected
  const lastSyncPushRef = useRef(0)

  const setView = useCallback((next) => {
    setPanel(null)
    setSearchOpenState(false)
    setViewState(next)
  }, [])

  const setSearchOpen = useCallback((open) => {
    setSearchOpenState(open)
    if (open) setPanel(null)
  }, [])

  const setQueueOpen = useCallback((open) => {
    setSearchOpenState(false)
    setPanel(open ? 'queue' : null)
  }, [])

  const setLyricsOpen = useCallback((open) => {
    setSearchOpenState(false)
    setPanel(open ? 'lyrics' : null)
  }, [])

  const toggleQueue = useCallback(() => {
    setSearchOpenState(false)
    setPanel((p) => p === 'queue' ? null : 'queue')
  }, [])

  const toggleLyrics = useCallback(() => {
    setSearchOpenState(false)
    setPanel((p) => p === 'lyrics' ? null : 'lyrics')
  }, [])

  const notify = useCallback((msg) => {
    setToast(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3200)
  }, [])

  const persist = useCallback((data) => {
    window.polaris.library.set(data)
  }, [])

  // ---- load persisted state ----
  useEffect(() => {
    (async () => {
      try {
        const [lib, st, info] = await Promise.all([
          window.polaris.library.get(),
          window.polaris.settings.get(),
          window.polaris.app.info()
        ])
        setLiked(lib.liked || [])
        setPlaylists(lib.playlists || [])
        setHistory(lib.history || [])
        setSettings(st)
        if (st.playbackContext === 'resume' && lib.resumeQueue?.length) {
          setQueue(lib.resumeQueue)
        }
      } catch (e) { console.error(e) }
    })()
  }, [])

  // persist liked/playlists/history (debounced)
  useEffect(() => {
    const t = setTimeout(() => {
      window.polaris.library.get().then((lib) => {
        persist({ ...lib, liked, playlists, history })
      }).catch(() => {})
    }, 400)
    return () => clearTimeout(t)
  }, [liked, playlists, history])

  // persist queue for resume
  useEffect(() => {
    const t = setTimeout(() => {
      window.polaris.library.get().then((lib) => {
        persist({ ...lib, resumeQueue: queue.slice(0, 50), resumeTrack: current, resumePos: getTick().position })
      }).catch(() => {})
    }, 800)
    return () => clearTimeout(t)
  }, [queue, current])

  // ---- theme: apply on boot and on every settings change ----
  useEffect(() => {
    document.body.dataset.theme = settings?.appearance?.themeId || ''
  }, [settings?.appearance?.themeId])

  // ---- audio events ----
  useEffect(() => {
    const onEnded = () => {
      const r = repeatRef.current
      if (r === 'one') { audio.currentTime = 0; audio.play().catch(() => {}) }
      else playNext(true)
    }
    const onErr = () => {
      const cur = currentRef.current
      if (!cur) return
      const errMsg = audio.error?.message || (audio.error?.code ? `media error ${audio.error.code}` : 'unknown media error')
      const now = Date.now()
      // session window: three dead streams in a minute means something is
      // wrong upstream — stop and say the real error instead of looping
      failWindowRef.current = failWindowRef.current.filter((t) => now - t < 60000)
      failWindowRef.current.push(now)
      if (failWindowRef.current.length >= 3) {
        failWindowRef.current = []
        notify(`playback stopped — ${errMsg}`)
        setPlaying(false)
        return
      }
      const budget = retryBudgetRef.current
      const sameTrack = budget.id === cur.id
      if (sameTrack && now - budget.lastTry < STREAM_RETRY_COOLDOWN) {
        notify(`stream failed — ${errMsg}`)
        setPlaying(false)
        return
      }
      if (sameTrack && budget.tries >= STREAM_RETRY_MAX) {
        notify(`couldn't play "${cur.title}" — ${errMsg}`)
        setPlaying(false)
        return
      }
      markStreamFailed(cur)
      budget.id = cur.id
      budget.tries = sameTrack ? budget.tries + 1 : 1
      budget.lastTry = now
      const s = snapshotAudioState().active
      console.log(`[polaris] <audio> error: src=${s.src} networkState=${s.networkState} readyState=${s.readyState} error=${s.errorCode} ${s.errorName || ''}${s.errorMessage ? ` (${s.errorMessage})` : ''}`)
      notify(`stream died — resolving a fresh one · ${s.errorName || `error ${s.errorCode}`} net=${s.networkState} ready=${s.readyState}`)
      playTrack(cur, { fresh: true })
    }
    addListener('ended', onEnded)
    addListener('error', onErr)
    return () => {
      removeListener('ended', onEnded)
      removeListener('error', onErr)
    }
  }, [])

  // ---- discord rpc presence ----
  useEffect(() => {
    if (!settings?.integrations?.discordRpc) return
    window.polaris.rpc.activity({
      title: current?.title || '',
      artist: current?.artist || '',
      album: current?.album || '',
      thumb: current?.thumb || '',
      playing,
      position: getTick().position,
      duration: getTick().duration || Number(current?.seconds) || Number(current?.duration) || 0
    })
  }, [current, playing, settings?.integrations?.discordRpc])

  const recordPlay = useCallback((t) => {
    const item = { track: { id: t.id, title: t.title, artist: t.artist, thumb: t.thumb, duration: t.duration }, at: Date.now() }
    const next = [item, ...historyRef.current.filter((x) => x.track?.id !== t.id)].slice(0, 300)
    historyRef.current = next
    setHistory(next)
  }, [])

  const broadcast = useCallback((action) => {
    if (roomRef.current) window.polaris.room.action(action)
  }, [])

  // warm the next streams while the current one plays — standby element gets
  // the media loaded, and the URLs for the two after land in cache. All of it
  // runs at low priority: a user tap always jumps ahead of this work.
  const prefetchNext = useCallback(() => {
    const q = queueRef.current
    const cur = currentRef.current
    if (!q.length || !cur) return
    const idx = q.findIndex((t) => t.id === cur.id)
    const next = shuffleRef.current ? q[Math.floor(Math.random() * q.length)] : q[(idx + 1) % q.length]
    if (next && next.id !== cur.id && !standbyHolds(next.id)) standbyLoad(next, { priority: 'low' }).catch(() => {})
    if (!shuffleRef.current && q.length > 2) {
      const after = q[(idx + 2) % q.length]
      if (after && after.id !== cur.id && after.id !== next?.id) resolveCached(after, { priority: 'low' }).catch(() => {})
    }
    if (!shuffleRef.current && q.length > 3) {
      const after2 = q[(idx + 3) % q.length]
      if (after2 && after2.id !== cur.id && after2.id !== next?.id) resolveCached(after2, { priority: 'low' }).catch(() => {})
    }
  }, [])

  // list pre-warming: opening a playlist/album/mix resolves its first few
  // uncached tracks in the background so tapping one starts fast. Small cap,
  // 8s cooldown between bursts so the VM never sees a warm-up stampede.
  const lastWarmAt = useRef(0)
  const prewarm = useCallback((tracks, n = 3) => {
    const list = Array.isArray(tracks) ? tracks.filter((t) => t?.id) : []
    if (!list.length) return
    const now = Date.now()
    if (now - lastWarmAt.current < 8000) return
    lastWarmAt.current = now
    const targets = []
    for (const t of list) {
      if (!hasCachedUrl(t)) targets.push(t)
      if (targets.length >= n) break
    }
    targets.forEach((t) => resolveCached(t, { priority: 'low' }).catch(() => {}))
  }, [])

  // similar-song radio: keeps the queue topped up by appending tracks related
  // to what's been played. Seeds rotate through recent history so the stream
  // keeps varying instead of replaying the same "Up next" page.
  const refillRadio = useCallback(async () => {
    if (!settingsRef.current?.autoplaySimilar) return
    if (radioBusyRef.current) return
    const q = queueRef.current
    if (q.length > 400) return
    const cur = currentRef.current
    if (!cur?.id) return

    const idx = q.findIndex((t) => t.id === cur.id)
    const upcoming = idx < 0 ? q.length : q.length - idx - 1
    if (upcoming >= 4) return

    const rot = radioRotationRef.current
    if (!rot.list.some((t) => t.id === cur.id)) {
      rot.list = [cur, ...rot.list.filter((t) => t.id !== cur.id)].slice(0, 10)
      rot.i = 0
    }
    const seed = rot.list[rot.i % rot.list.length] || cur
    rot.i = (rot.i + 1) % Math.max(1, rot.list.length)

    radioBusyRef.current = true
    try {
      const related = await window.polaris.related(seed.id, 12)
      radioSeenRef.current.add(seed.id)
      const have = new Set(queueRef.current.map((t) => t.id))
      const fresh = related.filter((t) => t?.id && !radioSeenRef.current.has(t.id) && !have.has(t.id))
      fresh.forEach((t) => radioSeenRef.current.add(t.id))
      if (fresh.length) setQueue((qq) => [...qq, ...fresh])
    } catch {
      // network hiccup — the next near-end tick or track start retries
    } finally {
      radioBusyRef.current = false
    }
  }, [])

  useEffect(() => { prefetchNext() }, [prefetchNext, current?.id, queue, shuffle])
  useEffect(() => subscribe(() => {
    const { position, duration } = getTick()
    if (duration > 0 && duration - position <= 30) { prefetchNext(); refillRadio() }
  }), [prefetchNext, refillRadio])

  // ---- player controls ----
  const playTrack = useCallback(async (track, opts = {}) => {
    // optimistic UI: current + playing flip instantly, stream resolves behind it
    const prev = currentRef.current
    if (track.id !== prev?.id) freshRetryRef.current = null
    // played tracks leave the active up-next queue the moment the next one
    // starts — they live on in history (recordPlay), never in the queue
    if (prev && prev.id !== track.id) {
      setQueue((q) => (q.some((t) => t.id === prev.id) ? q.filter((t) => t.id !== prev.id) : q))
    }
    const playSeq = ++playSeqRef.current
    setCurrent(track)
    setPlaying(true)
    setResolving(true)
    try {
      const { url, res } = await standbyLoad(track, { fresh: !!opts.fresh })
      if (playSeq !== playSeqRef.current) return
      const t = { ...track, ...(res?.track || {}), streamId: track.id }
      setCurrent(t)
      if (!takeover(track.id)) {
        audio.pause()
        audio.currentTime = 0
        audio.src = url
      }
      await audio.play().catch(() => {})
      freshRetryRef.current = null
      retryBudgetRef.current = { id: null, tries: 0, lastTry: 0 }
      failWindowRef.current = []
      recordPlay(t)
      if (opts.addToQueue) {
        setQueue((q) => [...q, t])
      }
      if (roomRef.current) {
        broadcast({ kind: 'track', track: t })
      }
      try { await window.polaris.streamCache(t.id, url) } catch {}
      prefetchNext()
      refillRadio()
    } catch (e) {
      setPlaying(false)
      notify('could not resolve stream: ' + e.message)
    } finally {
      if (playSeq === playSeqRef.current) setResolving(false)
    }
  }, [prefetchNext, recordPlay, refillRadio])

  const playQueueAt = useCallback(async (i) => {
    const q = queueRef.current
    if (!q[i]) return
    playTrack(q[i], { queueIndex: i })
  }, [playTrack])

  const playNext = useCallback((auto = false) => {
    const q = queueRef.current
    const cur = currentRef.current
    if (!q.length) { setPlaying(false); return }
    let idx = q.findIndex((t) => t.id === cur?.id)
    if (idx < 0) idx = 0
    let next
    if (shuffleRef.current) {
      next = q[Math.floor(Math.random() * q.length)]
    } else {
      next = q[(idx + 1) % q.length]
      if (repeatRef.current === 'off' && idx + 1 >= q.length) {
        // radio mode: top the queue up with similar songs, then keep rolling
        refillRadio().then(() => {
          const qq = queueRef.current
          const ni = qq.findIndex((t) => t.id === cur?.id)
          const nxt = ni >= 0 ? qq[ni + 1] : undefined
          if (nxt) playTrack(nxt)
          else setPlaying(false)
        })
        return
      }
    }
    if (next && (!cur || next.id !== cur.id || repeatRef.current === 'all')) playTrack(next)
    else if (next && next.id === cur.id) { audio.currentTime = 0; audio.play() }
  }, [playTrack, refillRadio])

  const playPrev = useCallback(() => {
    const q = queueRef.current
    const cur = currentRef.current
    if (audio.currentTime > 4) { audio.currentTime = 0; return }
    let idx = q.findIndex((t) => t.id === cur?.id)
    if (idx > 0) playTrack(q[idx - 1])
    else if (idx === 0) { audio.currentTime = 0 }
  }, [playTrack])

  const togglePlay = useCallback(() => {
    if (!currentRef.current) {
      if (queueRef.current.length) { playTrack(queueRef.current[0]); return }
      return
    }
    if (playingRef.current) {
      audio.pause()
      setPlaying(false)
      broadcast({ kind: 'pause' })
    } else {
      audio.play().catch(() => {})
      setPlaying(true)
      broadcast({ kind: 'play' })
    }
  }, [])

  const seek = useCallback((t) => {
    audio.currentTime = t
    broadcast({ kind: 'seek', position: t })
  }, [])

  const volumeRef = useRef(volume); volumeRef.current = volume
  const changeVolume = useCallback((v) => {
    const nv = Math.min(1, Math.max(0, v))
    setAudioVolume(nv)
    setVolume(nv)
    setVolFlash(Date.now())
  }, [])

  const toggleLike = useCallback((track) => {
    setLiked((l) => {
      const has = l.some((t) => t.id === track.id)
      return has ? l.filter((t) => t.id !== track.id) : [track, ...l]
    })
  }, [])

  const addToQueue = useCallback((tracks) => {
    setQueue((q) => [...q, ...(Array.isArray(tracks) ? tracks : [tracks])])
    notify('added to queue')
  }, [notify])

  const addToQueueNext = useCallback((tracks) => {
    const list = Array.isArray(tracks) ? tracks : [tracks]
    setQueue((q) => {
      const cur = currentRef.current
      const idx = cur ? q.findIndex((t) => t.id === cur.id) : -1
      const at = idx >= 0 ? idx + 1 : 0
      const copy = [...q]
      copy.splice(at, 0, ...list)
      return copy
    })
    notify('playing next')
  }, [notify])

  const playFromSearch = useCallback(async (track, all) => {
    if (all) setQueue(all)
    else setQueue((q) => (q.some((t) => t.id === track.id) ? q : [...q, track]))
    await playTrack(track)
  }, [playTrack])

  // warm the stream URL on hover so the click that follows resolves instantly
  const preheat = useCallback((t) => { if (t?.id) resolveCached(t).catch(() => {}) }, [])

  const removeFromQueue = useCallback((i) => {
    setQueue((q) => q.filter((_, j) => j !== i))
  }, [])

  const moveInQueue = useCallback((from, to) => {
    setQueue((q) => {
      if (from < 0 || to < 0 || from >= q.length || to >= q.length || from === to) return q
      const copy = [...q]
      const [t] = copy.splice(from, 1)
      copy.splice(to, 0, t)
      return copy
    })
  }, [])

  const clearQueue = useCallback(() => setQueue([]), [])

  const createPlaylist = useCallback((name) => {
    const p = { id: 'pl' + Math.random().toString(36).slice(2, 8), name, tracks: [], created: Date.now() }
    setPlaylists((pl) => [p, ...pl])
    return p
  }, [])

  const addToPlaylist = useCallback((pid, track) => {
    setPlaylists((pl) => pl.map((p) => p.id === pid ? { ...p, tracks: [...p.tracks.filter((t) => t.id !== track.id), track] } : p))
  }, [])

  const removeFromPlaylist = useCallback((pid, trackId) => {
    setPlaylists((pl) => pl.map((p) => p.id === pid ? { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) } : p))
  }, [])

  const deletePlaylist = useCallback((pid) => {
    setPlaylists((pl) => pl.filter((p) => p.id !== pid))
  }, [])

  // ---- room events ----
  useEffect(() => {
    const off = window.polaris.onEvent('room:update', (info) => {
      setRoom(info)
      if (info && !info.joined && info.code) notify(`room ${info.code} live on port ${info.port}`)
      if (info?.joined) notify(`joined room ${info.code}`)
    })
    const offClosed = window.polaris.onEvent('room:update', (info) => {
      if (info?.closed) { setRoom(null); notify('host closed the room') }
    })
    return () => { off(); offClosed() }
  }, [])

  // push live playback state to the room server (host side) for remote controllers
  useEffect(() => {
    if (!room?.hosting) return
    window.polaris.room.state({ current, playing, position: getTick().position, queue }).catch(() => {})
  }, [current, playing, queue, room?.hosting])

  // position-only pushes, throttled — remote seek sync without hammering IPC
  useEffect(() => {
    if (!room?.hosting) return
    let last = 0
    const push = () => {
      const now = Date.now()
      if (now - last < 2000) return
      last = now
      window.polaris.room.state({ position: getTick().position }).catch(() => {})
    }
    const un = subscribe(push)
    return un
  }, [room?.hosting])

  // room actions from peers (joined clients)
  useEffect(() => {
    const off = window.polaris.onEvent('room:action', (action) => {
      if (!roomRef.current) return
      const a = action
      if (!a) return
      switch (a.kind) {
        case 'play': audio.play().catch(() => {}); setPlaying(true); break
        case 'pause': audio.pause(); setPlaying(false); break
        case 'seek': audio.currentTime = a.position || 0; break
        case 'next': playNext(false); break
        case 'prev': playPrev(); break
        case 'volume': if (typeof a.level === 'number') changeVolume(a.level); break
        case 'track': {
          const t = a.track
          if (!t) return
          setCurrent(t)
          setPlaying(true)
          const base = roomBase(roomRef.current)
          fetch(`${base}/stream/${encodeURIComponent(t.streamId || t.id)}`)
            .then((r) => r.json())
            .then((s) => { audio.src = s.url; audio.play().catch(() => {}) })
            .catch(async () => {
              const res = await window.polaris.resolve(t.id, t.url).catch(() => null)
              if (res) { audio.src = res.url; audio.play().catch(() => {}) }
            })
          break
        }
        case 'add': if (a.track) setQueue((q) => (q.some((x) => x.id === a.track.id) ? q : [...q, a.track])); break
        case 'remove': if (a.trackId) setQueue((q) => q.filter((x) => x.id !== a.trackId)); break
        case 'clearQueue': setQueue([]); break
      }
    })
    return () => off()
  }, [])

  // ---- windows media keys + in-app volume hotkeys ----
  useEffect(() => {
    const off = window.polaris.onEvent('media:key', (k) => {
      switch (k) {
        case 'VolumeUp': changeVolume(volumeRef.current + 0.05); break
        case 'VolumeDown': changeVolume(volumeRef.current - 0.05); break
        case 'VolumeMute': changeVolume(volumeRef.current > 0 ? 0 : 0.8); break
        case 'MediaPlayPause': togglePlay(); break
        case 'MediaNextTrack': playNext(false); break
        case 'MediaPreviousTrack': playPrev(); break
      }
    })
    const onDelta = (e) => changeVolume(volumeRef.current + e.detail)
    window.addEventListener('polaris:volume-delta', onDelta)
    return () => { off(); window.removeEventListener('polaris:volume-delta', onDelta) }
  }, [])

  // ---- miniplayer commands ----
  useEffect(() => {
    const off = window.polaris.onEvent('mini:command', (cmd) => {
      switch (cmd) {
        case 'play': togglePlay(); break
        case 'pause': togglePlay(); break
        case 'next': playNext(false); break
        case 'prev': playPrev(); break
        case 'like': if (currentRef.current) toggleLike(currentRef.current); break
      }
    })
    return () => off()
  }, [])

  // ---- push state to miniplayer ----
  useEffect(() => {
    window.polaris.mini.state({
      current: current ? { id: current.id, title: current.title, artist: current.artist, thumb: current.thumb, explicit: current.explicit } : null,
      playing,
      liked: liked.some((t) => t.id === current?.id)
    }).catch(() => {})
  }, [current, playing, liked])

  const hostRoom = useCallback(async (name) => {
    const info = await window.polaris.room.host(name)
    setRoom((r) => ({ ...r, ...info, hosting: true, joined: false }))
    return info
  }, [])

  const roomBase = (r) => {
    const scheme = r?.scheme === 'https' ? 'https://' : 'http://'
    const port = r?.port ? ':' + r.port : ''
    return scheme + r.host + port
  }

  const joinRoom = useCallback(async (host, port, code, name) => {
    const info = await window.polaris.room.join(host, port, code, name)
    if (!info) { notify('could not join — wrong code or host unreachable'); return null }
    setRoom((r) => ({ ...r, ...info, joined: true, hosting: false }))
    if (info.current) {
      setCurrent(info.current)
      setPlaying(!!info.playing)
      fetch(`${roomBase(info)}/stream/${encodeURIComponent(info.current.streamId || info.current.id)}`)
        .then((r) => r.json())
        .then((s) => { audio.src = s.url; audio.currentTime = info.position || 0; if (info.playing) audio.play().catch(() => {}) })
        .catch(() => {})
    }
    return info
  }, [])

  const joinByUrl = useCallback(async (url, code, name) => {
    const info = await window.polaris.room.joinUrl(url, code, name)
    if (!info) { notify('could not join — bad link or host offline'); return null }
    setRoom((r) => ({ ...r, ...info, joined: true, hosting: false }))
    if (info.current) {
      setCurrent(info.current)
      setPlaying(!!info.playing)
      fetch(`${roomBase(info)}/stream/${encodeURIComponent(info.current.streamId || info.current.id)}`)
        .then((r) => r.json())
        .then((s) => { audio.src = s.url; audio.currentTime = info.position || 0; if (info.playing) audio.play().catch(() => {}) })
        .catch(() => {})
    }
    return info
  }, [])

  const leaveRoom = useCallback(async () => {
    await window.polaris.room.leave()
    setRoom(null)
  }, [])

  const updateSettings = useCallback((patch) => {
    setSettings((s) => {
      const next = { ...(s || {}), ...patch }
      window.polaris.settings.set(next).catch(() => {})
      return next
    })
  }, [])

  const openArtist = useCallback((name, thumb) => {
    setArtistView({ name, thumb })
    setView('artist')
  }, [])

  const openAlbum = useCallback((album) => {
    setAlbumView({ album, from: artistView ? 'artist' : 'home' })
    setView('album')
  }, [artistView])

  const openTrackMenu = useCallback((track, x, y) => {
    if (track) setTrackMenu({ track, x, y })
  }, [])

  // ---- polaris connect: account + device sync ----
  const connectLogin = useCallback(async (username, password) => {
    const user = await window.polaris.sync.login(username, password)
    return user
  }, [])

  const connectRegister = useCallback(async (username, password) => {
    const user = await window.polaris.sync.register(username, password)
    return user
  }, [])

  const connectLogout = useCallback(async () => {
    await window.polaris.sync.logout()
    setSyncAccount(null)
    setSyncDevices([])
    setSyncConnected(false)
  }, [])

  const transferDevice = useCallback(async (deviceId) => {
    await window.polaris.sync.transfer(deviceId, Math.round(getTick().position * 1000))
  }, [])

  // push playback state to the sync hub: on pause / track change, and on a
  // slow tick (10-15 s) so remote devices track the position
  const pushSyncState = useCallback((force = false) => {
    if (!syncConnectedRef.current) return
    const tick = getTick()
    const now = Date.now()
    if (!force && now - lastSyncPushRef.current < 10000) return
    lastSyncPushRef.current = now
    window.polaris.sync.state({
      currentTrack: currentRef.current ? { id: currentRef.current.id, title: currentRef.current.title, artist: currentRef.current.artist, thumb: currentRef.current.thumb, duration: currentRef.current.duration, seconds: currentRef.current.seconds, url: currentRef.current.url, source: currentRef.current.source, explicit: currentRef.current.explicit } : null,
      queue: queueRef.current.slice(0, 100).map((t) => ({ id: t.id, title: t.title, artist: t.artist, thumb: t.thumb, duration: t.duration, seconds: t.seconds, url: t.url, source: t.source, explicit: t.explicit })),
      positionMs: Math.round(tick.position * 1000),
      isPlaying: playingRef.current,
      volume: volumeRef.current
    }).catch(() => {})
  }, [])

  useEffect(() => {
    const offStatus = window.polaris.onEvent('sync:status', (s) => {
      if (s?.user) setSyncAccount(s.user)
      setSyncConnected(!!s?.connected)
    })
    const offDevices = window.polaris.onEvent('sync:devices', (list) => setSyncDevices(list || []))
    const offAccount = window.polaris.onEvent('sync:account', (user) => setSyncAccount(user))
    window.polaris.sync.status().then((s) => {
      if (s?.user) {
        setSyncAccount(s.user)
        // one cloud settings pull per session: adopt the cloud theme when
        // this device never picked one — local choice always wins
        if (!cloudSettingsRef.current) {
          cloudSettingsRef.current = true
          window.polaris.sync.api('GET', '/me/settings').then((r) => {
            const cloudTheme = (r?.data?.settings ?? r?.settings)?.appearance?.themeId
            if (cloudTheme && !settingsRef.current?.appearance?.themeId) {
              updateSettings({ appearance: { ...(settingsRef.current?.appearance || {}), themeId: cloudTheme } })
            }
          }).catch(() => {})
        }
      }
      setSyncConnected(!!s?.connected)
    }).catch(() => {})
    return () => { offStatus(); offDevices(); offAccount() }
  }, [updateSettings])

  // commands from other devices (Spotify Connect style)
  useEffect(() => {
    const off = window.polaris.onEvent('sync:command', async (cmd) => {
      if (!cmd) return
      switch (cmd.kind) {
        case 'play': if (currentRef.current) { audio.play().catch(() => {}); setPlaying(true) } break
        case 'pause': audio.pause(); setPlaying(false); break
        case 'seek': if (typeof cmd.positionMs === 'number') { audio.currentTime = cmd.positionMs / 1000 } break
        case 'next': playNext(false); break
        case 'prev': playPrev(); break
        case 'set_volume': if (typeof cmd.volume === 'number') changeVolume(cmd.volume); break
        case 'set_queue': if (Array.isArray(cmd.queue)) setQueue(cmd.queue); break
        case 'play_track': {
          if (!cmd.track) break
          if (Array.isArray(cmd.queue)) setQueue(cmd.queue)
          await playTrack(cmd.track)
          if (typeof cmd.positionMs === 'number') audio.currentTime = cmd.positionMs / 1000
          break
        }
        case 'play_at': {
          // playback transferred to this device — resume at the exact position
          if (!cmd.track) break
          if (Array.isArray(cmd.queue)) setQueue(cmd.queue)
          await playTrack(cmd.track)
          if (typeof cmd.positionMs === 'number') audio.currentTime = cmd.positionMs / 1000
          audio.play().catch(() => {})
          break
        }
      }
    })
    return () => off()
  }, [playNext, playPrev, playTrack, changeVolume])

  // slow tick push + forced pushes on track change / pause
  useEffect(() => {
    const un = subscribe(() => pushSyncState())
    return un
  }, [pushSyncState])
  useEffect(() => {
    if (current?.id || playing === false) pushSyncState(true)
  }, [current?.id, playing])

  // queue edits (add/remove/reorder/autopopulate) push to the sync hub
  // immediately — remote devices see the new up-next right away, not on the
  // next near-end or slow tick
  useEffect(() => {
    if (!syncConnectedRef.current) return
    const t = setTimeout(() => pushSyncState(true), 300)
    return () => clearTimeout(t)
  }, [queue])

  // sync liked + playlists to the account backend (debounced, full-list push)
  useEffect(() => {
    if (!syncConnected) return
    const t = setTimeout(() => {
      if (!pulledRef.current) return
      window.polaris.sync.api('PUT', '/me/liked', { tracks: liked }).catch(() => {})
      window.polaris.sync.api('PUT', '/me/playlists', { playlists }).catch(() => {})
    }, 3000)
    return () => clearTimeout(t)
  }, [liked, playlists, syncConnected])

  // pull liked + playlists once after connecting, merge into local state.
  // desktop IPC wraps replies as {ok, data}; the mobile shim returns raw json —
  // normalize both, and gate on the account so a REST-only login still pulls.
  useEffect(() => {
    if (!syncAccount?.id) return
    let done = 0
    const finish = () => { if (++done === 2) pulledRef.current = true }
    window.polaris.sync.api('GET', '/me/liked').then((r) => {
      const tracks = r?.data?.tracks ?? r?.tracks
      if (r?.ok !== false && Array.isArray(tracks)) {
        const remote = tracks
        setLiked((local) => {
          const merged = [...local]
          for (const t of remote) if (!merged.some((x) => x.id === t.id)) merged.push(t)
          return merged
        })
      }
    }).catch(() => {}).finally(finish)
    window.polaris.sync.api('GET', '/me/playlists').then((r) => {
      const playlistsRemote = r?.data?.playlists ?? r?.playlists
      if (r?.ok !== false && Array.isArray(playlistsRemote) && playlistsRemote.length) {
        setPlaylists((local) => {
          const merged = [...local]
          for (const p of playlistsRemote) {
            const i = merged.findIndex((x) => x.id === p.id)
            if (i >= 0) merged[i] = p
            else merged.unshift(p)
          }
          return merged
        })
      }
    }).catch(() => {}).finally(finish)
  }, [syncAccount?.id])

  const api = {
    view, setView,
    searchOpen, setSearchOpen,
    queueOpen, setQueueOpen, toggleQueue,
    lyricsOpen, setLyricsOpen, toggleLyrics,
    panel,
    queue, setQueue,
    current, playing, resolving,
    volume, volFlash, shuffle, repeat,
    liked, playlists, history, settings, room, toast,
    account, onAccountChange,
    notify,
    playTrack, playQueueAt, playNext, playPrev, togglePlay, seek, changeVolume,
    toggleLike, addToQueue, addToQueueNext, playFromSearch, preheat, prewarm, removeFromQueue, moveInQueue, clearQueue,
    createPlaylist, addToPlaylist, removeFromPlaylist, deletePlaylist,
    setShuffle, setRepeat,
    hostRoom, joinRoom, joinByUrl, leaveRoom,
    broadcast,
    openArtist,
    openAlbum,
    closeAlbum: () => setAlbumView(null),
    openTrackMenu,
    setSettings: updateSettings,
    syncAccount, syncConnected, syncDevices,
    connectLogin, connectRegister, connectLogout, transferDevice
  }

  if (IS_MOBILE) {
    return (
      <AppCtx.Provider value={api}>
        <div className="app m-app">
          <BackgroundGradient />
          <MobileShell />
          {queueOpen && <QueuePanel />}
          {lyricsOpen && <LyricsView overlay />}
          <TrackContextMenu menu={trackMenu} onClose={() => setTrackMenu(null)} />
          {toast && <div className="toast">{toast}</div>}
        </div>
      </AppCtx.Provider>
    )
  }

  return (
    <AppCtx.Provider value={api}>
      <div className="app">
        <BackgroundGradient />
        <TitleBar />
        <div className="body">
          {!IS_MOBILE && <Sidebar />}
          <main className="content" key={view}>
            {view === 'home' && <Home />}
            {view === 'search' && <div className="search-page">
              <div className="section-title">
                <div className="section-head">
                  <span className="section-icon blue"><I.Search size={18} /></span>
                  <h2>Search</h2>
                </div>
              </div>
              <p className="dim">Tap the magnifying glass or press Ctrl+K to search all sources.</p>
            </div>}
            {view === 'library' && <Library />}
            {view === 'settings' && <Settings />}
            {view === 'account' && <Settings initialSection="account" />}
            {view === 'rooms' && <Rooms />}
            {view === 'lyrics' && <LyricsView />}
            {view === 'artist' && artistView && <ArtistView key={artistView.name} artist={artistView} />}
            {view === 'album' && albumView && (
              <AlbumView
                key={albumView.album.id}
                album={albumView.album}
                onBack={() => { setAlbumView(null); setView(artistView ? 'artist' : 'home') }}
              />
            )}
          </main>
        </div>
        {searchOpen && <SearchOverlay />}
        {queueOpen && <QueuePanel />}
        {lyricsOpen && <LyricsView overlay />}
        <PlayerBar />
        <MobileNav />
        <TrackContextMenu menu={trackMenu} onClose={() => setTrackMenu(null)} />
        {toast && <div className="toast">{toast}</div>}
      </div>
    </AppCtx.Provider>
  )
}

function TitleBar() {
  const { playing } = useApp()
  const [info, setInfo] = useState(null)
  useEffect(() => { window.polaris.app.info().then(setInfo).catch(() => {}) }, [])
  return (
    <div className="titlebar">
      <div className="titlebar-left">
        <span className="app-name">Track</span>
        {info?.port ? <span className="port-tag">:{info.port}</span> : null}
      </div>
      <div className="titlebar-right">
        <PlaybackTimecode playing={playing} />
        <button className="winbtn" onClick={() => window.polaris.win.min()}><I.Min size={12} /></button>
        <button className="winbtn" onClick={() => window.polaris.win.max()}><I.Max size={11} /></button>
        <button className="winbtn close" onClick={() => window.polaris.win.close()}><I.X size={12} /></button>
      </div>
    </div>
  )
}

export function fmtTime(s) {
  if (!s || !isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}`
}

// global hotkeys
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    const evt = new CustomEvent('polaris:open-search')
    window.dispatchEvent(evt)
  }
  if (e.code === 'Space' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
    e.preventDefault()
    const evt = new CustomEvent('polaris:toggle-play')
    window.dispatchEvent(evt)
  }
  if (e.ctrlKey && e.code === 'ArrowUp') {
    e.preventDefault()
    window.dispatchEvent(new CustomEvent('polaris:volume-delta', { detail: 0.05 }))
  }
  if (e.ctrlKey && e.code === 'ArrowDown') {
    e.preventDefault()
    window.dispatchEvent(new CustomEvent('polaris:volume-delta', { detail: -0.05 }))
  }
})

import MiniPlayer from './components/MiniPlayer'

// last line of defence: a render crash on mobile (WebView) otherwise shows a
// blank white screen with nothing to read — this paints the error instead
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }
  static getDerivedStateFromError(error) {
    return { error }
  }
  componentDidCatch(error, info) {
    console.error('[polaris] render crash', error, info?.componentStack)
  }
  render() {
    if (this.state.error) {
      return (
        <div className="app-error">
          <div className="app-error-title">Track hit an error</div>
          <pre>{String(this.state.error?.message || this.state.error)}</pre>
          <button onClick={() => window.location.reload()}>Reload</button>
        </div>
      )
    }
    return this.props.children
  }
}

// surface uncaught errors and rejected promises so they are visible in
// WebView consoles (Android remote debugging) and to the error banner
if (!window.__polarisErrorHook) {
  window.__polarisErrorHook = true
  window.addEventListener('error', (e) => {
    console.error('[polaris] uncaught', e.error || e.message)
    const msg = e.error?.message || e.message || 'unknown error'
    if (!document.querySelector('.app-error')) {
      const el = document.createElement('div')
      el.className = 'app-error'
      el.innerHTML = `<div class="app-error-title">Track hit an error</div><pre></pre><button>Reload</button>`
      el.querySelector('pre').textContent = msg
      el.querySelector('button').onclick = () => window.location.reload()
      document.getElementById('root').appendChild(el)
    }
  })
  window.addEventListener('unhandledrejection', (e) => {
    console.error('[polaris] unhandled rejection', e.reason)
  })
}

const isMini = new URLSearchParams(window.location.search).has('mini')
createRoot(document.getElementById('root')).render(isMini ? <MiniPlayer /> : <ErrorBoundary><SessionRoot /></ErrorBoundary>)
