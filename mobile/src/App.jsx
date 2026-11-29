import React, { useCallback, useEffect, useRef, useState } from 'react'
import { loadConn, saveConn, getState, control, search, fmtTime } from './api'

const I = {
  Play: (p) => <svg viewBox="0 0 24 24" width={p.s} height={p.s} fill="currentColor"><path d="M8 5v14l11-7z" /></svg>,
  Pause: (p) => <svg viewBox="0 0 24 24" width={p.s} height={p.s} fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>,
  Prev: (p) => <svg viewBox="0 0 24 24" width={p.s} height={p.s} fill="currentColor"><path d="M6 5h2v14H6zM20 5v14L10 12z" /></svg>,
  Next: (p) => <svg viewBox="0 0 24 24" width={p.s} height={p.s} fill="currentColor"><path d="M16 5h2v14h-2zM4 5v14l10-7z" /></svg>,
  Search: (p) => <svg viewBox="0 0 24 24" width={p.s} height={p.s} fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" strokeLinecap="round" /></svg>,
  Queue: (p) => <svg viewBox="0 0 24 24" width={p.s} height={p.s} fill="currentColor"><path d="M3 6h13v2H3zM3 11h13v2H3zM3 16h9v2H3zM18 7l4 5-4 5v-4h-3v-2h3z" /></svg>,
  Plus: (p) => <svg viewBox="0 0 24 24" width={p.s} height={p.s} fill="currentColor"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z" /></svg>,
  X: (p) => <svg viewBox="0 0 24 24" width={p.s} height={p.s} fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" /></svg>,
  Trash: (p) => <svg viewBox="0 0 24 24" width={p.s} height={p.s} fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  Link: (p) => <svg viewBox="0 0 24 24" width={p.s} height={p.s} fill="none" stroke="currentColor" strokeWidth="2"><path d="M10 14a4 4 0 0 0 5.7 0l4-4a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-5.7 0l-4 4a4 4 0 0 0 5.7 5.7l1.5-1.5" strokeLinecap="round" /></svg>,
}

export default function App() {
  const [conn, setConn] = useState(null)
  const [state, setState] = useState(null)
  const [tab, setTab] = useState('player')
  const [err, setErr] = useState(null)
  const timer = useRef(null)

  const poll = useCallback(async (c) => {
    try {
      const st = await getState(c)
      setState(st)
      setErr(null)
    } catch (e) {
      setErr(e.message)
    }
  }, [])

  useEffect(() => {
    if (!conn) return
    poll(conn)
    timer.current = setInterval(() => poll(conn), 3000)
    return () => clearInterval(timer.current)
  }, [conn])

  const send = async (action) => {
    if (!conn) return
    try {
      await control(conn, action)
      await poll(conn)
    } catch (e) { setErr(e.message) }
  }

  if (!conn) {
    return <ConnectScreen onConnect={(c) => { setConn(c); saveConn(c) }} />
  }

  return (
    <div className="app">
      <header className="mhead">
        <div className="mhead-title">Polaris Remote</div>
        <div className="mhead-host">{conn.url}</div>
        <button className="mini-btn" onClick={() => { setConn(null); setState(null) }}><I.X s={16} /></button>
      </header>

      {err && <div className="errbar">{err}</div>}

      {tab === 'player' && <PlayerTab state={state} send={send} />}
      {tab === 'search' && <SearchTab conn={conn} send={send} />}
      {tab === 'queue' && <QueueTab state={state} send={send} />}

      <nav className="mnav">
        <button className={tab === 'player' ? 'on' : ''} onClick={() => setTab('player')}><I.Play s={22} /></button>
        <button className={tab === 'search' ? 'on' : ''} onClick={() => setTab('search')}><I.Search s={22} /></button>
        <button className={tab === 'queue' ? 'on' : ''} onClick={() => setTab('queue')}><I.Queue s={22} /></button>
      </nav>
    </div>
  )
}

function ConnectScreen({ onConnect }) {
  const saved = loadConn()
  const [url, setUrl] = useState(saved.url || '')
  const [code, setCode] = useState(saved.code || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  // jam links carry the room code in the fragment — strip it, fill the field
  const onUrlChange = (v) => {
    const m = v.match(/#jam=([A-Za-z0-9]+)/i)
    if (m) {
      setCode(m[1].toUpperCase())
      setUrl(v.split('#')[0])
    } else {
      setUrl(v)
    }
  }

  const connect = async () => {
    setBusy(true)
    setErr(null)
    const c = { url, code }
    try {
      await getState(c)
      onConnect(c)
    } catch (e) {
      setErr(e.message)
    }
    setBusy(false)
  }

  return (
    <div className="connect">
      <div className="connect-logo"><I.Link s={34} /></div>
      <h1>Polaris Remote</h1>
      <p className="dim">Control your Polaris room from anywhere. Paste a jam link — URL and code fill themselves. LAN works too: host IP + port.</p>

      <label>Jam link or host URL</label>
      <input value={url} onChange={(e) => onUrlChange(e.target.value)} placeholder="https://xxx.trycloudflare.com#jam=ABC123  or  192.168.1.20:54481" inputMode="url" autoCapitalize="none" autoCorrect="off" />

      <label>Room code</label>
      <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABC123" maxLength={6} autoCapitalize="characters" autoCorrect="off" />

      {err && <div className="errbar">{err}</div>}
      <button className="big-btn" disabled={busy || !url.trim() || !code.trim()} onClick={connect}>
        {busy ? 'connecting…' : 'Connect'}
      </button>
    </div>
  )
}

function PlayerTab({ state, send }) {
  const cur = state?.current
  const playing = !!state?.playing
  const [drag, setDrag] = useState(null)

  const seek = (pct) => {
    if (!cur?.seconds) return
    send({ kind: 'seek', position: pct * cur.seconds })
  }

  return (
    <div className="player-tab">
      {!cur ? (
        <div className="empty dim">host hasn't played anything yet</div>
      ) : (
        <>
          <div className="artwrap">
            {cur.thumb ? <img src={cur.thumb} alt="" onError={(e) => { e.target.style.display = 'none' }} /> : <div className="artph" />}
          </div>
          <div className="ptitle">{cur.title}</div>
          <div className="partist">{cur.artist}</div>

          <div className="seek" onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            seek((e.clientX - r.left) / r.width)
          }}>
            <div className="seekfill" style={{ width: `${cur.seconds ? ((state.position || 0) / cur.seconds) * 100 : 0}%` }} />
          </div>
          <div className="seeklabels">
            <span>{fmtTime(state.position)}</span>
            <span>{fmtTime(cur.seconds)}</span>
          </div>

          <div className="controls">
            <button className="ctl" onClick={() => send({ kind: 'prev' })}><I.Prev s={30} /></button>
            <button className="ctl main" onClick={() => send({ kind: playing ? 'pause' : 'play' })}>
              {playing ? <I.Pause s={34} /> : <I.Play s={34} />}
            </button>
            <button className="ctl" onClick={() => send({ kind: 'next' })}><I.Next s={30} /></button>
          </div>
        </>
      )}
    </div>
  )
}

function SearchTab({ conn, send }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState(null)

  const run = async () => {
    if (!q.trim()) return
    setBusy(true)
    try {
      const r = await search(conn, q)
      setResults(r.tracks || [])
    } catch (e) { setResults([]) }
    setBusy(false)
  }

  const add = async (t) => {
    await send({ kind: 'add', track: t })
    setAdded(t.id)
    setTimeout(() => setAdded(null), 1200)
  }

  return (
    <div className="search-tab">
      <div className="sbar">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the host's sources" onKeyDown={(e) => e.key === 'Enter' && run()} />
        <button className="mini-btn" onClick={run}><I.Search s={18} /></button>
      </div>
      {busy && <div className="dim pad">searching…</div>}
      {results.map((t, i) => (
        <div className="srow" key={t.id + i}>
          <img src={t.thumb || ''} alt="" onError={(e) => { e.target.style.visibility = 'hidden' }} />
          <div className="smeta">
            <div className="stitle">{t.title}</div>
            <div className="sartist">{t.artist}</div>
          </div>
          <span className="sdur">{t.duration}</span>
          <button className="mini-btn add" onClick={() => add(t)}>{added === t.id ? '✓' : <I.Plus s={17} />}</button>
        </div>
      ))}
    </div>
  )
}

function QueueTab({ state, send }) {
  const q = state?.queue || []
  const cur = state?.current
  return (
    <div className="queue-tab">
      {q.length === 0 && <div className="dim pad">queue empty — add from search</div>}
      {q.map((t, i) => (
        <div className={`srow ${cur?.id === t.id ? 'now' : ''}`} key={t.id + i}>
          <img src={t.thumb || ''} alt="" onError={(e) => { e.target.style.visibility = 'hidden' }} />
          <div className="smeta">
            <div className="stitle">{t.title}</div>
            <div className="sartist">{t.artist}</div>
          </div>
          <button className="mini-btn" onClick={() => send({ kind: 'remove', trackId: t.id })}><I.X s={15} /></button>
        </div>
      ))}
      {q.length > 0 && (
        <button className="big-btn danger" onClick={() => send({ kind: 'clearQueue' })}><I.Trash s={16} /> Clear queue</button>
      )}
    </div>
  )
}
