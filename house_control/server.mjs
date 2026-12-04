// House Control's web server: serves the 3D panel, keeps the floor plan, and forwards a small,
// fixed set of requests to Home Assistant. No dependencies beyond Node 22.
//
// As a Home Assistant add-on it is reached through Ingress only, and talks to Home Assistant
// through the Supervisor with the add-on's own token: nothing to configure.
// Anywhere else (Docker on a PC, `node server.mjs`): set HA_URL and HA_TOKEN (a long-lived
// access token), and keep the port on your own network: whoever reaches it controls the devices.
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile, rename, mkdir, stat, unlink } from 'node:fs/promises';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

// The base image's s6 init starts this with a clean environment and keeps the container's own
// variables (SUPERVISOR_TOKEN among them) in this folder. Without reading it the add-on believed
// it ran outside Home Assistant: no devices, and the plan saved inside the image, lost on update.
function containerEnv(name) {
  if (process.env[name]) return process.env[name];
  try { return readFileSync(join('/run/s6/container_environment', name), 'utf8').trim(); } catch { return ''; }
}

const SUPERVISOR_TOKEN = containerEnv('SUPERVISOR_TOKEN');
const supervised = Boolean(SUPERVISOR_TOKEN);
const HA_URL = supervised ? 'http://supervisor/core' : String(process.env.HA_URL || '').replace(/\/+$/, '');
const HA_TOKEN = supervised ? SUPERVISOR_TOKEN : process.env.HA_TOKEN || '';
const PORT = Number(process.env.PORT) || 8099;
const HOST = process.env.HOST || '0.0.0.0';
const WWW = process.env.WWW_DIR || join(here, 'www');
// An add-on's /data survives updates and is in its backups: use it whenever it is there.
const DATA = process.env.DATA_DIR || (supervised || existsSync('/data') ? '/data' : join(here, 'data'));
const PLAN = join(DATA, 'plan.json');

// The only services the panel calls, so the page cannot be used to run anything else.
const SERVICES = {
  light: ['turn_on', 'turn_off'],
  switch: ['turn_on', 'turn_off'],
  climate: ['set_hvac_mode', 'set_temperature', 'set_fan_mode', 'set_swing_mode', 'set_preset_mode'],
  vacuum: ['start', 'pause', 'return_to_base', 'locate'],
  media_player: ['turn_on', 'turn_off'],
};
// Home Assistant's Ingress proxy is the only client of an add-on; anywhere else, anyone on the network.
const INGRESS_PEER = '172.30.32.2';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

const log = (...args) => console.log(new Date().toISOString(), ...args);

/* ---------- Home Assistant ---------- */

async function ha(path, { method = 'GET', body, raw = false } = {}) {
  if (!HA_URL || !HA_TOKEN) throw Object.assign(new Error('Set HA_URL and HA_TOKEN, or run this as a Home Assistant add-on.'), { status: 503 });
  let res;
  try {
    res = await fetch(`${HA_URL}${path}`, {
      method,
      headers: { authorization: `Bearer ${HA_TOKEN}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    throw Object.assign(new Error(`Home Assistant did not answer: ${e.message}`), { status: 502 });
  }
  const text = await res.text();
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('Home Assistant refused the token.'), { status: 502 });
  if (!res.ok) throw Object.assign(new Error(`Home Assistant answered ${res.status} ${text.slice(0, 200)}`), { status: 502 });
  if (raw) return text;
  return text ? JSON.parse(text) : null;
}

let about = null;
async function info() {
  if (!HA_URL || !HA_TOKEN) return { homeassistant: { connected: false } };
  try {
    about ||= await ha('/api/config');
    return { homeassistant: { connected: true, url: supervised ? 'Home Assistant (this server)' : HA_URL, name: about.location_name || 'Home Assistant', version: about.version || '' } };
  } catch (e) {
    return { homeassistant: { connected: false, error: e.message } };
  }
}

/** Area of every entity, in one template request (the REST API has no area endpoint). */
async function areas() {
  const template = "{% for e in states %}{{ e.entity_id }}\t{{ area_name(e.entity_id) or '' }}\n{% endfor %}";
  const text = await ha('/api/template', { method: 'POST', body: { template }, raw: true });
  const out = {};
  for (const line of text.split('\n')) {
    const [id, area] = line.split('\t');
    if (id && area && area !== 'None') out[id] = area;
  }
  return out;
}

/**
 * For each climate entity, the sensors on the same device that a radiator panel shows: how far
 * its valve is open (a `sensor.*_position` or `*_valve*` in %) and its open-window detection.
 */
async function related() {
  const template = "{% for c in states.climate %}{% set dev = device_id(c.entity_id) %}{% if dev %}"
    + "{% for e in device_entities(dev) %}"
    + "{% if e.startswith('sensor.') and (e.endswith('_position') or 'valve' in e) and state_attr(e, 'unit_of_measurement') in ['%', None] %}{{ c.entity_id }}\tvalve\t{{ e }}\n{% endif %}"
    + "{% if e.startswith('binary_sensor.') and (state_attr(e, 'device_class') == 'window' or e.endswith('_window_open') or e.endswith('_window')) %}{{ c.entity_id }}\twindow\t{{ e }}\n{% endif %}"
    + "{% endfor %}{% endif %}{% endfor %}";
  const text = await ha('/api/template', { method: 'POST', body: { template }, raw: true });
  const out = {};
  for (const line of text.split('\n')) {
    const [climate, key, entity] = line.split('\t');
    if (!climate || !entity) continue;
    out[climate] ||= {};
    out[climate][key] ||= entity.trim();
  }
  return out;
}

/* ---------- live updates: one socket to Home Assistant, relayed to every open page ---------- */

const listeners = new Set();
let socket = null;
let pending = new Set();
let flush = 0;

function relay(entity) {
  pending.add(entity);
  if (flush) return;
  flush = setTimeout(() => {
    const data = `data: ${JSON.stringify([...pending])}\n\n`;
    pending = new Set();
    flush = 0;
    for (const res of listeners) res.write(data);
  }, 150);
}

function connectSocket() {
  if (!HA_URL || !HA_TOKEN || socket || typeof WebSocket === 'undefined') return;
  const url = `${HA_URL.replace(/^http/, 'ws')}${supervised ? '/websocket' : '/api/websocket'}`;
  const ws = new WebSocket(url);
  socket = ws;
  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: HA_TOKEN }));
    else if (msg.type === 'auth_ok') ws.send(JSON.stringify({ id: 1, type: 'subscribe_events', event_type: 'state_changed' }));
    else if (msg.type === 'auth_invalid') { log('Home Assistant refused the token on the websocket'); ws.close(); }
    else if (msg.type === 'event') {
      const id = msg.event?.data?.entity_id;
      if (id && /^(light|switch|climate|sensor|binary_sensor|vacuum|media_player|sun)\./.test(id)) relay(id);
    }
  };
  const retry = () => {
    if (socket !== ws) return;
    socket = null;
    setTimeout(() => { if (listeners.size) connectSocket(); }, 15000);
  };
  ws.onclose = retry;
  ws.onerror = () => ws.close();
}

/* ---------- the floor plan ---------- */

async function loadPlan() {
  try { return JSON.parse(await readFile(PLAN, 'utf8')); } catch { return null; }
}

async function savePlan(plan) {
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.rooms)) throw Object.assign(new Error('Not a floor plan'), { status: 400 });
  await mkdir(DATA, { recursive: true });
  const tmp = `${PLAN}.tmp`;
  await writeFile(tmp, JSON.stringify(plan, null, 2));
  await rename(tmp, PLAN);
}

/* ---------- photos of the home (the photo walk) ---------- */
// Kept in /data/photos beside the plan: never anywhere else, and in Home Assistant's backups.
// photos.json lists them with where each was taken and which way the phone pointed.

const PHOTOS = join(DATA, 'photos');
const PHOTO_INDEX = join(PHOTOS, 'photos.json');
const PHOTO_ID = /^[a-z0-9-]{6,64}$/;

async function photoList() {
  try { return JSON.parse(await readFile(PHOTO_INDEX, 'utf8')); } catch { return []; }
}

async function savePhotoList(list) {
  await mkdir(PHOTOS, { recursive: true });
  await writeFile(`${PHOTO_INDEX}.tmp`, JSON.stringify(list, null, 2));
  await rename(`${PHOTO_INDEX}.tmp`, PHOTO_INDEX);
}

const short = (v, n = 80) => (typeof v === 'string' ? v.slice(0, n) : null);
const point = (v) => (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? v : null);

async function addPhoto(data) {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(data?.image || ''));
  if (!match) throw Object.assign(new Error('Send the photo as a JPEG data URL'), { status: 400 });
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw Object.assign(new Error('Not a JPEG'), { status: 400 });
  const id = `${new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`;
  const entry = {
    id, file: `${id}.jpg`, takenAt: new Date().toISOString(),
    pin: short(data.pin), kind: short(data.kind, 20), room: short(data.room), roomName: short(data.roomName),
    device: short(data.device), level: short(data.level),
    pos: point(data.pos), dir: point(data.dir), yaw: Number.isFinite(data.yaw) ? data.yaw : null,
    width: Number(data.width) || null, height: Number(data.height) || null,
  };
  await mkdir(PHOTOS, { recursive: true });
  await writeFile(join(PHOTOS, entry.file), bytes);
  const list = await photoList();
  list.push(entry);
  await savePhotoList(list);
  return entry;
}

async function removePhoto(id) {
  const list = await photoList();
  const entry = list.find((p) => p.id === id);
  if (!entry) throw Object.assign(new Error('No such photo'), { status: 404 });
  await savePhotoList(list.filter((p) => p.id !== id));
  await unlink(join(PHOTOS, entry.file)).catch(() => {});
}

// A plain (stored, uncompressed) zip: JPEGs do not shrink anyway, and it needs no library.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(20, 6); head.writeUInt16LE(0x0800, 8);
    head.writeUInt32LE(crc, 16); head.writeUInt32LE(data.length, 20); head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(nameBuf.length, 28); head.writeUInt32LE(offset, 42);
    parts.push(local, nameBuf, data);
    central.push(head, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

async function photoZip() {
  const list = await photoList();
  const files = [];
  for (const p of list) {
    try { files.push({ name: `photos/${p.file}`, data: await readFile(join(PHOTOS, p.file)) }); } catch { /* lost file: skip it */ }
  }
  files.push({ name: 'photos.json', data: Buffer.from(JSON.stringify(list, null, 2)) });
  const plan = await loadPlan();
  if (plan) files.push({ name: 'plan.json', data: Buffer.from(JSON.stringify(plan, null, 2)) });
  return zip(files);
}

/* ---------- HTTP ---------- */

function send(res, status, body, type = 'application/json; charset=utf-8') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(data);
}

async function body(req, limit = 4 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Too large'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'); } catch { throw Object.assign(new Error('Not JSON'), { status: 400 }); }
}

const json = (s) => JSON.stringify(s).replace(/</g, '\\u003c');

async function page(req, res, url) {
  let html = await readFile(join(WWW, 'index.html'), 'utf8');
  const demo = url.searchParams.get('plan');
  const plan = demo ? null : await loadPlan();
  const boot = {
    web: true,
    services: await info(),
    hasCustomPlan: Boolean(plan) || !demo,
    ...(demo ? {} : { plan: 'custom', config: plan || { version: 1, name: 'My home', rooms: [{ id: 'room', name: 'Room', rect: [0, 0, 4, 3.5], floor: 'oak' }], openings: [], furniture: [], lights: [], acs: [], scenes: [] } }),
  };
  // A phone gets the iPhone app's touch layout.
  const script = `<script>window.__HOUSE_BOOT__=${json(boot)};`
    + `if(/iPhone|iPod|Android.+Mobile/.test(navigator.userAgent)&&!new URLSearchParams(location.search).get('platform'))window.__HOUSE_BOOT__.platform='ios';</script>`;
  html = html.replace('<head>', `<head>\n    ${script}`);
  send(res, 200, html, 'text/html; charset=utf-8');
}

async function file(res, path) {
  const safe = normalize(path).replace(/^(\.\.[/\\])+/, '');
  const full = join(WWW, safe);
  if (!full.startsWith(WWW)) return send(res, 404, { error: 'Not found' });
  try {
    const s = await stat(full);
    if (!s.isFile()) throw new Error('not a file');
    const data = await readFile(full);
    res.writeHead(200, {
      'content-type': TYPES[extname(full)] || 'application/octet-stream',
      'cache-control': safe.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(data);
  } catch {
    send(res, 404, { error: 'Not found' });
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (supervised && req.socket.remoteAddress?.replace(/^::ffff:/, '') !== INGRESS_PEER) return send(res, 403, { error: 'Open House Control from the Home Assistant sidebar.' });
    const url = new URL(req.url, 'http://local');
    const path = url.pathname;

    if (path === '/' || path === '/index.html') return await page(req, res, url);
    if (path === '/api/plan' && req.method === 'GET') return send(res, 200, (await loadPlan()) || {});
    if (path === '/api/plan' && req.method === 'PUT') { await savePlan(await body(req)); log('Plan saved'); return send(res, 200, { ok: true }); }
    if (path === '/api/info') return send(res, 200, await info());
    if (path === '/api/photos' && req.method === 'GET') return send(res, 200, { photos: await photoList() });
    if (path === '/api/photos' && req.method === 'POST') { const p = await addPhoto(await body(req, 12 * 1024 * 1024)); log(`Photo ${p.id} (${p.pin})`); return send(res, 200, p); }
    if (path === '/api/photos.zip') {
      const data = await photoZip();
      res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="house-photos.zip"', 'cache-control': 'no-store' });
      return res.end(data);
    }
    const photo = path.match(/^\/api\/photos\/([a-z0-9-]+)(\.jpg)?$/);
    if (photo && PHOTO_ID.test(photo[1])) {
      if (req.method === 'DELETE' && !photo[2]) { await removePhoto(photo[1]); log(`Photo ${photo[1]} deleted`); return send(res, 200, { ok: true }); }
      if (req.method === 'GET' && photo[2]) {
        const entry = (await photoList()).find((p) => p.id === photo[1]);
        if (!entry) return send(res, 404, { error: 'No such photo' });
        res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' });
        return res.end(await readFile(join(PHOTOS, entry.file)));
      }
    }
    if (path === '/api/ha/states') return send(res, 200, await ha('/api/states'));
    if (path === '/api/ha/areas') return send(res, 200, await areas());
    if (path === '/api/ha/related') return send(res, 200, await related());
    const call = path.match(/^\/api\/ha\/services\/([a-z_]+)\/([a-z_]+)$/);
    if (call && req.method === 'POST') {
      const [, domain, service] = call;
      const data = await body(req, 64 * 1024);
      const entity = data?.entity_id;
      if (!SERVICES[domain]?.includes(service) || typeof entity !== 'string' || !entity.startsWith(`${domain}.`)) {
        return send(res, 403, { error: `${domain}.${service} is not something House Control does` });
      }
      await ha(`/api/services/${domain}/${service}`, { method: 'POST', body: data });
      log(`${entity} ${domain}.${service}`, JSON.stringify(Object.fromEntries(Object.entries(data).filter(([k]) => k !== 'entity_id'))));
      return send(res, 200, { ok: true });
    }
    if (path === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      res.write(': hello\n\n');
      listeners.add(res);
      connectSocket();
      const ping = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { clearInterval(ping); listeners.delete(res); });
      return;
    }
    if (path.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
    return await file(res, decodeURIComponent(path.slice(1)));
  } catch (e) {
    log('Error:', req.method, req.url, e.message);
    if (!res.headersSent) send(res, e.status || 500, { error: e.message });
  }
});

server.listen(PORT, HOST, () => {
  log(`House Control on port ${PORT}${supervised ? ' (Home Assistant add-on, through Ingress)' : HA_URL ? ` → ${HA_URL}` : ' (no Home Assistant configured)'}, plan in ${PLAN}`);
});
