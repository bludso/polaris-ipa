const { contextBridge, ipcRenderer } = require('electron')

const listeners = new Map()

contextBridge.exposeInMainWorld('polaris', {
  win: {
    min: () => ipcRenderer.invoke('win:min'),
    max: () => ipcRenderer.invoke('win:max'),
    close: () => ipcRenderer.invoke('win:close')
  },
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    openExternal: (url) => ipcRenderer.invoke('shell:open', url)
  },
  account: {
    status: () => ipcRenderer.invoke('account:status'),
    register: (name, password) => ipcRenderer.invoke('account:register', name, password),
    login: (name, password) => ipcRenderer.invoke('account:login', name, password),
    logout: () => ipcRenderer.invoke('account:logout'),
    update: (patch) => ipcRenderer.invoke('account:update', patch),
    changePassword: (currentPassword, nextPassword) => ipcRenderer.invoke('account:password', currentPassword, nextPassword)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (patch) => ipcRenderer.invoke('settings:set', patch)
  },
  library: {
    get: () => ipcRenderer.invoke('library:get'),
    set: (data) => ipcRenderer.invoke('library:set', data)
  },
  search: (query, source, limit, requestId) => ipcRenderer.invoke('search', query, source, limit, requestId),
  searchAlbums: (query, limit) => ipcRenderer.invoke('search:albums', query, limit),
  cancelSearch: (requestId) => ipcRenderer.invoke('search:cancel', requestId),
  artistPage: (name) => ipcRenderer.invoke('artist:page', name),
  artistPreheat: (name) => ipcRenderer.invoke('artist:preheat', name),
  albumPage: (albumId, title, artist) => ipcRenderer.invoke('album:page', albumId, title, artist),
  albumPreheat: (albumId, title, artist) => ipcRenderer.invoke('album:preheat', albumId, title, artist),
  related: (id, limit) => ipcRenderer.invoke('related', id, limit),
  resolve: (id, url, fresh, priority) => ipcRenderer.invoke('resolve', id, url, fresh, priority),
  prefetch: (id, url) => ipcRenderer.invoke('prefetch', id, url),
  playlist: (url) => ipcRenderer.invoke('playlist', url),
  lyrics: (title, artist, album, duration) => ipcRenderer.invoke('lyrics', title, artist, album, duration),
  setupYtdlp: () => ipcRenderer.invoke('setup:ytdlp'),
  ytAccount: {
    status: () => ipcRenderer.invoke('ytaccount:status'),
    link: () => ipcRenderer.invoke('ytaccount:link'),
    unlink: () => ipcRenderer.invoke('ytaccount:unlink')
  },
  rpc: {
    setEnabled: (on, clientId) => ipcRenderer.invoke('rpc:set', on, clientId),
    activity: (act) => ipcRenderer.invoke('rpc:activity', act),
    status: () => ipcRenderer.invoke('rpc:status')
  },
  room: {
    host: (name) => ipcRenderer.invoke('room:host', name),
    join: (host, port, code, name) => ipcRenderer.invoke('room:join', host, port, code, name),
    joinUrl: (url, code, name) => ipcRenderer.invoke('room:joinUrl', url, code, name),
    leave: () => ipcRenderer.invoke('room:leave'),
    action: (action) => ipcRenderer.invoke('room:action', action),
    state: (state) => ipcRenderer.invoke('room:state', state)
  },
  tunnel: {
    start: () => ipcRenderer.invoke('tunnel:start'),
    stop: () => ipcRenderer.invoke('tunnel:stop'),
    status: () => ipcRenderer.invoke('tunnel:status')
  },
  sync: {
    status: () => ipcRenderer.invoke('sync:status'),
    login: (username, password) => ipcRenderer.invoke('sync:login', username, password),
    register: (username, password) => ipcRenderer.invoke('sync:register', username, password),
    logout: () => ipcRenderer.invoke('sync:logout'),
    state: (state) => ipcRenderer.invoke('sync:state', state),
    command: (command) => ipcRenderer.invoke('sync:command', command),
    transfer: (deviceId, positionMs) => ipcRenderer.invoke('sync:transfer', deviceId, positionMs),
    api: (method, path, body) => ipcRenderer.invoke('sync:api', method, path, body)
  },
  streamCache: (id, url) => ipcRenderer.invoke('stream:cache', id, url),
  mini: {
    command: (cmd) => ipcRenderer.invoke('mini:command', cmd),
    state: (state) => ipcRenderer.invoke('mini:state:set', state),
    getState: () => ipcRenderer.invoke('mini:state:get'),
    toggle: () => ipcRenderer.invoke('mini:toggle'),
    close: () => ipcRenderer.invoke('mini:close')
  },
  onEvent: (name, cb) => {
    if (!listeners.has(name)) {
      listeners.set(name, new Set())
      ipcRenderer.on('app:event', (e, msg) => {
        if (msg.event === name) listeners.get(name)?.forEach((f) => f(msg.payload))
      })
    }
    listeners.get(name).add(cb)
    return () => listeners.get(name)?.delete(cb)
  },
  offEvent: (name, cb) => listeners.get(name)?.delete(cb)
})
