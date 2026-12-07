// The fight rules. Pure and deterministic: step(state, inputs, defs) -> next state.
// No rendering, no clocks, no randomness, so it can later run the CPU opponent
// and rollback netcode, and be tested in plain Node.
// Units: metres, seconds; timings in frames at 60 per second.

export const FPS = 60;
export const DT = 1 / FPS;
export const ROUND_FRAMES = 99 * FPS;
export const ARENA_RADIUS = 14;
const BUFFER_FRAMES = 8; // a button pressed slightly early still comes out

export const B = { jump: 1, dash: 2, light: 4, heavy: 8, special: 16, block: 32 } as const;
export type Button = 'light' | 'heavy' | 'special';
const ATTACK_BUTTONS: Button[] = ['special', 'heavy', 'light'];

/** One player's controls for one frame. mx/mz: world-space move direction, integers -100..100. */
export interface Input { mx: number; mz: number; buttons: number }
export const NO_INPUT: Input = { mx: 0, mz: 0, buttons: 0 };

export interface Hitbox { forward: number; up: number; radius: number }
export interface ProjectileDef { speed: number; radius: number; life: number; homing: number; up: number }
export interface MoveDef {
  button: Button;
  starter?: boolean; // can be started from neutral (otherwise only via cancelInto)
  anim: string;
  startup: number; active: number; recovery: number;
  damage: number; hitstun: number; blockstun: number;
  knockback: number; launch?: number; lunge?: number;
  energyCost?: number;
  hitbox?: Hitbox;
  projectile?: ProjectileDef;
  cancelInto?: string[]; // moves this one can chain into after it connects
}
export interface Stats {
  hp: number; maxEnergy: number; startEnergy: number; energyRegen: number;
  walkSpeed: number; jumpVelocity: number; gravity: number; airControl: number;
  dashSpeed: number; dashFrames: number; dashRecovery: number;
  hurtRadius: number; hurtHeight: number; pushRadius: number;
}
export interface FighterDef { stats: Stats; moves: Record<string, MoveDef> }

export type Action = 'idle' | 'walk' | 'jump' | 'dash' | 'block' | 'attack' | 'hitstun' | 'blockstun' | 'ko';
export interface Vec3 { x: number; y: number; z: number }
export interface Fighter {
  pos: Vec3; vel: Vec3; yaw: number;
  hp: number; energy: number;
  action: Action; frame: number; stun: number;
  move: string; moveHit: boolean;
  dashX: number; dashZ: number;
  buffer: Button | null; bufferAge: number;
  prevButtons: number;
}
export interface Projectile { owner: number; move: string; pos: Vec3; dir: Vec3; life: number }
/** winner: null while fighting, 0 or 1 for a player, 2 for a draw. */
export interface State { tick: number; timer: number; fighters: Fighter[]; projectiles: Projectile[]; winner: number | null }

export function createState(defs: FighterDef[]): State {
  const fighter = (z: number, def: FighterDef): Fighter => ({
    pos: { x: 0, y: 0, z }, vel: { x: 0, y: 0, z: 0 }, yaw: z < 0 ? 0 : Math.PI,
    hp: def.stats.hp, energy: def.stats.startEnergy,
    action: 'idle', frame: 0, stun: 0, move: '', moveHit: false,
    dashX: 0, dashZ: 0, buffer: null, bufferAge: 0, prevButtons: 0,
  });
  return { tick: 0, timer: ROUND_FRAMES, fighters: [fighter(-3, defs[0]), fighter(3, defs[1])], projectiles: [], winner: null };
}

export const isGrounded = (f: Fighter) => f.pos.y <= 0 && f.vel.y <= 0;
export const moveTotal = (m: MoveDef) => m.startup + m.active + m.recovery;

export function step(prev: State, inputs: Input[], defs: FighterDef[]): State {
  const s = structuredClone(prev);
  s.tick++;
  const live = s.winner === null;
  for (let i = 0; i < 2; i++) updateFighter(s, i, live ? inputs[i] : NO_INPUT, defs[i]);
  pushApart(s.fighters, defs);

  // Collect every hit first, then apply, so both fighters can trade on the same frame.
  const hits: { attacker: number; move: string; fromX: number; fromZ: number }[] = [];
  for (let i = 0; i < 2; i++) {
    const f = s.fighters[i], o = s.fighters[1 - i];
    if (f.action !== 'attack' || f.moveHit) continue;
    const m = defs[i].moves[f.move];
    if (!m.hitbox || f.frame < m.startup || f.frame >= m.startup + m.active) continue;
    const c = hitboxCenter(f, m.hitbox);
    if (touches(c, m.hitbox.radius, o, defs[1 - i].stats)) {
      f.moveHit = true;
      hits.push({ attacker: i, move: f.move, fromX: f.pos.x, fromZ: f.pos.z });
    }
  }
  s.projectiles = s.projectiles.filter(p => {
    const def = defs[p.owner].moves[p.move].projectile!;
    const target = s.fighters[1 - p.owner];
    // Steer toward the target's chest.
    const tx = target.pos.x - p.pos.x, ty = target.pos.y + 1.1 - p.pos.y, tz = target.pos.z - p.pos.z;
    const tl = Math.hypot(tx, ty, tz) || 1, h = def.homing * DT;
    const dx = p.dir.x + (tx / tl) * h, dy = p.dir.y + (ty / tl) * h, dz = p.dir.z + (tz / tl) * h;
    const dl = Math.hypot(dx, dy, dz) || 1;
    p.dir = { x: dx / dl, y: dy / dl, z: dz / dl };
    p.pos.x += p.dir.x * def.speed * DT; p.pos.y += p.dir.y * def.speed * DT; p.pos.z += p.dir.z * def.speed * DT;
    if (touches(p.pos, def.radius, target, defs[1 - p.owner].stats) && target.action !== 'ko') {
      hits.push({ attacker: p.owner, move: p.move, fromX: p.pos.x - p.dir.x, fromZ: p.pos.z - p.dir.z });
      return false;
    }
    return --p.life > 0 && p.pos.y > 0;
  });
  for (const h of hits) applyHit(s, h.attacker, defs[h.attacker].moves[h.move], h.fromX, h.fromZ, defs);

  if (s.winner === null && --s.timer <= 0) {
    const [a, b] = s.fighters.map((f, i) => f.hp / defs[i].stats.hp);
    s.winner = a > b ? 0 : b > a ? 1 : 2;
  }
  return s;
}

function updateFighter(s: State, i: number, input: Input, def: FighterDef) {
  const f = s.fighters[i], o = s.fighters[1 - i], st = def.stats;
  const grounded = isGrounded(f);

  // Lock-on: always face the opponent, except once an attack has committed
  // (so sidestepping a slow attack makes it miss).
  const committed = f.action === 'attack' && f.frame >= def.moves[f.move].startup;
  if (f.action !== 'ko' && !committed) f.yaw = Math.atan2(o.pos.x - f.pos.x, o.pos.z - f.pos.z);

  const pressed = input.buttons & ~f.prevButtons;
  f.prevButtons = input.buttons;
  for (const b of ATTACK_BUTTONS) if (pressed & B[b]) { f.buffer = b; f.bufferAge = 0; break; }
  if (f.buffer && ++f.bufferAge > BUFFER_FRAMES) f.buffer = null;

  let mx = input.mx / 100, mz = input.mz / 100;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  f.energy = Math.min(st.maxEnergy, f.energy + st.energyRegen * DT);

  switch (f.action) {
    case 'ko':
      if (grounded) { f.vel.x *= 0.85; f.vel.z *= 0.85; }
      break;
    case 'hitstun':
    case 'blockstun':
      if (grounded) { f.vel.x *= 0.85; f.vel.z *= 0.85; }
      if (++f.frame >= f.stun && grounded) f.action = 'idle';
      break;
    case 'dash': {
      f.frame++;
      const speed = f.frame <= st.dashFrames ? st.dashSpeed : 0;
      f.vel.x = f.dashX * speed; f.vel.z = f.dashZ * speed;
      if (f.frame >= st.dashFrames + st.dashRecovery) f.action = 'idle';
      break;
    }
    case 'attack': {
      const m = def.moves[f.move];
      f.frame++;
      if (grounded) {
        const lunge = m.lunge && f.frame < m.startup + m.active ? m.lunge : 0;
        f.vel.x = Math.sin(f.yaw) * lunge; f.vel.z = Math.cos(f.yaw) * lunge;
      }
      if (m.projectile && f.frame === m.startup) {
        const p = m.projectile, sx = Math.sin(f.yaw), sz = Math.cos(f.yaw);
        s.projectiles.push({
          owner: i, move: f.move, life: p.life,
          pos: { x: f.pos.x + sx * 0.6, y: f.pos.y + p.up, z: f.pos.z + sz * 0.6 },
          dir: { x: sx, y: 0, z: sz },
        });
      }
      if (f.moveHit && f.buffer && f.frame >= m.startup) {
        const next = m.cancelInto?.find(id => def.moves[id].button === f.buffer && affordable(f, def.moves[id]));
        if (next) { startMove(f, next, def); break; }
      }
      if (f.frame >= moveTotal(m)) f.action = grounded ? 'idle' : 'jump';
      break;
    }
    default: { // idle, walk, jump, block: free to act
      if (f.buffer) {
        const id = Object.keys(def.moves).find(k => def.moves[k].starter && def.moves[k].button === f.buffer && affordable(f, def.moves[k]));
        if (id) { startMove(f, id, def); break; }
      }
      if (!grounded) { // steer in the air
        f.vel.x += (mx * st.walkSpeed - f.vel.x) * st.airControl;
        f.vel.z += (mz * st.walkSpeed - f.vel.z) * st.airControl;
        break;
      }
      if (pressed & B.dash) {
        f.action = 'dash'; f.frame = 0;
        if (len > 0) { f.dashX = mx / Math.hypot(mx, mz); f.dashZ = mz / Math.hypot(mx, mz); }
        else { f.dashX = Math.sin(f.yaw); f.dashZ = Math.cos(f.yaw); }
      } else if (pressed & B.jump) {
        f.action = 'jump';
        f.vel.x = mx * st.walkSpeed; f.vel.z = mz * st.walkSpeed; f.vel.y = st.jumpVelocity;
      } else if (input.buttons & B.block) {
        f.action = 'block'; f.vel.x = 0; f.vel.z = 0;
      } else {
        f.action = len > 0 ? 'walk' : 'idle';
        f.vel.x = mx * st.walkSpeed; f.vel.z = mz * st.walkSpeed;
      }
    }
  }

  // Physics.
  if (f.pos.y > 0 || f.vel.y > 0) f.vel.y -= st.gravity * DT;
  f.pos.x += f.vel.x * DT; f.pos.y += f.vel.y * DT; f.pos.z += f.vel.z * DT;
  if (f.pos.y <= 0) {
    f.pos.y = 0;
    if (f.vel.y < 0) f.vel.y = 0;
    if (f.action === 'jump') f.action = 'idle';
  }
  const r = Math.hypot(f.pos.x, f.pos.z), max = ARENA_RADIUS - st.pushRadius;
  if (r > max) { f.pos.x *= max / r; f.pos.z *= max / r; }
}

/** Fighters can't stand inside each other. */
function pushApart(fs: Fighter[], defs: FighterDef[]) {
  const [a, b] = fs;
  if (Math.abs(a.pos.y - b.pos.y) > 1.5) return; // one is jumping over the other
  const min = defs[0].stats.pushRadius + defs[1].stats.pushRadius;
  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz);
  if (d >= min) return;
  const nx = d > 0 ? dx / d : 1, nz = d > 0 ? dz / d : 0, push = (min - d) / 2;
  a.pos.x -= nx * push; a.pos.z -= nz * push;
  b.pos.x += nx * push; b.pos.z += nz * push;
}

const affordable =(f: Fighter, m: MoveDef) => f.energy >= (m.energyCost ?? 0);

function startMove(f: Fighter, id: string, def: FighterDef) {
  f.action = 'attack'; f.move = id; f.frame = 0; f.moveHit = false; f.buffer = null;
  f.energy -= def.moves[id].energyCost ?? 0;
}

export function hitboxCenter(f: Fighter, h: Hitbox): Vec3 {
  return { x: f.pos.x + Math.sin(f.yaw) * h.forward, y: f.pos.y + h.up, z: f.pos.z + Math.cos(f.yaw) * h.forward };
}

/** Sphere (c, radius) vs the target's hurtbox, an upright cylinder. */
function touches(c: Vec3, radius: number, t: Fighter, st: Stats): boolean {
  const horiz = Math.max(0, Math.hypot(c.x - t.pos.x, c.z - t.pos.z) - st.hurtRadius);
  const vert = c.y < t.pos.y ? t.pos.y - c.y : c.y > t.pos.y + st.hurtHeight ? c.y - t.pos.y - st.hurtHeight : 0;
  return Math.hypot(horiz, vert) <= radius;
}

function applyHit(s: State, attacker: number, m: MoveDef, fromX: number, fromZ: number, defs: FighterDef[]) {
  const a = s.fighters[attacker], t = s.fighters[1 - attacker];
  const ast = defs[attacker].stats, tst = defs[1 - attacker].stats;
  if (t.action === 'ko') return;
  let nx = t.pos.x - fromX, nz = t.pos.z - fromZ;
  const nl = Math.hypot(nx, nz);
  if (nl > 0) { nx /= nl; nz /= nl; } else { nx = Math.sin(a.yaw); nz = Math.cos(a.yaw); }

  const blocked = (t.action === 'block' || t.action === 'blockstun') && isGrounded(t);
  t.frame = 0;
  if (blocked) {
    t.action = 'blockstun'; t.stun = m.blockstun;
    t.vel.x = nx * m.knockback * 0.5; t.vel.z = nz * m.knockback * 0.5;
    a.energy = Math.min(ast.maxEnergy, a.energy + m.damage * 0.2);
    t.energy = Math.min(tst.maxEnergy, t.energy + m.damage * 0.3);
    return;
  }
  t.hp = Math.max(0, t.hp - m.damage);
  t.action = 'hitstun'; t.stun = m.hitstun;
  t.vel.x = nx * m.knockback; t.vel.z = nz * m.knockback;
  t.vel.y = m.launch ?? (t.pos.y > 0 ? 2 : 0); // keep airborne victims juggled a little
  a.energy = Math.min(ast.maxEnergy, a.energy + m.damage * 0.6);
  t.energy = Math.min(tst.maxEnergy, t.energy + m.damage * 0.3);
  if (t.hp === 0) {
    t.action = 'ko'; t.vel.y = Math.max(t.vel.y, 5);
    s.winner = s.winner === null ? attacker : s.winner === attacker ? attacker : 2;
  }
}
