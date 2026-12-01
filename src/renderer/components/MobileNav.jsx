import React from 'react'
import { useApp } from '../app'
import * as I from './icons'

// Fixed bottom navigation for mobile viewports — the sidebar's replacement
// under 768px (hidden by CSS on desktop).
export default function MobileNav() {
  const { view, setView, setSearchOpen, searchOpen } = useApp()
  const items = [
    { id: 'home', icon: I.Home, label: 'Home', action: () => setView('home') },
    { id: 'search', icon: I.Search, label: 'Search', action: () => setSearchOpen(true) },
    { id: 'library', icon: I.Library, label: 'Library', action: () => setView('library') },
    { id: 'rooms', icon: I.Users, label: 'Rooms', action: () => setView('rooms') },
    { id: 'settings', icon: I.Gear, label: 'Settings', action: () => setView('settings') },
  ]
  return (
    <nav className="mobile-nav">
      {items.map(({ id, icon: Ic, label, action }) => (
        <button
          key={id}
          className={`mnav-btn ${(id === 'search' ? searchOpen : view === id) ? 'active' : ''}`}
          onClick={action}
          aria-label={label}
        >
          <Ic size={22} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}
