// SQLite-backed cache for synced account data (offline fallback + fast boot).
// expo-sqlite/kv-store is a drop-in AsyncStorage replacement persisted in
// SQLite, so no hand-rolled table is needed for these JSON snapshots.

import Storage from 'expo-sqlite/kv-store'

const PREFIX = 'polaris.sync.'

export async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    const raw = await Storage.getItem(PREFIX + key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export async function cacheSet(key: string, value: unknown): Promise<void> {
  try {
    await Storage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {}
}

export async function cacheRemove(key: string): Promise<void> {
  try {
    await Storage.removeItem(PREFIX + key)
  } catch {}
}

export async function clearSyncCache(): Promise<void> {
  await cacheRemove('profile')
  await cacheRemove('playback')
  await cacheRemove('devices')
}
