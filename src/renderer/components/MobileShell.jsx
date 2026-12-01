import React, { useState } from 'react'
import { useApp } from '../app'
import * as I from './icons'
import MobileHome from './MobileHome'
import MobileSearch from './MobileSearch'
import MobileLibrary from './MobileLibrary'
import MobileProfile from './MobileProfile'
import MobileMiniPlayer from './MobileMiniPlayer'
import NowPlaying from './NowPlaying'
import Settings from './Settings'
import Rooms from './Rooms'
import ArtistView from './ArtistView'
import AlbumView from './AlbumView'

const TABS = [
  { id: 'home', icon: I.Home, label: 'Home' },
  { id: 'search', icon: I.Search, label: 'Search' },
  { id: 'library', icon: I.Library, label: 'Library' },
  { id: 'profile', icon: I.Users, label: 'Profile' },
]

// dedicated phone shell: tab bar + views + mini player + now-playing sheet.
// desktop keeps its sidebar/playerbar tree untouched.
export default function MobileShell() {
  const { view, setView, artistView, albumView, closeAlbum, current } = useApp()
  const [npOpen, setNpOpen] = useState(false)

  const activeTab = view === 'home' ? 'home'
    : view === 'search' ? 'search'
    : view === 'library' ? 'library'
    : ['profile', 'settings', 'account', 'rooms', 'lyrics'].includes(view) ? 'profile'
    : ''

  return (
    <div className="m-shell">
      <main className={`m-view ${view === 'search' ? 'm-view-flush' : ''}`}>
        {view === 'home' && <MobileHome />}
        {view === 'search' && <MobileSearch />}
        {view === 'library' && <MobileLibrary />}
        {view === 'profile' && <MobileProfile />}
        {view === 'settings' && <Settings />}
        {view === 'account' && <Settings initialSection="account" />}
        {view === 'rooms' && <Rooms />}
        {view === 'artist' && artistView && <ArtistView key={artistView.name} artist={artistView} />}
        {view === 'album' && albumView && (
          <AlbumView
            key={albumView.album.id}
            album={albumView.album}
            onBack={() => { closeAlbum(); setView(artistView ? 'artist' : 'home') }}
          />
        )}
      </main>

      {current && <MobileMiniPlayer onOpen={() => setNpOpen(true)} />}

      <nav className="m-tabbar" aria-label="Main navigation">
        {TABS.map(({ id, icon: Ic, label }) => (
          <button
            key={id}
            className={`m-tab-btn ${activeTab === id ? 'active' : ''}`}
            onClick={() => setView(id)}
            aria-label={label}
            aria-current={activeTab === id ? 'page' : undefined}
          >
            <Ic size={23} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {npOpen && <NowPlaying onClose={() => setNpOpen(false)} />}
    </div>
  )
}
