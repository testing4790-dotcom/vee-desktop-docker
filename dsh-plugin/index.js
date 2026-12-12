import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

export const inject = ['connection', 'tools', 'systemPrompt'];

const connector = '/opt/vee-desktop/auto.mjs';
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' };

// ---- shared control lock -------------------------------------------------
const STATE_DIR = '/data/workspace/.vee-live-panel';
const STATE_FILE = `${STATE_DIR}/control.json`;
const USER_HOLD_MS = 20 * 60 * 1000;
const ACTIVE_MS = 3 * 60 * 1000;
// Desktop input tools from any Vee desktop MCP server (server names differ per
// deployment, e.g. mcp__vee_desktop__ or mcp__vee_desktop_auto__).
const INPUT_TOOL = /^mcp__.+__desktop_(?:click|key|type|scroll)$/;

let state = { owner: 'agent', since: Date.now(), lastAgentActionAt: 0, by: 'start' };
let loading;
let saving;

const ensureLoaded = () => (loading ??= readFile(STATE_FILE, 'utf8')
  .then((text) => {
    const saved = JSON.parse(text);
    if (saved?.owner === 'user' || saved?.owner === 'agent') {
      state = { ...state, ...saved };
    }
  })
  .catch(() => {})
  .finally(() => { loading = undefined; }));

function persist() {
  saving ??= new Promise((resolve) => setTimeout(resolve, 250))
    .then(async () => {
      await mkdir(STATE_DIR, { recursive: true });
      await writeFile(STATE_FILE, JSON.stringify(state));
    })
    .catch(() => {})
    .finally(() => { saving = undefined; });
}

function snapshot() {
  if (state.owner === 'user' && Date.now() - state.since > USER_HOLD_MS) {
    state = { ...state, owner: 'agent', since: Date.now(), by: 'timeout' };
    persist();
  }
  return {
    owner: state.owner,
    since: new Date(state.since).toISOString(),
    by: state.by,
    agentActive: state.owner === 'agent' && Date.now() - state.lastAgentActionAt < ACTIVE_MS,
    holdSeconds: Math.round((USER_HOLD_MS - (Date.now() - state.since)) / 1000),
  };
}

// ---- screen capture for the view-only frame ------------------------------
export async function capture() {
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [connector], { stdio: ['pipe', 'pipe', 'ignore'], timeout: 32_000 });
    const chunks = [];
    let size = 0;
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > 12 * 1024 * 1024) child.kill();
      else chunks.push(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => code === 0 && size <= 12 * 1024 * 1024 ? resolve(Buffer.concat(chunks)) : reject(new Error('Capture unavailable')));
    child.stdin.on('error', reject);
    child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'desktop_screenshot', arguments: {} } }) + '\n');
  });
  const result = JSON.parse(stdout.toString()).result;
  if (result?.isError || !Array.isArray(result?.content)) throw new Error('Capture unavailable');
  const image = result.content.find((item) => item.type === 'image' && item.mimeType === 'image/png');
  const source = result.content.find((item) => item.type === 'text')?.text;
  const backend = source === 'Screenshot: Vee Cloud Desktop asli (Instabox)' ? 'instabox' : source === 'Screenshot: Desktop cadangan di VPS vee' ? 'vps' : null;
  if (!backend || typeof image?.data !== 'string') throw new Error('Capture unavailable');
  const data = Buffer.from(image.data, 'base64');
  if (!data.subarray(0, 8).equals(png)) throw new Error('Capture unavailable');
  return { data, backend };
}

export function apply(ctx) {
  let pending;
  let recent;

  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/vee-live-panel/frame',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch() {
      try {
        if (!recent || Date.now() - recent.time > 600) {
          pending ??= capture().then((frame) => (recent = { ...frame, time: Date.now() })).finally(() => { pending = undefined; });
          await pending;
        }
        return new Response(recent.data, { headers: { ...headers, 'Content-Type': 'image/png', 'X-Vee-Backend': recent.backend } });
      } catch {
        return new Response(null, { status: 503, headers });
      }
    },
  }));

  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/vee-live-panel/control',
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      await ensureLoaded();
      if (request.method === 'GET') return Response.json(snapshot(), { headers });
      let body;
      try { body = await request.json(); } catch { return Response.json({ error: 'invalid body' }, { status: 400, headers }); }
      if (body?.owner !== 'user' && body?.owner !== 'agent') {
        return Response.json({ error: 'owner must be "user" or "agent"' }, { status: 400, headers });
      }
      state = { owner: body.owner, since: Date.now(), lastAgentActionAt: state.lastAgentActionAt, by: body.owner === 'user' ? 'user' : 'user-release' };
      persist();
      return Response.json(snapshot(), { headers });
    },
  }));

  // While the user holds the desktop, agent-side input tools are refused, so
  // the two never fight over the pointer. Agent input also refreshes the
  // "agent is working" indication the panel shows.
  ctx.effect(() => ctx.tools.guard((exec) => {
    if (!INPUT_TOOL.test(exec.name)) return;
    if (state.owner === 'user') {
      return {
        reason: 'USER_HAS_CONTROL: pengguna sedang mengendalikan desktop Vee. Jangan kirim input desktop sekarang. Beri tahu pengguna bahwa Anda dijeda, dan lanjutkan hanya setelah mereka menekan "Kembalikan ke agen" di panel Tonton layar Vee.',
        info: { code: 'USER_HAS_CONTROL' },
      };
    }
    state.lastAgentActionAt = Date.now();
    persist();
  }));

  ctx.effect(() => ctx.systemPrompt.section({
    name: 'vee-live-panel:control',
    order: 805,
    text: [
      'The Vee desktop has a shared control lock between you and the user.',
      'While the user holds it, Vee desktop input tools are denied with USER_HAS_CONTROL.',
      'If that happens, do not retry in a loop: say you are paused, and continue only after the user hands control back from the "Tonton layar Vee" panel.',
    ].join(' '),
  }));
}