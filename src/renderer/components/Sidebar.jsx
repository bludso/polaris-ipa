import React from 'react'
import { useApp } from '../app'
import * as I from './icons'

export default function Sidebar() {
  const { view, setView, setSearchOpen } = useApp()
  const items = [
    { id: 'home', icon: I.Home, label: 'Home' },
    { id: 'search', icon: I.Search, label: 'Search', action: () => setSearchOpen(true) },
    { id: 'library', icon: I.Library, label: 'Library' },
    { id: 'rooms', icon: I.Users, label: 'Rooms' },
  ]
  return (
    <nav className="sidebar">
      <div className="logo"><I.Snowflake size={22} /></div>
      <div className="side-items">
        {items.map(({ id, icon: Ic, label, action }) => (
          <button
            key={id}
            className={`side-btn ${view === id && id !== 'search' ? 'active' : ''}`}
            title={label}
            onClick={() => { if (action) action(); else setView(id) }}
          >
            <Ic size={21} />
            <span>{label}</span>
          </button>
        ))}
      </div>
      <button className="side-btn settings" title="Settings" onClick={() => setView('settings')}>
        <I.Gear size={21} />
        <span>Settings</span>
      </button>
    </nav>
  )
}
