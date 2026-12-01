import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../app'
import * as I from './icons'

// right-click menu on a track: add to an existing playlist or create one.
// menu = { track, x, y }; rendered once at the app root.
export default function TrackContextMenu({ menu, onClose }) {
  const { playlists, addToPlaylist, createPlaylist, addToQueue, notify } = useApp()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const inputRef = useRef(null)

  useEffect(() => {
    if (!menu) return
    setCreating(false)
    setName('')
  }, [menu])

  useEffect(() => {
    if (creating) inputRef.current?.focus()
  }, [creating])

  useEffect(() => {
    if (!menu) return
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menu, onClose])

  if (!menu) return null

  const { track, x, y } = menu
  const width = 240
  const rowH = 34
  const height = creating ? 130 : Math.min(360, 92 + playlists.length * rowH)
  const left = Math.max(8, Math.min(x, window.innerWidth - width - 8))
  const top = Math.max(8, Math.min(y, window.innerHeight - height - 8))

  const create = () => {
    const clean = name.trim()
    if (!clean) return
    const p = createPlaylist(clean)
    addToPlaylist(p.id, track)
    notify(`added to ${clean}`)
    onClose()
  }

  return (
    <div className="ctx-overlay" onMouseDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose() }}>
      <div className="ctx-menu" style={{ left, top }} onMouseDown={(e) => e.stopPropagation()}>
        {!creating && (
          <>
            <div className="ctx-head">Add to playlist</div>
            {playlists.map((p) => (
              <button className="ctx-item" key={p.id} onClick={() => { addToPlaylist(p.id, track); notify(`added to ${p.name}`); onClose() }}>
                <I.Library size={14} />
                <span className="ctx-name">{p.name}</span>
                <span className="ctx-count">{p.tracks.length}</span>
              </button>
            ))}
            {playlists.length === 0 && <div className="ctx-empty">no playlists yet</div>}
            <div className="ctx-sep" />
            <button className="ctx-item" onClick={() => setCreating(true)}>
              <I.Plus size={14} />
              <span className="ctx-name">New playlist…</span>
            </button>
            <div className="ctx-sep" />
            <button className="ctx-item" onClick={() => { addToQueue(track); notify('added to queue'); onClose() }}>
              <I.Queue size={14} />
              <span className="ctx-name">Add to queue</span>
            </button>
          </>
        )}
        {creating && (
          <>
            <div className="ctx-head">New playlist</div>
            <div className="ctx-input-row">
              <input
                ref={inputRef}
                className="ctx-input"
                placeholder="Playlist name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') create()
                  if (e.key === 'Escape') { e.stopPropagation(); setCreating(false) }
                }}
              />
            </div>
            <button className="ctx-item" disabled={!name.trim()} onClick={create}>
              <I.Check size={14} />
              <span className="ctx-name">Create and add</span>
            </button>
            <button className="ctx-item" onClick={() => setCreating(false)}>
              <span className="ctx-name">Back</span>
            </button>
          </>
        )}
      </div>
    </div>
  )
}
