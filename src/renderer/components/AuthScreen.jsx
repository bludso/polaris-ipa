import React, { useState } from 'react'
import trackLogo from '../assets/track-logo.png'
import * as I from './icons'

export default function AuthScreen({ status, onAccountChange, onGuest }) {
  const [mode, setMode] = useState(status?.hasAccounts ? 'login' : 'register')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (mode === 'register' && password !== confirm) { setError('Passwords do not match.'); return }
    setBusy(true)
    try {
      const user = mode === 'register'
        ? await window.polaris.sync.register(name.trim(), password)
        : await window.polaris.sync.login(name.trim(), password)
      onAccountChange(user)
    } catch (err) {
      setError(err.message || 'Could not sign in.')
    } finally {
      setBusy(false)
    }
  }

  const switchMode = () => {
    setMode((m) => m === 'login' ? 'register' : 'login')
    setError('')
    setPassword('')
    setConfirm('')
  }

  return (
    <main className="auth-screen">
      <div className="auth-orb orb-one" />
      <div className="auth-orb orb-two" />
      <section className="auth-brand">
        <div className="auth-logo"><img className="t-logo" src={trackLogo} alt="" /></div>
        <div className="auth-eyebrow">YOUR MUSIC. YOUR ROOM.</div>
        <h1>Welcome to<br /><span>Track.</span></h1>
        <p>One library across all your devices. Sign in to keep your likes, playlists, queue, and profile in sync.</p>
        <div className="auth-feature"><I.Heart size={16} /> Your own liked songs</div>
        <div className="auth-feature"><I.Users size={16} /> Your own listening rooms</div>
        <div className="auth-feature"><I.Lyrics size={16} /> Synced lyrics, remembered</div>
      </section>

      <section className="auth-card">
        <div className="auth-card-head">
          <div>
            <h2>{mode === 'register' ? 'Create your account' : 'Good to see you again'}</h2>
            <p>{mode === 'register' ? 'Pick a name and password. No email needed.' : 'Choose your name and enter your password.'}</p>
          </div>
        </div>

        <form onSubmit={submit} className="auth-form">
          <label>Display name</label>
          <div className="auth-input"><I.Users size={16} /><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="username" maxLength={24} required /></div>
          <label>Password</label>
          <div className="auth-input">
            <I.Gear size={16} />
            <input type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === 'register' ? 'At least 6 characters' : 'Your password'} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required />
            <button type="button" className="auth-show" onClick={() => setShowPassword((v) => !v)}>{showPassword ? 'Hide' : 'Show'}</button>
          </div>
          {mode === 'register' && (
            <>
              <label>Confirm password</label>
              <div className="auth-input"><I.Check size={16} /><input type={showPassword ? 'text' : 'password'} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Type it again" autoComplete="new-password" required /></div>
            </>
          )}
          {error && <div className="auth-error">{error}</div>}
          <button className="auth-submit" disabled={busy}>{busy ? <span className="spin" /> : mode === 'register' ? 'Create account' : 'Sign in'}</button>
        </form>

        <button className="auth-switch" onClick={switchMode}>
          {mode === 'register' ? 'Already have an account? Sign in' : 'New here? Create an account'}
        </button>
        <button className="auth-guest" onClick={onGuest}>Continue without an account</button>
        <div className="auth-note">Accounts live on the Track cloud — sign in on any device. Your session is remembered on this PC.</div>
      </section>
    </main>
  )
}
