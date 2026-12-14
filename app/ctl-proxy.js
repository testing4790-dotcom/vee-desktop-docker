'use strict';
// Backend /ctl-proxy untuk vee-mobile-bar.js (sama seperti di container vee-desktop).
// Menjalankan aksi X11 pada desktop :77 lewat xdotool.
const http = require('http');
const fs = require('fs');
const { execFile } = require('child_process');

const CONTROL_FILE = process.env.VEE_CONTROL_FILE || '/data/state/control.json';
const ACTIVITY_FILE = process.env.VEE_ACTIVITY_FILE || '/data/state/agent-activity.json';
const USER_HOLD_MS = 20 * 60 * 1000;
const ACTIVE_MS = 3 * 60 * 1000;

let cachedCursor = null;
let cachedCursorAt = 0;
let cursorPending = null;

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function getMouseLocation() {
  const now = Date.now();
  if (now - cachedCursorAt < 120) return Promise.resolve(cachedCursor);
  if (cursorPending) return cursorPending;
  cursorPending = new Promise((resolve) => {
    execFile('/usr/bin/xdotool', ['getmouselocation', '--shell'], { env, timeout: 1500 }, (err, stdout) => {
      if (!err && stdout) {
        const xm = /^X=(\d+)/m.exec(stdout);
        const ym = /^Y=(\d+)/m.exec(stdout);
        if (xm && ym) {
          cachedCursor = { x: Number(xm[1]), y: Number(ym[1]) };
          cachedCursorAt = Date.now();
        }
      }
      cursorPending = null;
      resolve(cachedCursor);
    });
  });
  return cursorPending;
}

async function getStatusPayload() {
  const now = Date.now();
  const saved = readJsonSafe(CONTROL_FILE) || {};
  let owner = saved.owner === 'user' ? 'user' : 'agent';
  const since = Number(saved.since) || 0;
  const lastAgentActionAt = Number(saved.lastAgentActionAt) || 0;
  if (owner === 'user' && since > 0 && now - since > USER_HOLD_MS) {
    owner = 'agent';
  }
  const holdSeconds = owner === 'user' && since > 0 ? Math.max(0, Math.round((USER_HOLD_MS - (now - since)) / 1000)) : 0;
  const agentActive = owner === 'agent' && lastAgentActionAt > 0 && (now - lastAgentActionAt) < ACTIVE_MS;
  const activity = readJsonSafe(ACTIVITY_FILE);
  const cursor = await getMouseLocation();
  return { ok: true, owner, agentActive, holdSeconds, cursor, activity };
}

const PORT = Number(process.env.PORT || 6101);
const HOST = process.env.HOST || '0.0.0.0';
const DISPLAY = ':77';
const XAUTH = process.env.XAUTHORITY || '/data/home/.vee-desktop-xauth';
const SECRET = process.env.VEE_SECRET || 'change-me-secret';

const env = { ...process.env, DISPLAY, XAUTHORITY: XAUTH, HOME: '/data/home', LANG: 'C.UTF-8' };

function run(args) {
  return new Promise((resolve) => {
    execFile('/usr/bin/xdotool', args, { env, timeout: 8000 }, (err, stdout, stderr) => {
      resolve({ ok: !err, err: err ? String(stderr || err.message).slice(0, 200) : null });
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function apply(body) {
  const op = String(body.op || '');
  const x = Number.isFinite(body.x) ? Math.round(body.x) : null;
  const y = Number.isFinite(body.y) ? Math.round(body.y) : null;
  const button = Number.isFinite(body.button) ? body.button : 1;

  switch (op) {
    case 'moveabs':
      if (x === null || y === null) return { ok: false, err: 'x,y required' };
      return run(['mousemove', String(x), String(y)]);

    case 'click': {
      if (x === null || y === null) return { ok: false, err: 'x,y required' };
      await run(['mousemove', String(x), String(y)]);
      await sleep(15);
      return run(['click', String(button)]);
    }

    case 'dblclick': {
      if (x === null || y === null) return { ok: false, err: 'x,y required' };
      await run(['mousemove', String(x), String(y)]);
      await sleep(15);
      return run(['click', '--repeat', '2', '--delay', '80', '1']);
    }

    case 'down':
      if (x === null || y === null) return { ok: false, err: 'x,y required' };
      await run(['mousemove', String(x), String(y)]);
      return run(['mousedown', String(button)]);

    case 'up':
      if (x === null || y === null) return { ok: false, err: 'x,y required' };
      await run(['mousemove', String(x), String(y)]);
      return run(['mouseup', String(button)]);

    case 'scroll': {
      if (x === null || y === null) return { ok: false, err: 'x,y required' };
      const ticks = Math.trunc(body.ticks || 0);
      if (!ticks) return { ok: true };
      await run(['mousemove', String(x), String(y)]);
      const btn = ticks > 0 ? '5' : '4';
      return run(['click', '--repeat', String(Math.abs(ticks)), '--delay', '30', btn]);
    }

    case 'type': {
      const text = String(body.text || '');
      if (!text) return { ok: true };
      return run(['type', '--clearmodifiers', '--delay', '18', '--', text]);
    }

    case 'key': {
      const key = String(body.key || '');
      if (!key) return { ok: false, err: 'key required' };
      return run(['key', '--clearmodifiers', key]);
    }

    case 'bs': {
      const n = Math.max(1, Math.trunc(body.count || 1));
      return run(['key', '--clearmodifiers', '--repeat', String(n), '--delay', '20', 'BackSpace']);
    }

    case 'launch': {
      const app = String(body.app || '');
      const map = {
        chrome: ['/usr/local/bin/vee-chrome', '--new-window', 'about:blank'],
        terminal: ['/usr/bin/xfce4-terminal'],
        files: ['/usr/bin/thunar', '/data/home'],
      };
      if (!map[app]) return { ok: false, err: 'unknown app' };
      const { spawn } = require('child_process');
      const child = spawn(map[app][0], map[app].slice(1), { env, detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true };
    }

    default:
      return { ok: false, err: 'unknown op: ' + op };
  }
}

http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://x');
  // Hanya untuk halaman viewer kita: cek referer atau token.
  const ref = String(req.headers.referer || '');
  const ok = Boolean(SECRET) && (ref.includes(SECRET) || url.searchParams.get('_token') === SECRET);
  if (!ok) { res.writeHead(403); return res.end('forbidden'); }
  if (req.method === 'GET' && url.searchParams.get('op') === 'status') {
    getStatusPayload()
      .then((payload) => {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(payload));
      })
      .catch(() => {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false }));
      });
    return;
  }
  if (req.method !== 'POST') { res.writeHead(405); return res.end('post only'); }

  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 65536) req.destroy(); });
  req.on('end', async () => {
    let body;
    try { body = JSON.parse(raw || '{}'); } catch { res.writeHead(400); return res.end('bad json'); }
    const out = await apply(body);
    res.writeHead(out.ok ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(out));
  });
}).listen(PORT, HOST, () => console.log(`ctl-proxy on ${HOST}:${PORT}`));
