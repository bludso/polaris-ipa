export interface Track {
  id: string
  title: string
  artist: string
  album: string
  thumb: string
  duration: string
  seconds: number
  url: string
  source: string
  explicit?: boolean
}

export interface TimedWord {
  text: string
  start: number
  end: number
}

export interface TimedLine {
  time: number
  text: string
  words: TimedWord[]
}

export interface LyricsResult {
  lines: { time: number; text: string; words?: TimedWord[] }[]
  plain: string
  source: string
}

export interface ResolveResult {
  track: Track
  url: string
  expiresAt: number
}

export interface Playlist {
  id: string
  name: string
  tracks: Track[]
  createdAt: number
}

export interface AccountUser {
  id: string
  username: string
  avatar: string
  banner: string
  createdAt: number
}

export interface AccountDevice {
  id: string
  name: string
  type: string
  volume: number
  isActive: boolean
  lastSeen: number
}

export interface PlaybackSnapshot {
  userId?: string
  activeDeviceId: string
  currentTrack: Track | null
  queue: Track[]
  positionMs: number
  isPlaying: boolean
  volume: number
  updatedAt: number
}
