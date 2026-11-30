const { spawn, execFile } = require('child_process')
const path = require('path')
const fs = require('fs')
const os = require('os')

const EXE = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp'
const candidates = [
  path.join(process.resourcesPath || '', 'bin', EXE), // packaged: resources/bin
  path.join(__dirname, '..', '..', 'bin', EXE),
  path.join(__dirname, '..', '..', '..', 'bin', EXE),
  path.join(os.homedir(), 'bin', EXE),
  path.join(process.env.APPDATA || '', 'yt-dlp', EXE),
  EXE // on PATH
]

function findBinary() {
  for (const c of candidates) {
    try {
      if (c === EXE) {
        // test PATH availability quickly
        const r = require('child_process').spawnSync(EXE, ['--version'], { timeout: 5000 })
        if (r.status === 0) return EXE
      } else if (fs.existsSync(c)) {
        return c
      }
    } catch {}
  }
  return null
}

let binary = null
function getBinary() { if (!binary) binary = findBinary(); return binary }

async function ensureBinary() {
  if (getBinary()) return { ok: true, path: getBinary(), installed: true }
  const dir = path.join(process.env.APPDATA || os.homedir(), 'yt-dlp')
  fs.mkdirSync(dir, { recursive: true })
  const target = path.join(dir, EXE)
  const url = process.platform === 'win32'
    ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
    : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp'
  try {
    const r = await fetch(url)
    if (!r.ok) throw new Error('http ' + r.status)
    const buf = Buffer.from(await r.arrayBuffer())
    fs.writeFileSync(target, buf)
    if (process.platform !== 'win32') fs.chmodSync(target, 0o755)
    binary = target
    return { ok: true, path: target, installed: false }
  } catch (e) {
    return { ok: false, error: e.message }
  }
}

function run(args, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const bin = getBinary()
    if (!bin) return reject(new Error('yt-dlp not found. winget install yt-dlp, or put yt-dlp.exe in the bin folder.'))
    let out = ''
    let err = ''
    let done = false
    const child = spawn(bin, args, { windowsHide: true })
    const timer = setTimeout(() => {
      if (!done) { done = true; try { child.kill() } catch {}; reject(new Error('yt-dlp timeout')) }
    }, timeoutMs)
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { err += d })
    child.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); reject(e) } })
    child.on('close', (code) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (code === 0) resolve(out)
      else reject(new Error(err.trim() || `yt-dlp exit ${code}`))
    })
  })
}

function parseLines(out) {
  return out.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
}

const COMMON_ARGS = [
  '--no-warnings', '--no-playlist', '--no-check-certificate',
  // web_safari and tv both dodge most throttle triggers; default is the last resort
  '--extractor-args', 'youtube:player_client=web_safari,tv,default;-1',
  '--socket-timeout', '10', '--retries', '2'
]

function fmtDuration(seconds) {
  if (!seconds || !isFinite(seconds)) return ''
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

function normalize(e, source) {
  const id = e.id || e.videoId || e.display_id
  let url = e.webpage_url || e.url || (e.id ? `https://www.youtube.com/watch?v=${e.id}` : '')
  return {
    id,
    title: e.title || 'Unknown',
    artist: (e.artist || e.channel || e.uploader || 'Unknown').replace(/\s*-\s*Topic$/i, ''),
    album: e.album || '',
    thumb: e.thumbnail || e.thumbnails?.[0]?.url || '',
    duration: fmtDuration(e.duration),
    seconds: e.duration || 0,
    url,
    source: source || (url.includes('soundcloud') ? 'soundcloud' : url.includes('spotify') ? 'spotify' : 'youtube'),
    explicit: /explicit/i.test(e.title || '')
  }
}

async function search(query, source = 'all', limit = 12) {
  await ensureBinary().catch(() => {})
  const n = Math.min(Math.max(Number(limit) || 12, 1), 30)
  const results = []
  const targets = []

  if (source === 'all' || source === 'youtube') targets.push({ src: 'youtube', q: `ytsearch${n}:${query}` })
  if (source === 'all' || source === 'soundcloud') targets.push({ src: 'soundcloud', q: `scsearch${Math.min(n, 8)}:${query}` })

  for (const t of targets) {
    try {
      const out = await run([...COMMON_ARGS, '-j', '--flat-playlist', t.q], 25000)
      for (const e of parseLines(out)) results.push(normalize(e, t.src))
    } catch (e) {
      if (t.src === 'youtube' && source === 'youtube') throw e
      // soundcloud failure shouldn't kill youtube results
    }
  }

  // dedupe by title+artist, stable order
  const seen = new Set()
  const dedup = results.filter((r) => {
    const k = (r.title + '|' + r.artist).toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return dedup.slice(0, n)
}

// resolved streams, main-side cache — replays within a session skip the yt-dlp spawn entirely
const resolveCache = new Map()
const RESOLVE_TTL = 3 * 60 * 60 * 1000

async function resolve(id, url) {
  await ensureBinary().catch(() => {})
  const target = url || (id ? `https://www.youtube.com/watch?v=${id}` : null)
  if (!target) throw new Error('nothing to resolve')

  const key = id || target
  const cached = resolveCache.get(key)
  if (cached && Date.now() - cached.at < RESOLVE_TTL) return cached.value
  if (cached) resolveCache.delete(key)

  const out = await run([
    ...COMMON_ARGS, '-j', '--no-playlist',
    '-f', 'bestaudio/best',
    target
  ], 45000)
  const e = JSON.parse(out.trim().split('\n').pop())
  const meta = normalize(e, target.includes('soundcloud') ? 'soundcloud' : 'youtube')
  const direct = e.url || (e.formats?.find((f) => f.url)?.url)
  if (!direct) throw new Error('no audio url resolved')
  const value = { track: meta, url: direct }
  resolveCache.set(key, { at: Date.now(), value })
  if (resolveCache.size > 200) resolveCache.delete(resolveCache.keys().next().value)
  return value
}

// raw search for trending/albums on home
async function browse(query, limit = 8) {
  try {
    return await search(query, 'youtube', limit)
  } catch {
    return []
  }
}

// artist page: albums and singles off YouTube Music, youtube search as fallback
async function artistPage(artist, limit = 24) {
  await ensureBinary().catch(() => {})
  const n = Math.min(Math.max(Number(limit) || 24, 8), 40)
  const albums = []
  const singles = []
  const seenAlbums = new Set()
  const seenSongs = new Set()
  const pushAlbum = (e, name) => {
    const k = name.toLowerCase()
    if (seenAlbums.has(k)) return
    seenAlbums.add(k)
    albums.push({
      id: e.id || e.videoId || '',
      title: name,
      thumb: e.thumb || e.thumbnail || (e.thumbnails && e.thumbnails[0] && e.thumbnails[0].url) || '',
      artist,
      url: e.webpage_url || (e.id ? `https://www.youtube.com/watch?v=${e.id}` : ''),
      duration: fmtDuration(e.duration),
      seconds: e.duration || 0
    })
  }

  // try YouTube Music first — its flat results carry album markers
  try {
    const out = await run([...COMMON_ARGS, '-j', '--flat-playlist', `ytmsearch${n}:${artist}`], 30000)
    for (const e of parseLines(out)) {
      const title = String(e.title || '').trim()
      if (!title) continue
      const albumName = e.album && e.album !== title ? e.album : (/full album|\(album\)|^album\b/i.test(title) ? title : '')
      if (albumName) { pushAlbum(e, albumName); continue }
      const norm = normalize(e, 'youtube')
      const k = (norm.title + '|' + norm.artist).toLowerCase()
      if (seenSongs.has(k)) continue
      seenSongs.add(k)
      singles.push(norm)
    }
  } catch {}

  // fallback when ytm returns nothing usable: plain youtube searches
  if (!albums.length && !singles.length) {
    try {
      const albumRes = await search(`${artist} full album`, 'youtube', 10)
      for (const r of albumRes) pushAlbum(r, r.title)
    } catch {}
    try {
      singles.push(...await search(artist, 'youtube', 15))
    } catch {}
  }

  return {
    artist,
    albums: albums.slice(0, 12),
    singles: singles.slice(0, 20)
  }
}

module.exports = { search, resolve, browse, artistPage, ensureBinary, getBinary, fmtDuration }
