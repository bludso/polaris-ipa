// Live shim test — search, resolve, lyrics against real YouTube innertube / lrclib.
// Run: node shim-test.js  (from polaris/iphone — ws not needed, no deps used)
const fs = require('fs')
const vm = require('vm')

const store = new Map()
global.window = global
global.document = { body: { classList: { add: () => {} } } }
global.localStorage = {
  getItem: (k) => store.has(k) ? store.get(k) : null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
}
global.navigator = { userAgent: 'shim-test' }
global.WebSocket = class FakeWS {
  constructor() { throw new Error('no ws in test') }
}
global.location = { protocol: 'file:' }

const src = fs.readFileSync(__dirname + '/shim.js', 'utf8')
vm.runInThisContext(src, { filename: 'shim.js' })

const log = (label, v) => {
  if (v && v.length) console.log(label, '→', v.length, 'hits, first:', JSON.stringify(v[0]).slice(0, 220))
  else console.log(label, '→', JSON.stringify(v).slice(0, 220))
}

;(async () => {
  const t0 = Date.now()
  const res = await window.polaris.search('blinding lights', 'youtube', 3)
  log('search', res)
  console.log('search took', Date.now() - t0, 'ms')

  if (res?.[0]) {
    const t1 = Date.now()
    const track = await window.polaris.resolve(res[0].id, res[0].url)
    log('resolve', track)
    console.log('resolve took', Date.now() - t1, 'ms')
    if (track?.url) {
      console.log('stream url prefix:', track.url.slice(0, 60))
      const t2 = Date.now()
      const lyr = await window.polaris.lyrics(track.title, track.artist, track.album, track.seconds)
      log('lyrics', lyr)
      console.log('lyrics took', Date.now() - t2, 'ms')
    }
  }
})().catch((e) => { console.error('TEST FAIL:', e.message); process.exit(1) })
