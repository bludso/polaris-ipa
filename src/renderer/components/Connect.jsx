import React, { useEffect, useState } from 'react'
import { useApp } from '../app'
import * as I from './icons'

function fmtAgo(ts) {
  if (!ts) return 'offline'
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return Math.floor(s / 60) + 'm ago'
  return Math.floor(s / 3600) + 'h ago'
}

export default function Connect() {
  const { syncAccount, syncConnected, syncDevices, notify, connectLogin, connectRegister, connectLogout, transferDevice } = useApp()
  const [mode, setMode] = useState('login') // login | register
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (syncAccount) { setUsername(''); setPassword('') }
  }, [syncAccount?.id])

  const submit = async (e) => {
    e.preventDefault()
    if (!username.trim() || !password) return
    setBusy(true)
    try {
      if (mode === 'login') await connectLogin(username.trim(), password)
      else await connectRegister(username.trim(), password)
      notify(mode === 'login' ? 'connected to Track' : 'account created — you are connected')
    } catch (err) {
      // ipcMain.handle wraps rejections — strip the boilerplate, keep the server message
      notify(String(err.message || err).replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, ''))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="connect-view">
      {!syncAccount ? (
        <>
          <p className="settings-sub">Sign in with your Track account to sync your music across devices and control playback anywhere.</p>
          <div className="connect-tabs">
            <button className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Sign in</button>
            <button className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>Create account</button>
          </div>
          <form className="settings-card connect-form" onSubmit={submit}>
            <div className="settings-row">
              <div className="settings-row-text"><div>Name</div><div className="dim small">2–24 characters.</div></div>
              <input className="settings-input" value={username} onChange={(e) => setUsername(e.target.value)} minLength={2} maxLength={24} autoComplete="username" required />
            </div>
            <div className="settings-row">
              <div className="settings-row-text"><div>Password</div><div className="dim small">At least 6 characters. Hashed with scrypt.</div></div>
              <input className="settings-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
            </div>
            <div className="settings-row">
              <div className="settings-row-text"><div>{mode === 'login' ? 'Sign in' : 'Create'}</div><div className="dim small">Runs on the Track cloud — sign in on any device.</div></div>
              <button className="create-btn" disabled={busy}>{busy ? 'Working…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
            </div>
          </form>
        </>
      ) : (
        <>
          <div className="connect-identity">
            <div className="avatar-circle lg">{syncAccount.avatar ? <img src={syncAccount.avatar} alt="" /> : syncAccount.username[0]?.toUpperCase()}</div>
            <div>
              <div className="connect-name">{syncAccount.username}</div>
              <div className="dim small">
                <span className={`connect-dot ${syncConnected ? 'on' : ''}`} />
                {syncConnected ? 'this device is connected' : 'connecting…'}
              </div>
            </div>
            <button className="danger-btn inline" onClick={() => connectLogout().then(() => notify('signed out of Track'))}>Sign out</button>
          </div>

          <div className="settings-card">
            <div className="settings-row">
              <div className="settings-row-text"><div>Your devices</div><div className="dim small">Tap a device to make it the active output. Playback hands off at the exact position.</div></div>
            </div>
            <div className="connect-devices">
              {(syncDevices || []).map((d) => (
                <div key={d.id} className={`connect-device ${d.isActive ? 'active' : ''}`}>
                  <span className="connect-device-icon">{d.type === 'mobile' ? <I.Phone size={16} /> : <I.Monitor size={16} />}</span>
                  <div className="connect-device-meta">
                    <div>{d.name}</div>
                    <div className="dim small">{d.isActive ? 'playing here' : 'seen ' + fmtAgo(d.lastSeen)}</div>
                  </div>
                  {!d.isActive && (
                    <button className="create-btn small" onClick={() => transferDevice(d.id)}>Play here</button>
                  )}
                </div>
              ))}
              {(!syncDevices || !syncDevices.length) && <div className="dim small">No other devices online. Open Track on your phone and sign in with the same account.</div>}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
