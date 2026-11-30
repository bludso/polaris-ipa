import React, { createContext, useContext, useEffect, useRef, useState, useCallback, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import Sidebar from './components/Sidebar'
import PlayerBar from './components/PlayerBar'
import Home from './components/Home'
import SearchOverlay from './components/SearchOverlay'
import Library from './components/Library'
import QueuePanel from './components/QueuePanel'
import LyricsView from './components/LyricsView'
import Settings from './components/Settings'
import Rooms from './components/Rooms'
import ArtistView from './components/ArtistView'
import BackgroundGradient from './components/BackgroundGradient'
import * as I from './components/icons'
import { audio, subscribe, getTick, resolveCached, standbyLoad, takeover, setVolume as setAudioVolume, addListener, removeListener } from './audio'

const AppCtx = createContext(null)
export const useApp = () => useContext(AppCtx)
export const useAudioTick = () => useSyncExternalStore(subscribe, getTick)

function App() {
  const [view, setView] = useState('home')
  const [searchOpen, setSearchOpen] = useState(false)
  const [queueOpen, setQueueOpen] = useState(false)
  const [lyricsOpen, setLyricsOpen] = useState(false)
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
  const [history, setHistory] = useState([])
  const [settings, setSettings] = useState(null)
  const [room, setRoom] = useState(null)
  const [toast, setToast] = useState(null)
  const [sidebarHidden, setSidebarHidden] = useState(false)
  const [artistView, setArtistView] = useState(null)

  useEffect(() => {
    document.body.classList.toggle('sidebar-hidden', sidebarHidden)
  }, [sidebarHidden])

  const queueRef = useRef(queue); queueRef.current = queue
  const currentRef = useRef(current); currentRef.current = current
  const shuffleRef = useRef(shuffle); shuffleRef.current = shuffle
  const repeatRef = useRef(repeat); repeatRef.current = repeat
  const roomRef = useRef(room); roomRef.current = room
  const playingRef = useRef(playing); playingRef.current = playing
  const toastTimer = useRef(null)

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

  // ---- audio events ----
  useEffect(() => {
    const onEnded = () => {
      const r = repeatRef.current
      if (r === 'one') { audio.currentTime = 0; audio.play().catch(() => {}) }
      else playNext(true)
    }
    const onErr = () => {
      notify('stream died — resolving a fresh one')
      const cur = currentRef.current
      if (cur) playTrack(cur, true)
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
      thumb: current?.thumb || '',
      playing,
      position: getTick().position
    })
  }, [current, playing, settings?.integrations?.discordRpc])

  const recordPlay = useCallback((t) => {
    setHistory((h) => {
      const item = { track: { id: t.id, title: t.title, artist: t.artist, thumb: t.thumb, duration: t.duration }, at: Date.now() }
      return [item, ...h.filter((x) => x.track?.id !== t.id)].slice(0, 300)
    })
  }, [])

  const broadcast = useCallback((action) => {
    if (roomRef.current) window.polaris.room.action(action)
  }, [])

  // warm the next stream while the current one plays — standby element gets the
  // media loaded, and the URL for the one after lands in cache
  const prefetchNext = useCallback(() => {
    const q = queueRef.current
    const cur = currentRef.current
    if (!q.length || !cur) return
    const idx = q.findIndex((t) => t.id === cur.id)
    const next = shuffleRef.current ? q[Math.floor(Math.random() * q.length)] : q[(idx + 1) % q.length]
    if (next && next.id !== cur.id) standbyLoad(next).catch(() => {})
    if (!shuffleRef.current && q.length > 2) {
      const after = q[(idx + 2) % q.length]
      if (after && after.id !== cur.id && after.id !== next?.id) resolveCached(after).catch(() => {})
    }
  }, [])

  // ---- player controls ----
  const playTrack = useCallback(async (track, opts = {}) => {
    // optimistic UI: current + playing flip instantly, stream resolves behind it
    setCurrent(track)
    setPlaying(true)
    setResolving(true)
    try {
      const { url, res, ready } = await standbyLoad(track)
      const t = { ...track, ...(res?.track || {}), streamId: track.id }
      setCurrent(t)
      if (ready) {
        takeover(track.id) // preloaded standby swaps in — zero fetch on switch
      } else {
        audio.pause()
        audio.currentTime = 0
        audio.src = url
      }
      await audio.play().catch(() => {})
      recordPlay(t)
      if (opts.addToQueue) {
        setQueue((q) => [...q, t])
      }
      if (roomRef.current) {
        broadcast({ kind: 'track', track: t })
      }
      try { await window.polaris.streamCache(t.id, url) } catch {}
      prefetchNext()
    } catch (e) {
      setPlaying(false)
      notify('could not resolve stream: ' + e.message)
    } finally {
      setResolving(false)
    }
  }, [prefetchNext, recordPlay])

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
        if (settings?.autoplaySimilar) {
          window.polaris.search(`${cur?.artist || ''}`, 'youtube', 5).then((r) => {
            const t = r.find((x) => x.id !== cur?.id)
            if (t) { setQueue((qq) => [...qq, t]); playTrack(t) }
            else setPlaying(false)
          }).catch(() => setPlaying(false))
          return
        }
        setPlaying(false)
        return
      }
    }
    if (next && (!cur || next.id !== cur.id || repeatRef.current === 'all')) playTrack(next)
    else if (next && next.id === cur.id) { audio.currentTime = 0; audio.play() }
  }, [settings?.autoplaySimilar, playTrack])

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

  const api = {
    view, setView,
    searchOpen, setSearchOpen,
    queueOpen, setQueueOpen,
    lyricsOpen, setLyricsOpen,
    queue, setQueue,
    current, playing, resolving,
    volume, volFlash, shuffle, repeat,
    liked, playlists, history, settings, room, toast,
    notify,
    playTrack, playQueueAt, playNext, playPrev, togglePlay, seek, changeVolume,
    toggleLike, addToQueue, playFromSearch, preheat, removeFromQueue, clearQueue,
    createPlaylist, addToPlaylist, removeFromPlaylist, deletePlaylist,
    setShuffle, setRepeat,
    hostRoom, joinRoom, joinByUrl, leaveRoom,
    broadcast,
    openArtist,
    sidebarHidden, openSidebar: () => setSidebarHidden(false),
    setSettings: updateSettings
  }

  return (
    <AppCtx.Provider value={api}>
      <div className="app">
        <BackgroundGradient />
        <TitleBar />
        <div className="body">
          <Sidebar />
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
            {view === 'rooms' && <Rooms />}
            {view === 'lyrics' && <LyricsView />}
            {view === 'artist' && artistView && <ArtistView key={artistView.name} artist={artistView} />}
          </main>
        </div>
        {searchOpen && <SearchOverlay />}
        {queueOpen && <QueuePanel />}
        {lyricsOpen && <LyricsView overlay />}
        <PlayerBar />
        {toast && <div className="toast">{toast}</div>}
      </div>
    </AppCtx.Provider>
  )
}

function TitleBar() {
  const { position, duration } = useAudioTick()
  const { playing } = useApp()
  const [info, setInfo] = useState(null)
  useEffect(() => { window.polaris.app.info().then(setInfo).catch(() => {}) }, [])
  return (
    <div className="titlebar">
      <div className="titlebar-left">
        <span className="snow"><I.Snowflake size={13} /></span>
        <span className="app-name">Polaris</span>
        {info?.port ? <span className="port-tag">:{info.port}</span> : null}
      </div>
      <div className="titlebar-right">
        <span className="clock">{playing || position > 0 ? fmtTime(position) + ' / ' + fmtTime(duration) : '0.0s'}</span>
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
const isMini = new URLSearchParams(window.location.search).has('mini')
createRoot(document.getElementById('root')).render(isMini ? <MiniPlayer /> : <App />)
