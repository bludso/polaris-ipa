// Account auth state. Tokens live in expo-secure-store; the in-memory copy
// avoids an async read on every API call. Refresh is single-flight and rotates
// the token pair on each use. Network failures keep the user signed in
// (offline boot shows cached profile); only a 401 drops the session.

import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'
import { apiBaseUrl } from '@/lib/apiConfig'
import { cacheGet, cacheSet } from '@/lib/syncCache'
import { useLibraryStore } from '@/stores/library'
import { usePlayerStore } from '@/stores/player'
import type { AccountDevice, AccountUser } from '@/types/music'

const TOKEN_KEY = 'polaris.access-token'
const REFRESH_KEY = 'polaris.refresh-token'

let accessToken: string | null = null
let refreshToken: string | null = null
let refreshFlight: Promise<RefreshOutcome> | null = null

type RefreshOutcome = 'ok' | 'unauthorized' | 'network'

async function authFetch(path: string, body: unknown): Promise<{ ok: boolean; status: number; data: any }> {
  const base = await apiBaseUrl()
  if (!base) throw new Error('Set the Polaris API server address first.')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    })
    const data = await res.json().catch(() => null)
    return { ok: res.ok, status: res.status, data }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('The server took too long to answer.')
    throw new Error('Could not reach the Polaris server.')
  } finally {
    clearTimeout(timer)
  }
}

async function applyTokenPair(data: { accessToken?: string; refreshToken?: string }) {
  if (typeof data.accessToken === 'string') {
    accessToken = data.accessToken
    await SecureStore.setItemAsync(TOKEN_KEY, data.accessToken).catch(() => {})
  }
  if (typeof data.refreshToken === 'string') {
    refreshToken = data.refreshToken
    await SecureStore.setItemAsync(REFRESH_KEY, data.refreshToken).catch(() => {})
  }
}

async function clearTokens() {
  accessToken = null
  refreshToken = null
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {})
  await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => {})
}

export async function refreshOnce(): Promise<RefreshOutcome> {
  if (!refreshToken) return 'unauthorized'
  if (refreshFlight) return refreshFlight
  refreshFlight = (async () => {
    try {
      const res = await authFetch('/auth/refresh', { refreshToken })
      if (!res.ok) {
        if (res.status === 401) {
          await clearTokens()
          useAuthStore.setState({ status: 'signedOut', user: null, devices: [] })
          return 'unauthorized'
        }
        return 'network'
      }
      await applyTokenPair(res.data)
      if (res.data?.user) {
        useAuthStore.setState({ user: res.data.user })
        void cacheSet('profile', res.data.user)
      }
      return 'ok'
    } catch {
      return 'network'
    } finally {
      refreshFlight = null
    }
  })()
  return refreshFlight
}

export function currentAccessToken(): string | null {
  return accessToken
}

interface AuthState {
  status: 'loading' | 'signedOut' | 'signedIn'
  user: AccountUser | null
  devices: AccountDevice[]
  error: string | null
  busy: boolean
  boot: () => Promise<void>
  login: (username: string, password: string) => Promise<void>
  register: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
  getAccessToken: () => Promise<string | null>
  setUser: (user: AccountUser) => void
  setDevices: (devices: AccountDevice[]) => void
  setError: (error: string | null) => void
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'loading',
  user: null,
  devices: [],
  error: null,
  busy: false,

  boot: async () => {
    if (get().status !== 'loading') return
    accessToken = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null)
    refreshToken = await SecureStore.getItemAsync(REFRESH_KEY).catch(() => null)
    if (!refreshToken) {
      set({ status: 'signedOut' })
      return
    }
    const outcome = await refreshOnce()
    if (outcome === 'ok') {
      set({ status: 'signedIn' })
      return
    }
    if (useAuthStore.getState().status === 'signedOut') return
    // offline boot: stay signed in, show the cached profile
    const cachedProfile = await cacheGet<AccountUser>('profile')
    set({ status: 'signedIn', user: cachedProfile })
  },

  login: async (username, password) => {
    set({ busy: true, error: null })
    try {
      const res = await authFetch('/auth/login', { username: username.trim(), password })
      if (!res.ok) {
        const message = res.data?.error || `Sign-in failed (${res.status}).`
        set({ error: message, busy: false })
        throw new Error(message)
      }
      await applyTokenPair(res.data)
      adoptAccount(res.data?.user)
      set({ status: 'signedIn', busy: false })
    } catch (error) {
      set({ busy: false })
      throw error
    }
  },

  register: async (username, password) => {
    set({ busy: true, error: null })
    try {
      const res = await authFetch('/auth/register', { username: username.trim(), password })
      if (!res.ok) {
        const message = res.data?.error || `Could not create the account (${res.status}).`
        set({ error: message, busy: false })
        throw new Error(message)
      }
      await applyTokenPair(res.data)
      adoptAccount(res.data?.user)
      set({ status: 'signedIn', busy: false })
    } catch (error) {
      set({ busy: false })
      throw error
    }
  },

  logout: async () => {
    const rt = refreshToken
    await clearTokens()
    usePlayerStore.getState().clearQueue()
    useLibraryStore.getState().resetSynced()
    set({ status: 'signedOut', user: null, devices: [], error: null })
    if (rt) void authFetch('/auth/logout', { refreshToken: rt }).catch(() => {})
  },

  getAccessToken: async () => {
    if (accessToken) return accessToken
    if (!refreshToken) return null
    const outcome = await refreshOnce()
    return outcome === 'ok' ? accessToken : null
  },

  setUser: (user) => set({ user }),
  setDevices: (devices) => set({ devices }),
  setError: (error) => set({ error })
}))

// switching accounts on one device must not leak the previous user's library
function adoptAccount(user: AccountUser | null | undefined) {
  const prev = useAuthStore.getState().user
  if (user && prev && prev.id !== user.id) {
    usePlayerStore.getState().clearQueue()
    useLibraryStore.getState().resetSynced()
  }
  if (user) {
    useAuthStore.setState({ user })
    void cacheSet('profile', user)
  }
}
