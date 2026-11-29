import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../app'
import * as I from './icons'

const SECTIONS = [
  { group: 'Player', items: [
    { id: 'playback', icon: I.Play, label: 'Playback' },
    { id: 'shortcuts', icon: I.Queue, label: 'Shortcuts' },
  ]},
  { group: 'Interface', items: [
    { id: 'appearance', icon: I.Snowflake, label: 'Appearance' },
    { id: 'overlay', icon: I.Expand, label: 'Overlay' },
  ]},
  { group: 'Integrations', items: [
    { id: 'youtube', icon: I.Search, label: 'YouTube' },
    { id: 'discord', icon: I.Link, label: 'Discord RPC' },
  ]},
  { group: 'Application', items: [
    { id: 'cache', icon: I.Folder, label: 'Cache & Storage' },
    { id: 'about', icon: I.Snowflake, label: 'About' },
  ]},
  { group: 'Help', items: [
    { id: 'docs', icon: I.List, label: 'Docs' },
    { id: 'support', icon: I.Users, label: 'Support' },
  ]},
]

export default function Settings() {
  const { settings, setSettings, notify, liked, playlists, queue } = useApp()
  const [section, setSection] = useState('playback')
  const [query, setQuery] = useState('')
  const [appInfo, setAppInfo] = useState(null)
  const [rpcStatus, setRpcStatus] = useState(null)
  const [ytdlpStatus, setYtdlpStatus] = useState(null)

  useEffect(() => {
    window.polaris.app.info().then(setAppInfo).catch(() => {})
    window.polaris.rpc.status().then(setRpcStatus).catch(() => {})
  }, [])

  if (!settings) return <div className="dim pad">loading settings…</div>

  const patch = (p) => setSettings({ ...settings, ...p })

  const toggle = (key, val) => {
    const next = typeof val === 'boolean' ? val : !settings[key]
    patch({ [key]: next })
    if (key === 'autoplaySimilar' && next) notify('autoplay on — queue never dies')
  }

  const visibleSections = useMemo(() => {
    if (!query.trim()) return SECTIONS
    return SECTIONS.map((g) => ({
      ...g,
      items: g.items.filter((it) => it.label.toLowerCase().includes(query.toLowerCase()))
    })).filter((g) => g.items.length)
  }, [query])

  return (
    <div className="settings-view">
      <div className="settings-side">
        <div className="settings-search">
          <I.Search size={14} />
          <input placeholder="Search settings..." value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {visibleSections.map((g) => (
          <div key={g.group} className="settings-group">
            <div className="settings-group-title">{g.group}</div>
            {g.items.map((it) => (
              <button key={it.id} className={`settings-item ${section === it.id ? 'active' : ''}`} onClick={() => setSection(it.id)}>
                <it.icon size={16} /> {it.label}
              </button>
            ))}
          </div>
        ))}
        <div className="settings-profile">
          <div className="avatar-circle">{settings?.profile?.avatar || 'B'}</div>
          <div>
            <div className="pro-name">{settings?.profile?.name || 'bludso'}</div>
            <div className="dim">{settings?.profile?.handle || '@bludso'}</div>
          </div>
          <span className="pro-badge">PRO</span>
        </div>
      </div>

      <div className="settings-main">
        <h1 className="settings-title">{section[0].toUpperCase() + section.slice(1)}</h1>

        {section === 'playback' && (
          <>
            <p className="settings-sub">Queue behavior, click actions and audio output.</p>
            <div className="settings-card">
              <Row label="Autoplay similar tracks" desc="Automatically add similar songs when your queue ends.">
                <Toggle on={settings?.autoplaySimilar} onClick={() => toggle('autoplaySimilar')} />
              </Row>
              <Row label="Double-click on track" desc="Choose what happens when you double-click a song card.">
                <Segmented value={settings?.doubleClick} options={[
                  { id: 'play', label: 'Play instantly' },
                  { id: 'queue', label: 'Add to queue' },
                ]} onChange={(v) => patch({ doubleClick: v })} />
              </Row>
              <Row label="Default playback context" desc="Restore your last queue on startup or start empty.">
                <Segmented value={settings?.playbackContext} options={[
                  { id: 'resume', label: 'Resume last queue' },
                  { id: 'empty', label: 'Start empty' },
                ]} onChange={(v) => patch({ playbackContext: v })} />
              </Row>
              <Row label="Pause on device change" desc="Automatically pause playback when the audio output device changes.">
                <Toggle on={settings?.pauseOnDeviceChange} onClick={() => toggle('pauseOnDeviceChange')} />
              </Row>
            </div>
          </>
        )}

        {section === 'shortcuts' && (
          <div className="settings-card">
            <Row label="Search" desc="Open the search overlay from anywhere."><Kbd>Ctrl</Kbd><Kbd>K</Kbd></Row>
            <Row label="Play / Pause" desc="Toggle playback without leaving the view."><Kbd>Space</Kbd></Row>
            <Row label="Next track" desc="Skip to the next song in queue."><Kbd>Ctrl</Kbd><Kbd>→</Kbd></Row>
            <Row label="Previous track" desc="Restart or go to the previous song."><Kbd>Ctrl</Kbd><Kbd>←</Kbd></Row>
          </div>
        )}

        {section === 'appearance' && (
          <div className="settings-card">
            <Row label="Theme" desc="Polaris only ships dark. It is a night animal.">
              <Segmented value="dark" options={[{ id: 'dark', label: 'Dark' }]} onChange={() => {}} />
            </Row>
            <Row label="Blurred background" desc="Blur album art behind the lyrics view.">
              <Toggle on={settings?.appearance?.blurBackground} onClick={() => patch({ appearance: { ...settings.appearance, blurBackground: !settings.appearance.blurBackground } })} />
            </Row>
          </div>
        )}

        {section === 'overlay' && (
          <div className="settings-card">
            <Row label="Mini overlay" desc="A small always-on-top player when Polaris loses focus.">
              <Toggle on={settings?.overlay?.enabled} onClick={() => patch({ overlay: { ...settings.overlay, enabled: !settings.overlay.enabled } })} />
            </Row>
            <Row label="Position" desc="Where the mini player docks.">
              <Segmented value={settings?.overlay?.position} options={[
                { id: 'top-right', label: 'Top right' },
                { id: 'top-left', label: 'Top left' },
              ]} onChange={(v) => patch({ overlay: { ...settings.overlay, position: v } })} />
            </Row>
          </div>
        )}

        {section === 'youtube' && (
          <div className="settings-card">
            <Row label="YouTube source" desc="Search and stream YouTube via yt-dlp.">
              <Toggle on={settings?.integrations?.youtube} onClick={() => patch({ integrations: { ...settings.integrations, youtube: !settings.integrations.youtube } })} />
            </Row>
            <Row label="yt-dlp binary" desc="Download the extractor binary if it's missing.">
              <button className="create-btn" onClick={async () => {
                const r = await window.polaris.setupYtdlp()
                setYtdlpStatus(r)
                notify(r.ok ? 'yt-dlp ready at ' + r.path : 'download failed: ' + r.error)
              }}>Install / check</button>
              {ytdlpStatus && <span className="dim small">{ytdlpStatus.ok ? 'ready' : 'missing'}</span>}
            </Row>
          </div>
        )}

        {section === 'discord' && (
          <div className="settings-card">
            <Row label="Discord Rich Presence" desc="Show what's playing as your Discord activity.">
              <Toggle on={settings?.integrations?.discordRpc} onClick={async () => {
                const next = !settings.integrations.discordRpc
                patch({ integrations: { ...settings.integrations, discordRpc: next } })
                await window.polaris.rpc.setEnabled(next)
                setRpcStatus(await window.polaris.rpc.status())
              }} />
            </Row>
            <Row label="Application ID" desc="Your Discord application id — create one at discord.com/developers/applications. Empty uses the built-in Polaris app.">
              <input
                className="settings-input"
                value={settings?.integrations?.discordClientId || ''}
                placeholder="1576708299909501069"
                onChange={(e) => patch({ integrations: { ...settings.integrations, discordClientId: e.target.value.replace(/\D/g, '') } })}
                onBlur={async () => {
                  await window.polaris.rpc.setEnabled(!!settings.integrations.discordRpc)
                  setRpcStatus(await window.polaris.rpc.status())
                }}
              />
            </Row>
            <Row label="Connection" desc={rpcStatus?.connected ? 'Discord sees you. Good.' : 'Not connected — Discord desktop must be running. Set your own client id above if you have one.'}>
              <span className={`dot ${rpcStatus?.connected ? 'green' : 'red'}`} />
            </Row>
          </div>
        )}

        {section === 'cache' && (
          <div className="settings-card">
            <Row label="Library on disk" desc="Liked songs and playlists live in your app data folder.">
              <div className="stat">{liked.length} liked • {playlists.length} playlists • {queue.length} queued</div>
            </Row>
            <Row label="Data directory" desc={appInfo?.dataDir || '…'}>
              <button className="create-btn" onClick={() => appInfo && window.polaris.app.openExternal('file://' + appInfo.dataDir)}>Open folder</button>
            </Row>
          </div>
        )}

        {section === 'about' && (
          <div className="settings-card">
            <Row label="Polaris" desc={`version ${appInfo?.version || '0.1.0'} — built on the bench`}>
              <span className="snow"><I.Snowflake size={18} /></span>
            </Row>
            <Row label="Pro plan" desc="Active forever. No caps on liked tracks, playlists, or rooms.">
              <span className="pro-badge">PRO</span>
            </Row>
            <Row label="Listening room port" desc={appInfo?.port ? `running on :${appInfo.port}` : 'starting…'}>
              <span className="dot green" />
            </Row>
          </div>
        )}

        {section === 'docs' && (
          <div className="settings-card">
            <Row label="Local docs" desc="README.md in the project folder covers setup, rooms and packaging.">
              <button className="create-btn" onClick={() => window.polaris.app.openExternal('https://github.com/yt-dlp/yt-dlp')}>yt-dlp</button>
            </Row>
            <Row label="LRCLIB" desc="Synced lyrics come from lrclib.net — open API, no key.">
              <button className="create-btn" onClick={() => window.polaris.app.openExternal('https://lrclib.net')}>lrclib.net</button>
            </Row>
          </div>
        )}

        {section === 'support' && (
          <div className="settings-card">
            <Row label="Something broke" desc="Search errors usually mean yt-dlp is missing. Install it, restart, done.">
              <button className="create-btn" onClick={() => window.polaris.setupYtdlp().then((r) => notify(r.ok ? 'yt-dlp ready' : r.error))}>Fix yt-dlp</button>
            </Row>
            <Row label="Room won't connect" desc="Both machines need the same LAN, and Windows Firewall must allow the port.">
              <span className="dim small">host shows its IP — join with that, not localhost</span>
            </Row>
          </div>
        )}
      </div>
    </div>
  )
}

function Row({ label, desc, children }) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <div>{label}</div>
        <div className="dim small">{desc}</div>
      </div>
      <div className="settings-row-ctrl">{children}</div>
    </div>
  )
}

function Toggle({ on, onClick }) {
  return <button className={`toggle ${on ? 'on' : ''}`} onClick={onClick}><span className="knob" /></button>
}

function Segmented({ value, options, onChange }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o.id} className={value === o.id ? 'active' : ''} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  )
}

function Kbd({ children }) {
  return <span className="kbd">{children}</span>
}
