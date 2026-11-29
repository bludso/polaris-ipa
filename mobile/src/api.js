// thin client for the Polaris room REST API
const LS_KEY = 'polaris-remote'

export function loadConn() {
  try { return JSON.parse(localStorage.getItem(LS_KEY)) || {} } catch { return {} }
}

export function saveConn(conn) {
  localStorage.setItem(LS_KEY, JSON.stringify(conn))
}

function base(conn) {
  let b = (conn?.url || '').trim()
  if (!b) throw new Error('no url')
  b = b.split('#')[0]
  if (!/^https?:\/\//.test(b)) b = 'http://' + b
  return b.replace(/\/+$/, '')
}

async function req(conn, path, opts = {}) {
  const r = await fetch(base(conn) + path, {
    ...opts,
    headers: {
      'content-type': 'application/json',
      'x-polaris-token': (conn?.code || '').toUpperCase(),
      ...(opts.headers || {})
    }
  })
  if (!r.ok) {
    if (r.status === 401) throw new Error('wrong room code')
    throw new Error('host error ' + r.status)
  }
  return r.json()
}

export const getState = (conn) => req(conn, '/state')
export const control = (conn, action) => req(conn, '/control', { method: 'POST', body: JSON.stringify({ action }) })
export const search = (conn, query, limit = 12) => req(conn, '/search', { method: 'POST', body: JSON.stringify({ query, source: 'youtube', limit }) })

export function fmtTime(s) {
  if (!s || !isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}`
}
