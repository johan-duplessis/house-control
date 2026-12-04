// Photo walk: a guided tour of the home with the phone's camera. Each pin in the 3D model says
// where to stand and which way to point; the photo goes to the add-on (server.mjs keeps it in
// /data/photos with the pin's position and direction), and the walk moves on to the next pin.
// The photos are for refining the plan later: where the radiators really are, windows, furniture.
import { loadRawConfig, normalize } from '../config.js';
import { createStore } from '../store.js';
import { createWorld } from '../three/world.js';
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { haptic } from '../bridge.js';
import { t } from '../i18n.js';
import { photoPins } from './pins.js';
import { createMarkers } from './markers.js';
import './walk.css';

const MAX_SIDE = 1600; // px: plenty to see where things are, small enough to upload quickly
const SKIPPED_KEY = (home) => `house.photowalk.skipped:${home}`;

async function api(path, options = {}) {
  const res = await fetch(`./${path}`, { cache: 'no-store', ...options });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
  return json;
}

/** The photo, turned upright and scaled down, as a JPEG data URL. */
async function shrink(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale),
  });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return { data: canvas.toDataURL('image/jpeg', 0.82), width: canvas.width, height: canvas.height };
}

function instruction(pin) {
  if (pin.kind === 'device') {
    return pin.radiator
      ? t('Stand in front of {name} and photograph it with the wall around it, so its height and the window above it show.', { name: pin.deviceName })
      : t('Stand in front of {name} and photograph it with the wall around it.', { name: pin.deviceName });
  }
  return pin.steps === 1
    ? t('Stand in the corner by the pin and point the phone the way the arrow points: get as much of the room in as you can.')
    : t('Stand in the corner by the pin, back to the walls, and point the phone across the room the way the arrow points. Hold it sideways for a wider view.');
}

export async function bootPhotoWalk(app) {
  const raw = await loadRawConfig();
  const config = normalize(structuredClone(raw));
  const store = createStore(config, { timers: false });
  const pins = photoPins(config);

  let photos = [];
  let skipped = new Set();
  try { skipped = new Set(JSON.parse(localStorage.getItem(SKIPPED_KEY(config.name)) || '[]')); } catch { /* private mode */ }
  const saveSkipped = () => { try { localStorage.setItem(SKIPPED_KEY(config.name), JSON.stringify([...skipped])); } catch { /* ignore */ } };
  const taken = (pin) => photos.some((p) => p.pin === pin.id);
  const stateOf = (pin) => (taken(pin) ? 'done' : skipped.has(pin.id) ? 'skipped' : 'todo');

  /* ---------- page ---------- */

  const canvas = h('canvas');
  const progress = h('div.pw-progress');
  const bar = h('div.pw-bar-fill');
  const where = h('div.pw-where');
  const what = h('p.pw-what');
  const thumbs = h('div.pw-thumbs');
  const status = h('div.pw-status');
  const file = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const shoot = h('button.pw-shoot', { onclick: () => file.click() }, icon('camera', 20, 2), h('span'));
  const prev = h('button.pw-nav', { 'aria-label': t('Previous'), onclick: () => go(index - 1) }, icon('back', 18, 2.2));
  const skip = h('button.pw-nav.pw-skip', { onclick: skipThis }, h('span'), icon('next', 18, 2.2));
  const done = h('section.pw-done', { hidden: true },
    icon('ok', 40, 1.8),
    h('h2', t('Every spot has a photo')),
    h('p', t('Open the editor and press Download photos, save the zip on your computer and ask Claude to update the plan from it.')),
    h('div.pw-done-actions',
      h('a.pw-shoot', { href: './?mode=editor' }, icon('settings', 18), h('span', t('Open the editor'))),
      h('button.pw-nav.pw-wide', { onclick: () => { done.hidden = true; go(0); } }, t('Look through them again'))));

  app.replaceChildren(h('div.pw',
    h('header.pw-head',
      h('a.pw-back', { href: './', 'aria-label': t('Back') }, icon('back', 20, 2.2)),
      h('div.pw-title', h('b', t('Photo walk')), progress),
      h('div.pw-bar', bar)),
    h('div.pw-stage', canvas),
    h('section.pw-card',
      where, what,
      h('div.pw-actions', prev, shoot, skip),
      status, thumbs, file),
    done));

  const world = createWorld(canvas, config, store, { onHover() {}, onPick() {}, onView() {}, onLevel() {} });
  world.setInsets(8, 8);
  new ResizeObserver(() => world.resize()).observe(canvas);
  world.setRunning(true);
  const markers = createMarkers(world, pins);
  window.__walk = { world, pins, config }; // handy in the dev console

  /* ---------- walking ---------- */

  let index = 0;
  let busy = false;

  function render() {
    const pin = pins[index];
    const count = pins.filter(taken).length;
    progress.textContent = t('{n} of {total} spots', { n: count, total: pins.length });
    bar.style.width = `${(count / Math.max(1, pins.length)) * 100}%`;
    where.replaceChildren(
      h('span.pw-num', String(index + 1)),
      h('div',
        h('b', pin.kind === 'device' ? pin.deviceName : pin.roomName),
        h('span', pin.kind === 'device' ? pin.roomName : pin.steps > 1 ? t('Corner {n} of {total}', { n: pin.step, total: pin.steps }) : t('Whole room'))));
    what.textContent = instruction(pin);
    const mine = photos.filter((p) => p.pin === pin.id);
    shoot.lastChild.textContent = busy ? t('Saving…') : mine.length ? t('Add another photo') : t('Take photo');
    shoot.disabled = busy;
    skip.firstChild.textContent = mine.length ? t('Next') : t('Skip');
    prev.disabled = index === 0;
    thumbs.replaceChildren(...mine.map((p) => h('figure.pw-thumb',
      h('img', { src: `./api/photos/${encodeURIComponent(p.id)}.jpg`, alt: '' }),
      h('button', { 'aria-label': t('Delete this photo'), onclick: () => remove(p) }, icon('close', 14, 2.6)))));
    markers.update(stateOf, index);
  }

  function go(i) {
    index = Math.max(0, Math.min(pins.length - 1, i));
    const pin = pins[index];
    status.textContent = '';
    status.classList.remove('bad');
    // Look over the shoulder of whoever stands on the pin, a little from above.
    world.focus({ kind: 'room', id: pin.room }, { az: pin.yaw + 180, el: 42 });
    render();
  }

  function nextOpen(from) {
    for (let k = 1; k <= pins.length; k++) {
      const i = (from + k) % pins.length;
      if (stateOf(pins[i]) === 'todo') return i;
    }
    return -1;
  }

  function advance() {
    const next = nextOpen(index);
    if (next < 0) { done.hidden = false; render(); return; }
    go(next);
  }

  function skipThis() {
    const pin = pins[index];
    if (!taken(pin)) { skipped.add(pin.id); saveSkipped(); }
    haptic('light');
    if (index === pins.length - 1 && nextOpen(index) < 0) { done.hidden = false; render(); return; }
    go(index + 1 < pins.length ? index + 1 : 0);
  }

  async function remove(photo) {
    try {
      await api(`api/photos/${encodeURIComponent(photo.id)}`, { method: 'DELETE' });
      photos = photos.filter((p) => p.id !== photo.id);
      render();
    } catch (e) {
      status.textContent = t('Could not delete it: {error}', { error: e.message });
      status.classList.add('bad');
    }
  }

  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (!chosen) return;
    const pin = pins[index];
    busy = true;
    render();
    try {
      const image = await shrink(chosen);
      const saved = await api('api/photos', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          pin: pin.id, kind: pin.kind, room: pin.room, roomName: pin.roomName, device: pin.device || null,
          level: pin.level, pos: pin.pos, dir: pin.dir, yaw: pin.yaw,
          width: image.width, height: image.height, image: image.data,
        }),
      });
      photos.push(saved);
      skipped.delete(pin.id);
      saveSkipped();
      haptic('success');
      busy = false;
      status.textContent = t('Saved');
      setTimeout(advance, 450);
    } catch (e) {
      busy = false;
      status.textContent = t('Could not save the photo: {error}', { error: e.message });
      status.classList.add('bad');
      haptic('error');
    }
    render();
  });

  try {
    photos = (await api('api/photos')).photos || [];
  } catch (e) {
    status.textContent = t('Photos can only be kept by the Home Assistant add-on: {error}', { error: e.message });
    status.classList.add('bad');
  }
  const first = nextOpen(-1);
  // Once the stage has its size: framing a room before that frames it for the wrong shape.
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  world.resize();
  go(first < 0 ? 0 : first);
  if (first < 0 && photos.length) done.hidden = false;
}
