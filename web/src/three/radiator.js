// A panel radiator low on its wall, with a thermostatic valve on one end. It glows warm while it
// heats, and the valve's ring shows how far it is open. Same interface as ACUnit (world.js).
import * as THREE from 'three';
import { box, cyl, mat, at } from './kit.js';
import { MODE_COLORS } from './ac.js';

const WALL_ROT = { north: 0, south: Math.PI, west: Math.PI / 2, east: -Math.PI / 2 };
const WIDTH = 0.8;
const HEIGHT = 0.5;
const DEPTH = 0.09;
const FINS = 14;
const HOT = new THREE.Color(MODE_COLORS.heat);
const WINDOW_OPEN = new THREE.Color('#62b6ff');

export class RadiatorUnit {
  constructor(cfg) {
    this.cfg = cfg;
    this.id = cfg.id;

    this.group = new THREE.Group();
    this.group.position.set(cfg.pos[0], cfg.y, cfg.pos[1]);
    this.group.rotation.y = WALL_ROT[cfg.wall];

    const body = new THREE.Group();
    body.position.z = 0.1 + 0.035 + DEPTH / 2; // a hand's breadth off the inner face of the wall
    // The steel panel warms up from white to a glow: its own material, not the shared one.
    this.steel = new THREE.MeshStandardMaterial({ color: '#f1f2f4', roughness: 0.4, metalness: 0.1, emissive: '#000000' });
    body.add(at(box(WIDTH, HEIGHT, DEPTH, this.steel, { r: 0.012 }), 0, 0, 0));
    // Vertical convector fins on the room side.
    const fin = mat('#dfe2e7', { rough: 0.45 });
    for (let i = 0; i < FINS; i++) {
      const x = -WIDTH / 2 + 0.04 + (i * (WIDTH - 0.08)) / (FINS - 1);
      body.add(at(box(0.018, HEIGHT - 0.06, 0.012, fin, { r: 0 }), x, 0.03, DEPTH / 2 + 0.004));
    }
    // Top grille.
    body.add(at(box(WIDTH - 0.02, 0.006, DEPTH - 0.02, mat('#c9ccd2', { rough: 0.5 }), { r: 0 }), 0, HEIGHT, 0));

    // The valve: a white head with a ring that lights up as it opens.
    const valve = new THREE.Group();
    valve.position.set(WIDTH / 2 + 0.05, 0.02, 0);
    const pipe = cyl(0.012, 0.012, 0.09, mat('#c4c7cc', { rough: 0.3, metal: 0.6 }));
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(-0.045, 0.05, 0);
    const head = cyl(0.032, 0.032, 0.11, mat('#f7f7f8', { rough: 0.35 }));
    head.position.y = 0.05;
    this.ringMat = new THREE.MeshStandardMaterial({ color: '#30343c', emissive: '#000000', roughness: 0.4 });
    const ring = cyl(0.0335, 0.0335, 0.012, this.ringMat);
    ring.position.y = 0.12;
    valve.add(pipe, head, ring);
    body.add(valve);

    body.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(body);
    this.body = body;

    // Warm light on the wall above it and the floor in front while it heats.
    this.wash = new THREE.PointLight(0xffffff, 0, 2.6, 2);
    this.wash.position.set(0, HEIGHT + 0.25, 0.45);
    this.group.add(this.wash);

    this.hit = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 0.3, HEIGHT + 0.2, 0.5), new THREE.MeshBasicMaterial());
    this.hit.position.set(0.05, HEIGHT / 2, 0.3);
    this.hit.visible = false;
    this.hit.userData = { kind: 'ac', id: cfg.id };
    this.group.add(this.hit);

    this.power = 0;     // 0..1, how hot it looks
    this.goal = 0;
    this.open = 0;      // 0..1, the valve ring
    this.openGoal = 0;
    this.ring = HOT.clone();
    this.ringGoal = HOT.clone();
    this.clock = 0;
    this.hover = 0;
    this.hoverGoal = 0;
  }

  anchor(out) {
    return out.set(0, HEIGHT + 0.1, 0.25).applyMatrix4(this.group.matrixWorld);
  }

  apply(state, { instant = false } = {}) {
    const heating = state.on && !state.idle && !state.window;
    this.goal = heating ? 1 : state.on ? 0.12 : 0;
    // Without a reading, a radiator that heats shows its valve half open.
    this.openGoal = !state.on ? 0 : state.window ? 1 : state.valve != null ? state.valve / 100 : heating ? 0.5 : 0.08;
    this.ringGoal.copy(state.window ? WINDOW_OPEN : HOT);
    if (instant) { this.power = this.goal; this.open = this.openGoal; this.ring.copy(this.ringGoal); }
  }

  update(dt) {
    // Radiators warm up slowly and cool down slower still.
    const rate = this.goal > this.power ? 1.2 : 0.6;
    this.power += (this.goal - this.power) * (1 - Math.exp(-dt * rate));
    if (Math.abs(this.goal - this.power) < 0.002) this.power = this.goal;
    this.open += (this.openGoal - this.open) * (1 - Math.exp(-dt * 4));
    if (Math.abs(this.openGoal - this.open) < 0.002) this.open = this.openGoal;
    this.ring.lerp(this.ringGoal, 1 - Math.exp(-dt * 5));
    this.hover += (this.hoverGoal - this.hover) * (1 - Math.exp(-dt * 14));
    this.clock += dt;

    // A slow breathing glow, so a heating radiator reads as alive.
    const breathe = this.power > 0.5 ? 0.9 + Math.sin(this.clock * 1.4) * 0.1 : 1;
    this.steel.emissive.copy(HOT);
    this.steel.emissiveIntensity = this.power * 0.35 * breathe;
    this.ringMat.emissive.copy(this.ring);
    this.ringMat.emissiveIntensity = 0.3 + this.open * 2.7;
    this.wash.color.copy(HOT);
    this.wash.intensity = this.power * 1.1 * breathe;
    this.body.scale.setScalar(1 + this.hover * 0.05);

    const heating = this.power > 0.5;
    return heating || this.goal !== this.power || this.openGoal !== this.open || Math.abs(this.hoverGoal - this.hover) > 0.004;
  }
}
