import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../app'
import * as I from './icons'

const FILTERS = ['All', 'Playlists', 'Albums', 'Artists']

export default function Library() {
  const { liked, playlists, playFromSearch, preheat, prewarm, createPlaylist, importPlaylist, deletePlaylist, notify, settings, toggleLike, openArtist, openTrackMenu } = useApp()
  const [filter, setFilter] = useState('All')
  const [query, setQuery] = useState('')
  const [viewMode, setViewMode] = useState('grid')
  const [openPl, setOpenPl] = useState(null)
  const [openLiked, setOpenLiked] = useState(false)
  const [closing, setClosing] = useState(false)
  const [newName, setNewName] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [importUrl, setImportUrl] = useState('')
  const [importBusy, setImportBusy] = useState(false)
  const [importError, setImportError] = useState('')

  const closeModal = (done) => {
    if (closing) return
    setClosing(true)
    setTimeout(() => { setClosing(false); done() }, 180)
  }

  const artists = useMemo(() => {
    const map = new Map()
    for (const t of liked) {
      if (!map.has(t.artist)) map.set(t.artist, { name: t.artist, thumb: t.thumb, tracks: [] })
      map.get(t.artist).tracks.push(t)
    }
    return [...map.values()]
  }, [liked])

  const q = query.toLowerCase()
  const likedFiltered = liked.filter((t) => (t.title + t.artist).toLowerCase().includes(q))
  const plFiltered = playlists.filter((p) => p.name.toLowerCase().includes(q))
  const artistFiltered = artists.filter((a) => a.name.toLowerCase().includes(q))

  const showLiked = filter === 'All' || filter === 'Albums'
  const showPl = filter === 'All' || filter === 'Playlists'
  const showArtists = filter === 'All' || filter === 'Artists'

  const handleCreate = () => {
    const name = (newName || 'New playlist').trim()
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
      notify(`imported "${p.name}" — ${p.tracks.length} tracks saved to library`)
      setImportOpen(false)
      setImportUrl('')
    } catch (e) {
      setImportError(String(e?.message || e).slice(0, 200))
    } finally {
      setImportBusy(false)
    }
  }

  const playlistTracks = openPl ? playlists.find((p) => p.id === openPl)?.tracks || [] : []

  // pre-warm the top of an opened playlist so the first taps resolve fast
  useEffect(() => {
    if (openPl && playlistTracks.length) prewarm(playlistTracks, 3)
  }, [openPl, playlistTracks, prewarm])

  return (
    <div className="library">
      <div className="lib-head">
        <h1>Library</h1>
        <div className="lib-toolbar">
          <div className="pills">
            {FILTERS.map((f) => (
              <button key={f} className={`pill ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>{f}</button>
            ))}
          </div>
          <div className="search-inline">
            <I.Search size={14} />
            <input placeholder="Search library" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <button className={`icon-btn ${viewMode === 'grid' ? 'on' : ''}`} onClick={() => setViewMode('grid')}><I.Grid size={15} /></button>
          <button className={`icon-btn ${viewMode === 'list' ? 'on' : ''}`} onClick={() => setViewMode('list')}><I.List size={15} /></button>
          <div className="create-wrap">
            <input placeholder="Playlist name" value={newName} onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleCreate() }} />
            <button className="create-btn" onClick={handleCreate}>+ Create playlist</button>
            <button className={`create-btn import-btn ${importOpen ? 'on' : ''}`} title="Import a YouTube or SoundCloud playlist as a saved playlist"
              onClick={() => { setImportOpen(!importOpen); setImportError('') }}>
              <I.Link size={14} /> Import
            </button>
          </div>
        </div>
        {importOpen && (
          <div className="queue-import lib-import">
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
              {importBusy ? 'Importing…' : 'Save playlist'}
            </button>
            {importError && <div className="queue-import-error">{importError}</div>}
          </div>
        )}
      </div>

      {viewMode === 'grid' ? (
        <>
          <div className="card-row">
            {showLiked && (
              <div className="card" onClick={() => liked.length && setOpenLiked(true)}>
                <div className="card-art liked-art">
                  <I.Heart size={34} liked />
                  {likedFiltered.length > 0 && (
                    <button className="card-play" title="Play liked songs"
                      onClick={(e) => { e.stopPropagation(); playFromSearch(likedFiltered[0], likedFiltered) }}>
                      <I.Play size={16} />
                    </button>
                  )}
                </div>
                <div className="card-title">Liked Songs</div>
                <div className="card-sub">{liked.length} songs</div>
              </div>
            )}
            {showPl && plFiltered.map((p) => (
              <div className="card" key={p.id} onClick={() => setOpenPl(p.id)}>
                <div className="card-art pl-art">
                  {p.tracks[0]?.thumb ? <img src={p.tracks[0].thumb} alt="" onError={(e) => { e.target.style.display = 'none' }} /> : <I.Library size={30} />}
                  {p.tracks.length > 0 && (
                    <button className="card-play" title="Play playlist"
                      onClick={(e) => { e.stopPropagation(); playFromSearch(p.tracks[0], p.tracks) }}>
                      <I.Play size={16} />
                    </button>
                  )}
                </div>
                <div className="card-title">{p.name}</div>
                <div className="card-sub">{p.tracks.length} tracks • {settings?.profile?.name || 'you'}</div>
              </div>
            ))}
            {showArtists && artistFiltered.map((a) => (
              <div className="card" key={a.name} onClick={() => openArtist(a.name, a.thumb)}>
                <div className="card-art artist-art">
                  {a.thumb ? <img src={a.thumb} alt="" onError={(e) => { e.target.style.display = 'none' }} /> : <div className="avatar-circle">{a.name[0]?.toUpperCase()}</div>}
                  {a.tracks.length > 0 && (
                    <button className="card-play" title="Play artist"
                      onClick={(e) => { e.stopPropagation(); playFromSearch(a.tracks[0], a.tracks) }}>
                      <I.Play size={16} />
                    </button>
                  )}
                </div>
                <div className="card-title">{a.name}</div>
                <div className="card-sub">Artist • {a.tracks.length} tracks</div>
              </div>
            ))}
          </div>
          {!likedFiltered.length && !plFiltered.length && !artistFiltered.length && <div className="dim pad">nothing in the library yet — search and hit the heart</div>}
        </>
      ) : (
        <div className="track-list">
          {likedFiltered.map((t) => (
            <div className="track-row" key={t.id} onMouseEnter={() => preheat(t)} onClick={() => playFromSearch(t, likedFiltered)}
              onContextMenu={(e) => { e.preventDefault(); openTrackMenu(t, e.clientX, e.clientY) }}>
              <img src={t.thumb || ''} alt="" className="r-thumb" onError={(e) => { e.target.style.visibility = 'hidden' }} />
              <div className="r-meta">
                <div className="r-title">{t.title} {t.explicit ? <span className="explicit">E</span> : null}</div>
                <div className="r-artist">
                  <button className="artist-link" title={`Open ${t.artist}`} onMouseEnter={() => window.polaris.artistPreheat?.(t.artist)} onClick={(e) => { e.stopPropagation(); openArtist(t.artist, t.thumb) }}>{t.artist}</button>
                </div>
              </div>
              <span className="r-dur">{t.duration}</span>
              <button className="icon-btn" onClick={(e) => { e.stopPropagation(); playFromSearch(t, likedFiltered) }}><I.Play size={15} /></button>
            </div>
          ))}
        </div>
      )}

      {openPl && (
        <div className={`overlay ${closing ? 'closing' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) closeModal(() => setOpenPl(null)) }}>
          <div className={`search-modal ${closing ? 'closing' : ''}`}>
            <div className="modal-head">
              <h3>{playlists.find((p) => p.id === openPl)?.name}</h3>
              <div className="modal-actions">
                {playlistTracks.length > 0 && <button className="create-btn" onClick={() => playFromSearch(playlistTracks[0], playlistTracks)}>Play all</button>}
                <button className="icon-btn" onClick={() => closeModal(() => { deletePlaylist(openPl); setOpenPl(null) })}><I.Trash size={16} /></button>
                <button className="icon-btn" onClick={() => closeModal(() => setOpenPl(null))}><I.X size={16} /></button>
              </div>
            </div>
            {playlistTracks.length === 0 && (
              <div className="dim pad">empty playlist — double-click songs in search to add them</div>
            )}
            {playlistTracks.map((t) => (
              <div className="track-row" key={t.id} onMouseEnter={() => preheat(t)} onClick={() => playFromSearch(t, playlistTracks)}
                onContextMenu={(e) => { e.preventDefault(); openTrackMenu(t, e.clientX, e.clientY) }}>
                <img src={t.thumb || ''} alt="" className="r-thumb" onError={(e) => { e.target.style.visibility = 'hidden' }} />
                <div className="r-meta">
                  <div className="r-title">{t.title}</div>
                  <div className="r-artist">
                    <button className="artist-link" title={`Open ${t.artist}`} onMouseEnter={() => window.polaris.artistPreheat?.(t.artist)} onClick={(e) => { e.stopPropagation(); openArtist(t.artist, t.thumb) }}>{t.artist}</button>
                  </div>
                </div>
                <span className="r-dur">{t.duration}</span>
                <button className="icon-btn" onClick={(e) => { e.stopPropagation(); playFromSearch(t, playlistTracks) }}><I.Play size={15} /></button>
              </div>
            ))}
          </div>
        </div>
      )}

      {openLiked && (
        <div className={`overlay ${closing ? 'closing' : ''}`} onClick={(e) => { if (e.target === e.currentTarget) closeModal(() => setOpenLiked(false)) }}>
          <div className={`search-modal ${closing ? 'closing' : ''}`}>
            <div className="modal-head">
              <h3>Liked Songs</h3>
              <div className="modal-actions">
                {likedFiltered.length > 0 && <button className="create-btn" onClick={() => playFromSearch(likedFiltered[0], likedFiltered)}>Play all</button>}
                <button className="icon-btn" onClick={() => closeModal(() => setOpenLiked(false))}><I.X size={16} /></button>
              </div>
            </div>
            {likedFiltered.length === 0 && (
              <div className="dim pad">nothing liked yet — search and hit the heart</div>
            )}
            {likedFiltered.map((t) => (
              <div className="track-row" key={t.id} onMouseEnter={() => preheat(t)} onClick={() => playFromSearch(t, likedFiltered)}
                onContextMenu={(e) => { e.preventDefault(); openTrackMenu(t, e.clientX, e.clientY) }}>
                <img src={t.thumb || ''} alt="" className="r-thumb" onError={(e) => { e.target.style.visibility = 'hidden' }} />
                <div className="r-meta">
                  <div className="r-title">{t.title}</div>
                  <div className="r-artist">
                    <button className="artist-link" title={`Open ${t.artist}`} onMouseEnter={() => window.polaris.artistPreheat?.(t.artist)} onClick={(e) => { e.stopPropagation(); openArtist(t.artist, t.thumb) }}>{t.artist}</button>
                  </div>
                </div>
                <span className="r-dur">{t.duration}</span>
                <button className="icon-btn" onClick={(e) => { e.stopPropagation(); playFromSearch(t, likedFiltered) }} title="Play"><I.Play size={15} /></button>
                <button className="icon-btn heart liked" onClick={(e) => { e.stopPropagation(); toggleLike(t) }} title="Unlike"><I.Heart size={15} liked /></button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
