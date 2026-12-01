import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '../app'
import * as I from './icons'

function readImage(file, kind) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('Choose an image first.'))
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return reject(new Error('Use a PNG, JPEG, or WebP image.'))
    if (file.size > 8 * 1024 * 1024) return reject(new Error('Choose an image under 8 MB.'))
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      try {
        const maxW = kind === 'avatar' ? 512 : 1600
        const maxH = kind === 'avatar' ? 512 : 700
        let w = img.naturalWidth
        let h = img.naturalHeight
        if (kind === 'avatar') {
          const side = Math.min(w, h)
          w = side; h = side
        } else {
          const scale = Math.min(1, maxW / w, maxH / h)
          w = Math.round(w * scale); h = Math.round(h * scale)
        }
        const canvas = document.createElement('canvas')
        canvas.width = w; canvas.height = h
        const ctx = canvas.getContext('2d')
        if (kind === 'avatar') {
          const side = Math.min(img.naturalWidth, img.naturalHeight)
          ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, w, h)
        } else {
          ctx.drawImage(img, 0, 0, w, h)
        }
        resolve(canvas.toDataURL('image/webp', .88))
      } catch (err) {
        reject(err)
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')) }
    img.src = url
  })
}

export default function AccountSettings() {
  const { account, onAccountChange, setSettings, notify } = useApp()
  const [name, setName] = useState(account?.name || '')
  const [handle, setHandle] = useState(account?.handle || '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [nextPassword, setNextPassword] = useState('')
  const [busy, setBusy] = useState('')
  const avatarRef = useRef(null)
  const bannerRef = useRef(null)

  useEffect(() => {
    setName(account?.name || '')
    setHandle(account?.handle || '')
  }, [account?.id, account?.name, account?.handle])

  if (!account) {
    return (
      <div className="account-guest-card">
        <div className="account-guest-icon"><I.Users size={30} /></div>
        <h2>Make this space yours</h2>
        <p>Create a local account to keep your library, playlists, queue, avatar, and banner separate from everyone else who uses Track.</p>
        <button className="create-btn big" onClick={async () => { await window.polaris.account.logout(); onAccountChange(null) }}>
          Sign in or create an account
        </button>
      </div>
    )
  }

  const saveProfile = async (e) => {
    e.preventDefault()
    setBusy('profile')
    try {
      const next = await window.polaris.account.update({ name, handle })
      onAccountChange(next)
      setSettings({ profile: { name: next.name, handle: next.handle, avatar: next.avatar, banner: next.banner } })
      notify('profile saved')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }

  const pickImage = async (kind, file) => {
    if (!file) return
    setBusy(kind)
    try {
      const data = await readImage(file, kind)
      const next = await window.polaris.account.update({ [kind]: data })
      onAccountChange(next)
      setSettings({ profile: { name: next.name, handle: next.handle, avatar: next.avatar, banner: next.banner } })
      notify(kind === 'avatar' ? 'avatar updated' : 'banner updated')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
      if (avatarRef.current) avatarRef.current.value = ''
      if (bannerRef.current) bannerRef.current.value = ''
    }
  }

  const savePassword = async (e) => {
    e.preventDefault()
    setBusy('password')
    try {
      await window.polaris.account.changePassword(currentPassword, nextPassword)
      setCurrentPassword('')
      setNextPassword('')
      notify('password changed')
    } catch (err) {
      notify(err.message)
    } finally {
      setBusy('')
    }
  }

  const signOut = async () => {
    await window.polaris.account.logout()
    onAccountChange(null)
  }

  return (
    <div className="account-settings">
      <div className="account-banner" style={{ backgroundImage: account.banner ? `url(${account.banner})` : undefined }}>
        <div className="account-banner-shade" />
        <button className="account-image-btn" onClick={() => bannerRef.current?.click()}>{busy === 'banner' ? 'Saving…' : 'Change banner'}</button>
        <input ref={bannerRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pickImage('banner', e.target.files?.[0])} />
      </div>

      <div className="account-identity">
        <button className="account-avatar" onClick={() => avatarRef.current?.click()} title="Change profile picture">
          {account.avatar ? <img src={account.avatar} alt="" /> : account.name[0]?.toUpperCase()}
          <span>{busy === 'avatar' ? '…' : <I.Plus size={14} />}</span>
        </button>
        <input ref={avatarRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => pickImage('avatar', e.target.files?.[0])} />
        <div>
          <h2>{account.name}</h2>
          <div className="dim">{account.handle} · local account</div>
        </div>
        <span className="pro-badge">PRO</span>
      </div>

      <form className="settings-card account-form" onSubmit={saveProfile}>
        <div className="settings-row">
          <div className="settings-row-text"><div>Display name</div><div className="dim small">Shown in listening rooms and your profile.</div></div>
          <input className="settings-input" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={24} required />
        </div>
        <div className="settings-row">
          <div className="settings-row-text"><div>Handle</div><div className="dim small">Letters, numbers, and underscores.</div></div>
          <input className="settings-input" value={handle} onChange={(e) => setHandle(e.target.value)} maxLength={25} />
        </div>
        <div className="settings-row">
          <div className="settings-row-text"><div>Profile pictures</div><div className="dim small">Avatar crops to a square. Banner crops to fit.</div></div>
          <div className="account-picture-actions">
            <button type="button" className="create-btn" onClick={() => avatarRef.current?.click()}>Avatar</button>
            <button type="button" className="create-btn" onClick={() => bannerRef.current?.click()}>Banner</button>
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row-text"><div>Account storage</div><div className="dim small">Your library and settings are saved separately on this device.</div></div>
          <button className="create-btn" disabled={busy === 'profile'}>{busy === 'profile' ? 'Saving…' : 'Save profile'}</button>
        </div>
      </form>

      <form className="settings-card account-form" onSubmit={savePassword}>
        <div className="settings-row">
          <div className="settings-row-text"><div>Current password</div><div className="dim small">Required to change your password.</div></div>
          <input className="settings-input" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" required />
        </div>
        <div className="settings-row">
          <div className="settings-row-text"><div>New password</div><div className="dim small">At least 6 characters.</div></div>
          <input className="settings-input" type="password" value={nextPassword} onChange={(e) => setNextPassword(e.target.value)} autoComplete="new-password" minLength={6} required />
        </div>
        <div className="settings-row">
          <div className="settings-row-text"><div>Password security</div><div className="dim small">Hashed with scrypt. The plain password is never saved.</div></div>
          <button className="create-btn" disabled={busy === 'password'}>{busy === 'password' ? 'Changing…' : 'Change password'}</button>
        </div>
      </form>

      <div className="account-signout">
        <div><div>Sign out</div><div className="dim small">Return to the account picker. Your music stays saved.</div></div>
        <button className="danger-btn inline" onClick={signOut}>Sign out</button>
      </div>
    </div>
  )
}
