import * as THREE from 'three';
import { RIG } from './rig.ts';
import { ARENA_RADIUS, hitboxCenter, isGrounded, type Fighter, type FighterDef, type State } from './sim/sim.ts';
import type { Basis } from './input.ts';

// Draws whatever the sim says. Nothing here affects the fight.
// The fighters are a placeholder built from RIG; your Blockbench models replace them later.

type Rot = [number, number, number];
// Attack poses: bone rotations (radians) at full extension. Blended in over startup, out over recovery.
const POSES: Record<string, Record<string, Rot>> = {
  jab: { arm_l: [-1.6, 0, 0], body: [0, -0.3, 0] },
  cross: { arm_r: [-1.6, 0, 0], body: [0, 0.35, 0] },
  kick: { leg_r: [-1.5, 0, 0], body: [-0.3, 0, 0], arm_l: [-0.8, 0, 0] },
  uppercut: { arm_r: [-2.9, 0, 0], body: [-0.25, 0, 0], leg_l: [0.4, 0, 0] },
  blast: { arm_l: [-1.57, 0, -0.15], arm_r: [-1.57, 0, 0.15], body: [0.15, 0, 0] },
};

interface View { root: THREE.Group; model: THREE.Group; bones: Record<string, THREE.Group>; mats: THREE.MeshLambertMaterial[]; hitbox: THREE.Mesh; hurtbox: THREE.Mesh }

export function createRenderer(container: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#87a8c8');
  scene.fog = new THREE.Fog('#87a8c8', 30, 70);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  camera.position.set(-8, 4, 0); // start on the side where player 1 is on the left

  scene.add(new THREE.HemisphereLight('#dfeeff', '#4a4038', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 2);
  sun.position.set(8, 15, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
  scene.add(sun);

  // Arena: checker floor, ring edge, a few blocks outside for a sense of space.
  const tex = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: 2, height: 2 }));
  const g = (tex.image as HTMLCanvasElement).getContext('2d')!;
  g.fillStyle = '#6d8f5a'; g.fillRect(0, 0, 2, 2);
  g.fillStyle = '#62834f'; g.fillRect(0, 0, 1, 1); g.fillRect(1, 1, 1, 1);
  tex.magFilter = THREE.NearestFilter; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(40, 40);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshLambertMaterial({ map: tex }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(floor);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ARENA_RADIUS, 0.08, 6, 96), new THREE.MeshBasicMaterial({ color: '#f3e7b3' }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
  scene.add(ring);
  const stone = new THREE.MeshLambertMaterial({ color: '#8a8f99' });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, h = 2 + (i % 3) * 1.5;
    const block = new THREE.Mesh(new THREE.BoxGeometry(1.5, h, 1.5), stone);
    block.position.set(Math.cos(a) * (ARENA_RADIUS + 3), h / 2, Math.sin(a) * (ARENA_RADIUS + 3));
    block.castShadow = block.receiveShadow = true;
    scene.add(block);
  }

  const views = ['#3f6fd8', '#d84a3f'].map(c => makeFighter(c, scene));
  const shots: THREE.Mesh[] = [];
  const shotGeo = new THREE.SphereGeometry(1, 12, 8);
  const shotMat = new THREE.MeshBasicMaterial({ color: '#9fe8ff' });

  let behind = false, debug = false;
  const lookAt = new THREE.Vector3();

  function resize() {
    renderer.setSize(container.clientWidth, container.clientHeight);
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  function render(s: State, defs: FighterDef[], dt: number) {
    s.fighters.forEach((f, i) => pose(views[i], f, defs[i], s.tick, debug));

    while (shots.length < s.projectiles.length) { const m = new THREE.Mesh(shotGeo, shotMat); scene.add(m); shots.push(m); }
    shots.forEach((m, i) => {
      const p = s.projectiles[i];
      m.visible = !!p;
      if (p) { m.position.set(p.pos.x, p.pos.y, p.pos.z); m.scale.setScalar(defs[p.owner].moves[p.move].projectile!.radius); }
    });

    // Camera. Shared: from the side, framing both fighters. Behind: over player 1's shoulder.
    const [a, b] = s.fighters;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, sep = Math.hypot(dx, dz) || 1;
    const ux = dx / sep, uz = dz / sep;
    const want = new THREE.Vector3(), target = new THREE.Vector3();
    if (behind) {
      want.set(a.pos.x - ux * 4.5 - uz * 1, a.pos.y + 2.6, a.pos.z - uz * 4.5 + ux * 1);
      target.set(b.pos.x, b.pos.y + 1, b.pos.z);
    } else {
      // Stay on whichever side of the fighters the camera is already on, so it never flips.
      const px = -uz, pz = ux;
      const mx = (a.pos.x + b.pos.x) / 2, mz = (a.pos.z + b.pos.z) / 2;
      const side = (camera.position.x - mx) * px + (camera.position.z - mz) * pz >= 0 ? 1 : -1;
      const dist = Math.max(6, sep * 0.9 + 3.5);
      want.set(mx + px * side * dist, 2.4 + sep * 0.15 + (a.pos.y + b.pos.y) / 4, mz + pz * side * dist);
      target.set(mx, 1 + (a.pos.y + b.pos.y) / 2, mz);
    }
    const k = 1 - Math.exp(-dt * 6);
    camera.position.lerp(want, k);
    lookAt.lerp(target, k);
    camera.lookAt(lookAt);
    renderer.render(scene, camera);
  }

  /** Which way "up" and "right" on screen point on the ground. */
  function basis(): Basis {
    const f = new THREE.Vector3();
    camera.getWorldDirection(f);
    const l = Math.hypot(f.x, f.z) || 1;
    return { fx: f.x / l, fz: f.z / l, rx: -f.z / l, rz: f.x / l };
  }

  return {
    render, basis,
    toggleCamera: () => { behind = !behind; },
    toggleDebug: () => { debug = !debug; },
  };
}

function makeFighter(color: string, scene: THREE.Scene): View {
  const root = new THREE.Group(), model = new THREE.Group();
  root.add(model);
  scene.add(root);
  const colors: Record<string, string> = { head: '#e8c09a', body: color, arm_l: color, arm_r: color, leg_l: '#2b2f3a', leg_r: '#2b2f3a' };
  const bones: Record<string, THREE.Group> = {}, mats: THREE.MeshLambertMaterial[] = [];
  for (const p of RIG) {
    const bone = new THREE.Group();
    const parent = p.parent ? RIG.find(q => q.bone === p.parent)!.pivot : [0, 0, 0];
    bone.position.set((p.pivot[0] - parent[0]) / 16, (p.pivot[1] - parent[1]) / 16, (p.pivot[2] - parent[2]) / 16);
    const mat = new THREE.MeshLambertMaterial({ color: colors[p.bone] });
    mats.push(mat);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry((p.to[0] - p.from[0]) / 16, (p.to[1] - p.from[1]) / 16, (p.to[2] - p.from[2]) / 16), mat);
    mesh.position.set(((p.from[0] + p.to[0]) / 2 - p.pivot[0]) / 16, ((p.from[1] + p.to[1]) / 2 - p.pivot[1]) / 16, ((p.from[2] + p.to[2]) / 2 - p.pivot[2]) / 16);
    mesh.castShadow = true;
    bone.add(mesh);
    (p.parent ? bones[p.parent] : model).add(bone);
    bones[p.bone] = bone;
  }
  // Eyes, so you can tell which way it faces.
  const eye = new THREE.MeshBasicMaterial({ color: '#111' });
  for (const x of [-0.1, 0.1]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.02), eye);
    e.position.set(x, 0.3, 0.255);
    bones.head.add(e);
  }
  const wire = (color: string) => new THREE.MeshBasicMaterial({ color, wireframe: true });
  const hitbox = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), wire('#ff3030'));
  const hurtbox = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 12), wire('#30ff60'));
  scene.add(hitbox, hurtbox);
  return { root, model, bones, mats, hitbox, hurtbox };
}

function pose(v: View, f: Fighter, def: FighterDef, tick: number, debug: boolean) {
  const t = tick / 60;
  v.root.position.set(f.pos.x, f.pos.y, f.pos.z);
  v.root.rotation.y = f.yaw;
  for (const b of Object.values(v.bones)) b.rotation.set(0, 0, 0);
  v.model.rotation.set(0, 0, 0);
  v.model.position.set(0, 0, 0);
  const set = (bone: string, x: number, y = 0, z = 0) => v.bones[bone].rotation.set(x, y, z);

  switch (f.action) {
    case 'idle':
      set('arm_l', -0.6, 0, -0.1); set('arm_r', -0.6, 0, 0.1);
      set('body', Math.sin(t * 3) * 0.03);
      break;
    case 'walk': {
      const sw = Math.sin(t * 11) * 0.7;
      set('leg_l', sw); set('leg_r', -sw); set('arm_l', -sw * 0.8); set('arm_r', sw * 0.8);
      break;
    }
    case 'jump':
      set('leg_l', -0.9); set('leg_r', 0.3); set('arm_l', -0.4, 0, -0.4); set('arm_r', -0.4, 0, 0.4);
      break;
    case 'dash':
      set('body', 0.45); set('arm_l', 0.9); set('arm_r', 0.9); set('leg_r', 0.5);
      break;
    case 'block':
    case 'blockstun':
      set('arm_l', -1.9, 0, -0.5); set('arm_r', -1.9, 0, 0.5);
      set('body', f.action === 'blockstun' ? -0.15 : 0.1);
      break;
    case 'hitstun':
      set('body', -0.4); set('head', -0.3); set('arm_l', 0.5, 0, 0.4); set('arm_r', 0.5, 0, -0.4);
      if (!isGrounded(f)) { set('leg_l', -0.5); set('leg_r', -0.2); }
      break;
    case 'ko':
      v.model.rotation.x = -Math.PI / 2;
      v.model.position.set(0, 0.25, 0);
      break;
    case 'attack': {
      const m = def.moves[f.move];
      const k = f.frame < m.startup ? f.frame / m.startup
        : f.frame < m.startup + m.active ? 1
        : 1 - (f.frame - m.startup - m.active) / m.recovery;
      for (const [bone, r] of Object.entries(POSES[m.anim] ?? {})) set(bone, r[0] * k, r[1] * k, r[2] * k);
      break;
    }
  }

  const flash = f.action === 'hitstun' && f.frame < 4 ? 0.8 : 0;
  for (const m of v.mats) m.emissive.setScalar(flash);

  // Debug view (` key): red = active hitbox, green = hurtbox.
  const st = def.stats;
  v.hurtbox.visible = debug;
  v.hurtbox.position.set(f.pos.x, f.pos.y + st.hurtHeight / 2, f.pos.z);
  v.hurtbox.scale.set(st.hurtRadius, st.hurtHeight, st.hurtRadius);
  const m = f.action === 'attack' ? def.moves[f.move] : null;
  const active = !!m?.hitbox && f.frame >= m.startup && f.frame < m.startup + m.active;
  v.hitbox.visible = debug && active;
  if (active) {
    const c = hitboxCenter(f, m!.hitbox!);
    v.hitbox.position.set(c.x, c.y, c.z);
    v.hitbox.scale.setScalar(m!.hitbox!.radius);
  }
}
