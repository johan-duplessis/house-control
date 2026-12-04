// Home Assistant's entities in the panel's vocabulary, for the web build that runs as a
// Home Assistant add-on. A port of core/Sources/HouseCore/HomeAssistantService.swift's mapping,
// so the browser speaks to Home Assistant exactly the way the Mac and iPhone apps do.

const OFFLINE = ['unavailable', 'unknown'];

const num = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : null);
const domainOf = (id) => String(id).split('.')[0];

/* ---------- colour ---------- */

export function rgbOf(hex) {
  const s = String(hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(s)) return null;
  const v = parseInt(s, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function hexOf([r, g, b]) {
  const byte = (c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

/* ---------- fan speeds and modes ---------- */

export const FAN_ORDER = ['auto', 'low', 'medium', 'high', 'turbo'];

export function panelFan(name) {
  const n = String(name).toLowerCase();
  if (['turbo', 'max', 'strong', 'highest', 'powerful', 'boost', 'very high'].some((w) => n.includes(w))) return 'turbo';
  if (n.includes('high')) return 'high';
  if (n.includes('med') || n.includes('mid')) return 'medium';
  if (n.includes('low') || n.includes('quiet') || n.includes('silent')) return 'low';
  if (n.includes('auto')) return 'auto';
  return null;
}

/** For each panel fan speed, the entity's own name for it (the first one that maps). */
export function fanTable(names = []) {
  const out = {};
  for (const name of names) {
    if (String(name).toLowerCase() === 'off') continue;
    const p = panelFan(name);
    if (p && !(p in out)) out[p] = name;
  }
  return out;
}

/** The panel's AC modes and the climate entity's names for them. */
export function modeTable(hvacModes = []) {
  const out = {};
  for (const [panel, names] of [['cool', ['cool']], ['heat', ['heat']], ['dry', ['dry']], ['fan', ['fan_only']], ['auto', ['auto', 'heat_cool']]]) {
    const name = names.find((n) => hvacModes.includes(n));
    if (name) out[panel] = name;
  }
  return out;
}

/* ---------- radiators ---------- */

/** A climate entity that can only heat: a radiator valve (TRV) or an electric heater. */
export function isRadiator(a = {}) {
  const modes = a.hvac_modes || [];
  return modes.includes('heat') && !modes.some((m) => ['cool', 'dry', 'fan_only', 'heat_cool'].includes(m));
}

/**
 * The HVAC mode a radiator is switched on with. Tuya valves (Moes HY368 and its many twins, the
 * ones with a "manual" preset) only regulate to their target in "auto": in "heat" they open fully.
 */
export function radiatorOnMode(a = {}) {
  const modes = a.hvac_modes || [];
  return modes.includes('auto') && (a.preset_modes || []).includes('manual') ? 'auto' : 'heat';
}

/* ---------- devices, for the editor ---------- */

export function lightCapabilities(modes = []) {
  const caps = [];
  if (modes.some((m) => m !== 'onoff')) caps.push('brightness');
  if (modes.includes('color_temp')) caps.push('temp');
  if (modes.some((m) => ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(m))) caps.push('color');
  return caps;
}

export const isTemperature = (a = {}) => a.device_class === 'temperature' || ['°C', '°F'].includes(a.unit_of_measurement);

/* ---------- sensors and other things to watch ---------- */

const CONTACT = { door: 'door', garage_door: 'door', opening: 'door', window: 'window' };
const PRESENCE = ['motion', 'occupancy', 'presence'];
// A 3D printer's integrations (OctoPrint, Bambu Lab, PrusaLink, Moonraker…) name their entities so.
const PRINTER = /octoprint|bambu|prusa|moonraker|klipper|creality|printer|3d_print/i;
const APPLIANCE = /washing|washer|lavadora|dryer|dishwasher|machine_state|job_state|oven|cycle/i;

/** What kind of sensor an entity is, for the plan (config.js SENSOR_TYPES), or null when it is none. */
export function sensorTypeOf(id, a = {}) {
  const domain = domainOf(id);
  const name = `${id} ${a.friendly_name || ''}`;
  if (domain === 'vacuum') return 'vacuum';
  if (domain === 'media_player') return 'media';
  if (domain === 'binary_sensor') {
    if (CONTACT[a.device_class]) return CONTACT[a.device_class];
    if (PRESENCE.includes(a.device_class)) return 'motion';
    if (PRINTER.test(name)) return 'printer';
    if (APPLIANCE.test(name)) return 'appliance';
    return null;
  }
  if (domain === 'sensor') {
    if (PRINTER.test(name)) return 'printer';
    if (isTemperature(a)) return 'temperature';
    if (APPLIANCE.test(name)) return 'appliance';
    if (['power', 'energy'].includes(a.device_class) || ['W', 'kW', 'kWh'].includes(a.unit_of_measurement)) return 'meter';
    if (['humidity', 'illuminance', 'carbon_dioxide', 'pm25'].includes(a.device_class)) return 'generic';
  }
  return null;
}

/** A sensor's reading: { online, state, value?, unit?, active, ...extras } (the panel words it). */
function thingFrom(state) {
  const id = state.entity_id;
  const a = state.attributes || {};
  const value = state.state;
  const out = { online: !OFFLINE.includes(value), state: value };
  if (!out.online) return { ...out, active: false };
  const domain = domainOf(id);
  const n = num(value);
  if (n != null && domain === 'sensor') {
    out.value = a.unit_of_measurement === '°F' ? ((n - 32) * 5) / 9 : n;
    out.unit = a.unit_of_measurement === '°F' ? '°C' : a.unit_of_measurement || '';
  }
  if (domain === 'binary_sensor') out.active = value === 'on';
  else if (domain === 'vacuum') {
    out.active = ['cleaning', 'returning'].includes(value);
    const battery = num(a.battery_level);
    if (battery != null) out.battery = battery;
  } else if (domain === 'media_player') {
    out.active = !['off', 'standby'].includes(value);
    if (a.media_title) out.title = a.media_title;
  } else if (domain === 'sensor') {
    // A state in words ("printing", "run") is active unless it is a resting one; a number is a reading.
    out.active = n == null ? !['idle', 'stop', 'off', 'none', 'standby', 'operational', 'finish', 'finished', 'ready', 'offline'].includes(String(value).toLowerCase()) : false;
  }
  return out;
}

/** One entity as the editor lists it, or null when the panel has no use for it. */
export function deviceFrom(state, room) {
  const id = state?.entity_id;
  if (!id) return null;
  const a = state.attributes || {};
  const base = { service: 'homeassistant', id, name: a.friendly_name || id, online: !OFFLINE.includes(state.state), capabilities: [], detail: '' };
  if (room) base.room = room;
  switch (domainOf(id)) {
    case 'light': {
      const modes = a.supported_color_modes || [];
      return { ...base, kind: 'light', capabilities: lightCapabilities(modes), detail: `light · ${modes.length ? modes.join(', ') : 'on/off'}` };
    }
    case 'switch':
      return { ...base, kind: 'light', detail: 'switch · on/off' };
    case 'climate': {
      const radiator = isRadiator(a);
      const d = { ...base, kind: 'ac', detail: `${radiator ? 'radiator' : 'climate'} · ${(a.hvac_modes || []).join(', ')}` };
      const lo = num(a.min_temp), hi = num(a.max_temp);
      if (lo != null && hi != null) { d.min = Math.max(lo, radiator ? 5 : 10); d.max = Math.min(hi, radiator ? 30 : 32); }
      if (radiator) { d.radiator = true; d.onMode = radiatorOnMode(a); d.step = num(a.target_temp_step) || 0.5; }
      return d;
    }
    default: {
      // Anything to watch. A thermometer is both: an AC's room sensor and a sensor of its own.
      const type = sensorTypeOf(id, a);
      if (!type) return null;
      const unit = a.unit_of_measurement ? ` · ${a.unit_of_measurement}` : '';
      return { ...base, kind: type === 'temperature' ? 'sensor' : 'thing', sensorType: type, detail: `${type}${a.device_class ? ` · ${a.device_class}` : ''}${unit}` };
    }
  }
}

/* ---------- state, for the panel ---------- */

/** What one entity reports: { online, light?, ac?, features?, temperature? }. */
export function readingFrom(state) {
  const id = state.entity_id;
  const value = state.state;
  const a = state.attributes || {};
  const reading = { online: !OFFLINE.includes(value) };
  if (!reading.online) return reading;

  const domain = domainOf(id);
  if (domain === 'light' || domain === 'switch') {
    const light = { on: value === 'on' };
    const b = num(a.brightness);
    if (value === 'on' && b != null) light.brightness = Math.max(0.05, Math.min(1, b / 255));
    const mode = a.color_mode;
    if (mode === 'color_temp') {
      const k = num(a.color_temp_kelvin);
      if (k != null) { light.temp = Math.max(2200, Math.min(6500, k)); light.color = null; }
    } else if (['hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(mode) && Array.isArray(a.rgb_color) && a.rgb_color.length === 3) {
      light.color = hexOf(a.rgb_color);
    }
    reading.light = light;
  } else if (domain === 'climate' && isRadiator(a)) {
    // A radiator heats or is off: no modes, fans or presets to offer. "Idle" is a valve that is
    // on but closed because the room is warm enough.
    const ac = { on: value !== 'off', mode: 'heat' };
    ac.idle = ac.on && a.hvac_action != null && a.hvac_action !== 'heating';
    const t = num(a.temperature);
    if (t != null) ac.target = t;
    const room = num(a.current_temperature);
    if (room != null) ac.roomTemp = room;
    reading.ac = ac;
    reading.features = { modes: [], fans: [], swing: false, sleep: false, eco: false, radiator: true };
  } else if (domain === 'climate') {
    const modes = modeTable(a.hvac_modes || []);
    const ac = { on: value !== 'off' };
    ac.idle = value !== 'off' && (a.hvac_action === 'idle' || a.hvac_action === 'off');
    const mode = Object.keys(modes).find((k) => modes[k] === value);
    if (mode) ac.mode = mode;
    const t = num(a.temperature), lo = num(a.target_temp_low), hi = num(a.target_temp_high);
    if (t != null) ac.target = t;
    else if (lo != null && hi != null) ac.target = Math.round((lo + hi) / 2);
    const room = num(a.current_temperature);
    if (room != null) ac.roomTemp = room;
    const fans = fanTable(a.fan_modes || []);
    const fan = a.fan_mode != null ? panelFan(a.fan_mode) : null;
    if (fan && fans[fan] != null) ac.fan = fan;
    const swings = a.swing_modes || [];
    if (a.swing_mode != null && swings.length) ac.swing = a.swing_mode === 'off' ? 'off' : 'swing';
    const presets = a.preset_modes || [];
    if (presets.includes('sleep')) ac.sleep = a.preset_mode === 'sleep';
    if (presets.includes('eco')) ac.eco = a.preset_mode === 'eco';
    reading.ac = ac;
    reading.features = {
      modes: ['cool', 'heat', 'dry', 'fan', 'auto'].filter((m) => modes[m] != null),
      fans: FAN_ORDER.filter((f) => fans[f] != null),
      swing: swings.includes('off') && swings.length > 1,
      sleep: presets.includes('sleep'),
      eco: presets.includes('eco'),
    };
  } else if (domain === 'sensor') {
    const t = num(value);
    if (t != null) reading.temperature = a.unit_of_measurement === '°F' ? ((t - 32) * 5) / 9 : t;
  }
  return reading;
}

/* ---------- commands ---------- */

/** The service calls that apply `patch` to entity `id`: [{ domain, service, data }]. */
export function callsFor(id, patch, state = {}, attributes = {}, options = {}) {
  const domain = domainOf(id);
  const call = (service, data = {}, d = domain) => ({ domain: d, service, data: { entity_id: id, ...data } });

  if (domain === 'switch') {
    if (typeof patch.on !== 'boolean') return [];
    return [call(patch.on ? 'turn_on' : 'turn_off')];
  }
  if (domain === 'light') {
    if (patch.on === false) return [call('turn_off')];
    const data = {};
    if (typeof patch.brightness === 'number') data.brightness_pct = Math.round(patch.brightness * 100);
    if (typeof patch.temp === 'number') data.color_temp_kelvin = Math.round(patch.temp);
    const rgb = typeof patch.color === 'string' ? rgbOf(patch.color) : null;
    if (rgb) data.rgb_color = rgb;
    if (!Object.keys(data).length && patch.on !== true) return [];
    return [call('turn_on', data)];
  }
  // A robot vacuum is sent out and called home; a TV or a speaker switched on and off.
  if (domain === 'vacuum') {
    const service = { start: 'start', dock: 'return_to_base', pause: 'pause', locate: 'locate' }[patch.action];
    return service ? [call(service)] : [];
  }
  if (domain === 'media_player') {
    if (typeof patch.on !== 'boolean') return [];
    return [call(patch.on ? 'turn_on' : 'turn_off')];
  }
  if (domain !== 'climate') return [];

  if (isRadiator(attributes)) {
    if (patch.on === false) return [call('set_hvac_mode', { hvac_mode: 'off' })];
    const hvac = options.onMode || radiatorOnMode(attributes);
    const turnOn = patch.on === true || (state.on === false && typeof patch.target === 'number');
    // One call sets the target and switches the valve on, so it never heats to the old target first.
    if (typeof patch.target === 'number') return [call('set_temperature', { temperature: patch.target, ...(turnOn ? { hvac_mode: hvac } : {}) })];
    return turnOn ? [call('set_hvac_mode', { hvac_mode: hvac })] : [];
  }

  const fans = fanTable(attributes.fan_modes || []);
  const modes = modeTable(attributes.hvac_modes || []);
  if (patch.on === false) return [call('set_hvac_mode', { hvac_mode: 'off' })];
  const out = [];
  // Picking a mode is what switches a climate entity on.
  if (patch.on === true || patch.mode != null) {
    const mode = patch.mode ?? state.mode ?? 'cool';
    const name = modes[mode] ?? Object.values(modes)[0];
    if (name) out.push(call('set_hvac_mode', { hvac_mode: name }));
  }
  if (typeof patch.target === 'number') out.push(call('set_temperature', { temperature: patch.target }));
  if (patch.fan != null && fans[patch.fan] != null) out.push(call('set_fan_mode', { fan_mode: fans[patch.fan] }));
  if (patch.swing != null) out.push(call('set_swing_mode', { swing_mode: patch.swing === 'off' ? 'off' : 'on' }));
  for (const preset of ['sleep', 'eco']) {
    if (typeof patch[preset] === 'boolean') out.push(call('set_preset_mode', { preset_mode: patch[preset] ? preset : 'none' }));
  }
  return out;
}

/** A lamp the panel shows as on, given a new brightness or colour, is switched on as well. */
export function withPower(patch, state) {
  if (patch.on != null || state.on !== true || !['brightness', 'temp', 'color'].some((k) => k in patch)) return patch;
  return { on: true, ...patch };
}

/* ---------- plan links ---------- */

/** Plan device id → { kind, entity, sensor? } for every lamp and AC linked to Home Assistant. */
export function linksOf(plan) {
  const out = new Map();
  for (const [kind, key] of [['light', 'lights'], ['ac', 'acs']]) {
    for (const d of plan?.[key] || []) {
      if (!d?.id) continue;
      const entity = d.link?.service === 'homeassistant' && d.link.id ? d.link.id : null;
      const sensor = d.sensor?.service === 'homeassistant' && d.sensor.id ? d.sensor.id : null;
      if (entity || (kind === 'ac' && sensor)) out.set(d.id, { kind, entity, sensor, ...(d.onMode ? { onMode: d.onMode } : {}) });
    }
  }
  for (const d of plan?.sensors || []) {
    if (d?.id && d.link?.service === 'homeassistant' && d.link.id) out.set(d.id, { kind: 'thing', entity: d.link.id });
  }
  return out;
}

/** Adds each radiator's valve-position sensor and open-window sensor (siblings on its device). */
export function withRelated(links, related = {}) {
  for (const link of links.values()) {
    const r = link.entity ? related[link.entity] : null;
    if (r?.valve) link.valve = r.valve;
    if (r?.window) link.window = r.window;
  }
  return links;
}

/**
 * How much daylight there is, 0 (night) to 1 (a bright day), from sun.sun's elevation: dusk runs
 * from 6° under the horizon to 12° above it. A heavily clouded sky takes some of it away.
 */
export function daylightFrom(sun, weather = null) {
  const elevation = num(sun?.attributes?.elevation);
  if (elevation == null) return sun?.state === 'above_horizon' ? 1 : 0;
  const day = Math.max(0, Math.min(1, (elevation + 6) / 18));
  const clouds = num(weather?.attributes?.cloud_coverage);
  return Math.round(day * (clouds != null ? 1 - (clouds / 100) * 0.3 : 1) * 100) / 100;
}

/** What the linked entities report, in the shape the store's applyRemote takes. */
export function updateFrom(links, states) {
  const byId = new Map(states.map((s) => [s.entity_id, s]));
  const lights = {}, acs = {}, features = {}, sensors = {};
  for (const [id, link] of links) {
    const state = link.entity ? byId.get(link.entity) : null;
    if (link.kind === 'thing') {
      sensors[id] = state ? thingFrom(state) : { online: false, state: null, active: false };
      continue;
    }
    const reading = state ? readingFrom(state) : null;
    if (link.kind === 'light' && reading?.light && reading.online) lights[id] = reading.light;
    if (link.kind === 'ac') {
      const ac = reading && reading.online && reading.ac ? { ...reading.ac } : {};
      const sensorState = link.sensor ? byId.get(link.sensor) : null;
      const t = sensorState ? readingFrom(sensorState).temperature : null;
      if (t != null) ac.roomTemp = t;
      if (reading?.features?.radiator) {
        const valve = link.valve ? byId.get(link.valve) : null;
        const open = valve && !OFFLINE.includes(valve.state) ? num(valve.state) : null;
        ac.valve = open != null ? Math.max(0, Math.min(100, Math.round(open))) : null;
        const win = link.window ? byId.get(link.window) : null;
        ac.window = win?.state === 'on';
      }
      if (Object.keys(ac).length) acs[id] = ac;
      if (reading?.features) features[id] = reading.features;
    }
  }
  return { lights, acs, features, sensors };
}
