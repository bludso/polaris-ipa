# Polaris Cloud Backend

Standalone Node.js service for the Polaris mobile app: accounts, cross-device
data sync, the device sync hub, and the music API. Zero native dependencies
(sql.js compiles SQLite to WASM), so it runs on any Oracle Cloud Ubuntu VM
with only Node.js installed.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness probe |
| POST | `/auth/register` | Create account → user + accessToken + refreshToken |
| POST | `/auth/login` | Sign in → user + accessToken + refreshToken |
| POST | `/auth/refresh` | Rotate refresh token (single-use) → new pair |
| POST | `/auth/logout` | Revoke a refresh token |
| GET | `/auth/me` | Current profile |
| PUT | `/auth/me` | Update username / avatar / banner |
| GET/PUT | `/me/liked` | Sync liked tracks (full-list replace) |
| POST | `/me/liked/toggle` | Toggle one track |
| GET/PUT | `/me/playlists` | Sync playlists (full-set replace) |
| GET/PUT | `/me/playback` | Read/write playback state |
| GET | `/me/devices` | Live device presence |
| POST | `/v1/search` | Track search via yt-dlp |
| POST | `/v1/resolve` | Resolve a track to a playable stream URL |
| POST | `/v1/lyrics` | Synced lyrics (LRCLIB, lyrics.ovh, Genius fallbacks) |
| POST | `/v1/related` | Similar-track radio (YouTube Music "Up next") |
| WS | `/sync` | Device hub: presence, commands, transfer-at-position |

Auth: `Authorization: Bearer <accessToken>` (15 min). Refresh tokens are
opaque, 30-day, stored hashed, and rotated on every use. Secrets live in the
server-side `.env` only — nothing secret ever ships to clients.

## Local run

```bash
npm install
cp .env.example .env   # fill POLARIS_JWT_SECRET
npm start
npm run smoke          # end-to-end test on a throwaway port + temp data dir
```

## Deploy on Oracle Cloud (Ubuntu VM)

1. **Install Node.js 22+ and yt-dlp**

   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt-get install -y nodejs
   sudo apt-get install -y python3-pip ffmpeg
   sudo pip3 install -U --break-system-packages yt-dlp
   # or grab the standalone binary:
   sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
   sudo chmod +x /usr/local/bin/yt-dlp
   ```

2. **Copy the backend and install deps**

   ```bash
   sudo mkdir -p /opt/polaris-backend
   sudo chown $USER /opt/polaris-backend
   rsync -av backend/ /opt/polaris-backend/   # or git clone
   cd /opt/polaris-backend && npm install --omit=dev
   ```

3. **Configure secrets**

   ```bash
   sudo mkdir -p /var/lib/polaris
   sudo chown $USER /var/lib/polaris
   cp .env.example .env
   openssl rand -hex 48   # paste into POLARIS_JWT_SECRET
   ```

4. **systemd unit** — `/etc/systemd/system/polaris-backend.service`

   ```ini
   [Unit]
   Description=Polaris cloud backend
   After=network.target

   [Service]
   Type=simple
   User=ubuntu
   WorkingDirectory=/opt/polaris-backend
   Environment=NODE_ENV=production
   ExecStart=/usr/bin/node server.js
   Restart=always
   RestartSec=3

   [Install]
   WantedBy=multi-user.target
   ```

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now polaris-backend
   systemctl status polaris-backend
   ```

5. **TLS + reverse proxy (nginx + Let's Encrypt)**

   ```bash
   sudo apt-get install -y nginx certbot python3-certbot-nginx
   sudo ufw allow 'Nginx Full'
   # DNS A record for api.yourdomain.tld → VM public IP first, then:
   sudo certbot --nginx -d api.yourdomain.tld
   ```

   nginx site (`/etc/nginx/sites-available/polaris`):

   ```nginx
   server {
     listen 443 ssl;
     server_name api.yourdomain.tld;

     # certbot-managed ssl_certificate lines go here

     location / {
       proxy_pass http://127.0.0.1:8787;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $remote_addr;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_connect_timeout 60s;   # never less than 35s: yt-dlp resolves can take ~15-30s
       proxy_read_timeout 300s;     # long yt-dlp resolves + audio stream relay + websockets
       proxy_send_timeout 300s;     # /v1/stream relays bytes to googlevideo
       proxy_buffering off;         # stream audio chunks straight through (Range/206)
     }
   }
   ```

   ```bash
   sudo ln -s /etc/nginx/sites-available/polaris /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   curl https://api.yourdomain.tld/health
   ```

6. **Oracle Cloud console** — open ingress for 80/443 in the VCN security
   list for the VM's subnet.

The mobile app then points at `https://api.yourdomain.tld` via
`EXPO_PUBLIC_POLARIS_API_URL` (see the native app README) — no localhost,
no Electron, no hardcoded IPs.
