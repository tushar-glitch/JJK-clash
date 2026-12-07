import stats from '../assets/fighters/base/stats.json';
import moves from '../assets/fighters/base/moves.json';
import { createState, step, DT, FPS, type FighterDef } from './sim/sim.ts';
import { readInput } from './input.ts';
import { createRenderer } from './render.ts';

const base = { stats, moves } as FighterDef;
const defs = [base, base];
const view = createRenderer(document.getElementById('game')!);

addEventListener('keydown', e => {
  if (e.code === 'KeyC') view.toggleCamera();
  if (e.code === 'Backquote') view.toggleDebug();
});

const $ = (q: string) => document.querySelector<HTMLElement>(q)!;
const hud = {
  hp: [$('.p1 .hp div'), $('.p2 .hp div')],
  en: [$('.p1 .en div'), $('.p2 .en div')],
  timer: $('#timer'), banner: $('#banner'),
};

let state = createState(defs);
let overFrames = 0; // frames since the round ended
let acc = 0, last = performance.now();

function frame(now: number) {
  const dt = Math.min(now - last, 250) / 1000;
  last = now;
  acc += dt;
  // ponytail: no render interpolation; motion can look slightly uneven on non-60Hz screens.
  while (acc >= DT) {
    const cam = view.basis();
    state = step(state, [readInput(0, cam), readInput(1, cam)], defs);
    acc -= DT;
    if (state.winner !== null && ++overFrames > 3 * FPS) { state = createState(defs); overFrames = 0; }
  }
  view.render(state, defs, dt);

  state.fighters.forEach((f, i) => {
    hud.hp[i].style.width = `${(f.hp / defs[i].stats.hp) * 100}%`;
    hud.en[i].style.width = `${(f.energy / defs[i].stats.maxEnergy) * 100}%`;
  });
  hud.timer.textContent = String(Math.ceil(state.timer / FPS));
  hud.banner.textContent = state.winner === null ? (state.tick < FPS ? 'FIGHT!' : '')
    : state.winner === 2 ? 'DRAW' : `PLAYER ${state.winner + 1} WINS`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
