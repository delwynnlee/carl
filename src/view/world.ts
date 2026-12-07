/**
 * Builds the dungeon's meshes from the floor definition and animates its
 * moving parts (grate, card reader, sorting press, bell, pass) from run state.
 */
import * as THREE from 'three';
import { HEIGHT, WIDTH, floor, inRect, rectCenter, regionAt, tileKind } from '../game/floor.ts';
import type { Doorway, RegionId, TileKind } from '../game/floor.ts';
import { TUNING } from '../game/state.ts';
import type { RunState } from '../game/state.ts';
import {
  booksTexture,
  chevronTexture,
  floorMarkTexture,
  glowTexture,
  padTexture,
  pigeonholeTexture,
  rugTexture,
  signTexture,
  stampTexture,
} from './textures.ts';

export const WALL_HEIGHT = 1.7;
const LOW_WALL = 0.55;
const COUNTER_HEIGHT = 0.95;

const FLOOR_COLORS: Record<RegionId | 'none', [number, number]> = {
  landing: [0x4b5266, 0x434a5d],
  guild: [0x7d5836, 0x6f4c2d],
  corridor: [0x474a54, 0x3e4149],
  mailroom: [0x596a5e, 0x435046],
  stairwell: [0x3f5048, 0x36453e],
  none: [0x444444, 0x3c3c3c],
};

function std(color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, flatShading: true, ...extra });
}

function glow(color: number, intensity = 1.6): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.6 });
}

function isOpen(kind: TileKind): boolean {
  return kind !== 'void' && kind !== 'wall';
}

/** Walls on the camera side of a room are cut low so they never hide the floor. */
function wallHeight(tx: number, tz: number): number {
  const northOpen = isOpen(tileKind(tx, tz - 1));
  const southOpen = isOpen(tileKind(tx, tz + 1));
  return northOpen && !southOpen ? LOW_WALL : WALL_HEIGHT;
}

function doorway(id: Doorway['id']): Doorway {
  const found = floor.doorways.find((d) => d.id === id);
  if (!found) throw new Error(`Floor definition has no doorway "${id}"`);
  return found;
}

/** How each doorway in the floor definition is dressed. */
const DOOR_STYLE: Record<Doorway['id'], { color: number; lamps: boolean; flicker: boolean }> = {
  guildDoor: { color: 0xff9a3c, lamps: true, flicker: true },
  eastDoor: { color: 0xbfdcff, lamps: true, flicker: false },
  mailDoor: { color: 0xbfdcff, lamps: false, flicker: false },
  grate: { color: 0x2fe070, lamps: true, flicker: false },
  counterGap: { color: 0xff8a70, lamps: false, flicker: false },
};

function box(w: number, h: number, d: number, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export class World {
  readonly group = new THREE.Group();

  private readonly gateBars = new THREE.Group();
  private gateDrop = 0;

  private readonly readerScreen = glow(0xff3030, 2);
  private readonly readerLight = new THREE.PointLight(0xff3030, 0, 6, 2);
  private readonly holoDenied: THREE.Mesh;
  private readonly holoGranted: THREE.Mesh;
  private deniedFlash = 0;

  private readonly bellPivot = new THREE.Group();
  private bellSwing = 0;

  private readonly pressHead = new THREE.Group();
  private readonly padOutline = glow(0xffc93c, 0.8);
  private readonly padLamps = glow(0xffc93c, 1);
  private readonly consoleScreen = glow(0x58ff8a, 1.6);
  private readonly consoleBeacon = glow(0xffc93c, 1.5);
  private readonly parcel = new THREE.Group();
  private readonly parcelStamp: THREE.Mesh;
  private readonly padStamp: THREE.Mesh;
  private padStampFade = 0;

  private readonly pass = new THREE.Group();
  private readonly passCard = new THREE.Group();
  private readonly passLight = new THREE.PointLight(0xffd84a, 0, 7, 2);
  private readonly passBeam: THREE.Mesh;

  private readonly flicker: { light: THREE.PointLight; base: number; seed: number }[] = [];
  private readonly lanterns = glow(0xff9a3c, 1.0);
  private time = 0;

  constructor() {
    this.buildFloorAndWalls();
    this.buildStairs();
    this.buildGate();
    this.buildReader();
    this.holoDenied = this.buildHolo(['MAINTENANCE PASS', 'REQUIRED'], '#ff5148', 'rgba(60,6,6,0.82)');
    this.holoGranted = this.buildHolo(['ACCESS', 'GRANTED'], '#58ff8a', 'rgba(6,50,22,0.82)');
    this.holoGranted.visible = false;
    this.buildProps();
    this.buildDoorways();
    this.buildMarkings();
    this.buildSigns();
    this.buildBell();
    const stamp = this.buildPress();
    this.parcelStamp = stamp.parcelStamp;
    this.padStamp = stamp.padStamp;
    this.passBeam = this.buildPass();
    this.buildLights();
  }

  /* ---------------------------------------------------------- structure -- */

  private buildFloorAndWalls(): void {
    const floors: { x: number; z: number; color: THREE.Color }[] = [];
    const walls: { x: number; z: number; h: number }[] = [];
    const counters: { x: number; z: number }[] = [];

    for (let tz = 0; tz < HEIGHT; tz++) {
      for (let tx = 0; tx < WIDTH; tx++) {
        const kind = tileKind(tx, tz);
        if (kind === 'void') continue;
        if (kind === 'wall') {
          walls.push({ x: tx, z: tz, h: wallHeight(tx, tz) });
          continue;
        }
        if (kind === 'stairs') continue;
        const region = regionAt({ x: tx + 0.5, z: tz + 0.5 })?.id ?? 'none';
        const pair = FLOOR_COLORS[region];
        let color = new THREE.Color(pair[(tx + tz) % 2]);
        if (kind === 'gate') color = new THREE.Color(0x24272d);
        if (kind === 'pad') color = new THREE.Color(0x15171c);
        color.multiplyScalar(0.94 + Math.random() * 0.12);
        floors.push({ x: tx, z: tz, color });
        if (kind === 'counter' || kind === 'console') counters.push({ x: tx, z: tz });
      }
    }

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();

    const floorMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.97, 0.2, 0.97),
      new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }),
      floors.length,
    );
    floors.forEach((f, i) => {
      m.makeTranslation(f.x + 0.5, -0.1, f.z + 0.5);
      floorMesh.setMatrixAt(i, m);
      floorMesh.setColorAt(i, f.color);
    });
    floorMesh.receiveShadow = true;
    this.group.add(floorMesh);

    // Dark bed under everything so the grout lines and the void read as black.
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH + 40, HEIGHT + 40), new THREE.MeshBasicMaterial({ color: 0x07080b }));
    bed.rotation.x = -Math.PI / 2;
    bed.position.set(WIDTH / 2, -(floor.stairDrop + 1), HEIGHT / 2);
    this.group.add(bed);

    const wallMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, flatShading: true }),
      walls.length,
    );
    const capMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.04, 0.1, 1.04),
      new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, flatShading: true }),
      walls.length,
    );
    const wallColor = new THREE.Color();
    walls.forEach((w, i) => {
      m.compose(new THREE.Vector3(w.x + 0.5, w.h / 2, w.z + 0.5), q, new THREE.Vector3(1, w.h, 1));
      wallMesh.setMatrixAt(i, m);
      wallColor.setHex(0x2b2e3a).multiplyScalar(0.9 + Math.random() * 0.2);
      wallMesh.setColorAt(i, wallColor);
      m.makeTranslation(w.x + 0.5, w.h + 0.05, w.z + 0.5);
      capMesh.setMatrixAt(i, m);
      wallColor.setHex(0x565b6e).multiplyScalar(0.92 + Math.random() * 0.16);
      capMesh.setColorAt(i, wallColor);
    });
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    capMesh.receiveShadow = true;
    this.group.add(wallMesh, capMesh);

    // Service counter.
    const counterBase = std(0x5a3c22);
    const counterTop = std(0x9a6f40, { roughness: 0.6 });
    for (const c of counters) {
      const base = box(0.96, COUNTER_HEIGHT - 0.08, 0.96, counterBase);
      base.position.set(c.x + 0.5, (COUNTER_HEIGHT - 0.08) / 2, c.z + 0.5);
      const top = box(1.06, 0.08, 1.0, counterTop);
      top.position.set(c.x + 0.5, COUNTER_HEIGHT - 0.04, c.z + 0.5);
      this.group.add(base, top);
    }
  }

  private buildStairs(): void {
    const s = floor.stairs;
    const steps = 9;
    const run = (s.z1 - s.z0) / steps;
    const rise = floor.stairDrop / steps;
    const width = s.x1 - s.x0;
    const stone = std(0x4a5b52);
    const lip = glow(0x58ff8a, 0.55);
    for (let i = 0; i < steps; i++) {
      const top = -(i + 1) * rise;
      const depthBelow = floor.stairDrop + 0.6 + top;
      const step = box(width, depthBelow, run, stone);
      step.castShadow = false;
      step.position.set(s.x0 + width / 2, top - depthBelow / 2, s.z1 - (i + 0.5) * run);
      this.group.add(step);
      // A painted nosing on every tread keeps the staircase readable as stairs.
      const nose = new THREE.Mesh(new THREE.BoxGeometry(width, 0.03, 0.06), lip);
      nose.position.set(s.x0 + width / 2, top + 0.015, s.z1 - i * run - 0.04);
      this.group.add(nose);
    }
    const dark = new THREE.MeshBasicMaterial({ color: 0x050807, side: THREE.DoubleSide });
    const pitDepth = floor.stairDrop + 0.6;
    for (const x of [s.x0, s.x1]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(s.z1 - s.z0, pitDepth), dark);
      side.rotation.y = Math.PI / 2;
      side.position.set(x, -pitDepth / 2, (s.z0 + s.z1) / 2);
      this.group.add(side);
    }
    const back = new THREE.Mesh(new THREE.PlaneGeometry(width, pitDepth), dark);
    back.position.set(s.x0 + width / 2, -pitDepth / 2, s.z0);
    this.group.add(back);
    // Handrails either side of the stairs.
    const rail = std(0x2d3a34, { metalness: 0.4, roughness: 0.5 });
    for (const x of [s.x0 - 0.06, s.x1 + 0.06]) {
      const post = box(0.1, 0.9, 0.1, rail);
      post.position.set(x, 0.45, s.z1 - 0.1);
      const bar = box(0.08, 0.08, s.z1 - s.z0, rail);
      bar.position.set(x, 0.9, (s.z0 + s.z1) / 2);
      this.group.add(post, bar);
    }
  }

  private buildGate(): void {
    const g = floor.gate;
    const iron = std(0x1b1d22, { metalness: 0.7, roughness: 0.45 });
    const z = (g.z0 + g.z1) / 2;
    const width = g.x1 - g.x0;
    const count = 11;
    for (let i = 0; i < count; i++) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, WALL_HEIGHT, 6), iron);
      bar.position.set(g.x0 + 0.12 + (i * (width - 0.24)) / (count - 1), WALL_HEIGHT / 2, z);
      bar.castShadow = true;
      this.gateBars.add(bar);
    }
    for (const y of [0.25, 0.95, WALL_HEIGHT - 0.06]) {
      const rail = box(width, 0.09, 0.09, iron);
      rail.position.set(g.x0 + width / 2, y, z);
      this.gateBars.add(rail);
    }
    this.group.add(this.gateBars);
  }

  private buildReader(): void {
    const r = floor.reader;
    const post = box(0.26, 1.15, 0.26, std(0x2a2d35, { metalness: 0.5, roughness: 0.5 }));
    post.position.set(r.x, 0.575, r.z);
    const head = box(0.5, 0.42, 0.3, std(0x1c1e24, { metalness: 0.5, roughness: 0.5 }));
    head.position.set(r.x, 1.3, r.z);
    head.rotation.x = -0.5;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.28), this.readerScreen);
    screen.position.set(r.x, 1.34, r.z + 0.16);
    screen.rotation.x = -0.5;
    const slot = box(0.3, 0.04, 0.05, std(0x08090b));
    slot.position.set(r.x, 1.12, r.z + 0.16);
    this.readerLight.position.set(r.x, 1.8, r.z + 0.5);
    this.group.add(post, head, screen, slot, this.readerLight);
  }

  /** The reader's big floating read-out, mounted over the wall beside the grate. */
  private buildHolo(lines: string[], color: string, background: string): THREE.Mesh {
    const tex = signTexture({ lines, color, background, border: color, width: 640, height: 220 });
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.7, 1.27),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }),
    );
    mesh.position.set(floor.reader.x + 1.75, 2.45, floor.gate.z0 + 0.5);
    mesh.rotation.x = -0.6;
    this.group.add(mesh);
    return mesh;
  }

  /* -------------------------------------------------------------- props -- */

  private buildProps(): void {
    const crateA = std(0x8a6a3e);
    const crateB = std(0x74552f);
    const tape = std(0xd9c9a3);
    const deskWood = std(0x5d3f24);
    let n = 0;
    for (let tz = 0; tz < HEIGHT; tz++) {
      for (let tx = 0; tx < WIDTH; tx++) {
        const kind = tileKind(tx, tz);
        if (kind === 'crate') {
          n++;
          const big = box(0.9, 0.86, 0.9, n % 2 ? crateA : crateB);
          big.position.set(tx + 0.5, 0.43, tz + 0.5);
          big.rotation.y = (n * 0.37) % 0.3;
          const band = box(0.92, 0.1, 0.2, tape);
          band.position.set(tx + 0.5, 0.82, tz + 0.5);
          band.rotation.y = big.rotation.y;
          this.group.add(big, band);
          if (n % 3 !== 0) {
            const small = box(0.55, 0.45, 0.5, n % 2 ? crateB : crateA);
            small.position.set(tx + 0.45, 0.86 + 0.225, tz + 0.55);
            small.rotation.y = 0.5 + n;
            this.group.add(small);
          }
        } else if (kind === 'desk') {
          const body = box(0.98, 0.78, 0.9, deskWood);
          body.position.set(tx + 0.5, 0.39, tz + 0.5);
          const top = box(1.02, 0.07, 0.98, std(0x8b6238, { roughness: 0.6 }));
          top.position.set(tx + 0.5, 0.815, tz + 0.5);
          this.group.add(body, top);
        }
      }
    }

    // Guild desk dressing: ledger, kettle, and the biscuit tin.
    const papers = box(0.5, 0.03, 0.36, std(0xefe6d0));
    papers.position.set(3.6, 0.87, 11.5);
    papers.rotation.y = 0.2;
    const kettle = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), std(0x9aa3ad, { metalness: 0.7, roughness: 0.35 }));
    kettle.position.set(5.5, 0.98, 11.45);
    kettle.castShadow = true;
    const tin = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.16, 12), std(0xc0392b, { roughness: 0.5 }));
    tin.position.set(4.6, 0.93, 11.6);
    this.group.add(papers, kettle, tin);

    // Bookshelf and hearth against the guild's back wall.
    const shelf = new THREE.Mesh(
      new THREE.PlaneGeometry(4.6, 1.5),
      new THREE.MeshStandardMaterial({ map: booksTexture(), roughness: 0.9 }),
    );
    shelf.position.set(9.3, 0.82, 9.02);
    this.group.add(shelf);
    const hearth = box(1.6, 1.1, 0.3, std(0x30323a));
    hearth.position.set(7.0 - 1.9, 0.55, 9.15);
    const fire = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.6), glow(0xff8a2a, 2.4));
    fire.position.set(5.1, 0.42, 9.31);
    this.group.add(hearth, fire);

    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(4.6, 2.9),
      new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(7.4, 0.012, 13.5);
    rug.receiveShadow = true;
    this.group.add(rug);

    // Mailroom: pigeonholes on the back wall and a conveyor along the east side.
    const holes = new THREE.MeshStandardMaterial({ map: pigeonholeTexture(), roughness: 0.9 });
    const rack = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 1.55), holes);
    rack.position.set(57.2, 0.85, 11.02);
    this.group.add(rack);
    const rackLobby = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.55), holes);
    rackLobby.position.set(48.6, 0.85, 11.02);
    this.group.add(rackLobby);

    // Pneumatic mail tubes: follow them from the landing to the mailroom.
    const tube = new THREE.MeshStandardMaterial({
      color: 0x8fd6e8,
      emissive: 0x2a8fa8,
      emissiveIntensity: 0.5,
      roughness: 0.25,
      metalness: 0.2,
      transparent: true,
      opacity: 0.85,
    });
    const tubeRun = (x0: number, z0: number, x1: number, z1: number, y: number): void => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, len, 8), tube);
      mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
      mesh.rotation.z = Math.PI / 2;
      mesh.rotation.y = Math.atan2(-(z1 - z0), x1 - x0);
      this.group.add(mesh);
      for (const [jx, jz] of [
        [x0, z0],
        [x1, z1],
      ]) {
        const joint = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), std(0x6b7580, { metalness: 0.6, roughness: 0.4 }));
        joint.position.set(jx, y, jz);
        this.group.add(joint);
      }
    };
    const ty = WALL_HEIGHT + 0.28;
    tubeRun(31.5, 11.5, 39.5, 11.5, ty);
    tubeRun(39.5, 11.5, 39.5, 18.5, ty);
    tubeRun(39.5, 18.5, 43.5, 18.5, ty);
    tubeRun(43.5, 18.5, 43.5, 10.5, ty);
    tubeRun(43.5, 10.5, 53.5, 10.5, ty);

    // Wall lamps for the mailroom and corridor.
    const cool = glow(0xbfdcff, 1.0);
    for (const [lx, lz] of [
      [47.5, 10.5],
      [59.5, 10.5],
      [37.5, 11.5],
    ]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.16, 0.3), cool);
      lamp.position.set(lx, WALL_HEIGHT + 0.2, lz);
      this.group.add(lamp);
    }
  }

  /**
   * Dresses every doorway in the floor definition: a painted threshold across
   * each face of the opening, and lamps on the wall ends that frame it.
   */
  private buildDoorways(): void {
    for (const door of floor.doorways) {
      const style = DOOR_STYLE[door.id];
      const r = door.rect;
      const paint = glow(style.color, 0.55);
      const lampMat = style.flicker ? this.lanterns : glow(style.color, 1.0);
      const ew = door.axis === 'ew';
      const span = ew ? r.z1 - r.z0 : r.x1 - r.x0;
      const mid = ew ? (r.z0 + r.z1) / 2 : (r.x0 + r.x1) / 2;
      const faces = ew ? [r.x0 + 0.07, r.x1 - 0.07] : [r.z0 + 0.07, r.z1 - 0.07];
      for (const at of faces) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(ew ? 0.12 : span, 0.02, ew ? span : 0.12), paint);
        strip.position.set(ew ? at : mid, 0.012, ew ? mid : at);
        this.group.add(strip);
      }
      if (!style.lamps) continue;
      // Lamps stand on the wall tiles at either end of the opening, on both faces.
      const depth = ew ? [r.x0 + 0.5, r.x1 - 0.5] : [r.z0 + 0.5, r.z1 - 0.5];
      const ends = ew ? [r.z0 - 0.5, r.z1 + 0.5] : [r.x0 - 0.5, r.x1 + 0.5];
      const seen = new Set<string>();
      for (const along of depth) {
        for (const end of ends) {
          const x = ew ? along : end;
          const z = ew ? end : along;
          const key = `${x},${z}`;
          if (seen.has(key) || tileKind(Math.floor(x), Math.floor(z)) !== 'wall') continue;
          seen.add(key);
          const h = wallHeight(Math.floor(x), Math.floor(z));
          const top = WALL_HEIGHT + 0.3;
          if (top - h > 0.35) {
            const post = box(0.12, top - h, 0.12, std(0x2a2118));
            post.position.set(x, h + (top - h) / 2, z);
            this.group.add(post);
          }
          const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), lampMat);
          lamp.position.set(x, top + 0.13, z);
          this.group.add(lamp);
        }
      }
    }
  }

  /* ----------------------------------------------------------- markings -- */

  private decal(tex: THREE.Texture, x: number, z: number, w: number, d: number, glowAmount = 0.4, opacity = 0.92): THREE.Mesh {
    const material = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      opacity,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: glowAmount,
      roughness: 1,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.015, z);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private buildMarkings(): void {
    const green = '#63f29a';
    const amber = '#ffbf5e';
    const paper = '#e9e2cf';

    // Landing: the stairs, straight ahead through the grate.
    const gx = (floor.gate.x0 + floor.gate.x1) / 2;
    this.decal(chevronTexture(green), gx, 9.0, 2.6, 1.3, 0.7);
    this.decal(floorMarkTexture({ text: 'STAIRS', color: green, glyph: 'stairs', width: 512, height: 128 }), gx, 10.2, 3.4, 0.85, 0.6);
    const pool = this.decal(glowTexture(), gx, 9.0, 7.5, 4.6, 0.9, 0.5);
    (pool.material as THREE.MeshStandardMaterial).color.set(0x35ff7a);
    (pool.material as THREE.MeshStandardMaterial).emissive.set(0x35ff7a);

    // Landing: guild to the west, mailroom to the east.
    this.decal(floorMarkTexture({ text: 'GUILD', color: amber, glyph: 'shield', arrow: 'left' }), 18.6, 13.5, 4.2, 1.05, 0.5);
    this.decal(floorMarkTexture({ text: 'MAIL', color: paper, glyph: 'envelope', arrow: 'right' }), 28.3, 13.5, 4.2, 1.05, 0.45);
    const warm = this.decal(glowTexture(), 16.4, 13.5, 5.5, 5.5, 0.8, 0.45);
    (warm.material as THREE.MeshStandardMaterial).color.set(0xffa040);
    (warm.material as THREE.MeshStandardMaterial).emissive.set(0xffa040);

    // Corridor: both directions are painted, so the walk back reads too.
    this.decal(floorMarkTexture({ text: 'STAIRS', color: green, glyph: 'stairs', arrow: 'left' }), 34.0, 12.55, 3.6, 0.9, 0.55);
    this.decal(floorMarkTexture({ text: 'MAIL', color: paper, glyph: 'envelope', arrow: 'right' }), 34.0, 14.2, 3.2, 0.8, 0.45);
    this.decal(floorMarkTexture({ text: 'STAIRS', color: green, glyph: 'stairs', arrow: 'up' }), 37.5, 16.4, 2.8, 0.7, 0.55);
    this.decal(floorMarkTexture({ text: 'MAIL', color: paper, glyph: 'envelope', arrow: 'down' }), 37.5, 17.6, 2.8, 0.7, 0.45);
    this.decal(floorMarkTexture({ text: 'STAIRS', color: green, glyph: 'stairs', arrow: 'left' }), 41.2, 19.6, 3.4, 0.85, 0.55);
    this.decal(floorMarkTexture({ text: 'MAIL', color: paper, glyph: 'envelope', arrow: 'right' }), 41.2, 21.2, 3.0, 0.75, 0.45);

    // Guild.
    this.decal(floorMarkTexture({ text: 'SAFE ROOM', color: amber, glyph: 'shield' }), 11.2, 16.4, 3.2, 0.8, 0.45);

    // Mailroom.
    this.decal(floorMarkTexture({ text: 'QUEUE HERE', color: paper, glyph: 'envelope' }), 47.5, 20.5, 3.4, 0.85, 0.4);
    this.decal(floorMarkTexture({ text: doorway('counterGap').sign, color: '#ff8a70', arrow: 'right' }), 49.6, 16.5, 2.6, 0.65, 0.5);

    // The sorting pad: hazard border, name, target.
    const p = floor.pad;
    const centre = rectCenter(p);
    const padDecal = this.decal(padTexture(), centre.x, centre.z, p.x1 - p.x0, p.z1 - p.z0, 0.35, 1);
    (padDecal.material as THREE.MeshStandardMaterial).transparent = false;
  }

  private sign(tex: THREE.Texture, x: number, y: number, z: number, w: number, h: number, lit = true): void {
    const material = lit
      ? new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false })
      : new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(x, y, z);
    mesh.rotation.x = -0.6;
    this.group.add(mesh);
    const bracket = box(w * 0.9, 0.06, 0.06, std(0x1d1f25));
    bracket.position.set(x, y - h * 0.45, z - 0.2);
    bracket.castShadow = false;
    this.group.add(bracket);
  }

  private buildSigns(): void {
    const y = WALL_HEIGHT + 0.72;
    this.sign(
      signTexture({ lines: [doorway('grate').sign], color: '#58ff8a', background: 'rgba(5,40,20,0.85)', border: '#58ff8a', glyph: 'stairs', width: 640, height: 190 }),
      floor.gate.x0 - 2.35,
      y,
      floor.gate.z0 + 0.5,
      3.5,
      1.04,
    );
    this.sign(
      signTexture({ lines: [doorway('guildDoor').sign], color: '#ffd9a0', background: 'rgba(70,36,8,0.9)', border: '#ffb45e', glyph: 'shield', width: 640, height: 170 }),
      17.9,
      y,
      11.3,
      3.4,
      0.9,
    );
    this.sign(
      signTexture({ lines: [doorway('eastDoor').sign], color: '#f3ecd9', background: 'rgba(30,44,58,0.9)', border: '#cfe8ff', glyph: 'envelope', width: 560, height: 170 }),
      29.2,
      y,
      11.3,
      3.0,
      0.9,
    );
    this.sign(
      signTexture({ lines: [doorway('mailDoor').sign, 'SUB-BASEMENT BRANCH'], color: '#f3ecd9', background: 'rgba(40,58,44,0.92)', border: '#9ad08a', glyph: 'envelope', width: 720, height: 210 }),
      47.4,
      y + 0.15,
      10.5,
      4.2,
      1.22,
    );
    this.sign(
      signTexture({ lines: ['SAFE ROOM'], color: '#ffd9a0', background: 'rgba(70,36,8,0.9)', border: '#ffb45e', glyph: 'shield', width: 520, height: 170 }),
      7.5,
      y,
      8.5,
      3.0,
      0.9,
    );
    this.sign(
      signTexture({ lines: ['OUTBOUND SORTING'], color: '#ffd84a', background: 'rgba(40,34,6,0.9)', border: '#ffc93c', width: 600, height: 150 }),
      57.6,
      y,
      10.5,
      3.6,
      0.9,
    );
  }

  private buildBell(): void {
    const b = floor.bell;
    const iron = std(0x1d1f25, { metalness: 0.6, roughness: 0.5 });
    const post = box(0.14, 1.3, 0.14, iron);
    post.position.set(b.x, WALL_HEIGHT + 0.65, b.z - 2);
    const arm = box(0.1, 0.1, 2.1, iron);
    arm.position.set(b.x, WALL_HEIGHT + 1.25, b.z - 1);
    this.group.add(post, arm);

    this.bellPivot.position.set(b.x, WALL_HEIGHT + 1.2, b.z);
    const brass = std(0xd9a441, { metalness: 0.85, roughness: 0.3, flatShading: false });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.42, 0.55, 12, 1, true), brass);
    body.material.side = THREE.DoubleSide;
    body.position.y = -0.38;
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), brass);
    crown.position.y = -0.1;
    const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), iron);
    clapper.position.y = -0.66;
    body.castShadow = true;
    this.bellPivot.add(body, crown, clapper);
    this.group.add(this.bellPivot);
  }

  private buildPress(): { parcelStamp: THREE.Mesh; padStamp: THREE.Mesh } {
    const p = floor.pad;
    const centre = rectCenter(p);
    const w = p.x1 - p.x0;
    const d = p.z1 - p.z0;

    // Lit outline of the active area.
    const t = 0.07;
    for (const [x, z, sx, sz] of [
      [centre.x, p.z0 + t / 2, w, t],
      [centre.x, p.z1 - t / 2, w, t],
      [p.x0 + t / 2, centre.z, t, d],
      [p.x1 - t / 2, centre.z, t, d],
    ]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.05, sz), this.padOutline);
      edge.position.set(x, 0.035, z);
      this.group.add(edge);
    }
    // Corner posts with warning lamps mark it out in silhouette.
    const postMat = std(0xe2b62c);
    for (const [x, z] of [
      [p.x0, p.z0],
      [p.x1, p.z0],
      [p.x0, p.z1],
      [p.x1, p.z1],
    ]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.15, 8), postMat);
      post.position.set(x, 0.575, z);
      post.castShadow = true;
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), this.padLamps);
      lamp.position.set(x, 1.22, z);
      this.group.add(post, lamp);
    }

    // The press head: only in view while it is working.
    const iron = std(0x33373f, { metalness: 0.6, roughness: 0.45 });
    const head = box(w - 0.15, 0.8, d - 0.15, iron);
    head.position.y = 0.52;
    const rubber = box(w - 0.3, 0.12, d - 0.3, std(0xb3261e, { roughness: 0.7 }));
    rubber.position.y = 0.06;
    const band = box(w - 0.1, 0.16, d - 0.1, std(0xf2c230));
    band.position.y = 0.86;
    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 14, 12), std(0x8a9099, { metalness: 0.8, roughness: 0.3, flatShading: false }));
    piston.position.y = 7.9;
    this.pressHead.add(head, rubber, band, piston);
    this.pressHead.position.set(centre.x, 9, centre.z);
    this.pressHead.visible = false;
    this.group.add(this.pressHead);

    // Console on the counter beside the pad.
    const k = floor.console;
    const panel = box(0.7, 0.3, 0.6, std(0x23262d, { metalness: 0.4, roughness: 0.5 }));
    panel.position.set(k.x, COUNTER_HEIGHT + 0.15, k.z);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.22), this.consoleScreen);
    screen.rotation.x = -Math.PI / 2;
    screen.position.set(k.x, COUNTER_HEIGHT + 0.305, k.z - 0.12);
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.12, 12), glow(0xff3b30, 1.2));
    button.position.set(k.x, COUNTER_HEIGHT + 0.36, k.z + 0.14);
    const mast = box(0.07, 1.15, 0.07, std(0x1d1f25));
    mast.position.set(k.x + 0.3, COUNTER_HEIGHT + 0.575, k.z - 0.3);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), this.consoleBeacon);
    beacon.position.set(k.x + 0.3, COUNTER_HEIGHT + 1.22, k.z - 0.3);
    this.group.add(panel, screen, button, mast, beacon);

    // The test parcel that gets stamped when Carl first walks in.
    const paper = box(0.8, 0.5, 0.62, std(0xb08d5b));
    paper.position.y = 0.25;
    const twineA = box(0.82, 0.52, 0.06, std(0xe9e2cf));
    twineA.position.y = 0.25;
    const twineB = box(0.06, 0.52, 0.64, std(0xe9e2cf));
    twineB.position.y = 0.25;
    const stampTex = stampTexture();
    const parcelStamp = new THREE.Mesh(
      new THREE.PlaneGeometry(0.78, 0.6),
      new THREE.MeshBasicMaterial({ map: stampTex, transparent: true, toneMapped: false }),
    );
    parcelStamp.rotation.x = -Math.PI / 2;
    parcelStamp.position.y = 0.515;
    parcelStamp.visible = false;
    this.parcel.add(paper, twineA, twineB, parcelStamp);
    this.parcel.position.set(centre.x, 0, centre.z);
    this.group.add(this.parcel);

    // Ink left on the pad after a stamp.
    const padStamp = new THREE.Mesh(
      new THREE.PlaneGeometry(2.5, 2.5),
      new THREE.MeshBasicMaterial({ map: stampTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }),
    );
    padStamp.rotation.x = -Math.PI / 2;
    padStamp.position.set(centre.x, 0.03, centre.z);
    padStamp.renderOrder = 2;
    this.group.add(padStamp);
    return { parcelStamp, padStamp };
  }

  private buildPass(): THREE.Mesh {
    const card = box(0.36, 0.52, 0.03, glow(0xffd84a, 1.4));
    const stripe = box(0.37, 0.1, 0.035, std(0x1a1a1a));
    stripe.position.y = 0.12;
    const chip = box(0.12, 0.1, 0.04, std(0xf4f1ea));
    chip.position.set(-0.07, -0.1, 0);
    this.passCard.add(card, stripe, chip);
    this.passCard.position.y = 0.85;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.42, 3.4, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffd84a,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    beam.position.y = 1.7;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.52, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.9, toneMapped: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    this.passLight.position.y = 1.2;
    this.pass.add(this.passCard, beam, ring, this.passLight);
    this.pass.visible = false;
    this.group.add(this.pass);
    return beam;
  }

  private buildLights(): void {
    const add = (color: number, intensity: number, distance: number, x: number, y: number, z: number, flickers = false): THREE.PointLight => {
      const light = new THREE.PointLight(color, intensity, distance, 1.7);
      light.position.set(x, y, z);
      this.group.add(light);
      if (flickers) this.flicker.push({ light, base: intensity, seed: Math.random() * 100 });
      return light;
    };
    // The lit doorway and the safe room behind it: warm, alive.
    add(0xffa64d, 70, 15, 15.2, 2.5, 13.5, true);
    add(0xffb866, 60, 17, 7, 3.2, 13.2, true);
    // The stairwell: steady green.
    add(0x3dff86, 95, 17, floor.stairLamp.x, 3.0, floor.stairLamp.z);
    add(0x3dff86, 26, 9, floor.stairLamp.x, 2.2, floor.gate.z1 + 1.4);
    // Mailroom and corridor: cold office light.
    add(0xd6e6f5, 58, 18, 47.5, 3.6, 17.5);
    add(0xd6e6f5, 58, 18, 58, 3.6, 17.5);
    add(0xb9c8e6, 34, 13, 37.5, 2.8, 15);
    // General fill on the landing so the opening view is readable.
    add(0x9fb0e0, 34, 16, 23.5, 4, 14.5);
  }

  /* ------------------------------------------------------------ runtime -- */

  ringBell(): void {
    this.bellSwing = 1;
  }

  flashDenied(): void {
    this.deniedFlash = 0.9;
  }

  reset(): void {
    this.gateDrop = 0;
    this.deniedFlash = 0;
    this.bellSwing = 0;
    this.padStampFade = 0;
    this.gateBars.position.y = 0;
    this.gateBars.visible = true;
    this.pressHead.visible = false;
    this.parcel.visible = true;
    this.parcel.position.y = 0;
    this.parcelStamp.visible = false;
    (this.padStamp.material as THREE.MeshBasicMaterial).opacity = 0;
  }

  /** Where the bell hangs, for labels and sound. */
  bellPosition(target: THREE.Vector3): THREE.Vector3 {
    return target.set(floor.bell.x, WALL_HEIGHT + 0.8, floor.bell.z);
  }

  update(run: RunState, dt: number): void {
    this.time += dt;
    const t = this.time;

    for (const f of this.flicker) {
      f.light.intensity = f.base * (0.88 + 0.08 * Math.sin(t * 9 + f.seed) + 0.06 * Math.sin(t * 23.7 + f.seed * 2));
    }
    this.lanterns.emissiveIntensity = 0.95 + 0.12 * Math.sin(t * 9) + 0.08 * Math.sin(t * 21);

    // Grate: bars sink into the floor once the pass is swiped.
    const open = run.flags.gateOpen;
    this.gateDrop = open ? Math.min(1, this.gateDrop + dt / 0.9) : 0;
    const ease = this.gateDrop * this.gateDrop * (3 - 2 * this.gateDrop);
    this.gateBars.position.y = -ease * (WALL_HEIGHT + 0.1);
    this.gateBars.visible = this.gateDrop < 1;

    // Reader: flashes its demand until the pass is swiped, then holds green.
    this.deniedFlash = Math.max(0, this.deniedFlash - dt);
    if (open) {
      this.holoDenied.visible = false;
      this.holoGranted.visible = true;
      this.readerScreen.color.set(0x58ff8a);
      this.readerScreen.emissive.set(0x58ff8a);
      this.readerScreen.emissiveIntensity = 2;
      this.readerLight.color.set(0x58ff8a);
      this.readerLight.intensity = 10;
    } else {
      const fast = this.deniedFlash > 0;
      const on = fast ? Math.sin(t * 38) > 0 : t % 1.1 < 0.7;
      this.holoGranted.visible = false;
      this.holoDenied.visible = on;
      this.readerScreen.color.set(0xff3030);
      this.readerScreen.emissive.set(0xff3030);
      this.readerScreen.emissiveIntensity = on ? 2.4 : 0.3;
      this.readerLight.color.set(0xff3030);
      this.readerLight.intensity = on ? (fast ? 22 : 9) : 0;
    }

    // Bell.
    this.bellSwing = Math.max(0, this.bellSwing - dt / 1.6);
    this.bellPivot.rotation.x = Math.sin(t * 17) * 0.5 * this.bellSwing * this.bellSwing;

    this.updatePress(run, dt, t);
    this.updatePass(run, t);
  }

  private updatePress(run: RunState, dt: number, t: number): void {
    const press = run.press;
    const T = TUNING.press;
    const top = 9;
    const bottom = 0.03;
    let y = top;
    let visible = false;
    if (press.phase === 'dropping') {
      const k = Math.min(1, press.t / T.dropTime);
      y = top + (bottom - top) * k * k * k;
      visible = true;
    } else if (press.phase === 'down') {
      y = bottom;
      visible = true;
    } else if (press.phase === 'rising') {
      const k = Math.min(1, press.t / T.riseTime);
      y = bottom + (top - bottom) * k * k;
      visible = true;
    }
    this.pressHead.position.y = y;
    this.pressHead.visible = visible;

    // Parcel: sits on the pad, gets stamped, gets whisked up the tube.
    if (press.parcel === 'waiting') {
      this.parcel.visible = true;
      this.parcel.position.y = 0;
      this.parcel.scale.set(1, 1, 1);
      this.parcelStamp.visible = false;
    } else if (press.parcel === 'stamped') {
      this.parcel.visible = true;
      this.parcel.scale.set(1.08, 0.72, 1.08);
      this.parcelStamp.visible = true;
    } else if (this.parcel.visible) {
      this.parcel.position.y += dt * (6 + this.parcel.position.y * 9);
      if (this.parcel.position.y > 14) this.parcel.visible = false;
    }

    // Ink on the pad, fading between stamps.
    const ink = this.padStamp.material as THREE.MeshBasicMaterial;
    if (press.phase === 'down') this.padStampFade = 1;
    else this.padStampFade = Math.max(0, this.padStampFade - dt / 5);
    ink.opacity = press.phase === 'down' || press.phase === 'dropping' ? 0 : this.padStampFade * 0.8;

    // The pad's outline shows the active area: it breathes while the press is
    // armed, strobes when the foreman is standing on it, and dims while re-inking.
    const ready = press.phase === 'ready';
    const occupied = run.encounter.resolution === null && inRect(run.foreman.pos, floor.pad, 0.1);
    let level: number;
    if (!ready) level = 0.25;
    else if (occupied) level = Math.sin(t * 26) > 0 ? 4.5 : 1.2;
    else level = 1.1 + 0.7 * Math.sin(t * 3.2);
    this.padOutline.emissiveIntensity = level;
    this.padOutline.color.set(occupied && ready ? 0xffffff : 0xffc93c);
    this.padOutline.emissive.set(occupied && ready ? 0xfff2c0 : 0xffc93c);
    this.padLamps.emissiveIntensity = ready ? (occupied ? level : 1.2 + 0.8 * Math.sin(t * 3.2 + 1)) : 0.2;
    this.consoleBeacon.emissiveIntensity = ready ? (occupied ? level : 1.6) : 0.2;
    const screenColor = !ready ? 0xff5148 : occupied ? 0xffffff : 0x58ff8a;
    this.consoleScreen.color.set(screenColor);
    this.consoleScreen.emissive.set(screenColor);
  }

  private updatePass(run: RunState, t: number): void {
    const pos = run.encounter.passPos;
    const shown = pos !== null && run.time >= run.encounter.passReadyAt - 0.35;
    this.pass.visible = shown;
    if (!pos || !shown) {
      this.passLight.intensity = 0;
      return;
    }
    this.pass.position.set(pos.x, 0, pos.z);
    this.passCard.position.y = 0.85 + Math.sin(t * 2.6) * 0.1;
    this.passCard.rotation.y = t * 2.2;
    this.passLight.intensity = 16 + 5 * Math.sin(t * 4);
    (this.passBeam.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.08 * Math.sin(t * 4);
  }
}
