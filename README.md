# Polaris

Dark-theme desktop music player. Multi-source search (YouTube, SoundCloud), synced
lyrics, unlimited liked songs and playlists, and LAN listening rooms where a host's
playback syncs to everyone who joins — Spotify group-session style, no account.

## Setup

Requires Node. Windows one-shot if you don't have it:

```
winget install OpenJS.NodeJS.LTS
```

Then:

```
npm install
npm run dev
```

## yt-dlp

Polaris streams through [yt-dlp](https://github.com/yt-dlp/yt-dlp). It ships in
`bin/yt-dlp.exe` (already downloaded here) or install globally:

```
winget install yt-dlp
```

Settings → YouTube has an "Install / check" button that downloads the binary to
`%APPDATA%\yt-dlp` if it's missing.

## Features

- **Home** — daily mixes (four seeded searches) and top albums, pulled live from YouTube
- **Search** — Ctrl+K or the sidebar icon; sources: All / YouTube / SoundCloud;
  recent searches persisted
- **Library** — heart a track to like it (no cap), create unlimited playlists,
  grid/list views, filter tabs, per-playlist view
- **Queue panel** — right-side drawer, shuffle/repeat/clear, now-playing equalizer
- **Lyrics** — synced line-by-line from LRCLIB (lrclib.net), auto-scrolls with the song
- **Settings** — autoplay similar tracks, double-click action, resume last queue,
  pause on device change, Discord Rich Presence, cache/data folder, Pro card
- **Pro** — permanently on: no library limits, unlimited playlists, rooms for up to 50

## Listening rooms (LAN sync)

1. Host opens **Rooms → Host a room** → Start room. It binds to the Polaris port
   (shown in the titlebar) on the LAN IP.
2. Share the **6-character code** with people on the same network.
3. They open **Rooms → Join a room**, enter your IP, the port, and the code.
4. Host plays something. Play/pause/seek/track changes broadcast over WebSocket;
   every client resolves the same stream URL from the host and stays in sync.
5. Members appear in the host's member list. Queue actions sync too.

Notes:

- Firewall: allow the Polaris port (Node) on the host, or use an inbound rule for
  `electron.exe`.
- The host's machine runs the room server — peers need the host reachable (same
  Wi-Fi/LAN). No internet server involved.
- 50-member cap per room (server-side member cap per room spec).

## Shortcuts

| Key | Action |
|---|---|
| Ctrl+K | search |
| Space | play / pause |
| Double-click a track | play instantly (or add to queue — Settings → Playback) |

## Discord Rich Presence

Settings → Discord RPC → toggle. Uses a placeholder client id in
`src/main/discordRPC.js` — replace `CLIENT_ID` with your own Discord application id
(https://discord.com/developers/applications) so it lights up.

## Build

```
npm run build     # renderer bundle -> dist/
npm start         # build + run electron
```

## Layout

```
src/main/          electron main process
  index.js         window + IPC
  server.js        express + ws: room server, stream cache
  ytdlp.js         search / resolve via yt-dlp
  lyrics.js        LRCLIB client
  settings.js      settings store (userData/polaris-settings.json)
  library.js       liked + playlists store (userData/polaris-library.json)
  discordRPC.js    rich presence
src/renderer/      react UI
```

## Troubleshooting

- **Search errors / nothing loads on Home** — yt-dlp missing or blocked. Install it
  (above) and restart.
- **SoundCloud empty** — yt-dlp may need a SoundCloud client id; YouTube always works.
- **Room join fails** — wrong IP (use the host's LAN IP, not localhost), firewall
  blocking the port, or wrong code.
- **Stream dies mid-song** — YouTube rotates URLs; Polaris auto-resolves a fresh one.
