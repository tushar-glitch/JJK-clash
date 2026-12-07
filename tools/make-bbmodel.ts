// Writes assets/fighters/base/base.bbmodel from RIG, so the Blockbench base and
// the in-game skeleton can never drift apart. Run: npm run bbmodel
import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { RIG, type V3 } from '../src/rig.ts';

// Blockbench models face north (-z); ours face +z. Turning 180° flips x and z.
const flip = (v: V3): V3 => [-v[0], v[1], -v[2]];
const box = (from: V3, to: V3): [V3, V3] => {
  const a = flip(from), b = flip(to);
  return [[Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2])], [Math.max(a[0], b[0]), b[1], Math.max(a[2], b[2])]];
};

const elements: object[] = [];
const groups: Record<string, { name: string; origin: V3; children: (string | object)[]; [k: string]: unknown }> = {};
const outliner: object[] = [];
RIG.forEach((p, i) => {
  const [from, to] = box(p.from, p.to);
  const uuid = randomUUID();
  const face = { uv: [0, 0, 0, 0] };
  elements.push({
    name: `${p.bone}_box`, type: 'cube', uuid, from, to, origin: flip(p.pivot),
    box_uv: false, rescale: false, locked: false, render_order: 'default', allow_mirror_modeling: true, autouv: 0, color: i % 8,
    faces: { north: face, east: face, south: face, west: face, up: face, down: face },
  });
  const group = {
    name: p.bone, origin: flip(p.pivot), color: 0, uuid: randomUUID(), export: true,
    mirror_uv: false, isOpen: true, locked: false, visibility: true, autouv: 0, children: [uuid],
  };
  groups[p.bone] = group;
  (p.parent ? groups[p.parent].children : outliner).push(group);
});

const model = {
  meta: { format_version: '4.5', model_format: 'free', box_uv: false },
  name: 'base', model_identifier: '', visible_box: [1, 1, 0],
  variable_placeholders: '', variable_placeholder_buttons: [], timeline_setups: [], unhandled_root_fields: {},
  resolution: { width: 64, height: 64 },
  elements, outliner, textures: [],
};
const out = new URL('../assets/fighters/base/base.bbmodel', import.meta.url);
writeFileSync(out, JSON.stringify(model, null, 2));
console.log('wrote', out.pathname);
