import React, { useState } from 'react'
import { useApp, fmtTime } from '../app'
import * as I from './icons'

export default function QueuePanel() {
  const { queue, setQueueOpen, current, playQueueAt, removeFromQueue, clearQueue, shuffle, repeat, setShuffle, setRepeat, openArtist } = useApp()
  const [closing, setClosing] = useState(false)

  const close = () => {
    if (closing) return
    setClosing(true)
    setTimeout(() => setQueueOpen(false), 180)
  }

  return (
    <div className={`overlay queue-overlay ${closing ? 'closing' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) close() }}>
      <aside className={`queue-panel ${closing ? 'closing' : ''}`}>
        <div className="queue-head">
          <button className="icon-btn" onClick={close}><I.Back size={18} /></button>
          <div>
            <h3>Queue</h3>
            <span className="dim">{queue.length} tracks</span>
          </div>
          <div className="queue-actions">
            <button className={`icon-btn ${shuffle ? 'on' : ''}`} onClick={() => setShuffle(!shuffle)} title="Shuffle"><I.Shuffle size={16} /></button>
            <button className={`icon-btn ${repeat !== 'off' ? 'on' : ''}`} onClick={() => setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off')} title="Repeat">
              {repeat === 'one' ? <I.RepeatOne size={16} /> : <I.Repeat size={16} />}
            </button>
            <button className="icon-btn" onClick={clearQueue} title="Clear queue"><I.Trash size={16} /></button>
          </div>
        </div>
        <div className="queue-list">
          {queue.length === 0 && <div className="dim pad">queue is empty — add tracks from search</div>}
          {queue.map((t, i) => (
            <div className={`track-row ${current?.id === t.id ? 'now' : ''}`} key={t.id + i}
              onDoubleClick={() => playQueueAt(i)}>
              <img src={t.thumb || ''} alt="" className="r-thumb" onError={(e) => { e.target.style.visibility = 'hidden' }} />
              <div className="r-meta">
                <div className="r-title">{t.title} {t.explicit ? <span className="explicit">E</span> : null}</div>
                <div className="r-artist">
                  <button className="artist-link" title={`Open ${t.artist}`} onClick={(e) => { e.stopPropagation(); openArtist(t.artist, t.thumb) }}>{t.artist}</button>
                </div>
              </div>
              {current?.id === t.id && <span className="eq"><i /><i /><i /></span>}
              <span className="r-dur">{fmtTime(t.seconds)}</span>
              <button className="icon-btn" onClick={() => removeFromQueue(i)}><I.X size={14} /></button>
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}
