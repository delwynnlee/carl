/**
 * Floor One — the single source of truth for the playable floor.
 *
 * The ASCII map below stores every wall, doorway, prop footprint and spawn
 * point. Meshes (src/view/world.ts) and collision / path-finding (this file)
 * are both generated from it, so any opening you can see is an opening Carl
 * and Donut can walk through.
 *
 * One character is one tile; one tile is one world unit.
 * +x runs east (screen right), +z runs south (toward the camera).
 */

export interface Vec2 {
  x: number;
  z: number;
}

/** World-space rectangle, half-open: x0 <= x < x1, z0 <= z < z1. */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/*
 * Legend
 *   #  wall                      .  floor
 *   =  stairwell grate (gate)    S  down staircase (walkable)
 *   R  card reader post          C  Carl spawn        D  Donut spawn
 *   M  Mordecai                  T  guild desk
 *   c  service counter           K  press console (on the counter)
 *   P  sorting pad (walkable)    F  foreman's post
 *   X  crate stack
 */
// prettier-ignore
const MAP: readonly string[] = [
  //         1111111111222222222233333333334444444444555555555566666
  // 234567890123456789012345678901234567890123456789012345678901234
  '                  ###########                                     ', //  0
  '                  #..SSSSS..#                                     ', //  1
  '                  #..SSSSS..#                                     ', //  2
  '                  #..SSSSS..#                                     ', //  3
  '                  #.........#                                     ', //  4
  '                  #.........#                                     ', //  5
  '                  #.........#                                     ', //  6
  '               #######===#######                                  ', //  7
  ' ############# #.........R.....#                                  ', //  8
  ' #...........# #...............#                                  ', //  9
  ' #...........# #...............#           ###################### ', // 10
  ' #.TTT.......###...............#########   #XX.....c..........XX# ', // 11
  ' #.....................C...............#   #X......c............# ', // 12
  ' #..M...................D..............#   #.......c............# ', // 13
  ' #.....................................#   #.......c............# ', // 14
  ' #...........###...............#####...#   #........PPP.........# ', // 15
  ' #...........# #...............#   #...#   #........PPP.....F...# ', // 16
  ' #...........# #...............#   #...#   #........PPP.........# ', // 17
  ' ############# #...............#   #...#####.......K............# ', // 18
  '               #################   #...............c............# ', // 19
  '                                   #...............c............# ', // 20
  '                                   #...............c............# ', // 21
  '                                   #########.......c.....XX.....# ', // 22
  '                                           #.......c............# ', // 23
  '                                           #......Xc...........X# ', // 24
  '                                           #X.....Xc..........XX# ', // 25
  '                                           ###################### ', // 26
];

export type TileKind =
  | 'void'
  | 'wall'
  | 'floor'
  | 'gate'
  | 'stairs'
  | 'pad'
  | 'counter'
  | 'console'
  | 'crate'
  | 'reader'
  | 'desk'
  | 'npc';

const KIND: Record<string, TileKind> = {
  ' ': 'void',
  '#': 'wall',
  '.': 'floor',
  '=': 'gate',
  S: 'stairs',
  P: 'pad',
  c: 'counter',
  K: 'console',
  X: 'crate',
  R: 'reader',
  T: 'desk',
  M: 'npc',
  C: 'floor',
  D: 'floor',
  F: 'floor',
};

/** Tiles that always block movement. The gate blocks until it is opened. */
const SOLID: ReadonlySet<TileKind> = new Set<TileKind>([
  'void',
  'wall',
  'counter',
  'console',
  'crate',
  'reader',
  'desk',
  'npc',
]);

export const WIDTH = MAP[0].length;
export const HEIGHT = MAP.length;

for (const row of MAP) {
  if (row.length !== WIDTH) throw new Error('Floor map rows must all be the same width');
}

export function tileKind(tx: number, tz: number): TileKind {
  if (tz < 0 || tz >= HEIGHT || tx < 0 || tx >= WIDTH) return 'void';
  return KIND[MAP[tz][tx]] ?? 'void';
}

export function isSolidTile(tx: number, tz: number, gateOpen: boolean): boolean {
  const kind = tileKind(tx, tz);
  if (kind === 'gate') return !gateOpen;
  return SOLID.has(kind);
}

function findMarker(ch: string): Vec2 {
  for (let z = 0; z < HEIGHT; z++) {
    const x = MAP[z].indexOf(ch);
    if (x >= 0) return { x: x + 0.5, z: z + 0.5 };
  }
  throw new Error(`Floor map is missing marker "${ch}"`);
}

function boundsOf(ch: string): Rect {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (let z = 0; z < HEIGHT; z++) {
    for (let x = 0; x < WIDTH; x++) {
      if (MAP[z][x] !== ch) continue;
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x + 1);
      z1 = Math.max(z1, z + 1);
    }
  }
  if (!Number.isFinite(x0)) throw new Error(`Floor map is missing area "${ch}"`);
  return { x0, z0, x1, z1 };
}

export type RegionId = 'stairwell' | 'landing' | 'guild' | 'corridor' | 'mailroom';

export interface Region {
  id: RegionId;
  name: string;
  rect: Rect;
}

export interface Doorway {
  id: 'guildDoor' | 'eastDoor' | 'mailDoor' | 'grate' | 'counterGap';
  /** Footprint of the opening inside the wall line. */
  rect: Rect;
  /** Direction of travel through the opening. */
  axis: 'ew' | 'ns';
  sign: string;
}

const pad = boundsOf('P');
const stairs = boundsOf('S');
const gate = boundsOf('=');

export const floor = {
  width: WIDTH,
  height: HEIGHT,
  map: MAP,

  /** Named areas, checked in order. Used for the HUD, audio and AI leashes. */
  regions: [
    { id: 'stairwell', name: 'Down Stairwell', rect: { x0: 18, z0: 0, x1: 29, z1: 7 } },
    { id: 'guild', name: 'Tutorial Guild — Safe Room', rect: { x0: 1, z0: 8, x1: 14.5, z1: 19 } },
    { id: 'landing', name: 'Entry Landing', rect: { x0: 14.5, z0: 7, x1: 31.5, z1: 20 } },
    { id: 'corridor', name: 'Mail Corridor', rect: { x0: 31.5, z0: 11, x1: 44, z1: 23 } },
    { id: 'mailroom', name: 'Goblin Mailroom', rect: { x0: 44, z0: 10, x1: 65, z1: 27 } },
  ] as Region[],

  doorways: [
    { id: 'guildDoor', rect: { x0: 13, z0: 12, x1: 16, z1: 15 }, axis: 'ew', sign: 'TUTORIAL GUILD' },
    { id: 'eastDoor', rect: { x0: 31, z0: 12, x1: 32, z1: 15 }, axis: 'ew', sign: 'MAILROOM' },
    { id: 'mailDoor', rect: { x0: 43, z0: 19, x1: 44, z1: 22 }, axis: 'ew', sign: 'GOBLIN MAIL' },
    { id: 'grate', rect: gate, axis: 'ns', sign: 'STAIRS DOWN' },
    { id: 'counterGap', rect: { x0: 51, z0: 15, x1: 52, z1: 18 }, axis: 'ew', sign: 'STAFF ONLY' },
  ] as Doorway[],

  /** Gameplay trigger volumes. */
  triggers: {
    /** Crossing this wakes the mailroom: demo stamp, then the foreman. */
    mailroomEntry: { x0: 44.4, z0: 10, x1: 65, z1: 27 } as Rect,
    /** Stepping past the opened grate starts the descent. */
    stairThreshold: { x0: 18, z0: 0, x1: 29, z1: 6.9 } as Rect,
    /** The foreman's leash: he stops chasing once Carl leaves this. */
    foremanLeash: { x0: 43, z0: 10, x1: 65, z1: 27 } as Rect,
  },

  spawns: {
    carl: findMarker('C'),
    donut: findMarker('D'),
    foreman: findMarker('F'),
    mordecai: findMarker('M'),
  },

  reader: findMarker('R'),
  console: findMarker('K'),
  pad,
  stairs,
  gate,
  /** Where the sorting bell hangs: over the mailroom door. */
  bell: { x: 43.5, z: 20.5 } as Vec2,
  /** The stairwell's steady green lamp. */
  stairLamp: { x: 23.5, z: 4.6 } as Vec2,

  /** Scripted marks for the descent. */
  ending: {
    carlWait: { x: 23.0, z: 5.5 } as Vec2,
    donutWait: { x: 24.3, z: 5.9 } as Vec2,
    carlBottom: { x: 23.0, z: 0.75 } as Vec2,
    donutBottom: { x: 24.3, z: 0.95 } as Vec2,
  },

  /** How far the staircase drops over its run (world units). */
  stairDrop: 2.7,
} as const;

export function inRect(p: Vec2, r: Rect, grow = 0): boolean {
  return p.x >= r.x0 - grow && p.x < r.x1 + grow && p.z >= r.z0 - grow && p.z < r.z1 + grow;
}

export function rectCenter(r: Rect): Vec2 {
  return { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
}

export function regionAt(p: Vec2): Region | null {
  for (const region of floor.regions) {
    if (inRect(p, region.rect)) return region;
  }
  return null;
}

/** Ground height: zero everywhere except on the descending staircase. */
export function heightAt(p: Vec2): number {
  const s = floor.stairs;
  if (p.x < s.x0 || p.x >= s.x1 || p.z >= s.z1) return 0;
  const run = s.z1 - s.z0;
  const t = Math.min(1, Math.max(0, (s.z1 - p.z) / run));
  return -t * floor.stairDrop;
}

/** Pushes a circle out of any solid tile it overlaps. Returns true on contact. */
export function resolveCircle(p: Vec2, radius: number, gateOpen: boolean): boolean {
  let touched = false;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    const tx0 = Math.floor(p.x - radius);
    const tx1 = Math.floor(p.x + radius);
    const tz0 = Math.floor(p.z - radius);
    const tz1 = Math.floor(p.z + radius);
    for (let tz = tz0; tz <= tz1; tz++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!isSolidTile(tx, tz, gateOpen)) continue;
        const cx = Math.min(Math.max(p.x, tx), tx + 1);
        const cz = Math.min(Math.max(p.z, tz), tz + 1);
        let dx = p.x - cx;
        let dz = p.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2);
          const push = radius - d;
          p.x += (dx / d) * push;
          p.z += (dz / d) * push;
        } else {
          // Centre is inside the tile: leave through the nearest face.
          const left = p.x - tx;
          const right = tx + 1 - p.x;
          const up = p.z - tz;
          const down = tz + 1 - p.z;
          const m = Math.min(left, right, up, down);
          dx = m === left ? -(left + radius) : m === right ? right + radius : 0;
          dz = dx !== 0 ? 0 : m === up ? -(up + radius) : down + radius;
          p.x += dx;
          p.z += dz;
        }
        touched = true;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return touched;
}

/**
 * Moves a circle by (dx, dz), sliding along walls. Returns true if it touched
 * anything solid on the way.
 */
export function moveCircle(p: Vec2, dx: number, dz: number, radius: number, gateOpen: boolean): boolean {
  const dist = Math.hypot(dx, dz);
  if (dist === 0) return false;
  const steps = Math.max(1, Math.ceil(dist / 0.2));
  let touched = false;
  for (let i = 0; i < steps; i++) {
    p.x += dx / steps;
    p.z += dz / steps;
    if (resolveCircle(p, radius, gateOpen)) touched = true;
  }
  return touched;
}

function circleBlocked(x: number, z: number, radius: number, gateOpen: boolean): boolean {
  const tx0 = Math.floor(x - radius);
  const tx1 = Math.floor(x + radius);
  const tz0 = Math.floor(z - radius);
  const tz1 = Math.floor(z + radius);
  for (let tz = tz0; tz <= tz1; tz++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      if (!isSolidTile(tx, tz, gateOpen)) continue;
      const cx = Math.min(Math.max(x, tx), tx + 1);
      const cz = Math.min(Math.max(z, tz), tz + 1);
      const ddx = x - cx;
      const ddz = z - cz;
      if (ddx * ddx + ddz * ddz < radius * radius) return true;
    }
  }
  return false;
}

/** True if a circle of this radius can slide straight from a to b. */
export function lineClear(a: Vec2, b: Vec2, radius: number, gateOpen: boolean): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(dist / 0.2));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (circleBlocked(a.x + dx * t, a.z + dz * t, radius, gateOpen)) return false;
  }
  return true;
}

/** How far a circle can travel from p along dir before touching something solid. */
export function castCircle(p: Vec2, dir: Vec2, radius: number, max: number, gateOpen: boolean): number {
  const step = 0.1;
  for (let d = step; d <= max; d += step) {
    if (circleBlocked(p.x + dir.x * d, p.z + dir.z * d, radius, gateOpen)) return d - step;
  }
  return max;
}

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

function nearestOpenTile(p: Vec2, gateOpen: boolean): [number, number] | null {
  const tx = Math.floor(p.x);
  const tz = Math.floor(p.z);
  if (!isSolidTile(tx, tz, gateOpen)) return [tx, tz];
  let best: [number, number] | null = null;
  let bestD = Infinity;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (isSolidTile(tx + dx, tz + dz, gateOpen)) continue;
      const d = Math.hypot(tx + dx + 0.5 - p.x, tz + dz + 0.5 - p.z);
      if (d < bestD) {
        bestD = d;
        best = [tx + dx, tz + dz];
      }
    }
  }
  return best;
}

/**
 * Breadth-first route across open tiles. Returns tile centres from the first
 * step after `from` through to the goal tile, or an empty list if unreachable.
 */
export function findPath(from: Vec2, to: Vec2, gateOpen: boolean): Vec2[] {
  const start = nearestOpenTile(from, gateOpen);
  const goal = nearestOpenTile(to, gateOpen);
  if (!start || !goal) return [];
  const startIdx = start[1] * WIDTH + start[0];
  const goalIdx = goal[1] * WIDTH + goal[0];
  if (startIdx === goalIdx) return [{ x: to.x, z: to.z }];

  const prev = new Int32Array(WIDTH * HEIGHT).fill(-1);
  const queue = new Int32Array(WIDTH * HEIGHT);
  let head = 0;
  let tail = 0;
  queue[tail++] = startIdx;
  prev[startIdx] = startIdx;
  while (head < tail) {
    const idx = queue[head++];
    if (idx === goalIdx) break;
    const tx = idx % WIDTH;
    const tz = (idx - tx) / WIDTH;
    for (const [dx, dz] of NEIGHBOURS) {
      const nx = tx + dx;
      const nz = tz + dz;
      if (isSolidTile(nx, nz, gateOpen)) continue;
      const nIdx = nz * WIDTH + nx;
      if (prev[nIdx] !== -1) continue;
      prev[nIdx] = idx;
      queue[tail++] = nIdx;
    }
  }
  if (prev[goalIdx] === -1) return [];

  const path: Vec2[] = [];
  for (let idx = goalIdx; idx !== startIdx; idx = prev[idx]) {
    const tx = idx % WIDTH;
    path.push({ x: tx + 0.5, z: (idx - tx) / WIDTH + 0.5 });
  }
  path.reverse();
  path[path.length - 1] = { x: to.x, z: to.z };
  return path;
}
