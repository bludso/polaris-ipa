// internet tunnel via cloudflared quick tunnels (no account needed).
// exposes the local room server at a public https://*.trycloudflare.com url.
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')
const os = require('os')

const DIR = path.join(process.env.APPDATA || os.homedir(), 'polaris-tunnel')
const EXE = path.join(DIR, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared')

const DOWNLOAD_URLS = {
  win32: 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe',
  darwin: 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-amd64.tgz',
  linux: 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64'
}

let child = null
let currentUrl = null
let sendFn = () => {}

function setSend(fn) { sendFn = fn }

function status() {
  return { running: !!child, url: currentUrl, binary: fs.existsSync(EXE) ? EXE : null }
}

function emit() { sendFn('tunnel:update', status()) }

async function ensureBinary() {
  if (fs.existsSync(EXE)) return EXE
  fs.mkdirSync(DIR, { recursive: true })
  const url = DOWNLOAD_URLS[process.platform]
  if (!url) throw new Error('no cloudflared build for ' + process.platform)
  const r = await fetch(url)
  if (!r.ok) throw new Error('cloudflared download http ' + r.status)
  const buf = Buffer.from(await r.arrayBuffer())
  if (url.endsWith('.tgz')) {
    // darwin: tar xzf into DIR then rename — handled by extract below
    const { execSync } = require('child_process')
    const tgz = path.join(DIR, 'cf.tgz')
    fs.writeFileSync(tgz, buf)
    try { execSync(`tar -xzf "${tgz}" -C "${DIR}" && mv "${path.join(DIR, 'cloudflared')}" "${EXE}"`, { stdio: 'ignore' }) } catch {}
    fs.unlinkSync(tgz)
  } else {
    fs.writeFileSync(EXE, buf)
  }
  if (process.platform !== 'win32') fs.chmodSync(EXE, 0o755)
  return EXE
}

async function start(port) {
  if (child) return status()
  const exe = await ensureBinary()
  child = spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { windowsHide: true })
  currentUrl = null
  let buf = ''
  const scan = (d) => {
    buf += d.toString()
    const m = buf.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/)
    if (m && !currentUrl) {
      currentUrl = m[0]
      emit()
    }
  }
  child.stdout.on('data', scan)
  child.stderr.on('data', scan)
  child.on('close', () => {
    child = null
    currentUrl = null
    emit()
  })
  emit()
  return status()
}

function stop() {
  if (child) { try { child.kill() } catch {}; child = null }
  currentUrl = null
  emit()
  return status()
}

module.exports = { start, stop, status, ensureBinary, setSend }
