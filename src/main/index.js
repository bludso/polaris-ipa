const { app, BrowserWindow, ipcMain, shell, globalShortcut } = require('electron')
const path = require('path')
const fs = require('fs')
const { getPort, startServer, stopServer, hostRoom, joinRoom, joinRoomUrl, leaveRoom, sendRoomAction, updateRoomState, cacheStream, setActionListener } = require('./server')
const ytdlp = require('./ytdlp')
const lyrics = require('./lyrics')
const settings = require('./settings')
const library = require('./library')
const rpc = require('./discordRPC')
const tunnel = require('./tunnel')

let win = null
let mini = null
let miniState = null
let serverPort = 0

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1000,
    minHeight: 640,
    frame: false,
    backgroundColor: '#0c0c0e',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  if (process.env.VITE_DEV_SERVER_URL || !app.isPackaged) {
    const dev = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173'
    win.loadURL(dev)
  } else {
    win.loadFile(path.join(__dirname, '../../dist/index.html'))
  }
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => { win = null; if (mini && !mini.isDestroyed()) mini.close() })
}

function send(event, payload) {
  if (win && !win.isDestroyed()) win.webContents.send('app:event', { event, payload })
}

function sendTo(target, event, payload) {
  if (target && !target.isDestroyed()) target.webContents.send('app:event', { event, payload })
}

// ---- miniplayer ----
function createMini() {
  if (mini && !mini.isDestroyed()) { mini.close(); mini = null; return }
  mini = new BrowserWindow({
    width: 400,
    height: 110,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  mini.setAlwaysOnTop(true, 'screen-saver')
  mini.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  mini.once('ready-to-show', () => mini.show())
  if (process.env.VITE_DEV_SERVER_URL || !app.isPackaged) {
    const dev = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173'
    mini.loadURL(dev + '?mini=1')
  } else {
    mini.loadFile(path.join(__dirname, '../../dist/index.html'), { query: { mini: '1' } })
  }
  mini.on('closed', () => { mini = null })
}

app.whenReady().then(async () => {
  createWindow()
  serverPort = await getPort().then(async (p) => {
    try { await startServer(p) } catch { return 0 }
    return p
  })
  rpc.setSend(send)
  // one-time migration: RPC is default-on from 0.3.0; existing installs
  // that never touched the toggle get flipped once, deliberate offs stick
  const st0 = settings.get()
  if (st0.integrations && !st0.integrations.discordRpc && !st0.integrations.rpcMigrated) {
    settings.set({ integrations: { ...st0.integrations, discordRpc: true, rpcMigrated: true } })
  }
  rpc.setEnabled(!!settings.get()?.integrations?.discordRpc)
  tunnel.setSend(send)
  setActionListener((action) => send('room:action', action))
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })

  // miniplayer toggle — several combos: Alt+Shift+O can be eaten by
  // keyboard-layout dead keys (AltGr+Shift+O on some layouts), so register fallbacks
  const miniCombos = ['Alt+Shift+O', 'Control+Shift+O', 'Alt+M']
  let registeredMini = false
  for (const combo of miniCombos) {
    if (globalShortcut.register(combo, createMini)) {
      registeredMini = true
      break
    }
  }
  if (!registeredMini) console.error('miniplayer hotkey registration failed:', miniCombos.join(', '))
  // windows volume / media keys → renderer
  const mediaKeys = ['VolumeUp', 'VolumeDown', 'VolumeMute', 'MediaPlayPause', 'MediaNextTrack', 'MediaPreviousTrack']
  for (const k of mediaKeys) globalShortcut.register(k, () => send('media:key', k))
})

app.on('will-quit', () => globalShortcut.unregisterAll())

app.on('window-all-closed', () => {
  tunnel.stop()
  stopServer().catch(() => {})
  rpc.clear()
  if (process.platform !== 'darwin') app.quit()
})

// ---- window controls ----
ipcMain.handle('win:min', () => win?.minimize())
ipcMain.handle('win:max', () => { if (win) { win.isMaximized() ? win.unmaximize() : win.maximize() } })
ipcMain.handle('win:close', () => win?.close())

ipcMain.handle('app:info', () => ({ version: app.getVersion(), name: app.getName(), port: serverPort, dataDir: app.getPath('userData') }))

// ---- settings ----
ipcMain.handle('settings:get', () => settings.get())
ipcMain.handle('settings:set', (e, patch) => settings.set(patch))

// ---- library ----
ipcMain.handle('library:get', () => library.get())
ipcMain.handle('library:set', (e, data) => library.set(data))

// ---- search / streams ----
ipcMain.handle('search', (e, query, source, limit) => ytdlp.search(query, source, limit))
ipcMain.handle('artist:page', (e, name) => ytdlp.artistPage(name))
ipcMain.handle('resolve', (e, id, url) => ytdlp.resolve(id, url))
ipcMain.handle('lyrics', (e, title, artist, album, duration) => {
  const s = settings.get() || {}
  return lyrics.get(title, artist, album, duration, s.integrations?.geniusToken)
})
ipcMain.handle('setup:ytdlp', () => ytdlp.ensureBinary())

// ---- miniplayer ----
ipcMain.handle('mini:command', (e, cmd) => { send('mini:command', cmd); return true })
ipcMain.handle('mini:state:set', (e, state) => { miniState = state; sendTo(mini, 'mini:state', state); return true })
ipcMain.handle('mini:state:get', () => miniState)
ipcMain.handle('mini:toggle', () => { createMini(); return true })
ipcMain.handle('mini:close', () => { if (mini && !mini.isDestroyed()) mini.close(); return true })

// ---- discord rpc ----
ipcMain.handle('rpc:set', (e, enabled) => rpc.setEnabled(enabled))
ipcMain.handle('rpc:activity', (e, act) => rpc.setActivity(act))
ipcMain.handle('rpc:status', () => rpc.status())

// ---- rooms ----
ipcMain.handle('room:host', async (e, name) => {
  const info = await hostRoom(serverPort, name)
  send('room:update', info)
  return info
})
ipcMain.handle('room:join', (e, host, port, code, name) => {
  return new Promise((resolve) => {
    joinRoom(host, port, code, name, (info) => {
      send('room:update', info)
      resolve(info)
    }, () => resolve(null))
  })
})
ipcMain.handle('room:joinUrl', (e, url, code, name) => {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), 12000)
    joinRoomUrl(url, code, name, (info) => {
      clearTimeout(t)
      send('room:update', info)
      resolve(info)
    }, () => {
      clearTimeout(t)
      resolve(null)
    })
  })
})
ipcMain.handle('room:leave', () => leaveRoom())
ipcMain.handle('room:action', (e, action) => sendRoomAction(action))
ipcMain.handle('room:state', (e, state) => updateRoomState(state))
ipcMain.handle('stream:cache', (e, id, url) => { cacheStream(id, url); return true })
ipcMain.handle('tunnel:start', (e) => tunnel.start(serverPort))
ipcMain.handle('tunnel:stop', () => tunnel.stop())
ipcMain.handle('tunnel:status', () => tunnel.status())
ipcMain.handle('shell:open', (e, url) => shell.openExternal(url))
