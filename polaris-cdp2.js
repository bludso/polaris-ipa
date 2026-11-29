const http = require('http')
const WebSocket = require('ws')

function getJson() {
  return new Promise((res, rej) => {
    http.get('http://127.0.0.1:9222/json', (r) => {
      let d = ''
      r.on('data', (c) => (d += c))
      r.on('end', () => res(JSON.parse(d)))
    }).on('error', rej)
  })
}

;(async () => {
  const targets = await getJson()
  const page = targets.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()
  ws.on('message', (m) => {
    const msg = JSON.parse(m)
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
  })
  const send = (method, params = {}) => new Promise((res) => {
    const i = ++id
    pending.set(i, res)
    ws.send(JSON.stringify({ id: i, method, params }))
  })
  await new Promise((r) => ws.on('open', r))

  const expr = `JSON.stringify((() => {
    const gs = (el) => { const s = getComputedStyle(el); return { display: s.display, height: s.height, opacity: s.opacity, visibility: s.visibility, background: s.background.slice(0, 60), position: s.position, zIndex: s.zIndex, color: s.color, appRegion: s.getPropertyValue('-webkit-app-region') } }
    const tb = document.querySelector('.titlebar')
    const sb = document.querySelector('.sidebar')
    const pb = document.querySelector('.playerbar')
    const bg = document.querySelector('.bg-gradient')
    const hit = (x, y) => { const el = document.elementFromPoint(x, y); return el ? el.className + '|' + el.tagName : 'null' }
    return {
      dpr: window.devicePixelRatio,
      inner: [innerWidth, innerHeight],
      outer: [outerWidth, outerHeight],
      screenXY: [screenX, screenY],
      scrollY: window.scrollY,
      titlebar: { rect: JSON.stringify(tb.getBoundingClientRect()), style: gs(tb), html: tb.outerHTML.slice(0, 200) },
      sidebar: { rect: JSON.stringify(sb.getBoundingClientRect()), style: gs(sb) },
      playerbar: { rect: JSON.stringify(pb.getBoundingClientRect()), style: gs(pb) },
      bg: { rect: JSON.stringify(bg.getBoundingClientRect()), style: gs(bg) },
      app: gs(document.querySelector('.app')),
      hits: {
        '10,15': hit(10, 15), '600,15': hit(600, 15), '1500,15': hit(1500, 15),
        '10,300': hit(10, 300), '600,300': hit(600, 300), '10,600': hit(10, 600)
      },
      bodyScrollHeight: document.body.scrollHeight,
      rootHtml: document.documentElement.outerHTML.slice(0, 400)
    }
  })())`
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true })
  console.log(r.result?.result?.value)
  ws.close()
  process.exit(0)
})().catch((e) => { console.error('FAIL', e); process.exit(1) })
