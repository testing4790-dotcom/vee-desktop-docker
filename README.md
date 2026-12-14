# Vee Cloud Desktop (Docker)

Desktop Linux virtual siap pakai (**Xvfb** + **XFCE4** + **PulseAudio** + **Google Chrome CDP** + **Selkies** live video/audio + **ffmpeg** screen recorder + kontrol mobile & AI agent) yang dibungkus dalam 1 container Docker.

Cocok untuk menjalankan browser persistent, otomasi web / AI agent (CDP + X11 mouse/keyboard), dan pemantauan layar langsung dari HP maupun laptop.

---

## Fitur Utama
- **Layar HD 4:3 fleksibel:** default `1440×1080` dengan HiDPI scaling (`XFCE_DPI=120`, `CHROME_SCALE=1.25`) agar teks tajam di HP maupun desktop.
- **Audio desktop bawaan:** PulseAudio virtual sink (`output.monitor`) langsung tersambung ke Selkies dan perekam layar.
- **Google Chrome persistent + CDP (`:9444`):** profil, tab, dan sesi login tersimpan di `./data/chrome-profile`.
- **Kontrol mobile & AI agent:** `ctl-proxy.js` (`:6101`), `frame.js` (`:6095`), `mcp.mjs` / `auto.mjs`, serta `vee-mobile-bar-dsh.js`.
- **Perekam layar ringan (`vee-record`):** `ffmpeg` `x11grab` + audio ke `./data/videos`.
- **Plugin DSH (`dsh-plugin/`):** panel *Watch Vee screen* siap dipasang ke DeepSeek Harness.

---

## Cara Install & Jalankan

> **Prasyarat:** Sudah terpasang **Docker** (Docker Engine di Linux, atau **Docker Desktop** di Windows/macOS).

### 1. Linux (Ubuntu / Debian / VPS)

```bash
git clone https://github.com/testing4790-dotcom/vee-desktop-docker.git
cd vee-desktop-docker
cp .env.example .env

# Buat secret acak otomatis
sed -i "s|ganti-dengan-secret-acak-anda|$(openssl rand -hex 16)|" .env

docker compose up -d
```

### 2. Windows (PowerShell + Docker Desktop)

1. Install **Docker Desktop for Windows** (pastikan backend **WSL 2** aktif) dan jalankan.
2. Buka **PowerShell**, lalu jalankan:

```powershell
git clone https://github.com/testing4790-dotcom/vee-desktop-docker.git
cd vee-desktop-docker
Copy-Item .env.example .env

# Buat secret acak otomatis
$secret = -join ((48..57) + (97..102) | Get-Random -Count 32 | ForEach-Object {[char]$_})
(Get-Content .env) -replace 'ganti-dengan-secret-acak-anda', $secret | Set-Content .env

docker compose up -d
```

### 3. macOS (Docker Desktop / OrbStack)

```bash
git clone https://github.com/testing4790-dotcom/vee-desktop-docker.git
cd vee-desktop-docker
cp .env.example .env

# Buat secret acak otomatis
sed -i '' "s|ganti-dengan-secret-acak-anda|$(openssl rand -hex 16)|" .env

docker compose up -d
```

### 4. Cara Tercepat (1 Perintah `docker run`, Tanpa Clone)

```bash
docker run -d --name vee-desktop --restart unless-stopped \
  --shm-size=2g \
  -e VEE_SECRET="ganti-secret-acak-anda" \
  -p 127.0.0.1:6100:6100 \
  -p 127.0.0.1:6101:6101 \
  -p 127.0.0.1:6095:6095 \
  -p 127.0.0.1:9444:9444 \
  -v vee_chrome:/data/home/.vee-chrome-profile \
  -v vee_videos:/data/home/Videos \
  -v vee_state:/data/state \
  ghcr.io/testing4790-dotcom/vee-desktop-docker:latest
```

---

## Cara Mengakses Desktop

Setelah container berjalan (~10–15 detik), buka di browser lokal Anda:

- **Live Desktop (Selkies):** `http://127.0.0.1:6100/vee-cloud/`
- **Screenshot PNG instan:** `http://127.0.0.1:6095/`
- **Chrome DevTools (CDP):** `http://127.0.0.1:9444/json/version`
- **Status Control Proxy:** `http://127.0.0.1:6101/?op=status&_token=<VEE_SECRET>`

### Daftar Port (Default `127.0.0.1` / Localhost Only)

| Port | Fungsi |
| :--- | :--- |
| `127.0.0.1:6100` | Selkies Live Desktop (`/vee-cloud/`) |
| `127.0.0.1:6101` | Control Proxy (`/ctl-proxy`, butuh `_token=<VEE_SECRET>`) |
| `127.0.0.1:6095` | Screenshot Frame PNG (`/api/vee-live-panel/frame`) |
| `127.0.0.1:9444` | Chrome DevTools Protocol (CDP) |

---

## Panduan untuk AI Agent / Otomasi

Agen AI atau skrip otomasi dapat langsung mengendalikan container ini lewat 3 jalur:

1. **Baca DOM & Navigasi Browser via CDP (`:9444`):**
   - Ambil daftar tab: `GET http://127.0.0.1:9444/json/list`
   - Hubungkan Playwright/Puppeteer/WebSocket ke `webSocketDebuggerUrl`.
2. **Ambil Screenshot Desktop (`:6095`):**
   - `GET http://127.0.0.1:6095/` mengembalikan gambar PNG layar penuh (`1440×1080`).
3. **Kirim Klik / Ketik / Shortcut X11 (`:6101`):**
   - `POST http://127.0.0.1:6101/?_token=<VEE_SECRET>` dengan body JSON:
     - Klik: `{"op":"click","x":500,"y":400}`
     - Ketik teks: `{"op":"type","text":"halo dunia"}`
     - Tombol/shortcut: `{"op":"key","key":"Return"}` atau `{"op":"key","key":"ctrl+l"}`
     - Scroll: `{"op":"scroll","x":500,"y":400,"ticks":5}`

---

## Akses Jarak Jauh & Keamanan

- **Wajib ganti `VEE_SECRET`** di file `.env` sebelum digunakan.
- **Jangan ekspos port (`6100`, `6101`, `6095`, `9444`) langsung ke internet publik (`0.0.0.0`)** tanpa perlindungan.
- Untuk akses dari HP/perangkat lain, gunakan salah satu:
  1. **Tailscale** (paling mudah & aman), atau
  2. **Reverse Proxy HTTPS + Autentikasi** (lihat contoh di [Caddyfile.example](Caddyfile.example)).

---

## Mengatasi IP Server Diblokir (Tailscale / Bright Data / SSH Tunnel)

Beberapa website (seperti Cloudflare Turnstile, portal pemerintah, atau e-commerce) sering memblokir IP datacenter VPS. Container ini sudah mendukung variabel **`CHROME_PROXY`** dan **`host.docker.internal`** agar traffic Chrome diarahkan lewat jalur IP lokal/residensial tanpa memengaruhi koneksi server utama.

### Opsi 1: Tailscale Exit Node (Pakai IP HP / PC Rumah Sendiri — Paling Ampuh & Gratis)
1. Aktifkan **Run as Exit Node** di aplikasi **Tailscale** pada HP (4G/5G) atau PC rumah Anda.
2. Di server/host tempat Docker berjalan, pilih salah satu:
   - **Seluruh container ikut IP HP/rumah:**
     ```bash
     tailscale set --exit-node=<IP_TAILSCALE_HP_ATAU_PC>
     ```
   - **Hanya Chrome yang lewat Tailscale (via SOCKS5 userspace):**
     Jalankan `tailscaled` dengan `--socks5-server=0.0.0.0:1055`, lalu isi di `.env`:
     ```env
     CHROME_PROXY=socks5://host.docker.internal:1055
     ```

### Opsi 2: SSH Tunnel (`ssh -D`) ke PC Rumah atau Server Lain
Jalankan tunnel SOCKS5 di host:
```bash
ssh -f -N -D 0.0.0.0:1080 user@ip-server-atau-pc-lain
```
Lalu isi di `.env`:
```env
CHROME_PROXY=socks5://host.docker.internal:1080
```

### Opsi 3: Residential Proxy (Bright Data / Oxylabs / Smartproxy / dll.)
1. Di dashboard **Bright Data** (atau penyedia Residential/ISP Proxy lain), buat zona Residential Proxy (misalnya negara `ID`).
2. **Rekomendasi paling mudah:** aktifkan **IP Whitelist** di dashboard Bright Data (masukkan IP VPS Anda) agar bisa terhubung tanpa username/password, lalu isi di `.env`:
   ```env
   CHROME_PROXY=http://brd.superproxy.io:33335
   ```
   *(Catatan: flag `--proxy-server` bawaan Chrome tidak mendukung format `user:pass@host:port` secara langsung. Jika proxy wajib memakai username/password, gunakan proxy forwarder lokal di host seperti `gost`/`pproxy`/`3proxy` lalu arahkan `CHROME_PROXY=http://host.docker.internal:<port>`, atau gunakan ekstensi proxy di dalam Chrome).*

Setelah mengubah `CHROME_PROXY` di `.env`, terapkan dengan:
```bash
docker compose up -d --force-recreate
```

---

## Perintah Berguna

```bash
# Lihat log container
docker logs -f vee-desktop

# Rekam layar + audio dari dalam container (hasil di ./data/videos/)
docker exec vee-desktop vee-record start
docker exec vee-desktop vee-record stop

# Update ke image terbaru
docker compose pull && docker compose up -d

# Hentikan container
docker compose down
```
