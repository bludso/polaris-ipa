// Cloud API client. All requests go to the configured Polaris backend over
// HTTPS with a Bearer access token; a 401 triggers a single-flight refresh and
// one retry. No room codes, no Electron IPC, no localhost.

import { apiBaseUrl } from '@/lib/apiConfig'
import { refreshOnce, useAuthStore } from '@/stores/auth'
import type { LyricsResult, ResolveResult, Track } from '@/types/music'

const DEFAULT_TIMEOUT = 20000
const RESOLVE_TIMEOUT = 50000

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT'
  body?: unknown
  signal?: AbortSignal
  timeoutMs?: number
  auth?: boolean
}

interface ApiAttempt {
  status: number
  payload: any
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { method = 'POST', body, signal, timeoutMs = DEFAULT_TIMEOUT, auth = true } = options
  const base = await apiBaseUrl()
  if (!base) throw new ApiError('No Polaris server configured. Set the API address on the sign-in screen.', 0)

  const attempt = async (token: string | null): Promise<ApiAttempt> => {
    const controller = new AbortController()
    const abort = () => controller.abort()
    if (signal?.aborted) controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal
      })
      const payload = await response.json().catch(() => null)
      return { status: response.status, payload }
    } catch (error) {
      if (controller.signal.aborted && !signal?.aborted) throw new ApiError('The request timed out.', 408)
      throw error
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
  }

  const token = auth ? await useAuthStore.getState().getAccessToken() : null
  let result = await attempt(token)

  if (result.status === 401 && auth && token) {
    const outcome = await refreshOnce()
    if (outcome === 'ok') result = await attempt(await useAuthStore.getState().getAccessToken())
  }

  if (result.status === 401) throw new ApiError(result.payload?.error || 'Session expired. Sign in again.', 401)
  if (result.status < 200 || result.status >= 300) {
    throw new ApiError(result.payload?.error || `Polaris returned ${result.status}.`, result.status)
  }
  return result.payload as T
}

export async function searchTracks(query: string, signal?: AbortSignal, source = 'youtube') {
  const result = await api<{ tracks: Track[] }>('/v1/search', { body: { query, source, limit: 20 }, signal })
  return result.tracks
}

export async function resolveTrack(track: Track, signal?: AbortSignal, fresh = false) {
  return api<ResolveResult>('/v1/resolve', { body: { id: track.id, url: track.url, fresh }, signal, timeoutMs: RESOLVE_TIMEOUT })
}

export async function fetchLyrics(track: Track, signal?: AbortSignal) {
  return api<LyricsResult>('/v1/lyrics', {
    body: { title: track.title, artist: track.artist, album: track.album, duration: track.seconds },
    signal
  })
}

export async function relatedTracks(id: string, signal?: AbortSignal, limit = 12) {
  const result = await api<{ tracks: Track[] }>('/v1/related', { body: { id, limit }, signal })
  return result.tracks
}
