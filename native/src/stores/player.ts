import { create } from 'zustand'
import type { Track } from '@/types/music'

export type RepeatMode = 'off' | 'all' | 'one'

interface PlayerState {
  queue: Track[]
  currentId: string | null
  playing: boolean
  loading: boolean
  volume: number
  shuffle: boolean
  repeat: RepeatMode
  error: string | null
  setQueue: (queue: Track[], currentId?: string | null) => void
  setCurrent: (id: string) => void
  setPlaying: (playing: boolean) => void
  setLoading: (loading: boolean) => void
  setVolume: (volume: number) => void
  setShuffle: (shuffle: boolean) => void
  cycleRepeat: () => void
  setError: (error: string | null) => void
  addToQueue: (track: Track) => void
  removeFromQueue: (id: string) => void
  clearQueue: () => void
}

export const usePlayerStore = create<PlayerState>((set) => ({
  queue: [],
  currentId: null,
  playing: false,
  loading: false,
  volume: 0.85,
  shuffle: false,
  repeat: 'off',
  error: null,
  setQueue: (queue, currentId = queue[0]?.id || null) => set({ queue, currentId }),
  setCurrent: (currentId) => set({ currentId }),
  setPlaying: (playing) => set({ playing }),
  setLoading: (loading) => set({ loading }),
  setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)) }),
  setShuffle: (shuffle) => set({ shuffle }),
  cycleRepeat: () => set((state) => ({ repeat: state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off' })),
  setError: (error) => set({ error }),
  addToQueue: (track) =>
    set((state) => (state.queue.some((item) => item.id === track.id) ? state : { queue: [...state.queue, track] })),
  removeFromQueue: (id) => set((state) => ({ queue: state.queue.filter((track) => track.id !== id) })),
  clearQueue: () => set({ queue: [], currentId: null, playing: false })
}))

export const selectCurrentTrack = (state: PlayerState) => state.queue.find((track) => track.id === state.currentId) || null
