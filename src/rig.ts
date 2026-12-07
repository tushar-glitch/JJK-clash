// The base skeleton every fighter shares. Used by the placeholder model in-game
// and by tools/make-bbmodel.ts to produce assets/fighters/base/base.bbmodel.
// Units are Blockbench pixels (16 = 1 metre). The fighter faces +z, its left is +x.
export type V3 = [number, number, number];
export interface Part { bone: string; parent: string | null; pivot: V3; from: V3; to: V3 }

export const RIG: Part[] = [
  { bone: 'body', parent: null, pivot: [0, 12, 0], from: [-4, 12, -2.5], to: [4, 22, 2.5] },
  { bone: 'head', parent: 'body', pivot: [0, 22, 0], from: [-4, 22, -4], to: [4, 30, 4] },
  { bone: 'arm_l', parent: 'body', pivot: [5.5, 21, 0], from: [4, 10, -1.5], to: [7, 21, 1.5] },
  { bone: 'arm_r', parent: 'body', pivot: [-5.5, 21, 0], from: [-7, 10, -1.5], to: [-4, 21, 1.5] },
  { bone: 'leg_l', parent: null, pivot: [2, 12, 0], from: [0.25, 0, -2], to: [4, 12, 2] },
  { bone: 'leg_r', parent: null, pivot: [-2, 12, 0], from: [-4, 0, -2], to: [-0.25, 12, 2] },
];
