import { B, type Input } from './sim/sim.ts';

// Keys are physical key codes, so they work on any keyboard layout.
const KEYS = [
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', dash: 'ShiftLeft', light: 'KeyF', heavy: 'KeyG', special: 'KeyH', block: 'KeyR' },
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', jump: 'Enter', dash: 'ShiftRight', light: 'Period', heavy: 'Slash', special: 'Semicolon', block: 'Quote' },
];
// Standard gamepad layout (Xbox names): A jump, X light, Y heavy, B special, LB/RB dash, LT/RT block.
const PAD = { jump: [0], light: [2], heavy: [3], special: [1], dash: [4, 5], block: [6, 7] };

const held = new Set<string>();
const used = new Set(KEYS.flatMap(Object.values));
addEventListener('keydown', e => { if (used.has(e.code)) e.preventDefault(); held.add(e.code); });
addEventListener('keyup', e => held.delete(e.code));
addEventListener('blur', () => held.clear());

/** Camera-relative basis on the ground: f = screen-up direction, r = screen-right. */
export interface Basis { fx: number; fz: number; rx: number; rz: number }

export function readInput(player: number, cam: Basis): Input {
  const k = KEYS[player];
  const pad = navigator.getGamepads?.()[player];
  let sx = (held.has(k.right) ? 1 : 0) - (held.has(k.left) ? 1 : 0);
  let sy = (held.has(k.up) ? 1 : 0) - (held.has(k.down) ? 1 : 0);
  let buttons = 0;
  for (const name of ['jump', 'dash', 'light', 'heavy', 'special', 'block'] as const) {
    if (held.has(k[name]) || (pad && PAD[name].some(i => pad.buttons[i]?.pressed))) buttons |= B[name];
  }
  if (pad && Math.hypot(pad.axes[0], pad.axes[1]) > 0.3) { sx = pad.axes[0]; sy = -pad.axes[1]; }

  // Screen direction -> world direction, quantised to integers so the sim stays deterministic.
  const wx = cam.fx * sy + cam.rx * sx, wz = cam.fz * sy + cam.rz * sx;
  const len = Math.max(1, Math.hypot(wx, wz));
  return { mx: Math.round((wx / len) * 100), mz: Math.round((wz / len) * 100), buttons };
}
