// Resolves the Polaris cloud backend base URL.
// Priority: SecureStore override (set on the sign-in screen) ->
//           EXPO_PUBLIC_POLARIS_API_URL (inlined by Metro at build time) ->
//           app.json extra.polarisApiUrl (default: the Polaris cloud host).
// Only https is accepted — loopback and plain http are rejected, there is
// no fallback.

import Constants from 'expo-constants'
import * as SecureStore from 'expo-secure-store'

const URL_KEY = 'polaris.api-url'
const LOOPBACK = /^(https?:\/\/)?(localhost|127\.|0\.0\.0\.0|\[::1\])([:\/]|$)/i

let cached: string | null = null

export function buildTimeApiUrl(): string {
  const fromEnv = typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_POLARIS_API_URL : ''
  const fromExtra = Constants.expoConfig?.extra?.polarisApiUrl as string | undefined
  return (fromEnv || fromExtra || '').replace(/\/+$/, '')
}

export function isValidApiUrl(raw: string): boolean {
  const value = raw.trim()
  if (!value) return false
  if (!/^https:\/\//i.test(value)) return false
  if (LOOPBACK.test(value)) return false
  if (/\s/.test(value)) return false
  return true
}

export async function apiBaseUrl(): Promise<string> {
  if (cached) return cached
  const stored = await SecureStore.getItemAsync(URL_KEY).catch(() => null)
  cached = stored || buildTimeApiUrl()
  return cached
}

export async function setApiBaseUrl(raw: string): Promise<string> {
  const value = raw.trim().replace(/\/+$/, '')
  if (!isValidApiUrl(value)) throw new Error('Enter a full https:// address — not localhost.')
  await SecureStore.setItemAsync(URL_KEY, value)
  cached = value
  return value
}

export async function clearApiBaseUrl(): Promise<void> {
  cached = null
  await SecureStore.deleteItemAsync(URL_KEY).catch(() => {})
}
