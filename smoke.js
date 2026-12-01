// smoke test: boots the real renderer with the real preload, stubs IPC,
// reports console errors. run: npx electron smoke.js
const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const http = require('http')
const fs = require('fs')

const errors = []
const pendingSearches = new Map()
let searchCalls = 0
const searchCounts = new Map()
const searchLog = []
let cancelledSearches = 0
let resolveCalls = 0
let rangeHits = 0
let mediaHits = 0
const mediaLog = []
let mediaUrl = ''
let mediaServer
let win

const wav = Buffer.alloc(44 + 8000 * 2 * 30)
wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVE', 8)
wav.write('fmt ', 12); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34)
wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40)
mediaServer = http.createServer((req, res) => {
  mediaHits++
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '')
  mediaLog.push({ url: req.url, range: req.headers.range || '' })
  if (range) {
    const start = Number(range[1])
    const end = range[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1
    rangeHits++
    res.writeHead(206, {
      'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${wav.length}`,
      'Content-Length': end - start + 1
    })
    res.end(wav.subarray(start, end + 1))
    return
  }
  res.writeHead(200, { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes', 'Content-Length': wav.length })
  res.end(wav)
})
let smokeAccount = { id: 'smoke', name: 'bludso', handle: '@bludso', avatar: '', banner: '', createdAt: Date.now() }
let smokeHasAccounts = true
const smokeAccounts = [{ id: 'smoke', name: 'bludso', avatar: '' }]

ipcMain.handle('account:status', () => ({ account: smokeAccount, accounts: smokeHasAccounts ? smokeAccounts : [], hasAccounts: smokeHasAccounts }))
ipcMain.handle('account:register', (e, name) => { smokeHasAccounts = true; smokeAccount = { id: 'smoke', name, handle: '@' + name.toLowerCase().replace(/\W/g, ''), avatar: '', banner: '' }; return smokeAccount })
ipcMain.handle('account:login', (e, name) => { smokeAccount = { id: 'smoke', name, handle: '@bludso', avatar: '', banner: '' }; return smokeAccount })
ipcMain.handle('account:logout', () => { smokeAccount = null; return true })
ipcMain.handle('account:update', () => ({ id: 'smoke', name: 'bludso', handle: '@bludso' }))
ipcMain.handle('account:password', () => true)
ipcMain.handle('settings:get', () => ({
  autoplaySimilar: true, doubleClick: 'play', playbackContext: 'empty',
  pauseOnDeviceChange: true, integrations: { youtube: true, discordRpc: false },
  appearance: { theme: 'dark', blurBackground: true },
  overlay: { enabled: false, position: 'top-right' },
  cache: { maxMb: 2048 }, profile: { name: 'bludso', handle: '@bludso', avatar: 'B' }, pro: true
}))
ipcMain.handle('settings:set', () => true)
ipcMain.handle('library:get', () => ({ liked: [], playlists: [], history: [], recentSearches: [] }))
ipcMain.handle('library:set', () => true)
ipcMain.handle('app:info', () => ({ version: '0.6.0', name: 'Polaris', port: 54481, dataDir: process.cwd(), searchCalls, searchCounts: Object.fromEntries(searchCounts), cancelledSearches, resolveCalls, rangeHits, mediaHits, mediaLog: mediaLog.slice(-8), searchLog: searchLog.slice(-12) }))
ipcMain.handle('rpc:status', () => ({ enabled: false, connected: false }))
ipcMain.handle('rpc:setEnabled', () => true)
ipcMain.handle('rpc:activity', () => true)
ipcMain.handle('search', (e, query, source, limit, requestId) => {
  searchCalls++
  searchCounts.set(query, (searchCounts.get(query) || 0) + 1)
  searchLog.push({ query, source, requestId })
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingSearches.delete(requestId)
      resolve([{ id: `smoke-${searchCalls}`, title: query, artist: 'smoke artist', thumb: '', duration: '0:30', seconds: 30, source: source === 'soundcloud' ? 'soundcloud' : 'youtube' }])
    }, query.toLowerCase().includes('slow') ? 700 : 100)
    pendingSearches.set(requestId, { timer, resolve })
  })
})
ipcMain.handle('search:cancel', (e, requestId) => {
  const pending = pendingSearches.get(requestId)
  if (!pending) return false
  clearTimeout(pending.timer)
  pendingSearches.delete(requestId)
  pending.resolve(null)
  cancelledSearches++
  return true
})
ipcMain.handle('artist:page', () => ({ artist: '', albums: [], singles: [] }))
ipcMain.handle('resolve', () => {
  resolveCalls++
  return { track: { id: 'smoke', title: 'smoke track', artist: 'smoke artist', seconds: 30 }, url: `${mediaUrl}?resolve=${resolveCalls}`, expiresAt: Date.now() + 3600000 }
})
ipcMain.handle('lyrics', () => ({
  lines: [
    { time: 0, text: 'First word glows' },
    { time: 2, text: 'Second line moves' },
    { time: 4, text: 'Third line waits' }
  ],
  plain: ''
}))
ipcMain.handle('setup:ytdlp', () => ({ ok: false, error: 'smoke' }))
ipcMain.handle('win:min', () => {})
ipcMain.handle('win:max', () => {})
ipcMain.handle('win:close', () => {})
ipcMain.handle('shell:open', () => {})
ipcMain.handle('room:host', () => ({ code: 'TEST01', port: 54481, ips: ['127.0.0.1'] }))
ipcMain.handle('room:join', () => null)
ipcMain.handle('room:joinUrl', () => null)
ipcMain.handle('room:leave', () => {})
ipcMain.handle('room:action', () => true)
ipcMain.handle('stream:cache', () => true)
ipcMain.handle('mini:command', () => true)
ipcMain.handle('mini:state:set', () => true)
ipcMain.handle('mini:state:get', () => null)
ipcMain.handle('mini:toggle', () => true)
ipcMain.handle('mini:close', () => true)
ipcMain.handle('tunnel:status', () => ({ running: false, url: null }))

app.whenReady().then(async () => {
  await new Promise((resolve) => mediaServer.listen(0, '127.0.0.1', resolve))
  mediaUrl = `http://127.0.0.1:${mediaServer.address().port}/smoke.wav`
  win = new BrowserWindow({
    width: 1280, height: 800, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'src/main/preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false
    }
  })
  win.webContents.on('console-message', (e, level, msg) => {
    if (level >= 2) errors.push(msg)
  })
  win.webContents.on('render-process-gone', (e, d) => errors.push('RENDERER GONE: ' + JSON.stringify(d)))
  win.loadFile(path.join(__dirname, 'dist/index.html')).then(() => {
    setTimeout(async () => {
      try {
        const html = await win.webContents.executeJavaScript(
          `({ len: document.getElementById('root').innerHTML.length, title: document.querySelector('.app-name')?.textContent, sidebar: !!document.querySelector('.sidebar'), playerbar: !!document.querySelector('.playerbar'), settingsButtons: document.querySelectorAll('[title="Settings"]').length })`
        )
        console.log('ROOT_HTML_LEN:', html.len)
        console.log('APP_NAME:', html.title)
        console.log('SIDEBAR:', html.sidebar, 'PLAYERBAR:', html.playerbar, 'SETTINGS_BUTTONS:', html.settingsButtons)
        console.log('CONSOLE_ERRORS:', errors.length ? errors.slice(0, 5) : 'none')
        const ok = html.len > 500 && html.sidebar && html.playerbar && html.settingsButtons === 1 && errors.length === 0

        let uiOk = false
        let authOk = false
        try {
          const ui = await win.webContents.executeJavaScript(`(async () => {
            const wait = () => new Promise(r => setTimeout(r, 120))
            const click = (sel) => { const el = document.querySelector(sel); if (!el) throw new Error('missing ' + sel); el.click() }
            click('.playerbar [title="Queue"]'); await wait()
            const queueOnly = !!document.querySelector('.queue-panel') && !document.querySelector('.lyrics-panel')
            click('.playerbar [title="Lyrics"]'); await wait()
            const lyricsOnly = !!document.querySelector('.lyrics-panel') && !document.querySelector('.queue-panel')
            click('.playerbar [title="Lyrics"]'); await wait()
            const toggledOff = !document.querySelector('.lyrics-panel') && !document.querySelector('.queue-panel')
            document.querySelector('.vol-wrap').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); await wait()
            const hud = document.querySelector('.vol-hud')
            const hudAbove = !!hud && hud.parentElement === document.body && Number(getComputedStyle(hud).zIndex) > 1000
            click('.side-btn.account'); await wait()
            const accountPage = !!document.querySelector('.account-banner') && !!document.querySelector('.account-avatar')
            return { queueOnly, lyricsOnly, toggledOff, hudAbove, accountPage }
          })()`)
          console.log('UI:', JSON.stringify(ui))
          uiOk = Object.values(ui).every(Boolean)

          smokeAccount = null
          smokeHasAccounts = false
          await win.loadFile(path.join(__dirname, 'dist/index.html'))
          await new Promise((r) => setTimeout(r, 600))
          const registered = await win.webContents.executeJavaScript(`(async () => {
            const set = (el, value) => {
              const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
              setter.call(el, value)
              el.dispatchEvent(new Event('input', { bubbles: true }))
            }
            const inputs = document.querySelectorAll('.auth-form input')
            if (inputs.length !== 3) return false
            set(inputs[0], 'New Listener')
            set(inputs[1], 'secret123')
            set(inputs[2], 'secret123')
            document.querySelector('.auth-submit').click()
            await new Promise(r => setTimeout(r, 400))
            return !!document.querySelector('.app')
          })()`)

          smokeAccount = null
          smokeHasAccounts = true
          await win.loadFile(path.join(__dirname, 'dist/index.html'))
          await new Promise((r) => setTimeout(r, 600))
          const loggedIn = await win.webContents.executeJavaScript(`(async () => {
            const set = (el, value) => {
              const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
              setter.call(el, value)
              el.dispatchEvent(new Event('input', { bubbles: true }))
            }
            const inputs = document.querySelectorAll('.auth-form input')
            if (inputs.length !== 2 || !document.querySelector('.auth-screen')) return false
            set(inputs[0], 'bludso')
            set(inputs[1], 'secret123')
            document.querySelector('.auth-submit').click()
            await new Promise(r => setTimeout(r, 400))
            return !!document.querySelector('.app')
          })()`)
          authOk = registered && loggedIn
          console.log('AUTH_UI:', { registered, loggedIn })
        } catch (e) {
          console.log('UI CHECK FAIL', e.message)
        }

        win.show()
        win.focus()

        let perfOk = false
        try {
          const perf = await win.webContents.executeJavaScript(`(async () => {
            const wait = (ms) => new Promise(r => setTimeout(r, ms))
            const info = () => window.polaris.app.info()
            const searchCount = async (query) => (await info()).searchCounts[query] || 0
            const set = (el, value) => {
              el.value = value
              const propsKey = Object.keys(el).find((key) => key.startsWith('__reactProps'))
              el[propsKey].onChange({ target: el })
            }
            window.__perfPhase = 'open-search'
            document.querySelector('.side-btn[title="Search"]').click()
            let input = null
            for (let i = 0; i < 12 && !input; i++) {
              await wait(25)
              input = document.querySelector('.search-input-row input')
            }
            if (!input) throw new Error('search input missing: ' + !!document.querySelector('.search-overlay'))
            window.__perfPhase = 'debounce-before'
            const before = await searchCount('fast query')
            window.__perfPhase = 'debounce-set'
            set(input, 'fast query')
            await wait(70)
            window.__perfPhase = 'debounce-during'
            const during = await searchCount('fast query')
            await wait(180)
            window.__perfPhase = 'debounce-after'
            const after = await searchCount('fast query')
            const debounced = during === before && after === before + 1

            window.__perfPhase = 'cancel-search'
            set(input, 'slow query')
            await wait(220)
            const beforeCancel = (await info()).cancelledSearches
            set(input, 'fresh query')
            await wait(40)
            const cancelled = (await info()).cancelledSearches > beforeCancel
            await wait(260)
            const staleGone = !document.querySelector('.r-title')?.textContent.includes('slow query')

            window.__perfPhase = 'play-stream'
            set(input, 'smoke track')
            await wait(360)
            document.querySelector('.r-thumb').click()
            await wait(1100)
            document.querySelector('.search-overlay').click()
            await wait(260)
            const played = document.querySelector('.pb-title')?.textContent.includes('smoke track')
            const timeText = document.querySelector('.pb-seek .t')?.textContent || '0:00'
            const [timeMinutes, timeSeconds] = timeText.split(':').map(Number)
            const playbackAdvanced = timeMinutes * 60 + timeSeconds > 0
            const mediaStats = await info()
            const rangeOk = mediaStats.rangeHits > 0

            window.__perfPhase = 'lyrics-sync'
            document.querySelector('.playerbar [title="Lyrics"]').click()
            await wait(350)
            document.querySelectorAll('.lyric-line')[1]?.click()
            await wait(220)
            const bar = document.querySelector('.playerbar').getBoundingClientRect()
            const right = document.querySelector('.pb-right').getBoundingClientRect()
            const active = document.querySelector('.lyric-line.active')
            const singing = document.querySelector('.lyric-line.active .lyric-word.singing')
            await wait(450)
            const streamStable = !document.querySelector('.toast')?.textContent.includes('stream died')
            return {
              debounced, debounceStats: { before, during, after, value: input.value, log: (await info()).searchLog }, cancelled, staleGone, played, playbackAdvanced, rangeOk, mediaStats: { hits: mediaStats.mediaHits, rangeHits: mediaStats.rangeHits, log: mediaStats.mediaLog }, streamStable,
              compactBar: bar.height >= 64 && bar.height <= 72,
              tightActions: right.width < 260,
              controlsHidden: getComputedStyle(document.querySelector('.playerbar .pb-controls')).display === 'none',
              lyricStats: { lines: document.querySelectorAll('.lyric-line').length, active: active?.textContent, singing: !!singing, sung: document.querySelectorAll('.lyric-word.sung').length, time: document.querySelector('.pb-seek .t')?.textContent },
              wordSync: !!singing && !!active && document.querySelectorAll('.lyric-word.sung').length > 0,
              transformProgress: getComputedStyle(document.querySelector('.lyrics-seek .seek-fill')).transform !== 'none',
              lyricWillChange: !!active && getComputedStyle(active).willChange === 'transform'
            }
          })()`)
          console.log('PERF_UI:', JSON.stringify(perf))
          perfOk = Object.values(perf).every(Boolean)
        } catch (e) {
          const phase = await win.webContents.executeJavaScript('window.__perfPhase').catch(() => 'unknown')
          console.log('PERF UI CHECK FAIL', phase, e.stack || e.message, 'ERRORS:', errors.slice(-5))
        }

        if (process.env.SMOKE_CAPTURE) {
          await win.webContents.executeJavaScript(`(async () => {
            document.querySelector('.playerbar [title="Lyrics"]').click()
            await new Promise(r => setTimeout(r, 450))
          })()`)
          fs.writeFileSync('smoke-playerbar.png', (await win.webContents.capturePage()).toPNG())
          await win.webContents.executeJavaScript(`(async () => {
            document.querySelector('.playerbar [title="Lyrics"]').click()
            await new Promise(r => setTimeout(r, 450))
          })()`)
          fs.writeFileSync('smoke-lyrics.png', (await win.webContents.capturePage()).toPNG())
        }

        // mini view check
        let miniOk = false
        try {
          const m = new BrowserWindow({
            width: 400, height: 110, show: false,
            webPreferences: {
              preload: path.join(__dirname, 'src/main/preload.js'),
              contextIsolation: true, nodeIntegration: false, sandbox: false
            }
          })
          await m.loadFile(path.join(__dirname, 'dist/index.html'), { query: { mini: '1' } })
          await new Promise((r) => setTimeout(r, 1500))
          const miniHtml = await m.webContents.executeJavaScript(`({ mini: !!document.querySelector('.mini'), drag: !!document.querySelector('.mini-drag'), bodyMini: document.body.classList.contains('mini-body') })`)
          console.log('MINI:', miniHtml.mini, '| DRAG:', miniHtml.drag, '| BODY_CLASS:', miniHtml.bodyMini)
          miniOk = miniHtml.mini && miniHtml.drag && miniHtml.bodyMini
          m.destroy()
        } catch (e) {
          console.log('MINI CHECK FAIL', e.message)
        }

        const passed = ok && miniOk && uiOk && authOk && perfOk
        console.log(passed ? 'SMOKE PASS' : 'SMOKE FAIL')
        mediaServer.close()
        app.exit(passed ? 0 : 1)
      } catch (e) {
        console.log('SMOKE FAIL', e.message)
        app.exit(1)
      }
    }, 4000)
  }).catch((e) => { console.log('LOAD FAIL', e.message); app.exit(1) })
})
