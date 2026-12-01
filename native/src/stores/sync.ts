// Cloud sync store: pulls profile/liked/playlists/playback from the backend,
// pushes library edits (debounced), and keeps playback snapshots cached in
// SQLite for offline boot. The live playback path runs over the /sync
// websocket (lib/syncClient.ts); this REST path is the pull + fallback.

import { create } from 'zustand'
import { api } from '@/api/client'
import { cacheGet, cacheSet } from '@/lib/syncCache'
import { useAuthStore } from '@/stores/auth'
import { useLibraryStore } from '@/stores/library'
import type { AccountUser, PlaybackSnapshot, Playlist, Track } from '@/types/music'

interface SyncState {
  playback: PlaybackSnapshot | null
  pulling: boolean
  setPlayback: (playback: PlaybackSnapshot | null) => void
  setPulling: (pulling: boolean) => void
}

export const useSyncStore = create<SyncState>((set) => ({
  playback: null,
  pulling: false,
  setPlayback: (playback) => set({ playback }),
  setPulling: (pulling) => set({ pulling })
}))

export async function pullAll(): Promise<void> {
  useSyncStore.getState().setPulling(true)
  try {
    const me = await api<{ user: AccountUser }>('/auth/me', { method: 'GET' })
    useAuthStore.getState().setUser(me.user)
    void cacheSet('profile', me.user)

    const liked = await api<{ tracks: Track[] }>('/me/liked', { method: 'GET' })
    useLibraryStore.getState().setLiked(liked.tracks)

    const playlists = await api<{ playlists: Playlist[] }>('/me/playlists', { method: 'GET' })
    useLibraryStore.getState().setPlaylists(playlists.playlists)

    const playback = await api<{ state: PlaybackSnapshot | null }>('/me/playback', { method: 'GET' })
    if (playback.state) {
      useSyncStore.getState().setPlayback(playback.state)
      void cacheSet('playback', playback.state)
    }

    snapshotLibrary()
  } catch {
    // offline fallback: serve what the SQLite cache has
    const cachedProfile = await cacheGet<AccountUser>('profile')
    if (cachedProfile && !useAuthStore.getState().user) useAuthStore.getState().setUser(cachedProfile)
    const cachedPlayback = await cacheGet<PlaybackSnapshot>('playback')
    if (cachedPlayback) useSyncStore.getState().setPlayback(cachedPlayback)
  } finally {
    useSyncStore.getState().setPulling(false)
  }
}

// debounced push of library edits; ignores changes caused by pullAll itself
let pushTimer: ReturnType<typeof setTimeout> | null = null
let unsubscribe: (() => void) | null = null
let lastLiked = ''
let lastPlaylists = ''

function snapshotLibrary() {
  lastLiked = JSON.stringify(useLibraryStore.getState().liked)
  lastPlaylists = JSON.stringify(useLibraryStore.getState().playlists)
}

export function startLibrarySync() {
  if (unsubscribe) return
  snapshotLibrary()
  unsubscribe = useLibraryStore.subscribe((state) => {
    if (useSyncStore.getState().pulling) return
    const likedJson = JSON.stringify(state.liked)
    const playlistsJson = JSON.stringify(state.playlists)
    if (likedJson === lastLiked && playlistsJson === lastPlaylists) return
    lastLiked = likedJson
    lastPlaylists = playlistsJson
    if (!pushTimer) {
      pushTimer = setTimeout(() => {
        pushTimer = null
        void pushLibrary()
      }, 3000)
    }
  })
}

export function stopLibrarySync() {
  unsubscribe?.()
  unsubscribe = null
  if (pushTimer) {
    clearTimeout(pushTimer)
    pushTimer = null
  }
}

export async function pushLibrary(): Promise<void> {
  const { liked, playlists } = useLibraryStore.getState()
  try {
    await api('/me/liked', { method: 'PUT', body: { tracks: liked } })
    await api('/me/playlists', { method: 'PUT', body: { playlists } })
  } catch {}
}

// REST fallback for playback state while the /sync socket is down; the hub
// owns activeDeviceId server-side, so the client sends an empty one
export async function savePlaybackState(state: Omit<PlaybackSnapshot, 'updatedAt' | 'activeDeviceId'> & { activeDeviceId?: string }): Promise<void> {
  try {
    await api('/me/playback', { method: 'PUT', body: { state: { ...state, activeDeviceId: state.activeDeviceId || '' } } })
  } catch {}
}
