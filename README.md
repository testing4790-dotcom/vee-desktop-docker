# Vee Cloud Desktop (Docker)

Desktop Linux virtual (`Xvfb` + `XFCE` + `PulseAudio` + `Google Chrome CDP` + `Selkies` live video/audio + `ffmpeg` screen recorder + DSH mobile control & MCP) yang dibungkus dalam 1 Docker container.

## Fitur
- **Layar HD / 4:3 fleksibel:** default `1440×1080` dengan HiDPI scaling (`XFCE_DPI=120`, `CHROME_SCALE=1.25`) agar tulisan tetap besar & tajam.
- **Audio desktop bawaan:** PulseAudio virtual sink (`output.monitor`) langsung tersambung ke Selkies dan perekam layar.
- **Google Chrome persistent + CDP (`:9444`):** profil & akun tersimpan di volume `./data/chrome-profile`.
- **Kontrol mobile & agen:** `ctl-proxy.js` (`:6101`), `frame.js` (`:6095`), `mcp.mjs` / `auto.mjs`, serta `vee-mobile-bar-dsh.js`.
- **Perekam layar ringan (`vee-record`):** `ffmpeg` `x11grab` + audio ke `./data/videos`.
- **Plugin DSH (`dsh-plugin/`):** panel *Watch Vee screen* siap dipasang ke DeepSeek Harness.

## Cara Install & Jalankan (Langsung Pull dari GHCR)

```bash
docker pull ghcr.io/testing4790-dotcom/vee-desktop-docker:latest
```

Atau dengan Docker Compose:

```bash
git clone https://github.com/testing4790-dotcom/vee-desktop-docker.git
cd vee-desktop-docker
cp .env.example .env
# Edit .env dan ganti VEE_SECRET dengan string acak

docker compose up -d
```

### Port yang Dibuka (localhost only)
| Port | Fungsi |
| :--- | :--- |
| `127.0.0.1:6100` | Selkies Live Desktop (`/vee-cloud/`) |
| `127.0.0.1:6101` | Control Proxy (`/ctl-proxy`) |
| `127.0.0.1:6095` | Screenshot Frame (`/api/vee-live-panel/frame`) |
| `127.0.0.1:9444` | Chrome DevTools Protocol (CDP) |

### Reverse Proxy (Caddy)
Lihat contoh konfigurasi di [Caddyfile.example](Caddyfile.example).

### Rekam Layar dari Dalam Container
```bash
docker exec vee-desktop vee-record start
docker exec vee-desktop vee-record stop
# Hasil tersimpan di ./data/videos/
```
