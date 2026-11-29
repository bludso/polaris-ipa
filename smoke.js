// smoke test: boots the real renderer with the real preload, stubs IPC,
// reports console errors. run: npx electron smoke.js
const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')

const errors = []
let win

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
ipcMain.handle('app:info', () => ({ version: '0.5.2', name: 'Polaris', port: 54481, dataDir: process.cwd() }))
ipcMain.handle('rpc:status', () => ({ enabled: false, connected: false }))
ipcMain.handle('rpc:setEnabled', () => true)
ipcMain.handle('rpc:activity', () => true)
ipcMain.handle('search', () => [])
ipcMain.handle('artist:page', () => ({ artist: '', albums: [], singles: [] }))
ipcMain.handle('resolve', () => ({ track: {}, url: '' }))
ipcMain.handle('lyrics', () => ({ lines: [], plain: '' }))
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

app.whenReady().then(() => {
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
          `({ len: document.getElementById('root').innerHTML.length, title: document.querySelector('.app-name')?.textContent, sidebar: !!document.querySelector('.sidebar'), playerbar: !!document.querySelector('.playerbar') })`
        )
        console.log('ROOT_HTML_LEN:', html.len)
        console.log('APP_NAME:', html.title)
        console.log('SIDEBAR:', html.sidebar, 'PLAYERBAR:', html.playerbar)
        console.log('CONSOLE_ERRORS:', errors.length ? errors.slice(0, 5) : 'none')
        const ok = html.len > 500 && html.sidebar && html.playerbar && errors.length === 0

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

        console.log(ok && miniOk ? 'SMOKE PASS' : 'SMOKE FAIL')
        app.exit(ok ? 0 : 1)
      } catch (e) {
        console.log('SMOKE FAIL', e.message)
        app.exit(1)
      }
    }, 4000)
  }).catch((e) => { console.log('LOAD FAIL', e.message); app.exit(1) })
})
