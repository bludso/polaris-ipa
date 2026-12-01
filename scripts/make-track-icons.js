// Track icon pipeline — generates every app icon and splash asset from one
// vector scene (winding-line glyph + TRACK wordmark) with pure-Node SDF
// rasterization. No image libraries. Run: node scripts/make-track-icons.js
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

const ROOT = path.join(__dirname, '..')

// ---------- geometry helpers ----------
const TAU = Math.PI * 2

// signed distance to a polyline segment, in canvas units
function sdSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay
  const l2 = dx * dx + dy * dy
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0
  t = Math.max(0, Math.min(1, t))
  const qx = ax + t * dx, qy = ay + t * dy
  return Math.hypot(px - qx, py - qy)
}

function distPolyline(px, py, pts) {
  let d = Infinity
  for (let i = 1; i < pts.length; i++) {
    const s = sdSegment(px, py, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1])
    if (s < d) d = s
  }
  return d
}

function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r)
  const qy = Math.abs(py - cy) - (hh - r)
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0)
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r
}

// rotated-rect (segment stroke) SDF
function sdRRect(px, py, x0, y0, x1, y1, hw) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const dx = x1 - x0, dy = y1 - y0
  const len = Math.hypot(dx, dy)
  const ca = dx / len, sa = dy / len
  // rotate point into the rect frame
  const rx = (px - cx) * ca + (py - cy) * sa
  const ry = -(px - cx) * sa + (py - cy) * ca
  const qx = Math.abs(rx) - len / 2
  const qy = Math.abs(ry) - hw
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0)
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0)
}

// ---------- the glyph path (1024-space) ----------
// one continuous winding line: top bar -> right shoulder -> P-style bowl
// (opening upper-right) -> diagonal down-right -> curl back up-left
const GLYPH_PTS = (() => {
  const pts = [[250, 250], [610, 250]]
  const bez = (n, p0, c0, c1, p1) => {
    const out = []
    for (let i = 1; i <= n; i++) {
      const t = i / n
      const u = 1 - t
      out.push([
        u * u * u * p0[0] + 3 * u * u * t * c0[0] + 3 * u * t * t * c1[0] + t * t * t * p1[0],
        u * u * u * p0[1] + 3 * u * u * t * c0[1] + 3 * u * t * t * c1[1] + t * t * t * p1[1],
      ])
    }
    return out
  }
  const segs = [
    [[610, 250], [700, 250], [760, 300], [740, 390]],               // shoulder
    [[740, 390], [790, 470], [770, 540], [690, 560]],               // bowl right-down
    [[690, 560], [560, 595], [470, 585], [420, 540]],               // bowl bottom-left
    [[420, 540], [360, 480], [350, 435], [390, 380]],               // bowl left-up
    [[390, 380], [480, 340], [580, 335], [660, 360]],               // bowl top-right (mouth)
    [[660, 360], [760, 435], [840, 525], [860, 620]],               // diagonal down-right
    [[860, 620], [880, 700], [800, 690], [720, 590]],               // curl up-left
  ]
  let last = [610, 250]
  for (const [c0, c1, p1] of segs) {
    for (const p of bez(28, last, c0, c1, p1)) pts.push(p)
    last = p1
  }
  return pts
})()

const GLYPH_STROKE = 34 // canvas units at 1024

function glyphBounds() {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of GLYPH_PTS) {
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }
}

// ---------- TRACK wordmark, rect glyphs on a 5x8 unit grid ----------
// each glyph is a list of strokes: {x0,y0,x1,y1} axis rects and {x0,y0,x1,y1,w} rotated rects
const GLYPHS = {
  T: [
    { x0: 0, y0: 0, x1: 5, y1: 1.3 },
    { x0: 1.9, y0: 1.3, x1: 3.1, y1: 8 },
  ],
  R: [
    { x0: 0, y0: 0, x1: 1.3, y1: 8 },
    { x0: 1.3, y0: 0, x1: 3.6, y1: 1.3 },
    { x0: 1.3, y0: 3.3, x1: 3.6, y1: 4.5 },
    { x0: 3.4, y0: 1.3, x1: 4.5, y1: 3.3 },
    { x0: 1.6, y0: 4.5, x1: 4.3, y1: 8, w: 1.2 },
  ],
  A: [
    { x0: 0.2, y0: 8, x1: 2.5, y1: 0, w: 1.3 },
    { x0: 4.8, y0: 8, x1: 2.5, y1: 0, w: 1.3 },
    { x0: 0.9, y0: 4.7, x1: 4.1, y1: 6 },
  ],
  C: [
    { x0: 0, y0: 0, x1: 5, y1: 1.4 },
    { x0: 0, y0: 0, x1: 1.4, y1: 8 },
    { x0: 0, y0: 6.6, x1: 5, y1: 8 },
  ],
  K: [
    { x0: 0, y0: 0, x1: 1.3, y1: 8 },
    { x0: 1.4, y0: 4.2, x1: 4.6, y1: 0, w: 1.2 },
    { x0: 1.4, y0: 4.2, x1: 4.6, y1: 8, w: 1.2 },
  ],
}
const WORD = 'TRACK'
const ADVANCE = 6.3 // units per letter

function wordSdf(px, py, cx, cy, cell) {
  // returns signed distance: negative inside strokes, positive outside
  let d = Infinity
  let cursor = 0
  for (const ch of WORD) {
    for (const g of GLYPHS[ch]) {
      let sd
      if (g.w !== undefined) {
        sd = sdRRect(px, py,
          cx + (cursor + g.x0) * cell, cy + g.y0 * cell,
          cx + (cursor + g.x1) * cell, cy + g.y1 * cell,
          g.w * cell / 2)
      } else {
        sd = sdRoundRect(px, py,
          cx + (cursor + (g.x0 + g.x1) / 2) * cell, cy + (g.y0 + g.y1) / 2 * cell,
          (g.x1 - g.x0) * cell / 2, (g.y1 - g.y0) * cell / 2, 0)
      }
      if (sd < d) d = sd
    }
    cursor += ADVANCE
  }
  return d
}

// ---------- PNG writer ----------
const CRC_TABLE = (() => {
  const t = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c
  }
  return t
})()
function crc32(buf) {
  let c = -1
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function writePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const stride = w * 4
  const raw = Buffer.alloc((stride + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0 // filter none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// ---------- scene evaluators ----------
// Each scene returns [r,g,b,a] 0..255 for a point in its own space.
// coverage from signed distance: 1px smoothstep
function cov(d, px) {
  return Math.max(0, Math.min(1, 0.5 - d / px))
}

function makeGlyphScene(size) {
  // transparent bg, white winding line centered
  const b = glyphBounds()
  const k = (size * 0.84) / Math.max(b.w, b.h)
  const ox = size / 2 - b.cx * k
  const oy = size / 2 - b.cy * k
  const stroke = GLYPH_STROKE * k
  return (px, py) => {
    const d = distPolyline(px, py, GLYPH_PTS.map(([x, y]) => [x * k + ox, y * k + oy])) - stroke / 2
    const a = cov(d, 1) * 255
    return [255, 255, 255, a]
  }
}

function makeFullScene(size, { word = true } = {}) {
  // dark rounded-square bg + glyph + wordmark
  const radius = size * 0.225
  const b = glyphBounds()
  const gk = (size * 0.52) / Math.max(b.w, b.h)
  const gx = size / 2 - b.cx * gk
  const gy = size * 0.415 - b.cy * gk
  const stroke = GLYPH_STROKE * gk
  // wordmark: 5 letters + spacing, centered near the bottom
  const wordW = WORD.length * ADVANCE // units
  const cell = (size * 0.44) / wordW
  const wordCx = size / 2
  const wordCy = size * 0.78 - 4 * cell // vertical center of glyph grid
  return (px, py) => {
    const bgd = sdRoundRect(px, py, size / 2, size / 2, size / 2, size / 2, radius)
    const bgA = cov(bgd, 1)
    if (bgA <= 0) return [0, 0, 0, 0]
    let r = 26, g = 26, bl = 26 // #1A1A1A
    // subtle vertical sheen: slightly lighter at top
    const sheen = (1 - py / size) * 6
    r += sheen; g += sheen; bl += sheen
    // glyph stroke
    const gd = distPolyline(px, py, GLYPH_PTS.map(([x, y]) => [x * gk + gx, y * gk + gy])) - stroke / 2
    const ga = cov(gd, 1)
    // wordmark
    let wa = 0
    if (word) {
      const wd = wordSdf(px, py, wordCx, wordCy, cell)
      wa = cov(wd, 1)
    }
    const white = Math.min(1, ga + wa - ga * wa)
    const outR = r + (255 - r) * white
    const outG = g + (255 - g) * white
    const outB = bl + (255 - bl) * white
    const a = Math.max(bgA, white) * 255
    return [outR, outG, outB, a]
  }
}

function makeSplashScene(w, h) {
  // flat dark bg, glyph + wordmark centered block
  const size = Math.min(w, h)
  const b = glyphBounds()
  const gk = (size * 0.34) / Math.max(b.w, b.h)
  const gx = w / 2 - b.cx * gk
  const gy = h * 0.42 - b.cy * gk
  const stroke = GLYPH_STROKE * gk
  const cell = (size * 0.3) / (WORD.length * ADVANCE)
  const wordCx = w / 2
  const wordCy = h * 0.68 - 4 * cell
  return (px, py) => {
    let r = 12, g = 12, bl = 14 // #0C0C0E
    const gd = distPolyline(px, py, GLYPH_PTS.map(([x, y]) => [x * gk + gx, y * gk + gy])) - stroke / 2
    const ga = cov(gd, 1)
    const wd = wordSdf(px, py, wordCx, wordCy, cell)
    const wa = cov(wd, 1)
    const white = Math.min(1, ga + wa - ga * wa)
    return [r + (255 - r) * white, g + (255 - g) * white, bl + (255 - bl) * white, 255]
  }
}

function render(w, h, scene) {
  const out = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = scene(x + 0.5, y + 0.5)
      const i = (y * w + x) * 4
      out[i] = Math.round(r)
      out[i + 1] = Math.round(g)
      out[i + 2] = Math.round(b)
      out[i + 3] = Math.round(a)
    }
  }
  return out
}

function save(w, h, scene, file) {
  const t0 = Date.now()
  const buf = writePng(w, h, render(w, h, scene))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, buf)
  console.log(`  ${path.relative(ROOT, file)}  ${w}x${h}  ${Math.round(buf.length / 1024)}KB  ${Date.now() - t0}ms`)
  return buf
}

// ---------- ICO / ICNS containers ----------
function writeIco(sizes, file) {
  const payloads = sizes.map((s) => {
    const scene = makeFullScene(s)
    return { s, png: writePng(s, s, render(s, s, scene)) }
  })
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(payloads.length, 4)
  let offset = 6 + 16 * payloads.length
  const entries = []
  for (const { s, png } of payloads) {
    const e = Buffer.alloc(16)
    e[0] = s >= 256 ? 0 : s
    e[1] = s >= 256 ? 0 : s
    e[2] = 0 // palette
    e[3] = 0
    e.writeUInt16LE(1, 4) // planes
    e.writeUInt16LE(32, 6) // bpp
    e.writeUInt32LE(png.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += png.length
    entries.push({ e, png })
  }
  const out = [header, ...entries.map((x) => x.e), ...entries.map((x) => x.png)]
  fs.writeFileSync(file, Buffer.concat(out))
  console.log(`  ${path.relative(ROOT, file)}  ${sizes.join('/')}px  ${Math.round(fs.statSync(file).size / 1024)}KB`)
}

function writeIcns(sizes, file) {
  const types = { 16: 'icp4', 32: 'icp5', 64: 'icp6', 128: 'ic07', 256: 'ic08', 512: 'ic09', 1024: 'ic10' }
  const parts = []
  for (const s of sizes) {
    const scene = makeFullScene(s)
    const png = writePng(s, s, render(s, s, scene))
    const head = Buffer.alloc(8)
    head.write(types[s], 0, 'ascii')
    head.writeUInt32BE(png.length + 8, 4)
    parts.push(head, png)
  }
  const body = Buffer.concat(parts)
  const head = Buffer.alloc(8)
  head.write('icns', 0, 'ascii')
  head.writeUInt32BE(body.length + 8, 4)
  fs.writeFileSync(file, Buffer.concat([head, body]))
  console.log(`  ${path.relative(ROOT, file)}  ${sizes.join('/')}px  ${Math.round(fs.statSync(file).size / 1024)}KB`)
}

// ---------- android helpers ----------
const ANDROID_RES = path.join(ROOT, 'iphone/android/app/src/main/res')

function androidLauncher(density, pxSize, round) {
  const scene = (x, y) => {
    if (round) {
      const d = sdCircle(x, y, pxSize / 2, pxSize / 2, pxSize / 2)
      if (cov(d, 1) <= 0) return [0, 0, 0, 0]
    } else {
      const d = sdRoundRect(x, y, pxSize / 2, pxSize / 2, pxSize / 2, pxSize / 2, pxSize * 0.22)
      if (cov(d, 1) <= 0) return [0, 0, 0, 0]
    }
    // dark bg + glyph centered (wordmark unreadable at launcher sizes)
    const b = glyphBounds()
    const k = (pxSize * 0.62) / Math.max(b.w, b.h)
    const gx = pxSize / 2 - b.cx * k
    const gy = pxSize / 2 - b.cy * k
    const stroke = GLYPH_STROKE * k
    const gd = distPolyline(x, y, GLYPH_PTS.map(([px2, py2]) => [px2 * k + gx, py2 * k + gy])) - stroke / 2
    const ga = cov(gd, 1)
    const r = 26 + (255 - 26) * ga
    return [r, r, r, 255]
  }
  return scene
}

function androidForeground(pxSize) {
  // adaptive-icon foreground: glyph only, white, centered in the 66/108 safe zone
  const b = glyphBounds()
  const k = (pxSize * 0.44) / Math.max(b.w, b.h)
  const gx = pxSize / 2 - b.cx * k
  const gy = pxSize / 2 - b.cy * k
  const stroke = GLYPH_STROKE * k
  return (x, y) => {
    const gd = distPolyline(x, y, GLYPH_PTS.map(([px2, py2]) => [px2 * k + gx, py2 * k + gy])) - stroke / 2
    const a = cov(gd, 1) * 255
    return [255, 255, 255, a]
  }
}

function glyphVectorPath() {
  // path data in the 108-dp adaptive-icon viewport, glyph centered at ~48 units wide
  const b = glyphBounds()
  const k = 46 / Math.max(b.w, b.h)
  const ox = 54 - b.cx * k
  const oy = 54 - b.cy * k
  const stroke = GLYPH_STROKE * k
  const pts = GLYPH_PTS.map(([x, y]) => [x * k + ox, y * k + oy])
  const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`).join('')
  return { d, stroke: stroke.toFixed(2) }
}

// ---------- main ----------
console.log('track icon pipeline')

// 1. in-app transparent logo (glyph only)
save(256, 256, makeGlyphScene(256), path.join(ROOT, 'src/renderer/assets/track-logo.png'))

// 2. desktop master + containers
save(1024, 1024, makeFullScene(1024), path.join(ROOT, 'build/icon.png'))
writeIco([16, 24, 32, 48, 64, 128, 256], path.join(ROOT, 'build/icon.ico'))
writeIcns([16, 32, 64, 128, 256, 512, 1024], path.join(ROOT, 'build/icon.icns'))

// 3. android launchers + adaptive foregrounds
for (const [density, px] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  const dir = path.join(ANDROID_RES, `mipmap-${density}`)
  save(px, px, androidLauncher(density, px, false), path.join(dir, 'ic_launcher.png'))
  save(px, px, androidLauncher(density, px, true), path.join(dir, 'ic_launcher_round.png'))
}
for (const [density, px] of [['mdpi', 108], ['hdpi', 162], ['xhdpi', 216], ['xxhdpi', 324], ['xxxhdpi', 432]]) {
  const dir = path.join(ANDROID_RES, `mipmap-${density}`)
  save(px, px, androidForeground(px), path.join(dir, 'ic_launcher_foreground.png'))
}

// 4. android adaptive XMLs
const v = glyphVectorPath()
fs.writeFileSync(path.join(ANDROID_RES, 'drawable-v24/ic_launcher_foreground.xml'), `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportHeight="108"
    android:viewportWidth="108">
    <path
        android:fillColor="#00000000"
        android:pathData="${v.d}"
        android:strokeColor="#FFFFFF"
        android:strokeLineCap="round"
        android:strokeLineJoin="round"
        android:strokeWidth="${v.stroke}" />
</vector>
`)
fs.writeFileSync(path.join(ANDROID_RES, 'drawable/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportHeight="108"
    android:viewportWidth="108">
    <path
        android:fillColor="#141419"
        android:pathData="M0,0h108v108h-108z" />
</vector>
`)
fs.writeFileSync(path.join(ANDROID_RES, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#141419</color>
</resources>
`)
console.log('  android adaptive XMLs written')

// 5. android splashes (existing dims)
const splashes = [
  ['drawable/splash.png', 480, 320],
  ['drawable-port-mdpi/splash.png', 320, 480],
  ['drawable-port-hdpi/splash.png', 480, 800],
  ['drawable-port-xhdpi/splash.png', 720, 1280],
  ['drawable-port-xxhdpi/splash.png', 960, 1600],
  ['drawable-port-xxxhdpi/splash.png', 1280, 1920],
  ['drawable-land-mdpi/splash.png', 480, 320],
  ['drawable-land-hdpi/splash.png', 800, 480],
  ['drawable-land-xhdpi/splash.png', 1280, 720],
  ['drawable-land-xxhdpi/splash.png', 1600, 960],
  ['drawable-land-xxxhdpi/splash.png', 1920, 1280],
]
for (const [rel, w, h] of splashes) {
  save(w, h, makeSplashScene(w, h), path.join(ANDROID_RES, rel))
}

// 6. iOS resources
save(1024, 1024, makeFullScene(1024), path.join(ROOT, 'iphone/resources/icon.png'))
save(2732, 2732, makeSplashScene(2732, 2732), path.join(ROOT, 'iphone/resources/splash.png'))
save(2732, 2732, makeSplashScene(2732, 2732), path.join(ROOT, 'iphone/resources/splash-dark.png'))

console.log('done')
