// Polaris cloud backend entry point. Serves the account/user-data REST API,
// the mobile music API, and the /sync WebSocket device hub on one HTTP server.
// In production, nginx terminates TLS on 443 and proxies to PORT (8787).
const http = require('http')
const express = require('express')
const { WebSocketServer } = require('ws')
const { PORT } = require('./config')
const { attach, setDevicesProvider } = require('./accountApi')
const { attachSync } = require('./syncHub')
const { attachMedia } = require('./mediaApi')
const { attach: attachYtAccount } = require('./ytAccount')

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', 1) // req.ip is the real client behind nginx
app.use(express.json({ limit: '8mb' })) // avatars up to 6 MB base64

// CORS: mobile apps ignore it, Expo web and future admin tools don't
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*')
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
  // range fetches on /v1/stream read these from JS — unreadable without expose
  res.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

app.get('/health', (req, res) => {
  res.json({ ok: true, app: 'polaris-backend', version: require('./package.json').version, time: Date.now() })
})

attach(app)
attachMedia(app)
attachYtAccount(app)

const server = http.createServer(app)
const wss = new WebSocketServer({ server })
attachSync(wss)

server.listen(PORT, () => {
  console.log(`polaris-backend listening on :${PORT}`)
})

function shutdown() {
  try { require('./db').flush() } catch {}
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 3000).unref()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
