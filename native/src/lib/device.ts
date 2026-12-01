// Stable per-install device identity for Polaris Connect sync.

import Constants from 'expo-constants'
import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'

const DEVICE_ID_KEY = 'polaris.device-id'

let deviceId: string | null = null

export async function getDeviceId(): Promise<string> {
  if (deviceId) return deviceId
  const stored = await SecureStore.getItemAsync(DEVICE_ID_KEY).catch(() => null)
  if (stored) {
    deviceId = stored
    return stored
  }
  const rand = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  deviceId = `mobile-${rand}`
  await SecureStore.setItemAsync(DEVICE_ID_KEY, deviceId).catch(() => {})
  return deviceId
}

export function getDeviceName(): string {
  return Constants.deviceName || (Platform.OS === 'ios' ? 'iPhone' : 'Android phone')
}
