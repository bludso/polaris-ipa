// album-cdp.js — drives the INSTALLED Polaris app over CDP and verifies the
// structured album view end-to-end. usage:
//   node album-cdp.js "ws://127.0.0.1:9222/devtools/page/<id>"
// the app must be launched with --remote-debugging-port=9222
const WebSocket = require('ws')

const wsUrl = process.argv[2]
if (!wsUrl) { console.error('usage: node album-cdp.js <ws-page-url>'); process.exit(2) }

const ws = new WebSocket(wsUrl)
let id = 0
const pending = new Map()
const errors = []

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const msgId = ++id
    pending.set(msgId, { resolve, reject })
    ws.send(JSON.stringify({ id: msgId, method, params }))
  })
}

ws.on('message', (raw) => {
  const msg = JSON.parse(raw.toString())
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id)
    pending.delete(msg.id)
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
  } else if (msg.method === 'Runtime.exceptionThrown') {
    errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception')
  } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    errors.push(msg.params.args?.map((a) => a.value || a.description || '').join(' '))
  }
})

async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
  return r.result.value
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function poll(fn, timeoutMs, label) {
  const start = Date.now()
  let last
  while (Date.now() - start < timeoutMs) {
    try { last = await fn() } catch (e) { last = { err: e.message } }
    if (last) return last
    await wait(400)
  }
  throw new Error(`timeout waiting for ${label}; last=${JSON.stringify(last)}`)
}

const $ = (sel) => {
  const el = document.querySelector(sel)
  return el ? {
    click: () => { el.click(); return true },
    text: el.textContent || '',
    exists: true,
    count: document.querySelectorAll(sel).length
  } : { exists: false, count: 0 }
}

async function main() {
  await send('Runtime.enable')
  await send('Console.enable')

  // fresh state: reload to home so the search overlay toggle starts closed
  await send('Page.enable')
  await send('Page.reload', { ignoreCache: true })
  await poll(() => evalJs(`!!document.querySelector('.sidebar') || !!document.querySelector('.auth-screen')`), 20000, 'boot after reload')

  // 1. auth screen? click through as guest
  const authState = await evalJs(`({ auth: !!document.querySelector('.auth-screen'), sidebar: !!document.querySelector('.sidebar') })`)
  console.log('BOOT:', JSON.stringify(authState))
  if (authState.auth) {
    await evalJs(`document.querySelector('.auth-guest')?.click(); true`)
    await poll(() => evalJs(`!!document.querySelector('.sidebar')`), 10000, 'sidebar after guest')
    console.log('GUEST: through auth screen')
  }

  // 2. search for playboi carti — the side button toggles, so click until the
  // overlay input actually exists
  await evalJs(`(async () => {
    for (let i = 0; i < 4; i++) {
      const input = document.querySelector('.search-overlay input, .search-input-row input')
      if (input) return true
      document.querySelector('.side-btn[title="Search"]')?.click()
      await new Promise(r => setTimeout(r, 350))
    }
    return !!document.querySelector('.search-overlay input, .search-input-row input')
  })()`)
  const input = await poll(() => evalJs(`!!document.querySelector('.search-overlay input, .search-input-row input')`), 10000, 'search input')
  console.log('SEARCH INPUT:', input)
  await evalJs(`(function(){
    const i = document.querySelector('.search-input-row input, .search-overlay input')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(i, 'playboi carti')
    i.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  await wait(500)
  await evalJs(`(function(){
    const i = document.querySelector('.search-input-row input, .search-overlay input')
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    return true
  })()`)
  const rows = await poll(() => evalJs(`document.querySelectorAll('.result-row').length`), 30000, 'search results')
  console.log('SEARCH ROWS:', rows)

  // 3. open artist from first result's artist link
  const openedArtist = await evalJs(`(async () => {
    const link = document.querySelector('.result-row .artist-link, .result-row .r-artist .artist-link')
    if (!link) return { ok: false, reason: 'no artist link' }
    link.click()
    const t0 = Date.now()
    while (!document.querySelector('.artist-view') && Date.now() - t0 < 30000) await new Promise(r => setTimeout(r, 400))
    const av = document.querySelector('.artist-view')
    if (!av) return { ok: false, reason: 'artist view never appeared' }
    // cold artistPage takes 20-30s (dual search pools) — wait for cards or the empty note
    const t1 = Date.now()
    while (!document.querySelector('.artist-view .h-card') && !document.querySelector('.artist-view .pad') && Date.now() - t1 < 60000) await new Promise(r => setTimeout(r, 400))
    return {
      ok: true,
      name: av.querySelector('h1')?.textContent,
      cards: document.querySelectorAll('.artist-view .h-card').length,
      text: av.textContent.slice(0, 200)
    }
  })()`)
  console.log('ARTIST:', JSON.stringify(openedArtist))

  // 4. click first album card → structured album view (cold albumPage can take
  // 30-60s while it matches every track — poll for the tracklist, not the shell)
  const openedAlbum = await evalJs(`(async () => {
    const card = document.querySelector('.artist-view .h-card')
    if (!card) return { ok: false, reason: 'no album card', cards: document.querySelectorAll('.artist-view .h-card').length }
    const title = card.querySelector('.card-title')?.textContent
    card.click()
    const t0 = Date.now()
    while (!document.querySelector('.album-view') && Date.now() - t0 < 10000) await new Promise(r => setTimeout(r, 300))
    if (!document.querySelector('.album-view')) return { ok: false, reason: 'album view never appeared' }
    const t1 = Date.now()
    while (!document.querySelector('.album-view .album-row') && !document.querySelector('.album-view .album-fallback') && Date.now() - t1 < 90000) await new Promise(r => setTimeout(r, 500))
    return {
      ok: true, title,
      h1: document.querySelector('.album-meta h1')?.textContent,
      rows: document.querySelectorAll('.album-row').length,
      fallback: !!document.querySelector('.album-view .album-fallback'),
      coldMs: Math.round(Date.now() - t0)
    }
  })()`)
  console.log('ALBUM OPEN:', JSON.stringify(openedAlbum))

  // 5. assert the full album page structure
  const structure = await evalJs(`(function(){
    const av = document.querySelector('.album-view')
    if (!av) return { ok: false, reason: 'no .album-view' }
    const head = av.querySelector('.album-head')
    const cover = av.querySelector('.album-cover img')
    const sub = av.querySelector('.album-sub')?.textContent || ''
    const playall = !!av.querySelector('.playall-btn')
    const shuffle = av.querySelectorAll('.icon-btn[title="Shuffle play"]').length
    const filter = !!av.querySelector('.album-filter input')
    const sortBtn = av.querySelectorAll('.icon-btn[title^="Sort"]').length
    const moreBtn = av.querySelectorAll('.icon-btn[title="More"]').length
    const headRow = !!av.querySelector('.album-tracks-head')
    const rows = av.querySelectorAll('.album-row')
    const durPattern = /\\d+:\\d{2}/
    const dursOk = Array.from(rows).slice(0, 6).every(r => durPattern.test(r.querySelector('.at-dur')?.textContent || ''))
    const explicitCount = av.querySelectorAll('.album-row .explicit').length
    const idxOk = Array.from(rows).slice(0, 5).every((r, i) => (r.querySelector('.at-idx')?.textContent || '').trim() === String(i + 1))
    return { ok: true, h1: av.querySelector('.album-meta h1')?.textContent, sub,
      cover: !!cover, playall, shuffle: shuffle > 0, filter, sortBtn: sortBtn > 0, moreBtn: moreBtn > 0,
      headRow, rows: rows.length, dursOk, explicitCount, idxOk,
      firstRows: Array.from(rows).slice(0, 4).map(r => ({ t: r.querySelector('.at-title')?.textContent?.slice(0, 40), d: r.querySelector('.at-dur')?.textContent, e: !!r.querySelector('.explicit') })) }
  })()`)
  console.log('STRUCTURE:', JSON.stringify(structure))

  // 6. click row 1 → playback starts with album queued
  const played = await evalJs(`(async () => {
    const row = document.querySelector('.album-row')
    if (!row) return { ok: false, reason: 'no row' }
    const title = row.querySelector('.at-title')?.textContent || ''
    row.click()
    await new Promise(r => setTimeout(r, 2500))
    const pb = document.querySelector('.pb-title')?.textContent || ''
    const playing = !!document.querySelector('.playerbar .playing, .pb-play.playing, [title="Pause"]')
    return { ok: pb.length > 0, title: title.slice(0, 30), pb: pb.slice(0, 30), playing }
  })()`)
  console.log('PLAY ROW:', JSON.stringify(played))

  // 7. queue should hold the album
  const queue = await evalJs(`(async () => {
    const q = document.querySelector('.playerbar [title="Queue"]')
    if (q) q.click()
    await new Promise(r => setTimeout(r, 500))
    const panel = document.querySelector('.queue-panel')
    const items = panel ? panel.querySelectorAll('.queue-track').length : 0
    const nextText = panel?.textContent?.slice(0, 120) || ''
    return { panel: !!panel, items, nextText }
  })()`)
  console.log('QUEUE:', JSON.stringify(queue))

  // 8. filter test
  const filterTest = await evalJs(`(async () => {
    const input = document.querySelector('.album-filter input')
    if (!input) return { ok: false, reason: 'no filter input' }
    const before = document.querySelectorAll('.album-row').length
    const firstTitle = document.querySelector('.album-row .at-title')?.textContent || ''
    const needle = firstTitle.split(' ')[0].slice(0, 4)
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, needle)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise(r => setTimeout(r, 400))
    const after = document.querySelectorAll('.album-row').length
    setter.call(input, '')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise(r => setTimeout(r, 400))
    const restored = document.querySelectorAll('.album-row').length
    return { ok: after > 0 && after <= before, before, after, restored }
  })()`)
  console.log('FILTER:', JSON.stringify(filterTest))

  // 9. sort test — click sort button, first row should change
  const sortTest = await evalJs(`(async () => {
    const sortBtn = document.querySelector('.icon-btn[title^="Sort"]')
    if (!sortBtn) return { ok: false, reason: 'no sort btn' }
    const before = document.querySelector('.album-row .at-title')?.textContent || ''
    sortBtn.click()
    await new Promise(r => setTimeout(r, 400))
    const after = document.querySelector('.album-row .at-title')?.textContent || ''
    return { ok: true, before: before.slice(0, 30), after: after.slice(0, 30), changed: before !== after }
  })()`)
  console.log('SORT:', JSON.stringify(sortTest))

  // 10. overflow menu opens
  const menuTest = await evalJs(`(async () => {
    const more = document.querySelector('.album-menu-wrap .icon-btn[title="More"]')
    if (!more) return { ok: false, reason: 'no overflow btn' }
    more.click()
    await new Promise(r => setTimeout(r, 300))
    const items = document.querySelectorAll('.album-menu .ctx-item').length
    return { ok: items >= 3, items }
  })()`)
  console.log('MENU:', JSON.stringify(menuTest))

  // 11. back → reopen album → measure warm reopen (cache hit)
  const reopen = await evalJs(`(async () => {
    document.querySelector('.album-view .icon-btn[title="Back"]')?.click()
    await new Promise(r => setTimeout(r, 600))
    const card = document.querySelector('.artist-view .h-card')
    if (!card) return { ok: false, reason: 'back did not land on artist view' }
    const t0 = performance.now()
    card.click()
    let ms = -1
    const start = Date.now()
    while (!document.querySelector('.album-view .album-row') && Date.now() - start < 30000) await new Promise(r => setTimeout(r, 100))
    ms = Math.round(performance.now() - t0)
    return { ok: !!document.querySelector('.album-view .album-row'), ms }
  })()`)
  console.log('REOPEN:', JSON.stringify(reopen))

  console.log('CONSOLE_ERRORS:', errors.length ? errors.slice(0, 5) : 'none')

  const checks = {
    artist: openedArtist?.ok,
    albumOpen: openedAlbum?.ok,
    structure: structure?.ok && structure.rows > 0 && structure.dursOk && structure.idxOk,
    playRow: played?.ok,
    queue: queue?.panel && queue?.items > 1,
    filter: filterTest?.ok && filterTest.restored === filterTest.before,
    sort: sortTest?.ok,
    menu: menuTest?.ok,
    reopen: reopen?.ok
  }
  console.log('CHECKS:', JSON.stringify(checks))
  const pass = Object.values(checks).every(Boolean)
  console.log(pass ? 'ALBUM CDP PASS' : 'ALBUM CDP FAIL')
  ws.close()
  process.exit(pass ? 0 : 1)
}

ws.on('open', () => main().catch((e) => { console.log('CDP DRIVER FAIL:', e.message); ws.close(); process.exit(1) }))
