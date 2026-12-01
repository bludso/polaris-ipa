// End-to-end smoke test for the Polaris cloud backend. Spawns the server on a
// throwaway port with a temp data dir, exercises auth + sync REST + the /sync
// WebSocket hub, then shuts it down. Media endpoints are tested only when a
// yt-dlp binary is available.
const { spawn } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { WebSocket } = require('ws')

const PORT = 65421
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'polaris-backend-smoke-'))
const BASE = `http://127.0.0.1:${PORT}`

let passed = 0
let failed = 0
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  ok  ${name}`) }
  else { failed++; console.log(`FAIL  ${name} ${extra}`) }
}

async function api(method, p, body, token) {
  const res = await fetch(BASE + p, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const payload = await res.json().catch(() => null)
  return { status: res.status, payload }
}

function wsOnce(url, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)
    ws.on('message', () => {})
    ws.on('error', reject)
    ws.on('open', () => { clearTimeout(timer); resolve(ws) })
  })
}

function nextMessage(ws, types, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout waiting for ' + types.join('/'))), timeoutMs)
    const handler = (raw) => {
      const m = JSON.parse(raw.toString())
      if (types.includes(m.type) || (m.type === 'command' && types.includes('command:' + m.command?.kind))) {
        clearTimeout(timer)
        ws.off('message', handler)
        resolve(m)
      }
    }
    ws.on('message', handler)
  })
}

async function main() {
  const server = spawn(process.execPath, ['server.js'], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(PORT), POLARIS_DATA_DIR: DATA_DIR, POLARIS_JWT_SECRET: 'smoke-test-secret' },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  server.stdout.on('data', () => {})
  server.stderr.on('data', (d) => process.stderr.write(d))

  // wait for readiness
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`${BASE}/health`)
      if (r.ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }

  try {
    console.log('— auth —')
    const health = await fetch(`${BASE}/health`).then((r) => r.json())
    check('health reports polaris-backend', health?.app === 'polaris-backend')

    const reg = await api('POST', '/auth/register', { username: 'Smoke User', password: 'hunter22' })
    check('register 201', reg.status === 201, `got ${reg.status}`)
    check('register returns tokens', !!reg.payload?.accessToken && !!reg.payload?.refreshToken)
    check('register returns user', reg.payload?.user?.username === 'Smoke User')

    const dup = await api('POST', '/auth/register', { username: 'smoke user', password: 'hunter22' })
    check('duplicate register 409 (case-insensitive)', dup.status === 409)

    const bad = await api('POST', '/auth/login', { username: 'Smoke User', password: 'wrongpass' })
    check('wrong password 401', bad.status === 401)

    const login = await api('POST', '/auth/login', { username: 'smoke user', password: 'hunter22' })
    check('login 200 case-insensitive', login.status === 200)
    const token = login.payload?.accessToken
    const refresh = login.payload?.refreshToken

    const me = await api('GET', '/auth/me', undefined, token)
    check('GET /auth/me with bearer', me.status === 200 && me.payload?.user?.username === 'Smoke User')

    const noAuth = await api('GET', '/auth/me')
    check('no bearer 401', noAuth.status === 401)

    const rot = await api('POST', '/auth/refresh', { refreshToken: refresh })
    check('refresh rotates', rot.status === 200 && !!rot.payload?.accessToken && rot.payload?.refreshToken !== refresh)
    const reuse = await api('POST', '/auth/refresh', { refreshToken: refresh })
    check('old refresh token is single-use', reuse.status === 401)

    // rate limit: 35 bad logins trip the 30/10min window
    let limited = 0
    for (let i = 0; i < 35; i++) {
      const r = await api('POST', '/auth/login', { username: 'nobody', password: 'wrongpass' })
      if (r.status === 429) limited++
    }
    check('login rate limit 429 after 30 attempts', limited > 0)

    console.log('— user data sync —')
    const trackA = { id: 't1', title: 'Alpha', artist: 'A', url: 'https://www.youtube.com/watch?v=t1' }
    const trackB = { id: 't2', title: 'Beta', artist: 'B', url: 'https://www.youtube.com/watch?v=t2' }
    const putLiked = await api('PUT', '/me/liked', { tracks: [trackB, trackA] }, token)
    check('PUT /me/liked', putLiked.status === 200 && putLiked.payload?.count === 2)
    const getLiked = await api('GET', '/me/liked', undefined, token)
    check('GET /me/liked roundtrip', getLiked.status === 200 && getLiked.payload?.tracks?.length === 2)
    const toggle = await api('POST', '/me/liked/toggle', { track: trackA }, token)
    check('POST /me/liked/toggle removes', toggle.status === 200 && toggle.payload?.liked === false)
    const getLiked2 = await api('GET', '/me/liked', undefined, token)
    check('liked count 1 after toggle', getLiked2.payload?.tracks?.length === 1)

    const putPl = await api('PUT', '/me/playlists', { playlists: [{ id: 'pl1', name: 'Workout', created: Date.now(), tracks: [trackA, trackB] }] }, token)
    check('PUT /me/playlists', putPl.status === 200 && putPl.payload?.count === 1)
    const getPl = await api('GET', '/me/playlists', undefined, token)
    check('GET /me/playlists roundtrip', getPl.status === 200 && getPl.payload?.playlists?.[0]?.tracks?.length === 2)

    const state = {
      activeDeviceId: '', currentTrack: trackA, queue: [trackA, trackB],
      positionMs: 42000, isPlaying: true, volume: 0.7
    }
    const putPb = await api('PUT', '/me/playback', { state }, token)
    check('PUT /me/playback', putPb.status === 200)
    const getPb = await api('GET', '/me/playback', undefined, token)
    check('GET /me/playback roundtrip', getPb.status === 200 && getPb.payload?.state?.positionMs === 42000)

    console.log('— sync websocket hub —')
    const url = `ws://127.0.0.1:${PORT}/sync`

    const a = await wsOnce(url)
    a.send(JSON.stringify({ type: 'auth', accessToken: token }))
    const aAuthed = await nextMessage(a, ['authed', 'auth_error']).catch(() => null)
    check('device A authed', aAuthed?.type === 'authed')

    a.send(JSON.stringify({ type: 'hello', device: { id: 'dev-a', name: 'Phone A', type: 'mobile', isActive: true, volume: 0.8 } }))
    const aHello = await nextMessage(a, ['hello_ok', 'devices']).catch(() => null)
    check('device A hello_ok', !!aHello)

    const b = await wsOnce(url)
    b.send(JSON.stringify({ type: 'auth', accessToken: token }))
    const bAuthed = await nextMessage(b, ['authed', 'auth_error']).catch(() => null)
    check('device B authed', bAuthed?.type === 'authed')

    // B takes over as active → A must receive pause
    const aPause = nextMessage(a, ['command:pause'], 4000).catch(() => null)
    b.send(JSON.stringify({ type: 'hello', device: { id: 'dev-b', name: 'Phone B', type: 'mobile', isActive: true, volume: 0.5 } }))
    const pause = await aPause
    check('B takeover pauses A', !!pause)

    // A transfers to B at an exact position → B gets play_at with track+queue
    const bPlayAt = nextMessage(b, ['command:play_at'], 4000).catch(() => null)
    a.send(JSON.stringify({ type: 'command', command: { kind: 'transfer', toDeviceId: 'dev-b', positionMs: 66500 } }))
    const playAt = await bPlayAt
    check('transfer sends play_at at exact position', playAt?.command?.positionMs === 66500, JSON.stringify(playAt?.command))
    check('transfer carries current track', playAt?.command?.track?.id === 't1')
    check('transfer carries queue', Array.isArray(playAt?.command?.queue) && playAt.command.queue.length === 2)

    // seek throttle: two rapid seeks, second within 120ms is dropped
    let bSeeks = 0
    const seekCollector = (raw) => {
      const m = JSON.parse(raw.toString())
      if (m.type === 'command' && m.command?.kind === 'seek') bSeeks++
    }
    b.on('message', seekCollector)
    a.send(JSON.stringify({ type: 'command', command: { kind: 'seek', deviceId: 'dev-b', positionMs: 1000 } }))
    a.send(JSON.stringify({ type: 'command', command: { kind: 'seek', deviceId: 'dev-b', positionMs: 2000 } }))
    await new Promise((r) => setTimeout(r, 400))
    check('rapid seeks throttled to one', bSeeks === 1, `got ${bSeeks}`)
    b.off('message', seekCollector)

    // devices REST reflects live presence
    const devices = await api('GET', '/me/devices', undefined, token)
    check('GET /me/devices lists both', devices.status === 200 && devices.payload?.devices?.length === 2)

    a.close()
    b.close()

    console.log('— media endpoints (yt-dlp dependent) —')
    const ytdlp = require('./ytdlp')
    if (ytdlp.getBinary()) {
      const search = await api('POST', '/v1/search', { query: 'daft punk', source: 'youtube', limit: 3 }, token)
      check('v1/search returns tracks', search.status === 200 && Array.isArray(search.payload?.tracks) && search.payload.tracks.length > 0, JSON.stringify(search.payload?.error || search.status))
    } else {
      console.log('  skip  yt-dlp not found on this machine')
    }
  } finally {
    server.kill()
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  fs.rmSync(DATA_DIR, { recursive: true, force: true })
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error('smoke crashed:', e)
  process.exit(1)
})
