// Polaris Connect device-sync client. Registers this device on /sync, pushes
// throttled playback state, and routes incoming commands to registered
// handlers (PlayerProvider). Reconnects with backoff on network changes and
// app foregrounding. `state` messages from other devices are cached, not
// applied — remote control arrives only as explicit commands.

import { AppState } from 'react-native'
import { apiBaseUrl } from '@/lib/apiConfig'
import { getDeviceId, getDeviceName } from '@/lib/device'
import { cacheSet } from '@/lib/syncCache'
import { refreshOnce, useAuthStore } from '@/stores/auth'
import { selectCurrentTrack, usePlayerStore } from '@/stores/player'
import { savePlaybackState, useSyncStore } from '@/stores/sync'
import type { Track } from '@/types/music'

export interface SyncCommand {
  kind: string
  deviceId?: string
  toDeviceId?: string
  positionMs?: number
  volume?: number
  track?: Track
  queue?: Track[]
}

export interface PlaybackPush {
  positionMs: number
  isPlaying: boolean
  volume: number
}

const STATE_THROTTLE_MS = 5000
const REST_FALLBACK_MS = 30000

let ws: WebSocket | null = null

let helloed = false
let myDeviceId: string | null = null
let activeSelf = false
let stopped = true
let backoff = 1000
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let stateTimer: ReturnType<typeof setTimeout> | null = null
let lastSentAt = 0
let lastRestPush = 0
let lastPush: PlaybackPush | null = null
let appStateRegistered = false

const commandHandlers = new Set<(command: SyncCommand) => void>()

export function registerCommandHandler(handler: (command: SyncCommand) => void) {
  commandHandlers.add(handler)
  return () => {
    commandHandlers.delete(handler)
  }
}

export function isActiveDevice(): boolean {
  return activeSelf
}

export async function startSyncClient() {
  stopped = false
  if (!appStateRegistered) {
    appStateRegistered = true
    AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      backoff = 1000
      if (!ws && !stopped) void connect()
    })
  }
  await connect()
}

export function stopSyncClient() {
  stopped = true
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
  if (stateTimer) {
    clearTimeout(stateTimer)
    stateTimer = null
  }
  if (ws) {
    try { ws.close() } catch {}
    ws = null
  }

  helloed = false
  activeSelf = false
  lastPush = null
}

async function connect() {
  if (stopped) return
  const token = await useAuthStore.getState().getAccessToken()
  if (!token) return
  const base = await apiBaseUrl()
  if (!base) return
  myDeviceId = await getDeviceId()

  const socket = new WebSocket(`${base.replace(/^http/, 'ws')}/sync`)
  ws = socket
  socket.onopen = () => sendRaw({ type: 'auth', accessToken: token })
  socket.onmessage = (event) => {
    let msg: any
    try { msg = JSON.parse(String(event.data)) } catch { return }
    handleMessage(msg)
  }
  socket.onclose = () => {
    if (ws === socket) {
      ws = null

      helloed = false
    }
    if (!stopped) scheduleReconnect()
  }
  socket.onerror = () => {
    try { socket.close() } catch {}
  }
}

function handleMessage(msg: any) {
  switch (msg?.type) {
    case 'auth_error': {
      // the access token the server saw is dead; rotate once, then reconnect
      void (async () => {
        const outcome = await refreshOnce()
        if (outcome === 'ok' && ws) {
          try { ws.close() } catch {}
        } else if (outcome !== 'network') {
          stopSyncClient()
        }
      })()
      break
    }
    case 'authed': {

      sendRaw({
        type: 'hello',
        device: {
          id: myDeviceId,
          name: getDeviceName(),
          type: 'mobile',
          isActive: false,
          volume: usePlayerStore.getState().volume
        }
      })
      break
    }
    case 'hello_ok': {
      helloed = true
      backoff = 1000
      if (lastPush) {
        const push = lastPush
        lastPush = null
        pushState(push)
      }
      break
    }
    case 'playback': {
      if (msg.state) {
        useSyncStore.getState().setPlayback(msg.state)
        void cacheSet('playback', msg.state)
      }
      break
    }
    case 'devices': {
      useAuthStore.getState().setDevices(msg.devices || [])
      const self = (msg.devices || []).find((d: { id: string }) => d.id === myDeviceId)
      activeSelf = !!self?.isActive
      break
    }
    case 'command': {
      if (msg.command?.kind) for (const handler of commandHandlers) handler(msg.command)
      break
    }
    case 'state': {
      if (msg.state) void cacheSet('playback', msg.state)
      break
    }
  }
}

export function pushPlaybackState(push: PlaybackPush, force = false) {
  lastPush = push
  const now = Date.now()
  if (force || now - lastSentAt >= STATE_THROTTLE_MS) {
    lastSentAt = now
    pushState(push)
    return
  }
  if (!stateTimer) {
    stateTimer = setTimeout(() => {
      stateTimer = null
      pushPlaybackState(push)
    }, STATE_THROTTLE_MS - (now - lastSentAt))
  }
}

function pushState(push: PlaybackPush) {
  const player = usePlayerStore.getState()
  const state = {
    currentTrack: selectCurrentTrack(player),
    queue: player.queue,
    positionMs: Math.round(push.positionMs),
    isPlaying: push.isPlaying,
    volume: push.volume
  }
  if (ws && helloed) {
    sendRaw({ type: 'state', state })
    return
  }
  if (Date.now() - lastRestPush >= REST_FALLBACK_MS) {
    lastRestPush = Date.now()
    void savePlaybackState(state)
  }
}

// claims this device as the active output; the hub pauses the previous device
// and replays the current position here when there is a track to resume
export function claimActiveDevice() {
  if (activeSelf || !ws || !helloed || !myDeviceId) return
  sendRaw({ type: 'command', command: { kind: 'transfer', toDeviceId: myDeviceId } })
}

export function sendDeviceCommand(kind: string, options: Partial<SyncCommand> = {}): boolean {
  if (!ws || !helloed) return false
  sendRaw({ type: 'command', command: { kind, ...options } })
  return true
}

function sendRaw(obj: unknown) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj))
}

function scheduleReconnect() {
  if (reconnectTimer || stopped) return
  const delay = backoff
  backoff = Math.min(backoff * 2, 30000)
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    void connect()
  }, delay)
}
