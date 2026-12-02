import React, { useEffect, useMemo, useState } from 'react'
import { useApp } from '../app'
import AccountSettings from './AccountSettings'
import Connect from './Connect'
import trackLogo from '../assets/track-logo.png'
import * as I from './icons'

// all 15 themes, grouped for the picker. swatches preview bg/accent/accent-2.
const THEME_GROUPS = [
  { name: 'Dark', themes: [
    { id: 'midnight', label: 'Midnight Purple', swatches: ['#0d0a1a', '#8b5cf6', '#a78bfa'] },
    { id: 'obsidian', label: 'Obsidian Gold', swatches: ['#080807', '#e8c07a', '#f5d9a8'] },
    { id: 'cyberpunk', label: 'Cyberpunk Neon', swatches: ['#0a0f14', '#ff2d95', '#00e5ff'] },
    { id: 'abyssal', label: 'Abyssal Teal', swatches: ['#04121a', '#35e0c8', '#0ea5a0'] },
    { id: 'velvet', label: 'Velvet Crimson', swatches: ['#150a0d', '#e0445f', '#ff8fa3'] },
  ]},
  { name: 'Light', themes: [
    { id: 'mint', label: 'Mint Breeze', swatches: ['#f4f7f2', '#2fa46e', '#8fd6b0'] },
    { id: 'solaris', label: 'Solaris Peach', swatches: ['#fdf3e3', '#ff7a4d', '#ffb08a'] },
    { id: 'glacier', label: 'Glacier Blue', swatches: ['#eef4fa', '#3b82f6', '#93c5fd'] },
    { id: 'lavender', label: 'Lavender Mist', swatches: ['#f3effa', '#a06cd5', '#c4b5fd'] },
  ]},
  { name: 'Audio & Retro', themes: [
    { id: 'vinyl', label: 'Vinyl Classic', swatches: ['#efe6d5', '#201a14', '#c1502e'] },
    { id: 'lofi', label: 'Lo-Fi Sunset', swatches: ['#2a1e3f', '#f2a33c', '#d98e8e'] },
    { id: 'studio', label: 'Studio Monitor', swatches: ['#1b1d20', '#ffb000', '#3ddc84'] },
    { id: 'cassette', label: '80s Cassette', swatches: ['#e8ddc8', '#0f766e', '#c2540a'] },
  ]},
  { name: 'Minimal', themes: [
    { id: 'oled', label: 'OLED Black', swatches: ['#000000', '#ffffff', '#b8f818'] },
    { id: 'eink', label: 'E-Ink Paper', swatches: ['#d9d9d4', '#1a1a1a', '#4a4a44'] },
  ]},
]

const SECTIONS = [  { group: 'Account', items: [
    ...(window.polaris.account ? [{ id: 'account', icon: I.Users, label: 'Account' }] : []),
    { id: 'connect', icon: I.Cast, label: 'Track Connect' },
  ]},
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

export default function Settings({ initialSection = 'playback' }) {
  const { settings, setSettings, notify, liked, playlists, queue, account } = useApp()
  const [section, setSection] = useState(initialSection)
  const [query, setQuery] = useState('')
  const [appInfo, setAppInfo] = useState(null)
  const [rpcStatus, setRpcStatus] = useState(null)
  const [ytdlpStatus, setYtdlpStatus] = useState(null)
  const [ytStatus, setYtStatus] = useState(null)
  const [ytPaste, setYtPaste] = useState('')

  useEffect(() => {
    window.polaris.app.info().then(setAppInfo).catch(() => {})
    window.polaris.rpc.status().then(setRpcStatus).catch(() => {})
    if (window.polaris.ytAccount) window.polaris.ytAccount.status().then(setYtStatus).catch(() => {})
  }, [])

  if (!settings) return <div className="dim pad">loading settings…</div>

  const patch = (p) => setSettings({ ...settings, ...p })
  const profileAvatar = account?.avatar || (settings?.profile?.avatar?.startsWith('data:image/') ? settings.profile.avatar : '')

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
          <div className="avatar-circle">{profileAvatar ? <img src={profileAvatar} alt="" /> : (account?.name || settings?.profile?.name || 'G')[0]?.toUpperCase()}</div>
          <div>
            <div className="pro-name">{account?.name || settings?.profile?.name || 'Guest'}</div>
            <div className="dim">{account?.handle || settings?.profile?.handle || 'sign in with Track Connect'}</div>
          </div>
          {settings?.pro && <span className="pro-badge">PRO</span>}
        </div>
      </div>

      <div className="settings-main">
        <h1 className="settings-title">{section[0].toUpperCase() + section.slice(1)}</h1>

        {section === 'account' && <AccountSettings />}
        {section === 'connect' && <Connect />}

        {section === 'playback' && (
          <>
            <p className="settings-sub">Queue behavior, click actions and audio output.</p>
            <div className="settings-card">
              <Row label="Autoplay similar tracks" desc="Keeps the queue topped up with similar songs from YouTube Music radio as you play.">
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
          <>
            <p className="settings-sub">Pick a look. It syncs to the cloud and follows you across devices.</p>
            <div className="settings-card">
              {THEME_GROUPS.map((g) => (
                <div key={g.name} className="theme-group">
                  <div className="theme-group-title">{g.name}</div>
                  <div className="theme-grid">
                    {g.themes.map((t) => {
                      const active = (settings?.appearance?.themeId || '') === t.id
                      return (
                        <button
                          key={t.id}
                          className={`theme-card ${active ? 'active' : ''}`}
                          onClick={() => {
                            const themeId = active ? '' : t.id
                            patch({ appearance: { ...(settings.appearance || {}), themeId } })
                            // best-effort cloud sync — signed-out devices just keep it local
                            window.polaris.sync.api('PUT', '/me/settings', { settings: { appearance: { themeId } } }).catch(() => {})
                          }}
                        >
                          <span className="theme-swatches">
                            {t.swatches.map((c) => <span key={c} className="theme-swatch" style={{ background: c }} />)}
                          </span>
                          <span className="theme-name">{t.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
            <div className="settings-card">
              <Row label="Blurred background" desc="Blur album art behind the lyrics view.">
                <Toggle on={settings?.appearance?.blurBackground} onClick={() => patch({ appearance: { ...settings.appearance, blurBackground: !settings.appearance.blurBackground } })} />
              </Row>
            </div>
          </>
        )}

        {section === 'overlay' && (
          <div className="settings-card">
            <Row label="Mini overlay" desc="A small always-on-top player when Track loses focus.">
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
            <Row
              label="YouTube account"
              desc={ytStatus?.linked
                ? `Linked — ${ytStatus.cookieCount} cookies${ytStatus.expiresAt ? `, expire ${new Date(ytStatus.expiresAt).toLocaleDateString()}` : ', no expiry data'}. Resolves run on your account: better rate limits, age-restricted and members-only tracks.`
                : 'Not linked — resolves run as a YouTube guest. Link your account by exporting a cookies.txt (Netscape format) from an incognito YouTube session so the cookies never rotate.'}
            >
              <span className={`dot ${ytStatus?.linked ? 'green' : 'red'}`} />
              {!window.polaris.caps?.().mobile && (
                <button className="create-btn" onClick={async () => {
                  try {
                    const r = await window.polaris.ytAccount.link()
                    if (r?.canceled) return
                    setYtStatus(r)
                    notify(r?.linked ? 'YouTube account linked' : 'link failed')
                  } catch (e) {
                    notify('link failed: ' + e.message)
                  }
                }}>{ytStatus?.linked ? 'Replace' : 'Link account…'}</button>
              )}
              {ytStatus?.linked && (
                <button className="create-btn" onClick={async () => {
                  try {
                    setYtStatus(await window.polaris.ytAccount.unlink())
                    notify('YouTube account unlinked')
                  } catch (e) {
                    notify('unlink failed: ' + e.message)
                  }
                }}>Unlink</button>
              )}
            </Row>
            {window.polaris.caps?.().mobile && (
              <div className="settings-mobile-yt">
                <textarea
                  className="settings-input yt-cookies-paste"
                  rows={5}
                  placeholder={'Paste your cookies.txt contents here (Netscape format)…'}
                  onChange={(e) => setYtPaste(e.target.value)}
                />
                <button
                  className="create-btn"
                  disabled={!ytPaste.trim()}
                  onClick={async () => {
                    try {
                      const r = await window.polaris.ytAccount.link(ytPaste)
                      setYtStatus(r)
                      if (r?.linked) setYtPaste('')
                      notify(r?.linked ? 'YouTube account linked' : 'link failed: ' + (r?.error || ''))
                    } catch (e) {
                      notify('link failed: ' + e.message)
                    }
                  }}
                >{ytStatus?.linked ? 'Replace account' : 'Link pasted cookies'}</button>
              </div>
            )}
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
            <Row label="Application ID" desc="Your Discord application id — create one at discord.com/developers/applications. Empty uses the built-in Track app.">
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
            <Row label="Bot token" desc="Optional — uploads cover art to your Discord app's assets so the artwork actually shows on desktop. Stays on this machine, never sent to Track servers.">
              <input
                className="settings-input"
                type="password"
                value={settings?.integrations?.discordBotToken || ''}
                placeholder="Paste the app's bot token"
                onChange={(e) => patch({ integrations: { ...settings.integrations, discordBotToken: e.target.value.trim() } })}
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
            <Row label="Track" desc={`version ${appInfo?.version || '0.1.0'} — built on the bench`}>
              <img className="t-logo" src={trackLogo} alt="" />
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
