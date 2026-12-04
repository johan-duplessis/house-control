// The web build's stand-in for the native shell. The Mac and iPhone apps answer the UI's
// messages (bridge.js) in Swift; here the page answers them itself, talking to the small
// server that serves it (homeassistant/house_control/server.mjs), which keeps the floor plan
// and forwards to Home Assistant. Only Home Assistant is offered: it is the server's neighbour.
import * as ha from './homeassistant.js';

const NOT_HERE = 'Not available in the web version';

export function createWebHost() {
  const boot = window.__HOUSE_BOOT__ || {};
  const incoming = (window.house = window.house || {});
  let plan = boot.config || null; // null on a demo plan: everything simulated
  let links = ha.linksOf(plan);
  const attributes = new Map(); // climate entity -> its attributes, for fan and mode names
  const queues = new Map();     // entity -> the command in flight, so commands keep their order

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(`./${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* plain text */ }
    if (!res.ok) throw new Error(json?.error || text || `HTTP ${res.status}`);
    return json;
  }

  /* ---------- reading the linked devices ---------- */

  // Each climate entity's valve-position and open-window sensors, looked up once per plan.
  let related = null;
  async function relate() {
    if (related) return;
    related = await api('api/ha/related').catch(() => ({}));
    ha.withRelated(links, related);
  }

  let reading = null;
  async function refresh() {
    if (reading) return reading;
    reading = (async () => {
      try {
        if (links.size) await relate();
        const states = await api('api/ha/states');
        for (const s of states) if (s.entity_id?.startsWith('climate.')) attributes.set(s.entity_id, s.attributes || {});
        // The sun where the home is, for how light the model is without lamps.
        const sun = states.find((s) => s.entity_id === 'sun.sun');
        const weather = states.find((s) => s.entity_id?.startsWith('weather.'));
        const daylight = sun ? ha.daylightFrom(sun, weather) : null;
        incoming.applyRemote?.({ ...ha.updateFrom(links, states), ...(daylight != null ? { daylight } : {}) });
      } catch (e) {
        console.warn('Home Assistant read failed:', e.message);
      } finally {
        reading = null;
      }
    })();
    return reading;
  }

  const watched = () => {
    const ids = new Set(['sun.sun']);
    for (const l of links.values()) for (const k of ['entity', 'sensor', 'valve', 'window']) if (l[k]) ids.add(l[k]);
    return ids;
  };

  // Home Assistant's state_changed events, relayed by the server: a burst becomes one read.
  let soon = 0;
  function listen() {
    if (typeof EventSource === 'undefined') return;
    const events = new EventSource('./api/events');
    events.onmessage = (ev) => {
      let ids = [];
      try { ids = JSON.parse(ev.data); } catch { return; }
      const mine = watched();
      if (!ids.some((id) => mine.has(id))) return;
      clearTimeout(soon);
      soon = setTimeout(refresh, 300);
    };
  }

  // Polling covers whatever the event stream missed (a phone asleep, a dropped connection).
  setInterval(() => { if (!document.hidden) refresh(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

  /* ---------- commands ---------- */

  function enqueue(key, job) {
    const previous = queues.get(key) || Promise.resolve();
    const next = previous.catch(() => {}).then(job);
    queues.set(key, next);
    next.finally(() => { if (queues.get(key) === next) queues.delete(key); }).catch(() => {});
    return next;
  }

  async function command({ id, patch = {}, state = {} }) {
    const link = links.get(id);
    if (!link?.entity) return { ok: true }; // simulated device: nothing to send
    if (link.entity.startsWith('climate.') && !attributes.has(link.entity)) await refresh();
    const calls = ha.callsFor(link.entity, ha.withPower(patch, state), state, attributes.get(link.entity), { onMode: link.onMode });
    return enqueue(link.entity, async () => {
      for (const c of calls) await api(`api/ha/services/${c.domain}/${c.service}`, { method: 'POST', body: c.data });
      return { ok: true };
    });
  }

  /* ---------- the editor ---------- */

  async function devices() {
    const [states, areas] = await Promise.all([api('api/ha/states'), api('api/ha/areas').catch(() => ({}))]);
    const list = states.map((s) => ha.deviceFrom(s, areas[s.entity_id])).filter(Boolean)
      .sort((a, b) => (a.kind + a.name).localeCompare(b.kind + b.name));
    return { devices: list, errors: {} };
  }

  function pickFile() {
    return new Promise((resolve, reject) => {
      const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/json,.json' });
      input.addEventListener('change', async () => {
        try { resolve({ config: JSON.parse(await input.files[0].text()) }); } catch (e) { reject(new Error(`Could not read the file: ${e.message}`)); }
      });
      input.click();
    });
  }

  function download(config) {
    const name = String(config?.name || 'home').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'home';
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' })),
      download: `${name}.json`,
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const mode = boot.mode || new URLSearchParams(location.search).get('mode') || 'panel';
  const go = (search) => { location.href = `./${search}`; };

  const handlers = {
    ready() {
      if (mode !== 'panel') return;
      incoming.shown?.();
      refresh();
      listen();
    },
    command,
    'services.info': () => boot.services || {},
    'devices.all': devices,
    async savePlan({ config }) {
      await api('api/plan', { method: 'PUT', body: config });
      plan = config;
      links = ha.linksOf(plan);
      related = null;
      return { ok: true };
    },
    exportPlan({ config }) { download(config); return { ok: true }; },
    importPlan: pickFile,
    'services.discover': () => ({ found: [] }),
    'homeassistant.connect': () => { throw new Error('This add-on is already connected to the Home Assistant it runs in.'); },
    'service.disconnect': () => { throw new Error('This add-on is always connected to the Home Assistant it runs in.'); },
    selectPlan({ plan: id }) { go(id === 'custom' ? '' : `?plan=${encodeURIComponent(id)}`); },
    openEditor() { go('?mode=editor'); },
    openSettings() { go('?mode=editor'); },
    openConnection() { go('?mode=editor&section=connections'); },
    close() { if (mode !== 'panel') go(''); },
  };

  return {
    postMessage(message) {
      const { type, callId, ...payload } = message || {};
      const fn = handlers[type];
      const answer = (result) => { if (callId != null) incoming.reply?.(callId, result); };
      if (!fn) { if (callId != null) answer({ error: NOT_HERE }); return; }
      Promise.resolve()
        .then(() => fn(payload))
        .then((result) => answer(result ?? { ok: true }), (error) => answer({ error: error?.message || String(error) }));
    },
  };
}
