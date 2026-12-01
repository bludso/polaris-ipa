import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { setAudioModeAsync, useAudioPlayer, type AudioPlayer, type AudioStatus } from 'expo-audio'
import { useSharedValue, type SharedValue } from 'react-native-reanimated'
import { resolveTrack } from '@/api/client'
import { claimActiveDevice, pushPlaybackState, registerCommandHandler, type SyncCommand } from '@/lib/syncClient'
import { useLibraryStore } from '@/stores/library'
import { selectCurrentTrack, usePlayerStore } from '@/stores/player'
import type { Track } from '@/types/music'

const STREAM_TTL = 80 * 60 * 1000
const STREAM_CACHE_LIMIT = 120
const streamCache = new Map<string, { url: string; expiresAt: number }>()
const pendingResolves = new Map<string, Promise<string>>()

function cacheStream(id: string, url: string, expiresAt: number) {
  streamCache.delete(id)
  streamCache.set(id, { url, expiresAt })
  while (streamCache.size > STREAM_CACHE_LIMIT) {
    const oldest = streamCache.keys().next().value
    if (!oldest) break
    streamCache.delete(oldest)
  }
}

async function resolveStream(track: Track, signal?: AbortSignal) {
  const key = track.id
  const cached = streamCache.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.url
  if (cached) streamCache.delete(key)

  const pending = pendingResolves.get(key)
  if (pending) return pending

  const promise = resolveTrack(track, signal)
    .then((result) => {
      cacheStream(key, result.url, result.expiresAt || Date.now() + STREAM_TTL)
      return result.url
    })
    .finally(() => pendingResolves.delete(key))
  pendingResolves.set(key, promise)
  return promise
}

interface PlayerContextValue {
  position: SharedValue<number>
  duration: SharedValue<number>
  playTrack: (track: Track, queue?: Track[]) => Promise<void>
  playTrackAt: (track: Track, queue: Track[], positionMs: number) => Promise<void>
  playQueue: (tracks: Track[], startIndex?: number) => Promise<void>
  toggle: () => void
  next: () => void
  previous: () => void
  seek: (position: number) => Promise<void>
  setVolume: (volume: number) => void
  setShuffle: (shuffle: boolean) => void
  cycleRepeat: () => void
  addToQueue: (track: Track) => void
  removeFromQueue: (id: string) => void
  clearQueue: () => void
  prefetch: (track: Track) => void
}

const PlayerContext = createContext<PlayerContextValue | null>(null)

export function PlayerProvider({ children }: { children: ReactNode }) {
  const player = useAudioPlayer(null, { updateInterval: 250 })
  const position = useSharedValue(0)
  const duration = useSharedValue(0)
  const loadSequence = useRef(0)
  const pendingPlay = useRef(false)
  const pendingStart = useRef<number | null>(null)
  const playerRef = useRef<AudioPlayer>(player)
  const lastPush = useRef<{ at: number; trackId: string | null; playing: boolean }>({ at: 0, trackId: null, playing: false })

  useEffect(() => {
    playerRef.current = player
  }, [player])

  const updateLockScreen = useCallback((track: Track) => {
    playerRef.current.setActiveForLockScreen(
      true,
      {
        title: track.title,
        artist: track.artist,
        albumTitle: track.album || undefined,
        artworkUrl: track.thumb || undefined
      },
      {
        showNextTrack: true,
        showPreviousTrack: true,
        showSeekBackward: true,
        showSeekForward: true
      }
    )
  }, [])

  const pushState = useCallback((status: AudioStatus | null, force = false) => {
    const store = usePlayerStore.getState()
    const trackId = store.currentId
    const playing = status ? status.playing : store.playing
    const positionMs = (status?.currentTime ?? position.value) * 1000
    const due = Date.now() - lastPush.current.at >= 5000
    const changed = trackId !== lastPush.current.trackId || playing !== lastPush.current.playing
    if (!force && !due && !changed) return
    lastPush.current = { at: Date.now(), trackId, playing }
    pushPlaybackState({ positionMs, isPlaying: playing, volume: store.volume }, force)
  }, [position])

  const loadTrack = useCallback(
    async (track: Track, autoplay = true, startPositionMs = 0) => {
      const sequence = ++loadSequence.current
      const store = usePlayerStore.getState()
      playerRef.current.pause()
      store.setCurrent(track.id)
      store.setPlaying(false)
      store.setLoading(true)
      store.setError(null)
      position.set(0)
      duration.set(track.seconds || 0)
      pendingPlay.current = false
      pendingStart.current = startPositionMs > 0 ? startPositionMs / 1000 : null

      try {
        const url = await resolveStream(track)
        if (sequence !== loadSequence.current) return
        playerRef.current.replace({ uri: url })
        pendingPlay.current = autoplay
        playerRef.current.volume = usePlayerStore.getState().volume
        updateLockScreen(track)
        useLibraryStore.getState().addRecent(track)
      } catch (error) {
        if (sequence !== loadSequence.current) return
        pendingPlay.current = false
        usePlayerStore.getState().setLoading(false)
        usePlayerStore.getState().setPlaying(false)
        usePlayerStore.getState().setError(error instanceof Error ? error.message : 'Could not load this track.')
      }
    },
    [duration, position, updateLockScreen]
  )

  const next = useCallback(() => {
    const state = usePlayerStore.getState()
    if (!state.queue.length || !state.currentId) return
    const index = state.queue.findIndex((track) => track.id === state.currentId)
    let nextIndex = index + 1
    if (state.shuffle && state.queue.length > 1) {
      do {
        nextIndex = Math.floor(Math.random() * state.queue.length)
      } while (nextIndex === index)
    } else if (nextIndex >= state.queue.length) {
      if (state.repeat === 'all') nextIndex = 0
      else {
        playerRef.current.pause()
        state.setPlaying(false)
        return
      }
    }
    void loadTrack(state.queue[nextIndex], true)
  }, [loadTrack])

  const previous = useCallback(() => {
    if (position.value > 3) {
      void playerRef.current.seekTo(0)
      position.set(0)
      return
    }
    const state = usePlayerStore.getState()
    const index = state.queue.findIndex((track) => track.id === state.currentId)
    if (index <= 0) {
      if (state.repeat === 'all') void loadTrack(state.queue[state.queue.length - 1], true)
      else void playerRef.current.seekTo(0)
      return
    }
    void loadTrack(state.queue[index - 1], true)
  }, [loadTrack, position])

  const playQueue = useCallback(
    async (tracks: Track[], startIndex = 0) => {
      const queue = tracks.filter((track, index) => track.id && tracks.findIndex((item) => item.id === track.id) === index)
      const track = queue[Math.min(Math.max(0, startIndex), queue.length - 1)]
      if (!track) return
      usePlayerStore.getState().setQueue(queue, track.id)
      await loadTrack(track, true)
    },
    [loadTrack]
  )

  const playTrack = useCallback(
    async (track: Track, queue?: Track[]) => {
      if (queue?.length) {
        await playQueue(queue, Math.max(0, queue.findIndex((item) => item.id === track.id)))
        return
      }
      const state = usePlayerStore.getState()
      if (!state.queue.length) state.setQueue([track], track.id)
      else if (state.queue.some((item) => item.id === track.id)) state.setCurrent(track.id)
      else state.setQueue([...state.queue, track], track.id)
      await loadTrack(track, true)
    },
    [loadTrack, playQueue]
  )

  const playTrackAt = useCallback(
    async (track: Track, queue: Track[], positionMs: number) => {
      const clean = queue.filter((item, index) => item.id && queue.findIndex((x) => x.id === item.id) === index)
      usePlayerStore.getState().setQueue(clean.length ? clean : [track], track.id)
      await loadTrack(track, true, positionMs)
    },
    [loadTrack]
  )

  const toggle = useCallback(() => {
    const state = usePlayerStore.getState()
    if (!state.currentId || state.loading) return
    if (state.error) {
      const current = selectCurrentTrack(state)
      if (current) void loadTrack(current, true)
      return
    }
    if (playerRef.current.playing) {
      pendingPlay.current = false
      playerRef.current.pause()
      state.setPlaying(false)
    } else {
      pendingPlay.current = false
      playerRef.current.play()
      state.setPlaying(true)
    }
  }, [loadTrack])

  const seek = useCallback(
    async (seconds: number) => {
      const total = duration.value || usePlayerStore.getState().queue.find((track) => track.id === usePlayerStore.getState().currentId)?.seconds || 0
      const nextPosition = Math.min(Math.max(0, seconds), total || seconds)
      position.set(nextPosition)
      if (usePlayerStore.getState().currentId) await playerRef.current.seekTo(nextPosition)
    },
    [duration, position]
  )

  const setVolume = useCallback((volume: number) => {
    const value = Math.min(1, Math.max(0, volume))
    playerRef.current.volume = value
    usePlayerStore.getState().setVolume(value)
  }, [])

  const clearQueue = useCallback(() => {
    loadSequence.current += 1
    pendingPlay.current = false
    playerRef.current.pause()
    playerRef.current.clearLockScreenControls()
    position.set(0)
    duration.set(0)
    usePlayerStore.getState().clearQueue()
    usePlayerStore.getState().setLoading(false)
    usePlayerStore.getState().setError(null)
  }, [duration, position])

  const removeFromQueue = useCallback((id: string) => {
    const state = usePlayerStore.getState()
    if (state.currentId !== id) {
      state.removeFromQueue(id)
      return
    }
    const index = state.queue.findIndex((track) => track.id === id)
    const remaining = state.queue.filter((track) => track.id !== id)
    if (!remaining.length) {
      clearQueue()
      return
    }
    const nextTrack = remaining[Math.min(Math.max(index, 0), remaining.length - 1)]
    usePlayerStore.getState().setQueue(remaining, nextTrack.id)
    void loadTrack(nextTrack, state.playing)
  }, [clearQueue, loadTrack])

  useEffect(() => {
    void setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix'
    }).catch(() => {})
  }, [])

  // remote commands from the sync hub — routed through a ref so handlers
  // always see the latest closures without re-registering on every render
  const commandRef = useRef<(command: SyncCommand) => void>(() => {})
  useEffect(() => {
    commandRef.current = (command) => {
      const state = usePlayerStore.getState()
      switch (command.kind) {
        case 'pause':
          if (state.playing && state.currentId) toggle()
          break
        case 'play':
          if (!state.playing && state.currentId && !state.loading) toggle()
          break
        case 'seek':
          if (typeof command.positionMs === 'number' && state.currentId) void seek(command.positionMs / 1000)
          break
        case 'set_volume':
          if (typeof command.volume === 'number') setVolume(command.volume)
          break
        case 'next':
          next()
          break
        case 'prev':
          previous()
          break
        case 'play_track':
          if (command.track) {
            const queue = command.queue?.length ? command.queue : [command.track]
            void playTrack(command.track, queue)
          }
          break
        case 'play_at': {
          if (!command.track) break
          if (state.loading) break
          if (state.currentId === command.track.id) {
            void seek((command.positionMs || 0) / 1000)
            if (!state.playing) toggle()
            break
          }
          const queue = command.queue?.length ? command.queue : [command.track]
          void playTrackAt(command.track, queue, command.positionMs || 0)
          break
        }
      }
    }
  }, [next, playTrack, playTrackAt, previous, seek, setVolume, toggle])

  useEffect(() => registerCommandHandler((command) => commandRef.current(command)), [])

  useEffect(() => {
    const subscription = player.addListener('playbackStatusUpdate', (status: AudioStatus) => {
      position.set(status.currentTime || 0)
      if (status.duration > 0) duration.set(status.duration)

      const state = usePlayerStore.getState()
      if (state.playing !== status.playing && !state.loading) state.setPlaying(status.playing)
      if (status.error) {
        pendingPlay.current = false
        state.setLoading(false)
        state.setPlaying(false)
        state.setError(status.error)
        return
      }

      if (status.isLoaded && state.loading) {
        const shouldPlay = pendingPlay.current
        pendingPlay.current = false
        const startSec = pendingStart.current
        pendingStart.current = null
        if (shouldPlay) playerRef.current.play()
        if (startSec != null && startSec > 0.05) {
          position.set(startSec)
          void playerRef.current.seekTo(startSec)
        }
        state.setLoading(false)
        state.setPlaying(shouldPlay)
        const current = selectCurrentTrack(usePlayerStore.getState())
        if (current) {
          updateLockScreen(current)
          pushState(status, true)
          claimActiveDevice()
        }
      }

      pushState(status)

      if (status.didJustFinish && !status.playing && !state.loading) {
        if (usePlayerStore.getState().repeat === 'one') {
          playerRef.current.seekTo(0).then(() => playerRef.current.play()).catch(() => {})
        } else {
          next()
        }
      }
    })
    return () => subscription.remove()
  }, [duration, next, player, position, pushState, updateLockScreen])

  useEffect(() => {
    const unsubscribe = usePlayerStore.subscribe((state, prev) => {
      if (state.volume !== prev.volume) pushState(null, true)
    })
    return unsubscribe
  }, [pushState])

  useEffect(
    () => () => {
      loadSequence.current += 1
      playerRef.current.clearLockScreenControls()
    },
    []
  )

  const value = useMemo<PlayerContextValue>(
    () => ({
      position,
      duration,
      playTrack,
      playTrackAt,
      playQueue,
      toggle,
      next,
      previous,
      seek,
      setVolume,
      setShuffle: (shuffle) => usePlayerStore.getState().setShuffle(shuffle),
      cycleRepeat: () => usePlayerStore.getState().cycleRepeat(),
      addToQueue: (track) => usePlayerStore.getState().addToQueue(track),
      removeFromQueue,
      clearQueue,
      prefetch: (track) => {
        void resolveStream(track).catch(() => {})
      }
    }),
    [clearQueue, duration, next, playQueue, playTrack, playTrackAt, position, previous, removeFromQueue, seek, setVolume, toggle]
  )

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>
}

export function usePlayer() {
  const value = useContext(PlayerContext)
  if (!value) throw new Error('usePlayer must be used inside PlayerProvider.')
  return value
}
