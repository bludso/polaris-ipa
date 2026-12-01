import React from 'react'
import { useApp } from '../app'
import * as I from './icons'

// mobile profile — identity card, stats, navigation, cloud status
export default function MobileProfile() {
  const { settings, liked, playlists, history, syncAccount, syncConnected, setView, notify } = useApp()

  const local = settings?.profile || {}
  const name = syncAccount?.username || local.name || 'Track listener'
  const avatar = syncAccount?.avatar || local.avatar || null

  const syncNow = () => {
    window.polaris.sync.state({}).then(() => notify('sync refreshed')).catch(() => notify('sync failed — is the cloud reachable?'))
  }

  const rows = [
    { id: 'account', icon: I.Link, label: 'Account & Cloud Server', sub: syncConnected ? 'cloud sync active' : syncAccount ? 'connecting…' : 'sign in to sync devices' },
    { id: 'settings', icon: I.Gear, label: 'Audio & Playback Settings', sub: 'playback, appearance, filters' },
    { id: 'about', icon: I.Grid, label: 'About Track', sub: 'version, credits, the fine print' },
  ]

  const openRow = (id) => {
    if (id === 'about') {
      window.polaris.info?.().then((i) => notify(`Track ${i?.version || ''} — cloud sync across your devices`)).catch(() => notify('Track — cloud sync across your devices'))
      return
    }
    setView(id)
  }

  return (
    <div className="m-profile">
      <header className="m-profile-card">
        <div className="avatar-circle xl">{avatar ? <img src={avatar} alt="" /> : name[0]?.toUpperCase()}</div>
        <div className="m-profile-id">
          <h1>{name}</h1>
          <span className="dim small">
            <span className={`connect-dot ${syncConnected ? 'on' : ''}`} />
            {syncConnected ? 'cloud sync active' : syncAccount ? 'sync disconnected' : 'local mode'}
          </span>
        </div>
        <button className="m-create-btn" onClick={() => (syncAccount ? syncNow() : setView('account'))}>
          <I.Link size={15} />{syncAccount ? 'Sync Now' : 'Sign in to sync'}
        </button>
      </header>

      <div className="m-stats">
        <button className="m-stat" onClick={() => setView('library')}>
          <span className="m-stat-num">{liked.length}</span>
          <span className="m-stat-label">Liked</span>
        </button>
        <button className="m-stat" onClick={() => setView('library')}>
          <span className="m-stat-num">{playlists.length}</span>
          <span className="m-stat-label">Playlists</span>
        </button>
        <button className="m-stat" onClick={() => setView('library')}>
          <span className="m-stat-num">{history.length}</span>
          <span className="m-stat-label">Plays</span>
        </button>
      </div>

      <div className="m-menu-list">
        {rows.map(({ id, icon: Ic, label, sub }) => (
          <button className="m-menu-row" key={id} onClick={() => openRow(id)}>
            <span className="m-menu-icon"><Ic size={18} /></span>
            <span className="m-menu-meta">
              <span>{label}</span>
              <span className="dim small">{sub}</span>
            </span>
            <span className="m-chevron"><I.Back size={14} /></span>
          </button>
        ))}
      </div>
    </div>
  )
}
