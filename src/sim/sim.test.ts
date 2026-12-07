// Run: npm test
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { B, createState, step, NO_INPUT, type FighterDef, type Input, type State } from './sim.ts';

const load = (f: string) => JSON.parse(readFileSync(new URL(`../../assets/fighters/base/${f}`, import.meta.url), 'utf8'));
const def: FighterDef = { stats: load('stats.json'), moves: load('moves.json') };
const defs = [def, def];

// P1 starts at z=-3 facing P2 at z=+3: walking forward is +z.
function run(script: (t: number) => Input[], frames: number, from = createState(defs)): State {
  let s = from;
  for (let t = 0; t < frames; t++) s = step(s, script(t), defs);
  return s;
}
const walkIn = (t: number): Input => t < 60 ? { mx: 0, mz: 100, buttons: 0 } : NO_INPUT;
const tap = (t: number, at: number, b: number) => (t === at ? b : 0);

// A jab after closing the distance lands.
let s = run(t => [{ ...walkIn(t), buttons: tap(t, 70, B.light) }, NO_INPUT], 100);
assert.equal(s.fighters[1].hp, 150 - 4, 'jab should hit');

// The same jab into a holding block does no damage.
s = run(t => [{ ...walkIn(t), buttons: tap(t, 70, B.light) }, { mx: 0, mz: 0, buttons: B.block }], 100);
assert.equal(s.fighters[1].hp, 150, 'blocked jab should do no damage');

// Jab -> cross -> kick chain by mashing light.
s = run(t => [{ ...walkIn(t), buttons: t >= 70 && t <= 100 && t % 4 === 0 ? B.light : 0 }, NO_INPUT], 140);
assert.equal(s.fighters[1].hp, 150 - 4 - 5 - 8, 'light chain should combo');

// The projectile travels across the arena and hits.
s = run(t => [{ mx: 0, mz: 0, buttons: tap(t, 5, B.special) }, NO_INPUT], 120);
assert.equal(s.fighters[1].hp, 150 - 10, 'blast should hit');

// Same inputs, same result (required for rollback netcode later).
const mash = (t: number): Input[] => [
  { mx: Math.round(Math.sin(t) * 100), mz: 100, buttons: (t * 7) % 64 },
  { mx: -100, mz: Math.round(Math.cos(t) * 100), buttons: (t * 13) % 64 },
];
assert.deepEqual(run(mash, 600), run(mash, 600), 'simulation must be deterministic');

console.log('sim ok');
