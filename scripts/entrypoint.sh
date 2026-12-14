#!/usr/bin/env bash
set -euo pipefail

export HOME="${HOME:-/data/home}"
export DISPLAY="${DISPLAY:-:77}"
export XAUTHORITY="${XAUTHORITY:-/data/home/.vee-desktop-xauth}"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp/vee-runtime}"
export PULSE_RUNTIME_PATH="${PULSE_RUNTIME_PATH:-/tmp/vee-pulse/pulse}"
export PULSE_SERVER="unix:${PULSE_RUNTIME_PATH}/native"

DESK_W="${DESK_W:-1440}"
DESK_H="${DESK_H:-1080}"
XFCE_DPI="${XFCE_DPI:-120}"
CHROME_SCALE="${CHROME_SCALE:-1.25}"
SELKIES_FPS="${SELKIES_FPS:-30}"
SELKIES_BITRATE="${SELKIES_BITRATE:-6000}"
SELKIES_SUBFOLDER="${SELKIES_SUBFOLDER:-/vee-cloud}"
VEE_SECRET="${VEE_SECRET:-change-me-secret}"
CHROME_PROXY="${CHROME_PROXY:-}"
CHROME_PROXY_BYPASS="${CHROME_PROXY_BYPASS:-localhost;127.0.0.1}"

mkdir -p "$HOME/Videos" "$HOME/.vee-chrome-profile" "$HOME/.config/pulse" "$XDG_RUNTIME_DIR" "$PULSE_RUNTIME_PATH" /data/state
chmod 700 "$XDG_RUNTIME_DIR"

# Configure PulseAudio client
cat > "$HOME/.config/pulse/client.conf" <<EOF
default-server = ${PULSE_SERVER}
autospawn = no
EOF

# 1. Start PulseAudio null sink (desktop audio capture + Selkies audio)
pulseaudio --daemonize=no --exit-idle-time=-1 -n \
  --load="module-null-sink sink_name=output sink_properties=device.description=output" \
  --load="module-native-protocol-unix auth-anonymous=1 socket=${PULSE_RUNTIME_PATH}/native" \
  --log-target=stderr --log-level=warning &

# 2. Start Xvfb virtual display
: > "$XAUTHORITY"
xauth -q -f "$XAUTHORITY" add "$DISPLAY" MIT-MAGIC-COOKIE-1 "$(openssl rand -hex 16)"
Xvfb "$DISPLAY" -screen 0 "${DESK_W}x${DESK_H}x24" -auth "$XAUTHORITY" -nolisten tcp &

for _ in $(seq 1 40); do
  if xdotool getdisplaygeometry >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done

# 3. Start XFCE desktop session
dbus-run-session -- startxfce4 &
sleep 3

# Apply HiDPI DPI scaling and auto-hide bottom dock if xfce4-session is up
XFCE_PID=$(pgrep -x xfce4-session | head -n 1 || true)
if [ -n "$XFCE_PID" ]; then
  DBUS_ADDR=$(tr '\0' '\n' < "/proc/${XFCE_PID}/environ" | grep '^DBUS_SESSION_BUS_ADDRESS=' | head -n 1 || true)
  if [ -n "$DBUS_ADDR" ]; then
    export "${DBUS_ADDR?}"
    xfconf-query -c xsettings -p /Xft/DPI -n -t int -s "$XFCE_DPI" 2>/dev/null || true
    xfconf-query -c xfce4-panel -p /panels/panel-2/autohide-behavior -n -t int -s 2 2>/dev/null || true
  fi
fi

# 4. Start backend services: frame.js (6095) and ctl-proxy.js (6101)
node /opt/vee-desktop/frame.js &
VEE_SECRET="$VEE_SECRET" node /opt/vee-desktop/ctl-proxy.js &

# 5. Start Google Chrome with persistent profile & CDP on :9444
CHROME_ARGS=(
  --user-data-dir="$HOME/.vee-chrome-profile"
  --no-first-run
  --no-default-browser-check
  --disable-dev-shm-usage
  --no-sandbox
  --start-maximized
  --force-device-scale-factor="$CHROME_SCALE"
  --remote-debugging-address=0.0.0.0
  --remote-debugging-port=9444
  --remote-allow-origins='*'
)
if [ -n "$CHROME_PROXY" ]; then
  CHROME_ARGS+=(--proxy-server="$CHROME_PROXY" --proxy-bypass-list="$CHROME_PROXY_BYPASS")
fi
google-chrome "${CHROME_ARGS[@]}" &

# 6. Start Selkies live streaming server on :6100 (foreground)
export SELKIES_UI_TITLE="Vee Cloud Desktop"
export SELKIES_USE_CSS_SCALING=true
export SELKIES_ENCODER="h264enc,h265enc,vp8enc,vp9enc,jpeg"
export SELKIES_MANUAL_WIDTH="$DESK_W"
export SELKIES_MANUAL_HEIGHT="$DESK_H"
export SELKIES_ENABLE_RESIZE=false
export SELKIES_ENABLE_CURSORS=true
export SELKIES_USE_BROWSER_CURSORS=false
export SELKIES_AUDIO_ENABLED=true
export SELKIES_MICROPHONE_ENABLED=false
export SELKIES_WEBCAM_ENABLED=false

exec python3 -m selkies \
  --addr=0.0.0.0 --port=6100 \
  --subfolder="$SELKIES_SUBFOLDER" \
  --enable-https=false \
  --enable-basic-auth=false \
  --audio-enabled \
  --enable-clipboard=true \
  --enable-binary-clipboard=true \
  --clipboard-seamless=true \
  --framerate="$SELKIES_FPS" \
  --video-bitrate="$SELKIES_BITRATE"
