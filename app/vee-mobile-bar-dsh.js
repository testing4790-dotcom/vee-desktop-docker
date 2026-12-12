(function () {
  if (window.__veeMobileBarLoaded) return;
  window.__veeMobileBarLoaded = true;

  const DESK_W = 1440;
  const DESK_H = 1080;
  const TRACKPAD_SENS = 1.65;

  // Track all AudioContexts created by Selkies so any user tap unlocks desktop audio
  const trackedAudioCtxs = new Set();
  const OrigAC = window.AudioContext || window.webkitAudioContext;
  if (OrigAC && !OrigAC.__veeWrapped) {
    const WrappedAC = function (...args) {
      const ctx = new OrigAC(...args);
      trackedAudioCtxs.add(ctx);
      return ctx;
    };
    WrappedAC.prototype = OrigAC.prototype;
    Object.setPrototypeOf(WrappedAC, OrigAC);
    WrappedAC.__veeWrapped = true;
    if (window.AudioContext) window.AudioContext = WrappedAC;
    if (window.webkitAudioContext) window.webkitAudioContext = WrappedAC;
  }

  let audioStartSent = false;
  function unlockSelkiesAudio() {
    for (const ctx of trackedAudioCtxs) {
      if (ctx && ctx.state !== "running") {
        try { ctx.resume().catch(() => {}); } catch {}
      }
    }
    document.querySelectorAll("audio, video").forEach((el) => {
      if (el.muted) { try { el.muted = false; } catch {} }
    });
    if (!audioStartSent && window.selkiesTransport && window.selkiesTransport.readyState === 1) {
      try {
        window.selkiesTransport.send("START_AUDIO");
        audioStartSent = true;
      } catch {}
    }
  }
  window.addEventListener("pointerdown", unlockSelkiesAudio, true);
  window.addEventListener("touchstart", unlockSelkiesAudio, { capture: true, passive: true });
  window.addEventListener("click", unlockSelkiesAudio, true);

  // Direct Selkies input bridge (replaces /ctl-proxy which is unavailable on DSH)
  let heldMask = 0;
  let fallbackSeq = 100000;

  const KEYSYMS = {
    BackSpace: 65288,
    Tab: 65289,
    Return: 65293,
    Enter: 65293,
    Escape: 65307,
    Esc: 65307,
    Delete: 65535,
    Home: 65360,
    Left: 65361,
    Up: 65362,
    Right: 65363,
    Down: 65364,
    Page_Up: 65365,
    Page_Down: 65366,
    End: 65367,
    Shift_L: 65505,
    Control_L: 65507,
    Alt_L: 65513,
    Super_L: 65515,
    space: 32,
  };

  const MODS = {
    ctrl: 65507,
    control: 65507,
    shift: 65505,
    alt: 65513,
    meta: 65515,
    super: 65515,
  };

  function sendSelkies(msg) {
    const inp = window.webrtcInput;
    if (inp && typeof inp.send === "function") {
      try { inp.send(msg); return true; } catch {}
    }
    const tr = window.selkiesTransport;
    if (tr && tr.readyState === 1 && typeof tr.send === "function") {
      try { tr.send(msg); return true; } catch {}
    }
    return false;
  }

  function mapCoords(x, y) {
    let sw = DESK_W;
    let sh = DESK_H;
    const canvas = document.getElementById("videoCanvas");
    const stream = document.getElementById("stream");
    if (canvas && canvas.width > 100 && canvas.height > 100) {
      sw = canvas.width;
      sh = canvas.height;
    } else if (stream && stream.videoWidth > 100 && stream.videoHeight > 100) {
      sw = stream.videoWidth;
      sh = stream.videoHeight;
    }
    const sx = Math.max(0, Math.min(sw - 1, Math.round((Number(x) || 0) * (sw / DESK_W))));
    const sy = Math.max(0, Math.min(sh - 1, Math.round((Number(y) || 0) * (sh / DESK_H))));
    return [sx, sy];
  }

  function sendPtr(mtype, x, y, mask, mag) {
    const inp = window.webrtcInput;
    if (inp && typeof inp._sendPointer === "function") {
      try {
        inp.buttonMask = mask;
        if (mtype === "m") { inp.x = x; inp.y = y; }
        inp._sendPointer([mtype, x, y, mask, mag || 0], false);
        return true;
      } catch {}
    }
    fallbackSeq += 1;
    return sendSelkies(`${mtype},${x},${y},${mask},${mag || 0},${fallbackSeq}`);
  }

  function tapKeySym(ks) {
    if (!ks) return;
    sendSelkies(`kd,${ks}`);
    sendSelkies(`ku,${ks}`);
  }

  function charToKeySym(ch) {
    if (ch === "\n" || ch === "\r") return 65293;
    if (ch === "\t") return 65289;
    const cp = ch.codePointAt(0);
    if (cp == null) return 0;
    if (cp >= 32 && cp <= 126) return cp;
    if (cp >= 0x00a0 && cp <= 0x00ff) return cp;
    return 0x01000000 | cp;
  }

  function sendKeyCombo(spec) {
    if (!spec) return;
    const parts = String(spec).split("+").filter(Boolean);
    const held = [];
    const last = parts.pop();
    for (const p of parts) {
      const m = MODS[p.toLowerCase()];
      if (m) {
        held.push(m);
        sendSelkies(`kd,${m}`);
      }
    }
    let ks = KEYSYMS[last] || KEYSYMS[last?.toLowerCase?.()] || 0;
    if (!ks && last && last.length === 1) ks = charToKeySym(last);
    if (ks) tapKeySym(ks);
    for (let i = held.length - 1; i >= 0; i--) {
      sendSelkies(`ku,${held[i]}`);
    }
  }

  let controlOwner = "agent";
  const inIframe = window.self !== window.top;
  let lastAgentX = null;
  let lastAgentY = null;

  function wait(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function ctl(body) {
    if (controlOwner !== "user") return Promise.resolve();
    if (!body || !body.op) return Promise.resolve();
    const op = body.op;
    if (op === "moveabs") {
      const [sx, sy] = mapCoords(body.x, body.y);
      sendPtr("m", sx, sy, heldMask, 0);
      return Promise.resolve();
    }
    if (op === "down") {
      const [sx, sy] = mapCoords(body.x, body.y);
      heldMask = 1;
      sendPtr("m", sx, sy, 1, 0);
      return Promise.resolve();
    }
    if (op === "up") {
      const [sx, sy] = mapCoords(body.x, body.y);
      heldMask = 0;
      sendPtr("m", sx, sy, 0, 0);
      return Promise.resolve();
    }
    if (op === "click") {
      const [sx, sy] = mapCoords(body.x, body.y);
      const btn = body.button === 3 ? 4 : body.button === 2 ? 2 : 1;
      sendPtr("m", sx, sy, 0, 0);
      sendPtr("m", sx, sy, btn, 0);
      return wait(28).then(() => {
        sendPtr("m", sx, sy, heldMask, 0);
      });
    }
    if (op === "dblclick") {
      const [sx, sy] = mapCoords(body.x, body.y);
      sendPtr("m", sx, sy, 0, 0);
      sendPtr("m", sx, sy, 1, 0);
      return wait(25).then(() => {
        sendPtr("m", sx, sy, 0, 0);
        return wait(45);
      }).then(() => {
        sendPtr("m", sx, sy, 1, 0);
        return wait(25);
      }).then(() => {
        sendPtr("m", sx, sy, heldMask, 0);
      });
    }
    if (op === "scroll") {
      const [sx, sy] = mapCoords(body.x, body.y);
      sendPtr("m", sx, sy, heldMask, 0);
      const ticks = Number(body.ticks) || 0;
      if (!ticks) return Promise.resolve();
      const dir = ticks < 0 ? "up" : "down";
      const mag = Math.max(1, Math.min(10, Math.abs(Math.round(ticks))));
      const inp = window.webrtcInput;
      if (inp && typeof inp._triggerMouseWheel === "function") {
        try { inp._triggerMouseWheel(dir, mag); return Promise.resolve(); } catch {}
      }
      const n = dir === "up" ? 16 : 8;
      sendPtr("m2", 0, 0, heldMask & ~n, mag);
      sendPtr("m2", 0, 0, (heldMask & ~n) | n, mag);
      sendPtr("m2", 0, 0, heldMask, mag);
      return Promise.resolve();
    }
    if (op === "bs") {
      const count = Math.max(1, Math.min(100, Number(body.count) || 1));
      for (let i = 0; i < count; i++) tapKeySym(65288);
      return Promise.resolve();
    }
    if (op === "type") {
      const text = String(body.text || "");
      for (const ch of text) {
        const ks = charToKeySym(ch);
        if (ks) tapKeySym(ks);
      }
      return Promise.resolve();
    }
    if (op === "key") {
      sendKeyCombo(body.key);
      return Promise.resolve();
    }
    return Promise.resolve();
  }

  // Serialized queue for keyboard events so fast typing stays strictly in order
  let kbdChain = Promise.resolve();
  function ctlOrdered(body) {
    kbdChain = kbdChain.then(() => ctl(body)).catch(() => {});
    return kbdChain;
  }

  // Persistent cursor coordinates on the 1280x800 desktop
  let cx = 640;
  let cy = 400;
  let mode = "trackpad"; // "trackpad" (drag/tap anywhere) | "direct" (tap/drag directly on screen)
  let controlsOpen = false;
  let dragLock = false;
  let touchDragging = false;
  let leftBtnHeld = false;
  let kbdOpen = false;
  let moveTimer = null;
  let moveDirty = false;

  const style = document.createElement("style");
  style.textContent = `
    #overlayInput,
    #keyboard-input-assist,
    button[aria-label="Virtual Keyboard"],
    button[title="Virtual Keyboard"] {
      display: none !important;
      visibility: hidden !important;
      pointer-events: none !important;
    }
    #vee-touchpad {
      position: fixed;
      inset: 0;
      z-index: 2147483640;
      touch-action: none;
      background: transparent;
      -webkit-user-select: none;
      user-select: none;
    }
    #vee-cursor {
      position: fixed;
      top: 0;
      left: 0;
      width: 16px;
      height: 16px;
      z-index: 2147483642;
      pointer-events: none;
      will-change: transform;
      filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.85));
    }
    #vee-cursor.dragging {
      filter: drop-shadow(0 0 8px rgba(96, 165, 250, 0.95)) drop-shadow(0 2px 4px rgba(0, 0, 0, 0.9));
    }
    .vee-ripple {
      position: fixed;
      width: 34px;
      height: 34px;
      margin-left: -17px;
      margin-top: -17px;
      border-radius: 999px;
      border: 2.5px solid #60a5fa;
      background: rgba(59, 130, 246, 0.25);
      z-index: 2147483643;
      pointer-events: none;
      animation: vee-rip 0.32s ease-out forwards;
    }
    .vee-ripple.right {
      border-color: #fb923c;
      background: rgba(251, 146, 60, 0.28);
    }
    @keyframes vee-rip {
      0% { transform: scale(0.45); opacity: 0.95; }
      100% { transform: scale(1.35); opacity: 0; }
    }
    #vee-mouse-btns {
      position: fixed;
      bottom: 80px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483645;
      display: flex;
      gap: 18px;
      align-items: center;
      touch-action: manipulation;
      user-select: none;
    }
    .vee-mbtn {
      width: 54px;
      height: 54px;
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: rgba(34, 38, 46, 0.88);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
      cursor: pointer;
      padding: 0;
      touch-action: none;
      -webkit-user-select: none;
      user-select: none;
    }
    .vee-mbtn:active, .vee-mbtn.pressed {
      transform: scale(0.93);
      background: rgba(59, 130, 246, 0.35);
      border-color: rgba(96, 165, 250, 0.75);
    }
    #vee-scroll-track {
      position: fixed;
      right: 14px;
      bottom: 80px;
      width: 50px;
      height: 152px;
      border-radius: 999px;
      background: rgba(30, 34, 42, 0.85);
      border: 1px solid rgba(255, 255, 255, 0.14);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      z-index: 2147483645;
      touch-action: none;
      user-select: none;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
    }
    #vee-scroll-track::before {
      content: "";
      position: absolute;
      width: 3px;
      height: 108px;
      border-radius: 99px;
      background: rgba(255, 255, 255, 0.18);
    }
    #vee-scroll-thumb {
      position: relative;
      width: 40px;
      height: 44px;
      border-radius: 999px;
      background: rgba(45, 50, 62, 0.96);
      border: 2px solid rgba(255, 255, 255, 0.85);
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
      transition: transform 0.14s ease-out;
      pointer-events: none;
    }
    #vee-scroll-thumb.dragging {
      transition: none;
      border-color: #60a5fa;
      background: rgba(37, 99, 235, 0.35);
    }
    #vee-bottom-nav {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      height: 62px;
      z-index: 2147483646;
      background: rgba(10, 12, 16, 0.94);
      border-top: 1px solid rgba(255, 255, 255, 0.1);
      display: flex;
      align-items: center;
      justify-content: space-around;
      padding: 0 12px;
      font-family: system-ui, -apple-system, sans-serif;
      touch-action: manipulation;
      user-select: none;
    }
    .vee-nav-btn {
      background: none;
      border: none;
      color: #9ca3af;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
      font-size: 12px;
      font-weight: 500;
      padding: 6px 16px;
      cursor: pointer;
    }
    .vee-nav-btn.active {
      color: #60a5fa;
    }
    #vee-controls-pop {
      position: fixed;
      right: 12px;
      bottom: 72px;
      z-index: 2147483647;
      display: none;
      flex-direction: column;
      gap: 6px;
      padding: 10px;
      border-radius: 16px;
      background: rgba(20, 24, 34, 0.96);
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.6);
      min-width: 185px;
      font-family: system-ui, -apple-system, sans-serif;
    }
    #vee-controls-pop button {
      border: none;
      border-radius: 10px;
      padding: 9px 12px;
      background: rgba(255, 255, 255, 0.1);
      color: #f3f4f6;
      font: 600 13px system-ui;
      text-align: left;
      cursor: pointer;
    }
    #vee-controls-pop button.on {
      background: #2563eb;
      color: #ffffff;
    }
    #vee-native-kbd {
      position: fixed;
      left: 0;
      top: 0;
      width: 1px;
      height: 1px;
      opacity: 0.001;
      font-size: 16px;
      line-height: 1;
      border: 0;
      padding: 0;
      margin: 0;
      background: transparent;
      color: transparent;
      caret-color: transparent;
      outline: none;
      resize: none;
      pointer-events: none;
      z-index: -1;
    }
    #vee-agent-cursor {
      position: fixed;
      top: 0;
      left: 0;
      width: 16px;
      height: 16px;
      z-index: 2147483644;
      pointer-events: none;
      display: none;
      will-change: transform;
      transition: transform 0.16s linear;
      filter: drop-shadow(0 1px 4px rgba(0, 0, 0, 0.85));
    }
    .vee-agent-tag {
      margin-top: 14px;
      padding: 1px 6px;
      border-radius: 999px;
      background: #059669;
      color: #ffffff;
      font: 700 10px/1.35 system-ui, -apple-system, sans-serif;
      border: 1px solid rgba(255, 255, 255, 0.7);
      white-space: nowrap;
    }
    #vee-agent-bubble {
      display: none;
      margin-top: 14px;
      padding: 2px 8px;
      border-radius: 8px;
      background: rgba(15, 23, 42, 0.92);
      color: #a7f3d0;
      border: 1px solid rgba(52, 211, 153, 0.55);
      font: 600 11px/1.35 system-ui, -apple-system, sans-serif;
      max-width: 190px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .vee-agent-ripple {
      position: fixed;
      width: 38px;
      height: 38px;
      margin-left: -19px;
      margin-top: -19px;
      border-radius: 999px;
      border: 3px solid #34d399;
      background: rgba(16, 185, 129, 0.28);
      z-index: 2147483643;
      pointer-events: none;
      animation: vee-rip 0.42s ease-out forwards;
    }
    #vee-agent-hud {
      position: fixed;
      top: 10px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483645;
      display: none;
      align-items: center;
      gap: 7px;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.86);
      border: 1px solid rgba(255, 255, 255, 0.16);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      color: #f8fafc;
      font: 600 11.5px/1.25 system-ui, -apple-system, sans-serif;
      max-width: calc(100vw - 24px);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      pointer-events: none;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.4);
    }
    #vee-agent-hud-dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      flex: none;
      background: #94a3b8;
    }
    #vee-agent-hud-dot.active {
      background: #10b981;
      box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.28);
    }
    #vee-standalone-lock {
      position: fixed;
      bottom: 14px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483646;
      display: none;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.92);
      border: 1px solid rgba(255, 255, 255, 0.18);
      color: #f8fafc;
      font: 600 12px/1.2 system-ui, -apple-system, sans-serif;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
      touch-action: manipulation;
    }
    #vee-standalone-lock button {
      border: 1px solid rgba(251, 146, 60, 0.75);
      background: rgba(194, 65, 12, 0.85);
      color: #ffffff;
      border-radius: 999px;
      padding: 4px 10px;
      font: 600 11.5px/1.2 system-ui, -apple-system, sans-serif;
      cursor: pointer;
    }
  `;
  document.head.appendChild(style);

  // Full-screen interactive touch/mouse overlay
  const touchpad = document.createElement("div");
  touchpad.id = "vee-touchpad";
  document.body.appendChild(touchpad);

  // Always-visible crisp arrow cursor
  const cursorEl = document.createElement("div");
  cursorEl.id = "vee-cursor";
  cursorEl.innerHTML = `<svg viewBox="0 0 28 28" width="16" height="16"><path d="M4 2 L4 23 L9.8 17.6 L14.5 26 L18 24.1 L13.4 15.9 L21.5 15.5 Z" fill="#111111" stroke="#ffffff" stroke-width="2.4" stroke-linejoin="round"/></svg>`;
  document.body.appendChild(cursorEl);

  function updateCursorDragVisual() {
    cursorEl.classList.toggle("dragging", Boolean(dragLock || touchDragging || leftBtnHeld));
  }

  // Invisible native keyboard textarea (NO popup bar at top; triggers Android keyboard directly)
  const nativeKbd = document.createElement("textarea");
  nativeKbd.id = "vee-native-kbd";
  nativeKbd.setAttribute("autocomplete", "off");
  nativeKbd.setAttribute("autocorrect", "off");
  nativeKbd.setAttribute("autocapitalize", "off");
  nativeKbd.setAttribute("spellcheck", "false");
  nativeKbd.setAttribute("enterkeyhint", "send");
  nativeKbd.setAttribute("aria-label", "Keyboard");
  nativeKbd.setAttribute("inputmode", "none");
  nativeKbd.readOnly = true;
  nativeKbd.tabIndex = -1;
  nativeKbd.value = " ";
  document.body.appendChild(nativeKbd);

  // Neutralize Selkies' own hidden inputs & floating keyboard button so Android keyboard NEVER pops up on its own
  function neutralizeSelkiesInputs() {
    for (const id of ["overlayInput", "keyboard-input-assist"]) {
      const el = document.getElementById(id);
      if (el) {
        el.readOnly = true;
        el.disabled = true;
        el.tabIndex = -1;
        el.setAttribute("inputmode", "none");
        el.style.setProperty("display", "none", "important");
      }
    }
    document.querySelectorAll('button[aria-label="Virtual Keyboard"], button[title="Virtual Keyboard"]').forEach((b) => {
      b.style.setProperty("display", "none", "important");
    });
    document.querySelectorAll("input, textarea, [contenteditable]").forEach((el) => {
      if (el === nativeKbd) return;
      el.setAttribute("inputmode", "none");
      if ("readOnly" in el) el.readOnly = true;
      el.tabIndex = -1;
    });
  }
  neutralizeSelkiesInputs();
  setInterval(neutralizeSelkiesInputs, 1000);

  let kbdWanted = false;
  document.addEventListener("focusin", (e) => {
    const t = e.target;
    if (!t) return;
    if (t === nativeKbd && kbdWanted) return;
    if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) {
      try { t.blur(); } catch {}
    }
  }, true);

  function getDesktopRect() {
    const candidates = [
      document.getElementById("videoStream"),
      document.getElementById("videoCanvas"),
      document.getElementById("overlayInput"),
      ...document.querySelectorAll("video, canvas"),
    ].filter(Boolean);
    for (const el of candidates) {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const r = el.getBoundingClientRect();
      if (r.width > 50 && r.height > 50) return r;
    }
    return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  }

  function isInsideDesktop(clientX, clientY, pad = 12) {
    const r = getDesktopRect();
    return (
      clientX >= r.left - pad &&
      clientX <= r.left + r.width + pad &&
      clientY >= r.top - pad &&
      clientY <= r.top + r.height + pad
    );
  }

  function clientToDesktop(clientX, clientY) {
    const r = getDesktopRect();
    const nx = ((clientX - r.left) / Math.max(1, r.width)) * DESK_W;
    const ny = ((clientY - r.top) / Math.max(1, r.height)) * DESK_H;
    return {
      x: Math.max(0, Math.min(DESK_W - 1, nx)),
      y: Math.max(0, Math.min(DESK_H - 1, ny)),
    };
  }

  function renderCursor() {
    const r = getDesktopRect();
    const sx = r.left + (cx / DESK_W) * r.width;
    const sy = r.top + (cy / DESK_H) * r.height;
    cursorEl.style.transform = `translate3d(${(sx - 2.5).toFixed(1)}px, ${(sy - 1.5).toFixed(1)}px, 0)`;
  }

  function showRipple(isRight) {
    const r = getDesktopRect();
    const sx = r.left + (cx / DESK_W) * r.width;
    const sy = r.top + (cy / DESK_H) * r.height;
    const el = document.createElement("div");
    el.className = "vee-ripple" + (isRight ? " right" : "");
    el.style.left = `${sx.toFixed(1)}px`;
    el.style.top = `${sy.toFixed(1)}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 350);
  }

  function scheduleMoveSync(immediate) {
    if (immediate) {
      if (moveTimer) { clearTimeout(moveTimer); moveTimer = null; }
      moveDirty = false;
      ctl({ op: "moveabs", x: Math.round(cx), y: Math.round(cy) });
      return;
    }
    moveDirty = true;
    if (moveTimer) return;
    moveTimer = setTimeout(() => {
      moveTimer = null;
      if (!moveDirty) return;
      moveDirty = false;
      ctl({ op: "moveabs", x: Math.round(cx), y: Math.round(cy) });
    }, 20);
  }

  // Keep cursor accurately positioned on resize / viewport changes
  let prevKbVisible = false;
  window.addEventListener("resize", () => { renderCursor(); renderAgentCursor(); });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", () => {
      window.scrollTo(0, 0);
      renderCursor();
      renderAgentCursor();
      if (controlOwner !== "user") {
        mouseBtns.style.display = "none";
        scrollTrack.style.display = "none";
        prevKbVisible = false;
        return;
      }
      // Hide floating buttons while soft keyboard shrinks viewport so desktop stays clear
      const kbVisible = window.innerHeight - window.visualViewport.height > 120;
      if (prevKbVisible && !kbVisible && (kbdOpen || kbdWanted || document.activeElement === nativeKbd)) {
        closeNativeKbd();
      }
      prevKbVisible = kbVisible;
      mouseBtns.style.display = kbVisible ? "none" : "flex";
      scrollTrack.style.display = kbVisible ? "none" : "flex";
    });
    window.visualViewport.addEventListener("scroll", () => {
      window.scrollTo(0, 0);
      renderCursor();
      renderAgentCursor();
    });
  }
  setInterval(() => { renderCursor(); renderAgentCursor(); }, 500);
  setTimeout(() => {
    renderCursor();
    if (controlOwner === "user") scheduleMoveSync(true);
  }, 600);

  // Unified Direct Touch + Trackpad + Desktop Mouse pointer handling
  const activePointers = new Map();
  let primaryId = null;
  let pLast = null;
  let pStart = null;
  let pStartT = 0;
  let pMoved = 0;
  let pDirect = false;
  let longPressTimer = null;
  let longPressFired = false;
  let lastTapT = 0;
  let lastTapPos = null;
  let twoFingerLastY = null;
  let twoFingerAccum = 0;
  let mouseDragging = false;

  function clearLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  touchpad.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  touchpad.addEventListener("wheel", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (controlOwner !== "user") return;
    if (isInsideDesktop(e.clientX, e.clientY)) {
      const d = clientToDesktop(e.clientX, e.clientY);
      cx = d.x;
      cy = d.y;
      renderCursor();
    }
    const ticks = e.deltaY > 0 ? 3 : -3;
    ctl({ op: "scroll", ticks, x: Math.round(cx), y: Math.round(cy) });
  }, { passive: false });

  touchpad.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (controlOwner !== "user") return;
    if (controlsOpen) toggleControls(false);

    // Desktop physical mouse
    if (e.pointerType === "mouse") {
      if (isInsideDesktop(e.clientX, e.clientY)) {
        const d = clientToDesktop(e.clientX, e.clientY);
        cx = d.x;
        cy = d.y;
        renderCursor();
      }
      if (e.button === 2) {
        showRipple(true);
        ctl({ op: "click", button: 3, x: Math.round(cx), y: Math.round(cy) });
      } else if (e.button === 1) {
        ctl({ op: "click", button: 2, x: Math.round(cx), y: Math.round(cy) });
      } else {
        mouseDragging = true;
        touchpad.setPointerCapture?.(e.pointerId);
        ctl({ op: "down", x: Math.round(cx), y: Math.round(cy) });
      }
      return;
    }

    // Touch / pen
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 2-finger scroll gesture
    if (activePointers.size >= 2) {
      clearLongPress();
      if (touchDragging) {
        touchDragging = false;
        updateCursorDragVisual();
        scheduleMoveSync(true);
        ctl({ op: "up", x: Math.round(cx), y: Math.round(cy) });
      }
      primaryId = null;
      const pts = Array.from(activePointers.values());
      twoFingerLastY = (pts[0].y + pts[1].y) / 2;
      twoFingerAccum = 0;
      return;
    }

    primaryId = e.pointerId;
    pLast = { x: e.clientX, y: e.clientY };
    pStart = { x: e.clientX, y: e.clientY };
    pStartT = performance.now();
    pMoved = 0;
    longPressFired = false;
    touchpad.setPointerCapture?.(e.pointerId);

    // Direct touch when in direct mode AND touching inside desktop video;
    // touching the black area below/above acts as precision trackpad!
    pDirect = mode === "direct" && isInsideDesktop(e.clientX, e.clientY);
    if (pDirect) {
      const d = clientToDesktop(e.clientX, e.clientY);
      cx = d.x;
      cy = d.y;
      renderCursor();
      scheduleMoveSync(true);
    }

    clearLongPress();
    if (!leftBtnHeld && !dragLock) {
      longPressTimer = setTimeout(() => {
        if (primaryId === e.pointerId && pMoved < 14 && activePointers.size === 1) {
          longPressFired = true;
          touchDragging = true;
          updateCursorDragVisual();
          navigator.vibrate?.(20);
          showRipple(false);
          scheduleMoveSync(true);
          ctl({ op: "down", x: Math.round(cx), y: Math.round(cy) });
        }
      }, 260);
    }
  });

  touchpad.addEventListener("pointermove", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (controlOwner !== "user") return;

    // Desktop physical mouse hover & drag
    if (e.pointerType === "mouse") {
      if (isInsideDesktop(e.clientX, e.clientY)) {
        const d = clientToDesktop(e.clientX, e.clientY);
        cx = d.x;
        cy = d.y;
        renderCursor();
        scheduleMoveSync(false);
      }
      return;
    }

    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // 2-finger vertical scroll
    if (activePointers.size >= 2 && twoFingerLastY !== null) {
      const pts = Array.from(activePointers.values());
      const avgY = (pts[0].y + pts[1].y) / 2;
      twoFingerAccum += avgY - twoFingerLastY;
      twoFingerLastY = avgY;
      if (Math.abs(twoFingerAccum) >= 18) {
        const ticks = twoFingerAccum > 0 ? -2 : 2;
        twoFingerAccum = 0;
        ctl({ op: "scroll", ticks, x: Math.round(cx), y: Math.round(cy) });
      }
      return;
    }

    if (e.pointerId !== primaryId || !pLast) return;
    const dx = e.clientX - pLast.x;
    const dy = e.clientY - pLast.y;
    pLast = { x: e.clientX, y: e.clientY };
    pMoved += Math.abs(dx) + Math.abs(dy);
    if (pMoved >= 10 && (kbdOpen || kbdWanted || document.activeElement === nativeKbd)) {
      closeNativeKbd();
    }
    if (pMoved >= 14) clearLongPress();

    if (pDirect) {
      const d = clientToDesktop(e.clientX, e.clientY);
      cx = d.x;
      cy = d.y;
    } else {
      const r = getDesktopRect();
      const scaleX = (DESK_W / Math.max(200, r.width)) * 1.05;
      const scaleY = (DESK_H / Math.max(150, r.height)) * 1.05;
      cx = Math.max(0, Math.min(DESK_W - 1, cx + dx * Math.max(TRACKPAD_SENS, scaleX)));
      cy = Math.max(0, Math.min(DESK_H - 1, cy + dy * Math.max(TRACKPAD_SENS, scaleY)));
    }
    renderCursor();
    scheduleMoveSync(false);
  });

  function endPointer(e, cancelled) {
    if (e.pointerType === "mouse") {
      if (mouseDragging) {
        mouseDragging = false;
        ctl({ op: "up", x: Math.round(cx), y: Math.round(cy) });
      }
      return;
    }

    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) {
      twoFingerLastY = null;
      twoFingerAccum = 0;
    }

    if (e.pointerId !== primaryId) return;
    clearLongPress();
    primaryId = null;

    if (touchDragging) {
      touchDragging = false;
      updateCursorDragVisual();
      scheduleMoveSync(true);
      ctl({ op: "up", x: Math.round(cx), y: Math.round(cy) });
    } else if (!cancelled && !longPressFired && pStart) {
      const dt = performance.now() - pStartT;
      if (pMoved < 18 && dt < 360) {
        const now = performance.now();
        const closeToPrev =
          lastTapPos &&
          Math.hypot(e.clientX - lastTapPos.x, e.clientY - lastTapPos.y) < 34;
        if (now - lastTapT < 340 && closeToPrev) {
          showRipple(false);
          ctl({ op: "dblclick", x: Math.round(cx), y: Math.round(cy) });
          lastTapT = 0;
          lastTapPos = null;
        } else {
          showRipple(false);
          ctl({ op: "click", button: 1, x: Math.round(cx), y: Math.round(cy) });
          lastTapT = now;
          lastTapPos = { x: e.clientX, y: e.clientY };
        }
      }
    }
    pLast = null;
    pStart = null;
  }

  touchpad.addEventListener("pointerup", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (controlOwner !== "user") return;
    endPointer(e, false);
  });
  touchpad.addEventListener("pointercancel", (e) => {
    endPointer(e, true);
  });

  // Left & Right circular mouse buttons
  const mouseBtns = document.createElement("div");
  mouseBtns.id = "vee-mouse-btns";

  const btnLeft = document.createElement("button");
  btnLeft.className = "vee-mbtn";
  btnLeft.title = "Left Click";
  btnLeft.innerHTML = `<svg viewBox="0 0 28 36" width="22" height="28"><rect x="3" y="2" width="22" height="32" rx="11" fill="none" stroke="#e5e7eb" stroke-width="2.2"/><path d="M4.2 13 C4.2 6.5 8 3.2 13.5 3.2 L13.5 16 L4.2 16 Z" fill="#3b82f6"/><line x1="14" y1="3" x2="14" y2="16" stroke="#e5e7eb" stroke-width="1.8"/><line x1="4" y1="16" x2="24" y2="16" stroke="#e5e7eb" stroke-width="1.8"/></svg>`;
  let leftBtnPointerId = null;
  function releaseLeftBtn(e) {
    if (!leftBtnHeld) return;
    if (e && leftBtnPointerId !== null && e.pointerId !== leftBtnPointerId) return;
    leftBtnHeld = false;
    leftBtnPointerId = null;
    btnLeft.classList.remove("pressed");
    updateCursorDragVisual();
    scheduleMoveSync(true);
    if (!dragLock) {
      ctl({ op: "up", x: Math.round(cx), y: Math.round(cy) });
    }
  }
  btnLeft.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    leftBtnPointerId = e.pointerId;
    leftBtnHeld = true;
    btnLeft.classList.add("pressed");
    btnLeft.setPointerCapture?.(e.pointerId);
    updateCursorDragVisual();
    showRipple(false);
    scheduleMoveSync(true);
    ctl({ op: "down", x: Math.round(cx), y: Math.round(cy) });
  });
  btnLeft.addEventListener("pointerup", (e) => {
    e.preventDefault();
    e.stopPropagation();
    releaseLeftBtn(e);
  });
  btnLeft.addEventListener("pointercancel", (e) => {
    e.preventDefault();
    e.stopPropagation();
    releaseLeftBtn(e);
  });
  btnLeft.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  const btnRight = document.createElement("button");
  btnRight.className = "vee-mbtn";
  btnRight.title = "Right Click";
  btnRight.innerHTML = `<svg viewBox="0 0 28 36" width="22" height="28"><rect x="3" y="2" width="22" height="32" rx="11" fill="none" stroke="#e5e7eb" stroke-width="2.2"/><path d="M14.5 3.2 C20 3.2 23.8 6.5 23.8 13 L23.8 16 L14.5 16 Z" fill="#3b82f6"/><line x1="14" y1="3" x2="14" y2="16" stroke="#e5e7eb" stroke-width="1.8"/><line x1="4" y1="16" x2="24" y2="16" stroke="#e5e7eb" stroke-width="1.8"/></svg>`;
  btnRight.addEventListener("click", (e) => {
    e.stopPropagation();
    showRipple(true);
    ctl({ op: "click", button: 3, x: Math.round(cx), y: Math.round(cy) });
  });

  mouseBtns.append(btnLeft, btnRight);
  document.body.appendChild(mouseBtns);

  // Vertical Draggable Scroll Slider on lower right
  const scrollTrack = document.createElement("div");
  scrollTrack.id = "vee-scroll-track";
  const scrollThumb = document.createElement("div");
  scrollThumb.id = "vee-scroll-thumb";
  scrollThumb.innerHTML = `<svg viewBox="0 0 24 32" width="18" height="24"><rect x="3" y="2" width="18" height="28" rx="9" fill="none" stroke="#ffffff" stroke-width="2"/><rect x="10.3" y="7" width="3.4" height="8" rx="1.7" fill="#3b82f6"/></svg>`;
  scrollTrack.appendChild(scrollThumb);
  document.body.appendChild(scrollTrack);

  let sActive = false;
  let sStartY = 0;
  let sOffset = 0;
  let sInterval = null;
  const MAX_SLIDE = 46;

  function stopScrollLoop() {
    sActive = false;
    sOffset = 0;
    scrollThumb.classList.remove("dragging");
    scrollThumb.style.transform = "translateY(0px)";
    if (sInterval) {
      clearInterval(sInterval);
      sInterval = null;
    }
  }

  scrollTrack.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    sActive = true;
    sStartY = e.clientY;
    sOffset = 0;
    scrollThumb.classList.add("dragging");
    scrollTrack.setPointerCapture?.(e.pointerId);

    if (sInterval) clearInterval(sInterval);
    sInterval = setInterval(() => {
      if (!sActive || Math.abs(sOffset) < 8) return;
      const ratio = sOffset / MAX_SLIDE;
      const ticks = Math.max(1, Math.min(5, Math.round(Math.abs(ratio) * 4)));
      ctl({ op: "scroll", ticks: ratio < 0 ? -ticks : ticks, x: Math.round(cx), y: Math.round(cy) });
    }, 95);
  });

  scrollTrack.addEventListener("pointermove", (e) => {
    if (!sActive) return;
    e.stopPropagation();
    sOffset = Math.max(-MAX_SLIDE, Math.min(MAX_SLIDE, e.clientY - sStartY));
    scrollThumb.style.transform = `translateY(${sOffset.toFixed(1)}px)`;
  });

  scrollTrack.addEventListener("pointerup", (e) => {
    e.stopPropagation();
    stopScrollLoop();
  });
  scrollTrack.addEventListener("pointercancel", stopScrollLoop);

  // Direct Android native keyboard bridge (NO top popup bar)
  let sentText = "";
  let isComposing = false;

  function resetNativeKbd() {
    nativeKbd.value = " ";
    sentText = "";
    try { nativeKbd.setSelectionRange(1, 1); } catch {}
  }

  function syncNativeKbd(forceReset) {
    const raw = nativeKbd.value;
    if (raw.length === 0) {
      const del = sentText.length > 0 ? sentText.length : 1;
      ctlOrdered({ op: "bs", count: del });
      resetNativeKbd();
      return;
    }

    const hasNewline = raw.includes("\n");
    const cleanRaw = raw.replace(/\r/g, "");
    const withoutSentinel = cleanRaw.startsWith(" ") ? cleanRaw.slice(1) : cleanRaw;
    const bodyText = hasNewline ? withoutSentinel.replace(/\n+/g, "") : withoutSentinel;

    // Longest common prefix between sentText and bodyText
    let p = 0;
    const minLen = Math.min(sentText.length, bodyText.length);
    while (p < minLen && sentText[p] === bodyText[p]) p++;

    const delCount = sentText.length - p;
    const addText = bodyText.slice(p);

    if (delCount > 0) ctlOrdered({ op: "bs", count: delCount });
    if (addText.length > 0) ctlOrdered({ op: "type", text: addText });
    sentText = bodyText;

    if (hasNewline) {
      ctlOrdered({ op: "key", key: "Return" });
      resetNativeKbd();
      return;
    }

    if (
      forceReset ||
      (!isComposing && bodyText.length > 0 && (/[\s.,!?;:()\/\-]$/.test(bodyText) || bodyText.length >= 16))
    ) {
      resetNativeKbd();
    }
  }

  nativeKbd.addEventListener("compositionstart", () => {
    isComposing = true;
  });

  nativeKbd.addEventListener("compositionend", () => {
    isComposing = false;
    syncNativeKbd(true);
  });

  nativeKbd.addEventListener("input", (e) => {
    if (e.inputType === "insertLineBreak" || e.inputType === "insertParagraph") {
      syncNativeKbd(true);
      ctlOrdered({ op: "key", key: "Return" });
      resetNativeKbd();
      return;
    }
    if (e.inputType === "deleteContentBackward" && nativeKbd.value.length === 0) {
      const del = sentText.length > 0 ? sentText.length : 1;
      ctlOrdered({ op: "bs", count: del });
      resetNativeKbd();
      return;
    }
    syncNativeKbd(false);
  });

  nativeKbd.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.isComposing || e.key === "Unidentified" || e.keyCode === 229) return;
    if (e.key === "Enter") {
      e.preventDefault();
      syncNativeKbd(true);
      ctlOrdered({ op: "key", key: "Return" });
      resetNativeKbd();
    } else if (e.key === "Tab") {
      e.preventDefault();
      ctlOrdered({ op: "key", key: "Tab" });
    } else if (e.key === "Escape") {
      e.preventDefault();
      ctlOrdered({ op: "key", key: "Escape" });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      ctlOrdered({ op: "key", key: "Up" });
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      ctlOrdered({ op: "key", key: "Down" });
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      ctlOrdered({ op: "key", key: "Left" });
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      ctlOrdered({ op: "key", key: "Right" });
    }
  });

  function closeNativeKbd() {
    kbdWanted = false;
    kbdOpen = false;
    nativeKbd.readOnly = true;
    nativeKbd.setAttribute("inputmode", "none");
    nativeKbd.blur();
    navKbd.classList.remove("active");
    window.scrollTo(0, 0);
    setTimeout(renderCursor, 120);
  }

  function openNativeKbd() {
    kbdWanted = true;
    nativeKbd.readOnly = false;
    nativeKbd.setAttribute("inputmode", "text");
    resetNativeKbd();
    nativeKbd.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  nativeKbd.addEventListener("focus", () => {
    if (!kbdWanted) {
      closeNativeKbd();
      return;
    }
    kbdOpen = true;
    navKbd.classList.add("active");
    resetNativeKbd();
    window.scrollTo(0, 0);
  });

  nativeKbd.addEventListener("blur", () => {
    kbdWanted = false;
    kbdOpen = false;
    nativeKbd.readOnly = true;
    nativeKbd.setAttribute("inputmode", "none");
    navKbd.classList.remove("active");
    window.scrollTo(0, 0);
    setTimeout(renderCursor, 120);
  });

  // Controls popup menu
  const pop = document.createElement("div");
  pop.id = "vee-controls-pop";

  const addPopBtn = (label, fn) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      fn(b);
    });
    pop.appendChild(b);
    return b;
  };

  addPopBtn("🌐 Buka Chrome", () => { ctl({ op: "launch", app: "chrome" }); toggleControls(false); });
  addPopBtn("⌨️ Buka Terminal", () => { ctl({ op: "launch", app: "terminal" }); toggleControls(false); });
  addPopBtn("📁 Buka Files", () => { ctl({ op: "launch", app: "files" }); toggleControls(false); });
  addPopBtn("🖱️ Double Click (2×)", () => { showRipple(false); ctl({ op: "dblclick", x: Math.round(cx), y: Math.round(cy) }); toggleControls(false); });
  const btnDrag = addPopBtn("📌 Drag Lock: OFF", () => {
    dragLock = !dragLock;
    updateCursorDragVisual();
    btnDrag.classList.toggle("on", dragLock);
    btnDrag.textContent = dragLock ? "📌 Drag Lock: ON" : "📌 Drag Lock: OFF";
    ctl({ op: dragLock ? "down" : "up", x: Math.round(cx), y: Math.round(cy) });
  });
  addPopBtn("↩️ Enter", () => { ctlOrdered({ op: "key", key: "Return" }); });
  addPopBtn("⎋ Escape", () => { ctlOrdered({ op: "key", key: "Escape" }); });
  addPopBtn("📋 Paste (Ctrl+V)", () => { ctlOrdered({ op: "key", key: "ctrl+v" }); toggleControls(false); });

  document.body.appendChild(pop);

  // Bottom 3-tab navigation bar (Sentuh/Trackpad | Keyboard | Controls)
  const nav = document.createElement("div");
  nav.id = "vee-bottom-nav";

  const navMode = document.createElement("button");
  navMode.className = "vee-nav-btn active";

  const navKbd = document.createElement("button");
  navKbd.className = "vee-nav-btn";
  navKbd.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8"/></svg><span>Keyboard</span>`;

  const navCtl = document.createElement("button");
  navCtl.className = "vee-nav-btn";
  navCtl.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="6" x2="20" y2="6"/><circle cx="9" cy="6" r="2" fill="currentColor"/><line x1="4" y1="12" x2="20" y2="12"/><circle cx="15" cy="12" r="2" fill="currentColor"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="10" cy="18" r="2" fill="currentColor"/></svg><span>Controls</span>`;

  function updateModeBtn() {
    if (mode === "direct") {
      navMode.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 3l14 9-7 1.5L9 21 5 3z"/></svg><span>Sentuh</span>`;
    } else {
      navMode.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="2" width="12" height="20" rx="6"/><line x1="12" y1="6" x2="12" y2="10"/></svg><span>Trackpad</span>`;
    }
  }

  function toggleControls(force) {
    controlsOpen = typeof force === "boolean" ? force : !controlsOpen;
    pop.style.display = controlsOpen ? "flex" : "none";
    navCtl.classList.toggle("active", controlsOpen);
  }

  navMode.addEventListener("click", (e) => {
    e.stopPropagation();
    mode = mode === "direct" ? "trackpad" : "direct";
    updateModeBtn();
  });

  // Keep the textarea focused until click decides whether to close it.
  // Otherwise the button steals focus first, blur clears both flags, and click reopens it.
  navKbd.addEventListener("pointerdown", (e) => e.preventDefault());
  navKbd.addEventListener("mousedown", (e) => e.preventDefault());
  navKbd.addEventListener("click", (e) => {
    e.stopPropagation();
    if (kbdOpen || kbdWanted) {
      closeNativeKbd();
    } else {
      openNativeKbd();
    }
  });

  navCtl.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleControls();
  });

  nav.append(navMode, navKbd, navCtl);
  document.body.appendChild(nav);
  updateModeBtn();

  // ---- Agent live cursor, click ripple & activity HUD (View-Only mode) ----
  const agentCursorEl = document.createElement("div");
  agentCursorEl.id = "vee-agent-cursor";
  agentCursorEl.innerHTML = `<svg viewBox="0 0 28 28" width="16" height="16"><path d="M4 2 L4 23 L9.8 17.6 L14.5 26 L18 24.1 L13.4 15.9 L21.5 15.5 Z" fill="#10b981" stroke="#ffffff" stroke-width="2.4" stroke-linejoin="round"/></svg>`;
  document.body.appendChild(agentCursorEl);
  const agentBubbleEl = null;

  const agentHud = document.createElement("div");
  agentHud.id = "vee-agent-hud";
  agentHud.innerHTML = `<span id="vee-agent-hud-dot"></span><span id="vee-agent-hud-text">Mode tonton · tekan Ambil alih untuk kontrol</span>`;
  document.body.appendChild(agentHud);
  const agentHudDot = document.getElementById("vee-agent-hud-dot");
  const agentHudText = document.getElementById("vee-agent-hud-text");

  const standaloneLock = document.createElement("div");
  standaloneLock.id = "vee-standalone-lock";
  const standaloneText = document.createElement("span");
  standaloneText.textContent = "🔒 Mode tonton";
  const standaloneBtn = document.createElement("button");
  standaloneBtn.type = "button";
  standaloneBtn.textContent = "Ambil alih";
  standaloneBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    standaloneBtn.disabled = true;
    try {
      const r = await fetch("/api/vee-live-panel/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ owner: "user" }),
      });
      if (r.ok) {
        const next = await r.json();
        if (next?.owner === "user") applyControlOwner("user");
      }
    } catch {}
    standaloneBtn.disabled = false;
  });
  standaloneLock.append(standaloneText, standaloneBtn);
  document.body.appendChild(standaloneLock);

  let agentHudResetTimer = null;
  let agentBubbleTimer = null;
  let lastActivitySeq = null;
  let latestAgentActive = false;

  function renderAgentCursor() {
    if (controlOwner === "user" || lastAgentX === null || lastAgentY === null) return;
    const r = getDesktopRect();
    const sx = r.left + (lastAgentX / DESK_W) * r.width;
    const sy = r.top + (lastAgentY / DESK_H) * r.height;
    agentCursorEl.style.display = "block";
    agentCursorEl.style.transform = `translate3d(${(sx - 2.5).toFixed(1)}px, ${(sy - 1.5).toFixed(1)}px, 0)`;
  }

  function showAgentRipple(dx, dy) {
    const r = getDesktopRect();
    const sx = r.left + (dx / DESK_W) * r.width;
    const sy = r.top + (dy / DESK_H) * r.height;
    const el = document.createElement("div");
    el.className = "vee-agent-ripple";
    el.style.left = `${sx.toFixed(1)}px`;
    el.style.top = `${sy.toFixed(1)}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 460);
  }

  function showAgentBubble(text, ms = 2800) {
    if (!agentBubbleEl) return;
    agentBubbleEl.textContent = text;
    agentBubbleEl.style.display = "inline-block";
    if (agentBubbleTimer) clearTimeout(agentBubbleTimer);
    agentBubbleTimer = setTimeout(() => {
      agentBubbleEl.style.display = "none";
    }, ms);
  }

  function setAgentHud(text, active, holdMs = 0) {
    if (agentHudText) agentHudText.textContent = text;
    if (agentHudDot) agentHudDot.classList.toggle("active", Boolean(active));
    if (agentHudResetTimer) {
      clearTimeout(agentHudResetTimer);
      agentHudResetTimer = null;
    }
    if (holdMs > 0) {
      agentHudResetTimer = setTimeout(() => {
        if (controlOwner !== "user") {
          setAgentHud(latestAgentActive ? "Agen aktif · Mode tonton" : "Mode tonton · tekan Ambil alih untuk kontrol", latestAgentActive, 0);
        }
      }, holdMs);
    }
  }

  function applyControlOwner(nextOwner) {
    const normalized = nextOwner === "user" ? "user" : "agent";
    const changed = normalized !== controlOwner;
    controlOwner = normalized;

    if (normalized !== "user") {
      touchDragging = false;
      leftBtnHeld = false;
      dragLock = false;
      leftBtnPointerId = null;
      btnLeft.classList.remove("pressed");
      updateCursorDragVisual();
      closeNativeKbd();
      toggleControls(false);

      cursorEl.style.display = "none";
      mouseBtns.style.display = "none";
      scrollTrack.style.display = "none";
      nav.style.display = "none";
      agentHud.style.display = "flex";
      standaloneLock.style.display = inIframe ? "none" : "flex";
      if (lastAgentX !== null && lastAgentY !== null) renderAgentCursor();
      if (changed) {
        setAgentHud(latestAgentActive ? "Agen aktif · Mode tonton" : "Mode tonton · tekan Ambil alih untuk kontrol", latestAgentActive, 0);
      }
    } else {
      if (changed && lastAgentX !== null && lastAgentY !== null) {
        cx = lastAgentX;
        cy = lastAgentY;
      }
      cursorEl.style.display = "block";
      mouseBtns.style.display = "flex";
      scrollTrack.style.display = "flex";
      nav.style.display = "flex";
      agentCursorEl.style.display = "none";
      agentHud.style.display = "none";
      standaloneLock.style.display = "none";
      renderCursor();
    }
  }

  window.addEventListener("message", (e) => {
    if (e.origin !== window.location.origin) return;
    if (e.data?.type === "veeControlState" && (e.data.owner === "user" || e.data.owner === "agent")) {
      applyControlOwner(e.data.owner);
    }
  });

  const token = new URLSearchParams(location.search).get("_token") || "";
  const STATUS_URL = token ? `/ctl-proxy?op=status&_token=${encodeURIComponent(token)}` : "/ctl-proxy?op=status";
  async function pollAgentStatus() {
    let nextDelay = controlOwner === "user" ? 1500 : 280;
    try {
      const r = await fetch(STATUS_URL, { credentials: "same-origin", cache: "no-store" });
      if (r.ok) {
        const data = await r.json();
        latestAgentActive = Boolean(data?.agentActive);
        const owner = data?.owner === "user" ? "user" : "agent";
        if (owner !== controlOwner) applyControlOwner(owner);

        if (owner !== "user") {
          let hadFreshEvent = false;
          const act = data?.activity;
          if (act && act.seq && act.seq !== lastActivitySeq) {
            const isFresh = Number.isFinite(act.ts) && (Date.now() - act.ts) < 15_000;
            lastActivitySeq = act.seq;
            if (isFresh) {
              hadFreshEvent = true;
              if (act.op === "click" && Number.isFinite(act.x) && Number.isFinite(act.y)) {
                lastAgentX = act.x;
                lastAgentY = act.y;
                renderAgentCursor();
                showAgentRipple(act.x, act.y);
                showAgentBubble("Klik", 1800);
                setAgentHud(`🖱️ Agen: ${act.label || `Klik (${act.x}, ${act.y})`}`, true, 3500);
              } else if (act.op === "type") {
                showAgentBubble(`⌨️ ${act.text || ""}`, 3200);
                setAgentHud(`⌨️ Agen: ${act.label || "Mengetik"}`, true, 3500);
              } else if (act.op === "key") {
                showAgentBubble(`⌨️ ${act.key || ""}`, 2200);
                setAgentHud(`⌨️ Agen: ${act.label || "Menekan tombol"}`, true, 3000);
              } else if (act.op === "open") {
                setAgentHud(`🌐 Agen: ${act.label || "Membuka halaman"}`, true, 3500);
              } else if (act.op === "look") {
                setAgentHud("👁️ Agen melihat layar", true, 2200);
              }
            }
          }

          if (data?.cursor && Number.isFinite(data.cursor.x) && Number.isFinite(data.cursor.y)) {
            const nx = data.cursor.x;
            const ny = data.cursor.y;
            const movedDist = lastAgentX === null ? 0 : Math.hypot(nx - lastAgentX, ny - lastAgentY);
            lastAgentX = nx;
            lastAgentY = ny;
            renderAgentCursor();
            if (!hadFreshEvent && movedDist >= 3) {
              setAgentHud(`🖱️ Agen menggerakkan kursor (${nx}, ${ny})`, true, 2500);
            }
          }
        }
        nextDelay = owner === "user" ? 1500 : 280;
      }
    } catch {}
    setTimeout(pollAgentStatus, nextDelay);
  }

  applyControlOwner("agent");
  pollAgentStatus();
})();
