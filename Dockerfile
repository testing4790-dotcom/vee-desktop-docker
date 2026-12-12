FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive \
    TZ=Asia/Jakarta \
    HOME=/data/home \
    DISPLAY=:77 \
    DESK_W=1440 \
    DESK_H=1080 \
    XFCE_DPI=120 \
    CHROME_SCALE=1.25 \
    SELKIES_FPS=30 \
    SELKIES_BITRATE=6000 \
    SELKIES_SUBFOLDER=/vee-cloud

# Base desktop, audio, X11, GStreamer, FFmpeg, and tools
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl gnupg wget openssl tzdata \
    xvfb xauth xdotool scrot wmctrl dbus-x11 \
    xfce4 xfce4-terminal thunar libnotify-bin \
    pulseaudio pulseaudio-utils \
    ffmpeg \
    python3 python3-pip python3-gi gir1.2-gst-plugins-base-1.0 \
    gstreamer1.0-tools gstreamer1.0-plugins-base gstreamer1.0-plugins-good \
    gstreamer1.0-plugins-bad gstreamer1.0-plugins-ugly gstreamer1.0-libav \
    gstreamer1.0-pulseaudio gstreamer1.0-x \
    fonts-noto fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*

# Install Node.js 22 LTS
RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

# Install Google Chrome Stable
RUN curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg \
    && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] http://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list \
    && apt-get update && apt-get install -y --no-install-recommends google-chrome-stable \
    && rm -rf /var/lib/apt/lists/*

# Install Selkies WebRTC/WebSocket streaming server
RUN pip3 install --no-cache-dir --break-system-packages selkies

# Create non-root desktop user
RUN useradd -m -d /data/home -s /bin/bash vee \
    && mkdir -p /opt/vee-desktop /data/state /data/home/Videos \
    && chown -R vee:vee /data/home /data/state

# Copy Vee Desktop scripts and mobile overlay
COPY app/ /opt/vee-desktop/
COPY scripts/entrypoint.sh /usr/local/bin/vee-entrypoint.sh
RUN chmod 755 /usr/local/bin/vee-entrypoint.sh /opt/vee-desktop/vee-record \
    && ln -sf /opt/vee-desktop/vee-record /usr/local/bin/vee-record

USER vee
WORKDIR /data/home

# 6100: Selkies live viewer, 6101: ctl-proxy, 6095: frame PNG, 9444: Chrome CDP
EXPOSE 6100 6101 6095 9444

ENTRYPOINT ["/usr/local/bin/vee-entrypoint.sh"]
