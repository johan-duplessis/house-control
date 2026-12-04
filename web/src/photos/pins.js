// Where to stand and which way to point the phone, for a photo walk through the home: two opposite
// corners of every room looking across it (all four in a big room, one in a very small one), and
// one shot in front of every radiator and AC. Positions are plan metres, `dir` a unit vector on
// the floor and `yaw` the same direction in degrees (0 = towards +z, 90 = towards +x).

const INSET = 0.45;          // how far out of the corner to stand
const SMALL = 4;             // m²: one shot covers a room this size
const BIG = 18;              // m²: four corners for a room this size
const DEVICE_DISTANCE = 1.6; // m in front of a radiator or AC

const NORMAL = { north: [0, 1], south: [0, -1], west: [1, 0], east: [-1, 0] };

const yawOf = ([dx, dz]) => Math.round((Math.atan2(dx, dz) * 180) / Math.PI);
const unit = ([dx, dz]) => { const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
const round = (v) => Math.round(v * 100) / 100;

export function photoPins(config) {
  const pins = [];
  for (const room of config.rooms) {
    const { x, z, w, d } = room;
    const i = Math.min(INSET, w / 4, d / 4);
    const area = w * d;
    const corners = {
      nw: [x + i, z + i], se: [x + w - i, z + d - i], ne: [x + w - i, z + i], sw: [x + i, z + d - i],
    };
    const opposite = { nw: 'se', se: 'nw', ne: 'sw', sw: 'ne' };
    const which = area < SMALL ? ['nw'] : area >= BIG ? ['nw', 'se', 'ne', 'sw'] : ['nw', 'se'];
    which.forEach((c, n) => {
      const pos = corners[c];
      const to = corners[opposite[c]];
      const dir = unit([to[0] - pos[0], to[1] - pos[1]]);
      pins.push({
        id: `${room.id}.${c}`, kind: 'corner', room: room.id, roomName: room.name, level: room.level,
        pos: pos.map(round), dir: dir.map(round), yaw: yawOf(dir),
        step: n + 1, steps: which.length,
      });
    });
    for (const dev of config.acs.filter((a) => a.room === room.id)) {
      const n = NORMAL[dev.wall] || [0, 1];
      // In front of it, but never out of its room.
      const pos = [
        Math.min(x + w - i, Math.max(x + i, dev.pos[0] + n[0] * Math.min(DEVICE_DISTANCE, w - 2 * i))),
        Math.min(z + d - i, Math.max(z + i, dev.pos[1] + n[1] * Math.min(DEVICE_DISTANCE, d - 2 * i))),
      ];
      const dir = unit([dev.pos[0] - pos[0], dev.pos[1] - pos[1]]);
      pins.push({
        id: `${dev.id}.front`, kind: 'device', device: dev.id, deviceName: dev.name, radiator: dev.type === 'radiator',
        room: room.id, roomName: room.name, level: room.level,
        pos: pos.map(round), dir: dir.map(round), yaw: yawOf(dir),
      });
    }
  }
  return pins;
}
