# Fight

3D blocky arena fighter. Three.js + TypeScript, desktop app via Electron.

## Run

```
npm run app     # build and open the desktop window
npm run dev     # browser version at http://localhost:5173, reloads on save
npm test        # combat-rule checks
```

## Controls

| | Player 1 | Player 2 | Gamepad |
|---|---|---|---|
| Move | WASD | Arrows | Left stick |
| Jump | Space | Enter | A |
| Dash | Left Shift | Right Shift | LB / RB |
| Light (chains) | F | `.` | X |
| Heavy (launcher) | G | `/` | Y |
| Special (energy blast) | H | `;` | B |
| Block (hold) | R | `'` | LT / RT |

`C` switches camera (side view / behind player 1). `` ` `` shows hitboxes (red) and hurtboxes (green).

Movement follows the screen: up = away from the camera. Combos: light, light, light, then special; or heavy, then special.

## Where things live

```
assets/fighters/base/
  base.bbmodel   starting model for your characters: open in Blockbench
  stats.json     movement and health: speed, jump, gravity, dash, hp, energy
  moves.json     every move: timing in frames (60 = 1 second), damage, hitbox, combos
src/sim/         fight rules (no graphics)
src/render.ts    drawing, camera, placeholder animations
src/input.ts     keyboard and gamepad
src/rig.ts       the shared skeleton
```

## Blockbench rules

1. Start each character from a copy of `base.bbmodel`. Keep it a **Generic Model**.
2. **Keep the bone (group) names:** `body`, `head`, `arm_l`, `arm_r`, `leg_l`, `leg_r`. Add as many cubes inside them as you like (hair, coat, weapons). Add new bones inside them if you need extra parts.
3. The character faces **north** in Blockbench.
4. 16 Blockbench pixels = 1 metre. The base is about 1.9 m tall.
