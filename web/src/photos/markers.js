// The photo walk's pins in the 3D model: a numbered ring on the floor with an arrow pointing the
// way to take the photo. The pin to take now pulses orange, taken ones are green.
import * as THREE from 'three';

const COLORS = { todo: '#c8d2ea', now: '#ff9a3c', done: '#5fe08a', skipped: '#7d869c' };

function label(text) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(12,16,28,0.86)';
  g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.fill();
  g.lineWidth = 8; g.strokeStyle = '#ffffff'; g.stroke();
  g.fillStyle = '#ffffff';
  g.font = `bold ${text.length > 2 ? 44 : 58}px system-ui, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, toneMapped: false }));
  sprite.scale.setScalar(0.42);
  sprite.renderOrder = 10;
  return sprite;
}

function arrowShape() {
  const s = new THREE.Shape();
  s.moveTo(-0.06, 0.28); s.lineTo(0.06, 0.28); s.lineTo(0.06, 0.78); s.lineTo(0.17, 0.78);
  s.lineTo(0, 1.05); s.lineTo(-0.17, 0.78); s.lineTo(-0.06, 0.78); s.closePath();
  const geo = new THREE.ShapeGeometry(s);
  geo.rotateX(-Math.PI / 2); // lie flat, pointing towards -z ...
  geo.rotateY(Math.PI);      // ... then towards +z, the pin's own "forward"
  return geo;
}

export function createMarkers(world, pins) {
  const ringGeo = new THREE.RingGeometry(0.17, 0.24, 40).rotateX(-Math.PI / 2);
  const arrowGeo = arrowShape();
  const items = pins.map((pin, i) => {
    const group = new THREE.Group();
    group.position.set(pin.pos[0], 0.02, pin.pos[1]);
    const mat = new THREE.MeshBasicMaterial({ color: COLORS.todo, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, mat);
    const arrow = new THREE.Mesh(arrowGeo, mat);
    arrow.rotation.y = (pin.yaw * Math.PI) / 180;
    const tag = label(String(i + 1));
    tag.position.y = 0.55;
    group.add(ring, arrow, tag);
    group.renderOrder = 9;
    const remove = world.addToLevel(pin.level, group);
    return { pin, group, mat, ring, arrow, tag, remove };
  });

  let current = -1;
  let clock = 0;
  const animate = (dt) => {
    if (current < 0) return false;
    clock += dt;
    const it = items[current];
    const s = 1 + Math.sin(clock * 4) * 0.12;
    it.ring.scale.setScalar(s);
    return true;
  };
  const stopAnimating = world.addToLevel(pins[0]?.level, new THREE.Group(), animate);

  return {
    /** `state(pin)` → 'todo' | 'done' | 'skipped'; `now` is the index of the pin to take now. */
    update(state, now) {
      current = now;
      items.forEach((it, i) => {
        const s = i === now ? 'now' : state(it.pin);
        it.mat.color.set(COLORS[s]);
        it.mat.opacity = s === 'skipped' ? 0.5 : 0.95;
        it.ring.scale.setScalar(1);
        it.tag.visible = i === now; // one number on screen: the spot to go to
        it.group.scale.setScalar(i === now ? 1.25 : 1);
      });
      world.wake(3);
    },
    dispose() { for (const it of items) it.remove(); stopAnimating(); },
  };
}
