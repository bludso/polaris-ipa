// Local library (liked, recent, playlists). Persisted through
// expo-sqlite/kv-store so the cache is SQLite-backed; the cloud sync layer
// (stores/sync.ts) replaces liked/playlists wholesale from the backend.

import Storage from 'expo-sqlite/kv-store'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { Playlist, Track } from '@/types/music'

interface LibraryState {
  liked: Track[]
  recent: Track[]
  playlists: Playlist[]
  isLiked: (id: string) => boolean
  toggleLike: (track: Track) => void
  addRecent: (track: Track) => void
  savePlaylist: (name: string, tracks: Track[]) => string
  deletePlaylist: (id: string) => void
  setLiked: (tracks: Track[]) => void
  setPlaylists: (playlists: Playlist[]) => void
  resetSynced: () => void
}

const uniqueTracks = (tracks: Track[]) => {
  const seen = new Set<string>()
  return tracks.filter((track) => {
    if (!track.id || seen.has(track.id)) return false
    seen.add(track.id)
    return true
  })
}

export const useLibraryStore = create<LibraryState>()(
  persist(
    (set, get) => ({
      liked: [],
      recent: [],
      playlists: [],
      isLiked: (id) => get().liked.some((track) => track.id === id),
      toggleLike: (track) =>
        set((state) => ({
          liked: state.liked.some((item) => item.id === track.id)
            ? state.liked.filter((item) => item.id !== track.id)
            : [track, ...state.liked]
        })),
      addRecent: (track) =>
        set((state) => ({ recent: [track, ...state.recent.filter((item) => item.id !== track.id)].slice(0, 50) })),
      savePlaylist: (name, tracks) => {
        const id = `playlist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        const playlist: Playlist = {
          id,
          name: name.trim() || `Mix ${get().playlists.length + 1}`,
          tracks: uniqueTracks(tracks),
          createdAt: Date.now()
        }
        set((state) => ({ playlists: [playlist, ...state.playlists] }))
        return id
      },
      deletePlaylist: (id) => set((state) => ({ playlists: state.playlists.filter((playlist) => playlist.id !== id) })),
      setLiked: (tracks) => set({ liked: uniqueTracks(tracks || []) }),
      setPlaylists: (playlists) =>
        set({
          playlists: (playlists || []).map((playlist) => ({ ...playlist, tracks: uniqueTracks(playlist.tracks || []) }))
        }),
      resetSynced: () => set({ liked: [], playlists: [] })
    }),
    {
      name: 'polaris-native-library',
      storage: createJSONStorage(() => Storage),
      partialize: (state) => ({ liked: state.liked, recent: state.recent, playlists: state.playlists })
    }
  )
)
