import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../app'

const colorCache = new Map()

// sample the cover, quantize to the dominant colors, cache per thumb URL
function extractColors(url, cb) {
  if (colorCache.has(url)) { cb(colorCache.get(url)); return }
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    try {
      const c = document.createElement('canvas')
      c.width = 32
      c.height = 32
      const ctx = c.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(img, 0, 0, 32, 32)
      const d = ctx.getImageData(0, 0, 32, 32).data
      const buckets = new Map()
      for (let i = 0; i < d.length; i += 16) {
        if (d[i + 3] < 40) continue
        const r = d[i] >> 4, g = d[i + 1] >> 4, b = d[i + 2] >> 4
        const k = (r << 8) | (g << 4) | b
        buckets.set(k, (buckets.get(k) || 0) + 1)
      }
      const top = [...buckets.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4)
        .map(([k]) => {
          const r = ((k >> 8) & 15) * 17, g = ((k >> 4) & 15) * 17, b = (k & 15) * 17
          return `rgb(${r},${g},${b})`
        })
      const out = top.length ? top : null
      colorCache.set(url, out)
      cb(out)
    } catch {
      colorCache.set(url, null)
      cb(null)
    }
  }
  img.onerror = () => { colorCache.set(url, null); cb(null) }
  img.src = url
}

const mkBg = (colors) => {
  if (!colors || !colors.length) return 'none'
  const [a, b, c] = colors
  return [
    `radial-gradient(150% 110% at 12% 4%, ${a}99, transparent 62%)`,
    `radial-gradient(140% 110% at 88% 96%, ${b || a}8c, transparent 66%)`,
    `radial-gradient(110% 90% at 62% 30%, ${c || a}66, transparent 72%)`
  ].join(',')
}

export default function BackgroundGradient() {
  const { current } = useApp()
  const [layerA, setLayerA] = useState(null)
  const [layerB, setLayerB] = useState(null)
  const [showA, setShowA] = useState(true)
  const idRef = useRef(0)

  useEffect(() => {
    const url = current?.thumb
    if (!url) {
      setLayerA(null)
      setLayerB(null)
      return
    }
    const id = ++idRef.current
    extractColors(url, (colors) => {
      if (id !== idRef.current) return
      const next = { url, colors: colors || [] }
      if (showA) { setLayerB(next); setShowA(false) }
      else { setLayerA(next); setShowA(true) }
    })
  }, [current?.thumb])

  const mkLayer = (l) => (
    <div className="bg-layer" style={{ background: mkBg(l?.colors), opacity: 1 }}>
      {l?.url && <img className="bg-cover" src={l.url} alt="" />}
    </div>
  )

  return (
    <div className="bg-gradient">
      <div className="bg-fade" style={{ opacity: showA ? 1 : 0 }}>{mkLayer(layerA)}</div>
      <div className="bg-fade" style={{ opacity: showA ? 0 : 1 }}>{mkLayer(layerB)}</div>
    </div>
  )
}
