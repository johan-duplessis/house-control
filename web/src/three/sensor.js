// Sensors and other things to watch: a small model of each kind, and a status light on it that
// glows while it has something to say (a door open, motion, a vacuum out cleaning, a printer
// printing). Same interface as ACUnit and RadiatorUnit (world.js): apply, update, anchor, hit.
import * as THREE from 'three';
import { box, cyl, mat, at } from './kit.js';

// What a sensor's light says while it is active, by kind; a quiet one glows faintly green.
export const SENSOR_COLORS = {
  door: '#ff8a3d', window: '#ff8a3d', motion: '#ffd84a', temperature: '#5fd0ff', vacuum: '#62f0a2',
  media: '#8b9bff', appliance: '#62f0a2', printer: '#ff6bd6', meter: '#ffd84a', generic: '#5fd0ff',
};
const QUIET = new THREE.Color('#3ddc84');
const OFFLINE = new THREE.Color('#5a5f6b');

const white = () => mat('#f4f5f7', { rough: 0.45 });
const dark = () => mat('#26282e', { rough: 0.5 });

/** The model of one kind, standing on y = 0 and facing +z; `led` is where its light goes. */
function model(type) {
  const g = new THREE.Group();
  let led = new THREE.Vector3(0, 0.05, 0.03);
  let size = [0.3, 0.3, 0.3];
  switch (type) {
    case 'door':
    case 'window': {
      // A contact sensor and its magnet, on the frame.
      g.add(at(box(0.03, 0.09, 0.02, white(), { r: 0.006 }), -0.025, 0, 0), at(box(0.02, 0.06, 0.016, white(), { r: 0.005 }), 0.02, 0.015, 0));
      led = new THREE.Vector3(-0.025, 0.075, 0.012);
      size = [0.3, 0.3, 0.3];
      break;
    }
    case 'motion': {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), white());
      dome.rotation.x = Math.PI / 2;
      g.add(at(box(0.08, 0.08, 0.02, white(), { r: 0.01 }), 0, -0.04, -0.01), dome);
      led = new THREE.Vector3(0, 0.025, 0.03);
      break;
    }
    case 'temperature': {
      g.add(at(box(0.07, 0.07, 0.022, white(), { r: 0.012 }), 0, -0.035, 0), at(box(0.05, 0.03, 0.002, mat('#20242c', { rough: 0.3 }), { r: 0 }), 0, -0.012, 0.012));
      led = new THREE.Vector3(0.022, 0.025, 0.012);
      break;
    }
    case 'vacuum': {
      g.add(cyl(0.17, 0.175, 0.08, dark()), at(cyl(0.04, 0.045, 0.025, mat('#3a3d45', { rough: 0.4 })), 0, 0.08, -0.03));
      led = new THREE.Vector3(0, 0.1, -0.03);
      size = [0.4, 0.2, 0.4];
      break;
    }
    case 'media': {
      // A small badge: the TV itself is furniture.
      g.add(at(box(0.06, 0.03, 0.02, dark(), { r: 0.008 }), 0, -0.015, 0));
      led = new THREE.Vector3(0, 0, 0.012);
      break;
    }
    case 'appliance': {
      // A washing machine: a white box with a round door.
      g.add(box(0.6, 0.85, 0.58, white(), { r: 0.03 }));
      const door = cyl(0.17, 0.17, 0.03, mat('#9aa3ad', { rough: 0.2, metal: 0.4 }));
      door.rotation.x = Math.PI / 2;
      door.position.set(0, 0.4, 0.29);
      g.add(door, at(box(0.5, 0.08, 0.01, dark(), { r: 0 }), 0, 0.72, 0.29));
      led = new THREE.Vector3(0.18, 0.76, 0.3);
      size = [0.7, 0.95, 0.7];
      break;
    }
    case 'printer': {
      // A 3D printer: a frame, a bed and a print head.
      const frame = mat('#2c2f36', { rough: 0.4, metal: 0.3 });
      for (const x of [-0.19, 0.19]) for (const z of [-0.19, 0.19]) g.add(at(box(0.025, 0.45, 0.025, frame, { r: 0 }), x, 0, z));
      g.add(at(box(0.42, 0.03, 0.42, frame, { r: 0.005 }), 0, 0.45, 0), at(box(0.42, 0.04, 0.42, frame, { r: 0.005 }), 0, 0, 0));
      g.add(at(box(0.32, 0.01, 0.32, mat('#3d4452', { rough: 0.3 }), { r: 0 }), 0, 0.1, 0), at(box(0.06, 0.06, 0.06, mat('#c9ccd2', { rough: 0.4 })), 0, 0.3, 0));
      led = new THREE.Vector3(0.15, 0.06, 0.215);
      size = [0.5, 0.55, 0.5];
      break;
    }
    case 'meter': {
      g.add(at(box(0.16, 0.2, 0.05, mat('#d9dbe0', { rough: 0.5 }), { r: 0.01 }), 0, -0.1, 0), at(box(0.1, 0.04, 0.002, mat('#20242c'), { r: 0 }), 0, 0.03 - 0.02, 0.026));
      led = new THREE.Vector3(0.05, -0.05, 0.027);
      break;
    }
    default: {
      g.add(at(box(0.07, 0.07, 0.025, white(), { r: 0.012 }), 0, -0.035, 0));
      led = new THREE.Vector3(0, 0, 0.014);
    }
  }
  return { group: g, led, size };
}

export class SensorUnit {
  constructor(cfg) {
    this.cfg = cfg;
    this.id = cfg.id;
    this.group = new THREE.Group();
    this.group.position.set(cfg.pos[0], cfg.y, cfg.pos[1]);
    this.group.rotation.y = THREE.MathUtils.degToRad(cfg.rot || 0);

    const { group, led, size } = model(cfg.type);
    group.traverse((o) => { if (o.isMesh) { o.castShadow = cfg.type === 'appliance' || cfg.type === 'printer' || cfg.type === 'vacuum'; o.receiveShadow = true; } });
    this.body = group;
    this.group.add(group);

    this.color = new THREE.Color(SENSOR_COLORS[cfg.type] || SENSOR_COLORS.generic);
    this.ledMat = new THREE.MeshStandardMaterial({ color: '#111318', emissive: QUIET.clone(), emissiveIntensity: 0.6, roughness: 0.3 });
    this.led = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), this.ledMat);
    this.led.position.copy(led);
    // A halo, so a small sensor can be found from across the home.
    this.haloMat = new THREE.SpriteMaterial({ map: haloTexture(), color: QUIET.clone(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 });
    this.halo = new THREE.Sprite(this.haloMat);
    this.halo.position.copy(led);
    this.halo.scale.setScalar(0.14);
    this.group.add(this.led, this.halo);

    this.hit = new THREE.Mesh(new THREE.BoxGeometry(...size.map((s) => Math.max(s, 0.3))), new THREE.MeshBasicMaterial());
    this.hit.position.y = cfg.type === 'appliance' || cfg.type === 'printer' || cfg.type === 'vacuum' ? size[1] / 2 : 0;
    this.hit.visible = false;
    this.hit.userData = { kind: 'sensor', id: cfg.id };
    this.group.add(this.hit);

    this.glow = 0;
    this.goal = 0;
    this.tint = QUIET.clone();
    this.tintGoal = QUIET.clone();
    this.clock = 0;
    this.hover = 0;
    this.hoverGoal = 0;
    // A vacuum that is out cleaning drives round in front of its dock.
    this.drive = 0;
  }

  anchor(out) {
    return out.set(this.led.position.x, this.led.position.y + 0.12, this.led.position.z).applyMatrix4(this.group.matrixWorld);
  }

  apply(state, { instant = false } = {}) {
    this.active = Boolean(state?.active);
    this.online = state?.online !== false;
    this.goal = !this.online ? 0.15 : this.active ? 1 : 0.35;
    this.tintGoal.copy(!this.online ? OFFLINE : this.active ? this.color : QUIET);
    if (instant) { this.glow = this.goal; this.tint.copy(this.tintGoal); }
  }

  update(dt) {
    this.glow += (this.goal - this.glow) * (1 - Math.exp(-dt * 6));
    if (Math.abs(this.goal - this.glow) < 0.002) this.glow = this.goal;
    this.tint.lerp(this.tintGoal, 1 - Math.exp(-dt * 6));
    this.hover += (this.hoverGoal - this.hover) * (1 - Math.exp(-dt * 14));
    this.clock += dt;
    const pulse = this.active ? 0.8 + Math.sin(this.clock * 3) * 0.2 : 1;
    this.ledMat.emissive.copy(this.tint);
    this.ledMat.emissiveIntensity = 0.4 + this.glow * 2.6 * pulse;
    this.haloMat.color.copy(this.tint);
    this.haloMat.opacity = (0.15 + this.glow * 0.55) * pulse;
    this.halo.scale.setScalar(0.22 + this.glow * 0.3 + this.hover * 0.12);
    this.body.scale.setScalar(1 + this.hover * 0.06);

    let moving = false;
    if (this.cfg.type === 'vacuum') {
      const target = this.active ? 1 : 0;
      this.drive += (target - this.drive) * (1 - Math.exp(-dt * 1.5));
      if (Math.abs(target - this.drive) < 0.002) this.drive = target;
      const r = 0.6 * this.drive;
      const a = this.clock * 0.6;
      this.body.position.set(Math.sin(a) * r, 0, (1 - Math.cos(a)) * r * 0.8);
      this.led.position.set(this.body.position.x, 0.1, this.body.position.z - 0.03);
      this.halo.position.copy(this.led.position);
      moving = this.drive > 0.002;
    }
    return this.active || moving || Math.abs(this.goal - this.glow) > 0.002 || Math.abs(this.hoverGoal - this.hover) > 0.004;
  }
}

let halo = null;
function haloTexture() {
  if (halo) return halo;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  halo = new THREE.CanvasTexture(c);
  return halo;
}
