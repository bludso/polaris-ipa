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
  const events = []
  ws.on('message', (m) => {
    const msg = JSON.parse(m)
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
    else if (msg.method === 'Runtime.exceptionThrown' || msg.method === 'Runtime.consoleAPICalled') events.push(msg)
  })
  const send = (method, params = {}) => new Promise((res) => {
    const i = ++id
    pending.set(i, res)
    ws.send(JSON.stringify({ id: i, method, params }))
  })
  await new Promise((r) => ws.on('open', r))
  await send('Runtime.enable')
  await new Promise((r) => setTimeout(r, 2500))

  const expr = `JSON.stringify({
    href: location.href,
    title: document.title,
    titlebar: !!document.querySelector('.titlebar'),
    titlebarOuter: (document.querySelector('.titlebar')||{}).outerHTML || null,
    sidebar: !!document.querySelector('.sidebar'),
    sidebarRect: (()=>{const el=document.querySelector('.sidebar'); return el ? JSON.stringify(el.getBoundingClientRect()) : null})(),
    playerbar: !!document.querySelector('.playerbar'),
    appChildren: (document.querySelector('.app')||{children:[]}).children.length,
    appFirstChild: (()=>{const a=document.querySelector('.app'); return a && a.children[0] ? a.children[0].className : null})(),
    bodyClass: document.body.className,
    bodyKids: document.body.children.length,
    htmlLen: document.body.innerHTML.length,
    errors: window.__errs || []
  })`
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true })
  console.log('DOM:', r.result?.result?.value)
  console.log('EVENTS:', JSON.stringify(events.map((e) => e.method + ':' + JSON.stringify(e.params).slice(0, 300)), null, 1))
  ws.close()
  process.exit(0)
})().catch((e) => { console.error('FAIL', e); process.exit(1) })
