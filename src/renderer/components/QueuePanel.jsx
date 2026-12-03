import React, { useState } from 'react'
import { useApp, fmtTime } from '../app'
import * as I from './icons'

export default function QueuePanel() {
  const {
    queue, setQueueOpen, current, playing, playQueueAt, removeFromQueue, moveInQueue,
    clearQueue, shuffle, repeat, setShuffle, setRepeat, openArtist, openTrackMenu,
    addToQueue, notify
  } = useApp()
  const [closing, setClosing] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [dragIndex, setDragIndex] = useState(-1)
  const [overIndex, setOverIndex] = useState(-1)
  const [importOpen, setImportOpen] = useState(false)
  const [importUrl, setImportUrl] = useState('')
  const [importBusy, setImportBusy] = useState(false)
  const [importError, setImportError] = useState('')

  const doImport = async () => {
    const url = importUrl.trim()
    if (!url || importBusy) return
    setImportBusy(true)
    setImportError('')
    try {
      const result = await window.polaris.playlist(url)
      const tracks = result?.tracks || []
      if (!tracks.length) throw new Error('nothing in that playlist')
      addToQueue(tracks)
      notify(`imported ${tracks.length} tracks${result.truncated ? ' (capped at 200)' : ''}`)
      setImportOpen(false)
      setImportUrl('')
    } catch (e) {
      setImportError(String(e?.message || e).slice(0, 200))
    } finally {
      setImportBusy(false)
    }
  }

  const close = () => {
    if (closing) return
    setClosing(true)
    setTimeout(() => setQueueOpen(false), 180)
  }

  const total = queue.reduce((sum, t) => sum + (Number(t.seconds || t.duration) || 0), 0)
  const upcoming = queue.map((track, index) => ({ track, index })).filter(({ track }) => track.id !== current?.id)

  return (
    <div className={`overlay queue-overlay ${closing ? 'closing' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) close() }}>
      <aside className={`queue-panel ${closing ? 'closing' : ''}`}>
        <div className="queue-head">
          <div>
            <h3>Queue</h3>
            <span className="dim">{queue.length} {queue.length === 1 ? 'track' : 'tracks'}{total ? ` · ${fmtTime(total)}` : ''}</span>
          </div>
          <button className="icon-btn queue-close" onClick={close} title="Close queue"><I.X size={18} /></button>
        </div>

        <div className="queue-toolbar">
          <button className={`queue-chip ${shuffle ? 'active' : ''}`} onClick={() => setShuffle(!shuffle)}>
            <I.Shuffle size={14} /> Shuffle
          </button>
          <button className={`queue-chip ${repeat !== 'off' ? 'active' : ''}`} onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')}>
            {repeat === 'one' ? <I.RepeatOne size={14} /> : <I.Repeat size={14} />}
            {repeat === 'off' ? 'Repeat off' : repeat === 'all' ? 'Repeat all' : 'Repeat one'}
          </button>
          <button className={`queue-chip ${importOpen ? 'active' : ''}`} onClick={() => { setImportOpen(!importOpen); setImportError('') }}>
            <I.Link size={14} /> Import
          </button>
          <button className={`queue-chip clear ${confirmClear ? 'confirm' : ''}`} disabled={!queue.length} onClick={() => {
            if (confirmClear) { clearQueue(); setConfirmClear(false) }
            else setConfirmClear(true)
          }}>
            <I.Trash size={14} /> {confirmClear ? 'Confirm clear' : 'Clear'}
          </button>
        </div>

        {importOpen && (
          <div className="queue-import">
            <input
              className="queue-import-input"
              type="url"
              inputMode="url"
              placeholder="YouTube or SoundCloud playlist URL"
              value={importUrl}
              autoFocus
              onChange={(e) => setImportUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') doImport() }}
              disabled={importBusy}
            />
            <button className="queue-chip queue-import-go" onClick={doImport} disabled={importBusy || !importUrl.trim()}>
              {importBusy ? 'Importing…' : 'Import'}
            </button>
            {importError && <div className="queue-import-error">{importError}</div>}
          </div>
        )}

        <div className="queue-scroll">
          {current && (
            <section className="queue-now">
              <div className="queue-section-label"><span className="live-dot" /> Now playing</div>
              <div className="queue-now-card">
                <div className="queue-now-art">
                  <img src={current.thumb || ''} alt="" onError={(e) => { e.target.style.display = 'none' }} />
                  <div className="queue-art-shade" />
                  <span className="eq queue-eq"><i /><i /><i /><i /></span>
                </div>
                <div className="queue-now-info">
                  <div className="queue-now-title">{current.title} {current.explicit ? <span className="explicit">E</span> : null}</div>
                  <button className="artist-link" onClick={() => openArtist(current.artist, current.thumb)}>{current.artist}</button>
                  <div className="queue-now-state">{playing ? 'Playing' : 'Paused'} · {current.source || 'YouTube'}</div>
                </div>
              </div>
            </section>
          )}

          <section className="queue-upcoming">
            <div className="queue-section-label">Up next <span>{upcoming.length}</span></div>
            {upcoming.length === 0 && (
              <div className="queue-empty">
                <I.Queue size={28} />
                <div>{queue.length ? 'You are at the end of the queue.' : 'Your queue is empty.'}</div>
                <span>Add tracks from search and they land here.</span>
              </div>
            )}
            {upcoming.map(({ track, index }, order) => (
              <div className={`queue-track ${current?.id === track.id ? 'now' : ''} ${dragIndex === index ? 'dragging' : ''} ${overIndex === index && dragIndex !== index ? 'drop-target' : ''}`} key={track.id + index}
                draggable
                onDragStart={(e) => { setDragIndex(index); e.dataTransfer.effectAllowed = 'move' }}
                onDragOver={(e) => { if (dragIndex < 0) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOverIndex(index) }}
                onDrop={(e) => { e.preventDefault(); if (dragIndex >= 0 && dragIndex !== index) moveInQueue(dragIndex, index); setDragIndex(-1); setOverIndex(-1) }}
                onDragEnd={() => { setDragIndex(-1); setOverIndex(-1) }}
                onClick={() => playQueueAt(index)}
                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openTrackMenu(track, e.clientX, e.clientY) }}>
                <span className="queue-index">{String(order + 1).padStart(2, '0')}</span>
                <img src={track.thumb || ''} alt="" className="queue-thumb" onError={(e) => { e.target.style.visibility = 'hidden' }} />
                <div className="queue-track-meta">
                  <div className="queue-track-title">{track.title} {track.explicit ? <span className="explicit">E</span> : null}</div>
                  <button className="artist-link" onMouseEnter={() => window.polaris.artistPreheat?.(track.artist)} onClick={(e) => { e.stopPropagation(); openArtist(track.artist, track.thumb) }}>{track.artist}</button>
                </div>
                <span className="queue-duration">{fmtTime(track.seconds || track.duration)}</span>
                <button className="icon-btn queue-remove" title="Remove from queue" onClick={(e) => { e.stopPropagation(); removeFromQueue(index) }}>
                  <I.X size={14} />
                </button>
              </div>
            ))}
          </section>
        </div>
      </aside>
    </div>
  )
}
