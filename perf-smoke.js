const assert = require('assert')
const { EventEmitter } = require('events')
const childProcess = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'polaris-perf-'))
const exe = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'
fs.mkdirSync(path.join(temp, 'yt-dlp'), { recursive: true })
fs.writeFileSync(path.join(temp, 'yt-dlp', exe), '')
process.env.APPDATA = temp

const realSpawn = childProcess.spawn
const realNow = Date.now
let now = realNow()
let spawnCount = 0
let active = 0
let maxActive = 0
let serial = 0

class FakeChild extends EventEmitter {
  constructor(args) {
    super()
    this.stdout = new EventEmitter()
    this.stderr = new EventEmitter()
    this.args = args
    this.killed = false
    spawnCount++
    active++
    maxActive = Math.max(maxActive, active)
    setTimeout(() => {
      active--
      if (this.killed) return
      const target = args[args.length - 1]
      const soundcloud = String(target).startsWith('scsearch')
      const row = {
        id: `${soundcloud ? 'sc' : 'yt'}-${++serial}`,
        title: `Perf track ${serial}`,
        uploader: 'Perf artist',
        webpage_url: soundcloud ? 'https://soundcloud.com/perf/track' : 'https://www.youtube.com/watch?v=perf',
        url: 'https://cdn.example/audio.m4a',
        duration: 30
      }
      this.stdout.emit('data', JSON.stringify(row))
      this.emit('close', 0)
    }, 20)
  }

  kill() {
    this.killed = true
    setTimeout(() => this.emit('close', null), 0)
    return true
  }
}

childProcess.spawn = (...args) => new FakeChild(...args)
Date.now = () => now
const ytdlp = require('./src/main/ytdlp')
childProcess.spawn = realSpawn

async function run() {
  const first = await ytdlp.search('cache me', 'youtube', 5)
  assert.strictEqual(first.length, 1)
  const afterFirst = spawnCount
  await ytdlp.search(' CACHE   me ', 'youtube', 5)
  assert.strictEqual(spawnCount, afterFirst, 'search cache should avoid a second spawn')
  now += 5 * 60 * 1000 + 1
  await ytdlp.search('cache me', 'youtube', 5)
  assert.strictEqual(spawnCount, afterFirst + 1, 'expired search should refresh')

  const beforeParallel = spawnCount
  await ytdlp.search('parallel', 'all', 5)
  assert.strictEqual(spawnCount, beforeParallel + 2, 'All search should start both providers')
  assert.ok(maxActive >= 2, 'providers should overlap')

  const pending = ytdlp.search('cancel me', 'youtube', 5, 'cancel-1')
  await new Promise((resolve) => setImmediate(resolve))
  assert.strictEqual(ytdlp.cancelSearch('cancel-1'), true)
  await assert.rejects(pending, (error) => error.name === 'AbortError')

  const beforeResolve = spawnCount
  const [resolvedA, resolvedB] = await Promise.all([
    ytdlp.resolve('same-track', ''),
    ytdlp.resolve('same-track', '')
  ])
  assert.strictEqual(resolvedA.url, resolvedB.url)
  assert.strictEqual(spawnCount, beforeResolve + 1, 'in-flight resolves should dedupe')
  assert.ok(resolvedA.expiresAt > now, 'resolved URL should carry expiry')
  await ytdlp.resolve('same-track', '')
  assert.strictEqual(spawnCount, beforeResolve + 1, 'fresh resolve cache should replay')
  await ytdlp.resolve('same-track', '', true)
  assert.strictEqual(spawnCount, beforeResolve + 2, 'fresh resolve should bypass cache')
  now = resolvedA.expiresAt + 1
  await ytdlp.resolve('same-track', '')
  assert.strictEqual(spawnCount, beforeResolve + 3, 'expired resolve should refresh')

  console.log('PERF SERVICE SMOKE PASS: debounce-ready IPC, LRU expiry, parallel providers, cancellation, resolve dedupe')
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
}).finally(() => {
  Date.now = realNow
  childProcess.spawn = realSpawn
  fs.rmSync(temp, { recursive: true, force: true })
})
