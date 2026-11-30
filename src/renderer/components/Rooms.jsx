import React, { useEffect, useState } from 'react'
import { useApp } from '../app'
import * as I from './icons'

export default function Rooms() {
  const { room, hostRoom, joinRoom, joinByUrl, leaveRoom, current, playing, notify, broadcast, queue, setQueue } = useApp()
  const [canHost, setCanHost] = useState(true)
  const [tab, setTab] = useState('host')
  const [name, setName] = useState('')
  const [hostIp, setHostIp] = useState('')
  const [port, setPort] = useState('47200')
  const [code, setCode] = useState('')
  const [tunnel, setTunnel] = useState(null)

  useEffect(() => {
    const caps = window.polaris.caps?.()
    if (caps?.canHost === false) { setCanHost(false); setTab('join') }
    window.polaris.settings.get().then((s) => setName(s?.profile?.name || 'bludso')).catch(() => {})
    window.polaris.tunnel.status().then(setTunnel).catch(() => {})
    const off = window.polaris.onEvent('tunnel:update', setTunnel)
    return () => off()
  }, [])

  const doHost = async () => {
    const info = await hostRoom(name || 'bludso')
    notify('room live — share code ' + info.code)
    try {
      const st = await window.polaris.tunnel.start()
      if (st?.url) notify('internet link ready — friends can join from anywhere')
      else notify('tunnel opening — first run downloads cloudflared')
    } catch { notify('tunnel failed to open — LAN still works') }
  }

  const doJoin = async () => {
    const raw = hostIp.trim()
    if (!raw) return
    if (/^https?:\/\//i.test(raw)) {
      const m = raw.match(/#jam=([A-Za-z0-9]+)/i)
      const c = (code.trim() || (m ? m[1] : '')).toUpperCase()
      if (!c) { notify('link has no jam code — paste the code field too'); return }
      const info = await joinByUrl(raw, c, name || 'guest')
      if (info) notify('synced to ' + info.code)
      return
    }
    const info = await joinRoom(raw, Number(port) || 47200, code.trim().toUpperCase(), name || 'guest')
    if (info) notify('synced to ' + info.code)
  }

  if (room) {
    return (
      <div className="rooms">
        <h1>Listening Room</h1>
        <div className="room-live">
          <div className="room-code-card">
            <div className="room-code">{room.code}</div>
            <div className="dim">{room.hosting || !room.joined ? 'you are hosting' : `joined ${room.host}:${room.port}`}</div>
            <button className="create-btn" onClick={() => { navigator.clipboard.writeText(room.code); notify('code copied') }}><I.Copy size={14} /> Copy code</button>
          </div>
          <div className="room-members">
            <h3>Members ({room.members?.length || 1})</h3>
            <div className="member-row"><span className="avatar-circle">{name[0]?.toUpperCase()}</span> {name || 'you'} <span className="dim">• host</span></div>
            {room.members?.map((m) => (
              <div className="member-row" key={m.id}><span className="avatar-circle">{m.name[0]?.toUpperCase()}</span> {m.name}</div>
            ))}
          </div>
          <div className="room-now">
            <h3>Now playing</h3>
            {current ? <div className="r-title">{current.title} <span className="src-tag">{current.source}</span></div> : <div className="dim">nothing yet — play something and everyone follows</div>}
            <div className="dim">{playing ? '▶ playing in sync' : '⏸ paused in sync'}</div>
          </div>
          {(room.hosting || !room.joined) && (
            <div className="room-now">
              <h3>Internet jam link</h3>
              {tunnel?.url ? (
                <>
                  <div className="tunnel-url">{tunnel.url}#jam={room.code}</div>
                  <div className="dim">send this to anyone — desktop, phone, anywhere. it carries the room code, no localhost, no IPs.</div>
                  <div className="tunnel-actions">
                    <button className="create-btn" onClick={() => { navigator.clipboard.writeText(tunnel.url + '#jam=' + room.code); notify('jam link copied') }}><I.Copy size={14} /> Copy jam link</button>
                    <button className="create-btn" onClick={() => { navigator.clipboard.writeText(tunnel.url); notify('url copied') }}><I.Copy size={14} /> Copy URL</button>
                    <button className="danger-btn inline" onClick={() => window.polaris.tunnel.stop().then(setTunnel)}>Stop tunnel</button>
                  </div>
                </>
              ) : (
                <>
                  <div className="dim">{tunnel?.running ? 'tunnel starting…' : 'expose this room to the internet — one click, no localhost'}</div>
                  <button className="create-btn" onClick={async () => {
                    notify('opening tunnel — first run downloads cloudflared (~50MB)')
                    const st = await window.polaris.tunnel.start()
                    setTunnel(st)
                  }}><I.Link size={14} /> Start tunnel</button>
                </>
              )}
            </div>
          )}
          <button className="danger-btn" onClick={() => { leaveRoom(); window.polaris.tunnel.stop().catch(() => {}); notify('room closed') }}>Leave room</button>
        </div>
        <p className="dim small pad">
          LAN: friends join with your IP + port + code. Internet: start the tunnel, send
          the public URL + code, phones control playback from anywhere — Spotify Connect style.
        </p>
      </div>
    )
  }

  return (
    <div className="rooms">
      <h1>Listening Rooms</h1>
      <p className="dim">Spotify Jam-style group sessions. Host, get a link, send it — friends join over the internet, everyone in sync, anyone can add to the queue. No account, no server bill.</p>

      <div className="pills">
        {canHost && <button className={`pill ${tab === 'host' ? 'active' : ''}`} onClick={() => setTab('host')}>Host a room</button>}
        <button className={`pill ${tab === 'join' ? 'active' : ''}`} onClick={() => setTab('join')}>Join a room</button>
      </div>

      {tab === 'host' && canHost && (
        <div className="room-form">
          <label>Display name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="bludso" />
          <button className="create-btn big" onClick={doHost}><I.Mic size={16} /> Start room</button>
          <div className="dim small">the room binds to your LAN IP on the Polaris port (shown in the titlebar)</div>
        </div>
      )}

      {tab === 'join' && (
        <div className="room-form">
          <label>Jam link or host IP</label>
          <input value={hostIp} onChange={(e) => setHostIp(e.target.value)} placeholder="https://xxx.trycloudflare.com#jam=ABC123  or  192.168.1.20" />
          <label>Port <span className="dim small">(ignored for jam links)</span></label>
          <input value={port} onChange={(e) => setPort(e.target.value)} placeholder="47200" />
          <label>Room code <span className="dim small">(auto-filled from jam links)</span></label>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABC123" maxLength={6} />
          <label>Your name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="guest" />
          <button className="create-btn big" onClick={doJoin}><I.Link size={16} /> Join</button>
          <div className="dim small">paste a jam link and the code fills itself — joins over the internet, no IP, no port, no localhost.</div>
        </div>
      )}
    </div>
  )
}
