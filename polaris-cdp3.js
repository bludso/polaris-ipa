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
  const action = process.argv[2] || 'hidebg'
  const expr = action === 'hidebg'
    ? `document.querySelector('.bg-gradient').style.display = 'none'; 'bg hidden'`
    : action === 'showbg'
      ? `document.querySelector('.bg-gradient').style.display = ''; 'bg shown'`
      : action === 'redtb'
        ? `document.querySelector('.titlebar').style.background = '#ff0000'; document.querySelector('.sidebar').style.background = '#00ff00'; 'chrome red/green'`
        : `'unknown'`
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true })
  console.log('RESULT:', r.result?.result?.value)
  await new Promise((res) => setTimeout(res, 1500))
  ws.close()
  process.exit(0)
})().catch((e) => { console.error('FAIL', e); process.exit(1) })
