// Runtime config. Real secrets live in .env on the server only — the file
// below is loaded when present but never overrides actual environment vars.
const fs = require('fs')
const path = require('path')

try {
  const envFile = path.join(__dirname, '.env')
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed)
      if (m) process.env[m[1]] ??= m[2].replace(/^["']|["']$/g, '')
    }
  }
} catch {}

const DATA_DIR = process.env.POLARIS_DATA_DIR || path.join(__dirname, 'data')
const PORT = Number(process.env.PORT) || 8787

module.exports = { DATA_DIR, PORT }
