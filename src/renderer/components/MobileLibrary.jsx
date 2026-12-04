import React, { useEffect, useState } from 'react'
import { useApp, fmtTime } from '../app'
import * as I from './icons'

const TABS = [
  { id: 'playlists', label: 'Playlists', icon: I.Library },
  { id: 'liked', label: 'Liked Songs', icon: I.Heart },
  { id: 'sync', label: 'Synced', icon: I.Link },
]

// mobile library — big tappable rows, inline playlist detail, cloud status
export default function MobileLibrary() {
  const {
    liked, playlists, playFromSearch, toggleLike, createPlaylist, importPlaylist, deletePlaylist,
    removeFromPlaylist, prewarm, notify, openArtist, openTrackMenu, setView,
    syncAccount, syncConnected, syncDevices, connectLogout, transferDevice
  } = useApp()
  const [tab, setTab] = useState('playlists')
  const [openPl, setOpenPl] = useState(null)
  const [newName, setNewName] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importUrl, setImportUrl] = useState('')
  const [importBusy, setImportBusy] = useState(false)
  const [importError, setImportError] = useState('')

  const playlist = openPl ? playlists.find((p) => p.id === openPl) : null

  // pre-warm the top of an expanded playlist so first taps start fast
  useEffect(() => {
    if (playlist?.tracks?.length) prewarm(playlist.tracks, 3)
  }, [playlist, prewarm])

  const handleCreate = () => {
    const name = newName.trim()
    if (!name) return
    createPlaylist(name)
    setNewName('')
    notify(`playlist "${name}" created`)
  }

  const doImport = async () => {
    const url = importUrl.trim()
    if (!url || importBusy) return
    setImportBusy(true)
    setImportError('')
    try {
      const p = await importPlaylist(url)
      notify(`saved "${p.name}" — ${p.tracks.length} tracks`)
      setImportOpen(false)
      setImportUrl('')
    } catch (e) {
      setImportError(String(e?.message || e).slice(0, 200))
    } finally {
      setImportBusy(false)
    }
  }

  const playPlaylist = (p, e) => {
    e.stopPropagation()
    if (p.tracks.length) playFromSearch(p.tracks[0], p.tracks)
    else notify('playlist is empty')
  }

  return (
    <div className="m-library">
      <header className="m-lib-head">
        <h1>Library</h1>
        <div className="m-source-pills">
          {TABS.map(({ id, label, icon: Ic }) => (
            <button key={id} className={`m-pill ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
              <Ic size={13} liked={id === 'liked'} />{label}
            </button>
          ))}
        </div>
      </header>

      {tab === 'playlists' && (
        <div className="m-lib-body">
          <div className="m-create-row">
            <input
              className="m-create-input"
              placeholder="New playlist name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleCreate() }}
            />
            <button className="m-create-btn" disabled={!newName.trim()} onClick={handleCreate}><I.Plus size={16} />Create</button>
            <button className={`icon-btn m-import-toggle ${importOpen ? 'on' : ''}`} aria-label="Import playlist from URL"
              onClick={() => { setImportOpen(!importOpen); setImportError('') }}><I.Link size={16} /></button>
          </div>

          {importOpen && (
            <div className="m-import-row">
              <input
                className="m-create-input"
                type="url"
                inputMode="url"
                placeholder="YouTube or SoundCloud playlist URL"
                value={importUrl}
                autoFocus
                onChange={(e) => setImportUrl(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') doImport() }}
                disabled={importBusy}
              />
              <button className="m-create-btn" onClick={doImport} disabled={importBusy || !importUrl.trim()}>
                {importBusy ? 'Saving…' : 'Save'}
              </button>
              {importError && <div className="queue-import-error m-import-error">{importError}</div>}
            </div>
          )}

          {playlists.length === 0 && <div className="dim pad">no playlists yet — create one above</div>}

          {playlists.map((p) => (
            <div className="m-pl" key={p.id}>
              <button className="m-pl-row" onClick={() => setOpenPl(openPl === p.id ? null : p.id)}>
                <span className="m-pl-art">
                  {p.tracks[0]?.thumb ? <img src={p.tracks[0].thumb} alt="" onError={(e) => { e.target.style.display = 'none' }} /> : <I.Library size={20} />}
                </span>
                <span className="m-pl-meta">
                  <span className="m-pl-name">{p.name}</span>
                  <span className="dim small">{p.tracks.length} {p.tracks.length === 1 ? 'track' : 'tracks'}</span>
                </span>
                <button className="icon-btn" aria-label="Play playlist" onClick={(e) => playPlaylist(p, e)}><I.Play size={18} /></button>
                <span className={`m-chevron ${openPl === p.id ? 'open' : ''}`}><I.Back size={14} /></span>
              </button>
              {openPl === p.id && (
                <div className="m-pl-detail">
                  <div className="m-pl-actions">
                    <button className="m-wide-btn" disabled={!p.tracks.length} onClick={() => p.tracks.length && playFromSearch(p.tracks[0], p.tracks)}><I.Play size={14} />Play all</button>
                    <button className={`m-wide-btn danger ${confirmDelete === p.id ? 'confirm' : ''}`} onClick={() => {
                      if (confirmDelete === p.id) { deletePlaylist(p.id); setOpenPl(null); setConfirmDelete(null); notify(`deleted "${p.name}"`) }
                      else setConfirmDelete(p.id)
                    }}><I.Trash size={14} />{confirmDelete === p.id ? 'Confirm delete' : 'Delete'}</button>
                  </div>
                  {p.tracks.length === 0 && <div className="dim pad">empty — long-press songs in search to add them</div>}
                  {p.tracks.map((t, i) => (
                    <div className="m-pl-track" key={t.id + i} onClick={() => playFromSearch(t, p.tracks)}>
                      <img src={t.thumb || ''} alt="" onError={(e) => { e.target.style.visibility = 'hidden' }} />
                      <div className="m-pl-track-meta">
                        <div>{t.title} {t.explicit ? <span className="explicit">E</span> : null}</div>
                        <div className="dim small">{t.artist}</div>
                      </div>
                      <span className="dim small">{fmtTime(t.seconds || t.duration)}</span>
                      <button className="icon-btn" aria-label="Track actions" onClick={(e) => { e.stopPropagation(); openTrackMenu(t, e.clientX, e.clientY) }}><I.More size={15} /></button>
                      <button className="icon-btn" aria-label="Remove from playlist" onClick={(e) => { e.stopPropagation(); removeFromPlaylist(p.id, t.id) }}><I.X size={14} /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'liked' && (
        <div className="m-lib-body">
          <div className="m-liked-head">
            <div>
              <h2>Liked Songs</h2>
              <span className="dim small">{liked.length} {liked.length === 1 ? 'song' : 'songs'}</span>
            </div>
            {liked.length > 0 && (
              <button className="m-create-btn" onClick={() => playFromSearch(liked[0], liked)}><I.Play size={15} />Play all</button>
            )}
          </div>
          {liked.length === 0 && <div className="dim pad">nothing liked yet — tap the heart on any track</div>}
          {liked.map((t, i) => (
            <div className="m-liked-row" key={t.id + i} onClick={() => playFromSearch(t, liked)}>
              <img src={t.thumb || ''} alt="" onError={(e) => { e.target.style.visibility = 'hidden' }} />
              <div className="m-liked-meta">
                <div>{t.title} {t.explicit ? <span className="explicit">E</span> : null}</div>
                <button className="artist-link" onClick={(e) => { e.stopPropagation(); openArtist(t.artist, t.thumb) }}>{t.artist}</button>
              </div>
              <span className="dim small">{fmtTime(t.seconds || t.duration)}</span>
              <button className="m-heart on" aria-label="Unlike" onClick={(e) => { e.stopPropagation(); toggleLike(t) }}><I.Heart size={17} liked /></button>
            </div>
          ))}
        </div>
      )}

      {tab === 'sync' && (
        <div className="m-lib-body">
          <div className="m-sync-card">
            <div className="m-sync-status">
              <span className={`connect-dot ${syncConnected ? 'on' : ''}`} />
              <div>
                <div className="m-sync-title">{syncAccount ? syncAccount.username : 'Not signed in'}</div>
                <div className="dim small">{syncConnected ? 'cloud sync active' : syncAccount ? 'connecting…' : 'sync your music across devices'}</div>
              </div>
            </div>
            {!syncAccount ? (
              <button className="m-create-btn" onClick={() => setView('account')}><I.Link size={15} />Sign in</button>
            ) : (
              <button className="m-wide-btn danger" onClick={() => connectLogout().then(() => notify('signed out of Track'))}><I.X size={14} />Sign out</button>
            )}
          </div>

          {syncAccount && (
            <>
              <h2 className="m-sec-title">Your devices</h2>
              {(syncDevices || []).map((d) => (
                <div className="m-device-row" key={d.id}>
                  <span className="m-device-icon">{d.type === 'mobile' ? <I.Phone size={16} /> : <I.Monitor size={16} />}</span>
                  <div className="m-device-meta">
                    <div>{d.name}</div>
                    <div className="dim small">{d.isActive ? 'playing here' : 'tap to hand off playback'}</div>
                  </div>
                  {!d.isActive && (
                    <button className="m-create-btn" onClick={() => transferDevice(d.id)}>Play here</button>
                  )}
                </div>
              ))}
              {(!syncDevices || !syncDevices.length) && <div className="dim pad">No other devices online. Open Track on your phone and sign in with the same account.</div>}
            </>
          )}
        </div>
      )}
    </div>
  )
}
