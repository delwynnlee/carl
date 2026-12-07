/**
 * Character models, built from primitives, and their animation. Each actor is
 * posed from run state every frame; nothing here feeds back into the sim.
 */
import * as THREE from 'three';
import { heightAt } from '../game/floor.ts';
import type { Vec2 } from '../game/floor.ts';
import { TUNING } from '../game/state.ts';
import type { RunState } from '../game/state.ts';
import { boxersTexture, stampTexture } from './textures.ts';

function mat(color: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, flatShading: true, ...extra });
}

function box(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

function ball(r: number, material: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), material);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  mesh.castShadow = true;
  return mesh;
}

function cone(r: number, h: number, material: THREE.Material, x = 0, y = 0, z = 0, seg = 6): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

function cyl(rt: number, rb: number, h: number, material: THREE.Material, x = 0, y = 0, z = 0, seg = 8): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

function pivot(x: number, y: number, z: number, ...children: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (children.length > 0) g.add(...children);
  return g;
}

/** Turns toward a heading without spinning the long way round. */
function turnToward(obj: THREE.Object3D, facing: Vec2, rate: number, dt: number): void {
  const want = Math.atan2(facing.x, facing.z);
  let delta = want - obj.rotation.y;
  delta = Math.atan2(Math.sin(delta), Math.cos(delta));
  obj.rotation.y += delta * Math.min(1, rate * dt);
}

function place(obj: THREE.Object3D, pos: Vec2): void {
  obj.position.set(pos.x, heightAt(pos), pos.z);
}

/* ------------------------------------------------------------------ Carl -- */

export class CarlActor {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly torso: THREE.Group;
  private readonly head: THREE.Group;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private readonly legL: THREE.Group;
  private readonly legR: THREE.Group;
  private readonly swoosh: THREE.Mesh;
  private readonly skin = mat(0xd08a5c);
  private walk = 0;
  private fall = 0;
  private hurtT = 0;

  constructor() {
    const skin = this.skin;
    const hair = mat(0x4a2f1c);
    const boxers = new THREE.MeshStandardMaterial({ map: boxersTexture(), roughness: 0.9 });

    this.legL = pivot(0.16, 0.8, 0, box(0.21, 0.74, 0.22, skin, 0, -0.37, 0), box(0.21, 0.1, 0.34, skin, 0, -0.75, 0.07));
    this.legR = pivot(-0.16, 0.8, 0, box(0.21, 0.74, 0.22, skin, 0, -0.37, 0), box(0.21, 0.1, 0.34, skin, 0, -0.75, 0.07));

    // The torso hinges at the hips so leaning does not drag the legs along.
    const HIP = 0.8;
    const shorts = box(0.6, 0.36, 0.4, boxers, 0, 0.9 - HIP, 0);
    const chest = box(0.66, 0.6, 0.38, skin, 0, 1.36 - HIP, 0);
    const belly = box(0.56, 0.2, 0.4, skin, 0, 1.12 - HIP, 0.02);
    const chestHair = box(0.3, 0.24, 0.02, mat(0x8a6248), 0, 1.44 - HIP, 0.2);
    this.head = pivot(
      0,
      1.84 - HIP,
      0,
      box(0.36, 0.38, 0.36, skin),
      box(0.4, 0.14, 0.4, hair, 0, 0.19, -0.01),
      box(0.38, 0.17, 0.2, hair, 0, -0.13, 0.1),
      box(0.07, 0.05, 0.02, mat(0x18130f), 0.09, 0.04, 0.185),
      box(0.07, 0.05, 0.02, mat(0x18130f), -0.09, 0.04, 0.185),
      box(0.1, 0.08, 0.08, skin, 0, -0.02, 0.2),
    );
    this.armL = pivot(0.43, 1.6 - HIP, 0, box(0.18, 0.62, 0.2, skin, 0, -0.31, 0), ball(0.13, skin, 0, -0.66, 0));
    this.armR = pivot(-0.43, 1.6 - HIP, 0, box(0.18, 0.62, 0.2, skin, 0, -0.31, 0), ball(0.13, skin, 0, -0.66, 0));
    this.torso = pivot(0, HIP, 0, shorts, chest, belly, chestHair, this.head, this.armL, this.armR);

    this.swoosh = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.55, 20, 1, Math.PI / 2 - 1.1, 2.2),
      new THREE.MeshBasicMaterial({
        color: 0xfff4d6,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    // Ring lies flat with its open arc centred on +z, Carl's forward.
    this.swoosh.rotation.x = Math.PI / 2;
    this.swoosh.position.y = 1.25;

    this.body.add(this.legL, this.legR, this.torso);
    this.root.add(this.body, this.swoosh);
  }

  reset(run: RunState): void {
    this.walk = 0;
    this.fall = 0;
    this.hurtT = 0;
    this.root.rotation.y = Math.atan2(run.carl.facing.x, run.carl.facing.z);
    this.body.visible = true;
  }

  /** Starts the post-hit blink that shows Carl's grace window. */
  hurt(): void {
    this.hurtT = TUNING.carl.hurtInvuln;
  }

  update(run: RunState, dt: number): void {
    const c = run.carl;
    const T = TUNING.carl;
    place(this.root, c.pos);
    turnToward(this.root, c.facing, 18, dt);

    const dead = run.phase === 'lost' && run.loss?.cause === 'health';
    this.fall = dead ? Math.min(1, this.fall + dt / 0.45) : 0;

    const moving = c.moving && !dead;
    if (moving) this.walk += dt * 11;
    const swing = moving ? Math.sin(this.walk) : 0;
    const settle = Math.min(1, dt * 14);
    const lerp = (obj: THREE.Object3D, key: 'x' | 'y' | 'z', to: number): void => {
      obj.rotation[key] += (to - obj.rotation[key]) * settle;
    };

    let lean = 0;
    let squash = 1;
    let armR = -swing * 0.6;
    let armL = swing * 0.6;
    let twist = 0;
    let swooshAlpha = 0;

    if (c.dodgeT > 0) {
      lean = 0.75;
      squash = 0.78;
      armL = -1.1;
      armR = -1.1;
    } else if (c.punchT >= 0) {
      const p = c.punchT / T.punchTime;
      const jab = Math.sin(Math.min(1, p / 0.55) * Math.PI * 0.5) * (p > 0.55 ? 1 - (p - 0.55) / 0.45 : 1);
      armR = -Math.PI / 2 - 0.1 * jab + (1 - jab) * (Math.PI / 2 - 0.3);
      armL = -0.7;
      twist = 0.45 * jab;
      lean = 0.18 * jab;
      swooshAlpha = p < 0.6 ? 0.75 * (1 - p / 0.6) : 0;
    } else if (c.stagger > 0) {
      lean = -0.4;
      armL = -1.4;
      armR = -1.4;
    }

    lerp(this.legL, 'x', swing * 0.75);
    lerp(this.legR, 'x', -swing * 0.75);
    // Punches snap; everything else eases.
    if (c.punchT >= 0) this.armR.rotation.x = armR;
    else lerp(this.armR, 'x', armR);
    lerp(this.armL, 'x', armL);
    lerp(this.torso, 'y', -twist);
    lerp(this.torso, 'x', lean);
    this.body.scale.y += (squash - this.body.scale.y) * settle;
    this.body.position.y = moving ? Math.abs(Math.sin(this.walk)) * 0.06 : Math.sin(performance.now() / 600) * 0.012;
    this.body.rotation.x = -this.fall * (Math.PI / 2) * 0.98;
    this.body.position.z = -this.fall * 0.6;
    if (dead) this.body.position.y = this.fall * 0.18;

    const swooshMat = this.swoosh.material as THREE.MeshBasicMaterial;
    swooshMat.opacity = swooshAlpha;
    this.swoosh.visible = swooshAlpha > 0.01;

    // Flash red on the hit, then blink for the rest of the grace window.
    this.hurtT = Math.max(0, this.hurtT - dt);
    const reeling = c.stagger > 0;
    this.skin.emissive.setHex(reeling ? 0xff2a1a : 0x000000);
    this.skin.emissiveIntensity = reeling ? 0.9 : 0;
    this.body.visible = dead || reeling || this.hurtT <= 0 || Math.sin(performance.now() / 30) < 0.3;
  }
}

/* ----------------------------------------------------------------- Donut -- */

export class DonutActor {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly tail: THREE.Group;
  private readonly head: THREE.Group;
  private readonly legs: THREE.Mesh[] = [];
  private readonly mouth: THREE.Mesh;
  private readonly ears: THREE.Mesh[] = [];
  private run = 0;
  private puff = 0;

  constructor() {
    const fur = mat(0xe09a4a, { flatShading: false });
    const dark = mat(0x2f211a, { flatShading: false });
    const cream = mat(0xf4e6c8, { flatShading: false });
    const eye = new THREE.MeshStandardMaterial({ color: 0xffd23a, emissive: 0xffc21a, emissiveIntensity: 1.4 });

    const torso = ball(0.22, fur, 0, 0.27, 0, 1, 0.95, 1.45);
    const patchA = ball(0.13, dark, 0.1, 0.36, -0.08, 1.1, 0.7, 1.3);
    const patchB = ball(0.11, dark, -0.12, 0.3, 0.1, 1, 0.8, 1.2);
    const ruff = ball(0.2, cream, 0, 0.26, 0.2, 1.05, 1, 0.8);

    const skull = ball(0.17, fur, 0, 0, 0, 1.12, 0.95, 0.9);
    const mask = ball(0.1, dark, 0.08, 0.06, 0.02, 1, 0.9, 1.2);
    const muzzle = ball(0.085, cream, 0, -0.045, 0.11, 1.25, 0.85, 0.7);
    const nose = ball(0.022, mat(0xe58a9a), 0, -0.02, 0.17);
    const earL = cone(0.06, 0.11, fur, 0.11, 0.15, -0.02, 4);
    const earR = cone(0.06, 0.11, dark, -0.11, 0.15, -0.02, 4);
    this.ears.push(earL, earR);
    this.mouth = box(0.07, 0.05, 0.02, mat(0xb3261e), 0, -0.085, 0.165);
    this.mouth.visible = false;
    const fangs = box(0.05, 0.02, 0.022, mat(0xffffff), 0, -0.065, 0.168);
    this.mouth.add(fangs);
    fangs.position.set(0, 0.018, 0.002);
    this.head = pivot(
      0,
      0.42,
      0.3,
      skull,
      mask,
      muzzle,
      nose,
      earL,
      earR,
      this.mouth,
      ball(0.03, eye, 0.07, 0.03, 0.14),
      ball(0.03, eye, -0.07, 0.03, 0.14),
    );

    // A proper Persian plume.
    this.tail = pivot(0, 0.32, -0.3, ball(0.085, fur, 0, 0.07, -0.06), ball(0.105, fur, 0, 0.2, -0.11), ball(0.115, cream, 0, 0.34, -0.1));

    for (const [x, z] of [
      [0.1, 0.2],
      [-0.1, 0.2],
      [0.1, -0.2],
      [-0.1, -0.2],
    ]) {
      const leg = cyl(0.05, 0.055, 0.18, cream, x, 0.09, z, 6);
      this.legs.push(leg);
    }

    // Show-cat rosette on her collar: she is a prizewinner and wants it known.
    const collar = cyl(0.13, 0.13, 0.03, mat(0x8a3fd1), 0, 0.36, 0.24, 10);
    collar.rotation.x = 0.5;
    const rosette = cyl(0.045, 0.045, 0.02, mat(0xffd84a, { emissive: 0xffb300, emissiveIntensity: 0.6 }), 0, 0.3, 0.37, 8);
    rosette.rotation.x = Math.PI / 2;

    this.body.add(torso, patchA, patchB, ruff, this.head, this.tail, ...this.legs, collar, rosette);
    this.body.scale.setScalar(1.3);
    this.root.add(this.body);
  }

  reset(run: RunState): void {
    this.puff = 0;
    this.root.rotation.y = Math.atan2(run.donut.facing.x, run.donut.facing.z);
  }

  update(run: RunState, dt: number): void {
    const d = run.donut;
    place(this.root, d.pos);
    turnToward(this.root, d.facing, 16, dt);

    const hissing = d.hissT > 0;
    this.puff += ((hissing ? 1 : 0) - this.puff) * Math.min(1, dt * (hissing ? 30 : 6));
    const p = this.puff;
    const shiver = hissing ? Math.sin(performance.now() / 18) * 0.03 : 0;
    this.body.scale.set(1.3 * (1 + p * 0.28) + shiver, 1.3 * (1 + p * 0.34), 1.3 * (1 + p * 0.1));
    this.mouth.visible = p > 0.4;
    this.ears[0].rotation.z = -p * 0.9;
    this.ears[1].rotation.z = p * 0.9;
    this.head.position.y = 0.42 - p * 0.05;

    if (d.moving) this.run += dt * 22;
    const s = d.moving ? Math.sin(this.run) : 0;
    this.legs[0].position.z = 0.2 + s * 0.09;
    this.legs[1].position.z = 0.2 - s * 0.09;
    this.legs[2].position.z = -0.2 - s * 0.09;
    this.legs[3].position.z = -0.2 + s * 0.09;
    this.body.position.y = d.moving ? Math.abs(s) * 0.05 : 0;
    this.tail.rotation.x = -p * 0.5 + (d.moving ? 0.25 : Math.sin(performance.now() / 500) * 0.12);
    this.tail.rotation.z = hissing ? 0 : Math.sin(performance.now() / 380) * 0.25;
    this.tail.scale.setScalar(1 + p * 0.7);
  }
}

/* -------------------------------------------------------------- Mordecai -- */

export class MordecaiActor {
  readonly root = new THREE.Group();
  private readonly head: THREE.Group;
  private readonly arm: THREE.Group;
  private readonly tail: THREE.Group;

  constructor(pos: Vec2) {
    const fur = mat(0x7b6654);
    const pink = mat(0xe3a59c);
    const vest = mat(0x1f5a55);
    const gold = mat(0xd9a441, { metalness: 0.6, roughness: 0.4 });

    const body = cyl(0.24, 0.36, 0.8, fur, 0, 0.5, 0, 8);
    const coat = cyl(0.27, 0.37, 0.5, vest, 0, 0.58, 0, 8);
    const buttons = [0.72, 0.58, 0.44].map((y) => ball(0.035, gold, 0, y, 0.33 - (0.72 - y) * -0.08));

    const snout = cone(0.13, 0.34, fur, 0, -0.04, 0.26, 6);
    snout.rotation.x = Math.PI / 2;
    const earL = ball(0.17, fur, 0.22, 0.24, -0.04, 1, 1, 0.3);
    const earR = ball(0.17, fur, -0.22, 0.24, -0.04, 1, 1, 0.3);
    const innerL = ball(0.11, pink, 0.22, 0.24, -0.015, 1, 1, 0.3);
    const innerR = ball(0.11, pink, -0.22, 0.24, -0.015, 1, 1, 0.3);
    const black = mat(0x0f0d0c);
    this.head = pivot(
      0,
      1.14,
      0.02,
      ball(0.25, fur, 0, 0, 0, 1, 0.95, 1.05),
      snout,
      ball(0.045, pink, 0, -0.04, 0.44),
      earL,
      earR,
      innerL,
      innerR,
      ball(0.035, black, 0.1, 0.07, 0.2),
      ball(0.035, black, -0.1, 0.07, 0.2),
      box(0.5, 0.012, 0.012, mat(0xd8d2c4), 0, -0.05, 0.36),
      box(0.46, 0.012, 0.012, mat(0xd8d2c4), 0, -0.09, 0.34),
      // Half-moon spectacles.
      box(0.34, 0.02, 0.02, gold, 0, 0.03, 0.235),
    );

    const mug = cyl(0.07, 0.06, 0.13, mat(0xefe6d0), 0, -0.42, 0.08, 8);
    this.arm = pivot(0.3, 0.86, 0.04, box(0.11, 0.42, 0.11, fur, 0, -0.2, 0), mug);
    this.arm.rotation.x = -1.0;
    const armL = pivot(-0.3, 0.86, 0.04, box(0.11, 0.42, 0.11, fur, 0, -0.2, 0));
    armL.rotation.x = -0.2;

    // A long rat tail, laid out behind him in a lazy curve.
    this.tail = pivot(0, 0.09, -0.3);
    const tailShape: readonly [number, number, number, number][] = [
      [0, -0.16, 0, 0.06],
      [0.07, -0.44, -0.5, 0.05],
      [0.26, -0.66, -0.95, 0.04],
      [0.5, -0.76, -1.45, 0.028],
    ];
    for (const [tx, tz, yaw, r] of tailShape) {
      const seg = cyl(r * 0.8, r, 0.36, pink, tx, 0, tz, 6);
      seg.rotation.order = 'YXZ';
      seg.rotation.x = Math.PI / 2;
      seg.rotation.y = yaw;
      this.tail.add(seg);
    }

    const feet = [box(0.16, 0.08, 0.26, pink, 0.14, 0.04, 0.1), box(0.16, 0.08, 0.26, pink, -0.14, 0.04, 0.1)];
    this.root.add(body, coat, ...buttons, this.head, this.arm, armL, this.tail, ...feet);
    this.root.scale.setScalar(1.12);
    this.root.position.set(pos.x, 0, pos.z);
    this.root.rotation.y = Math.PI / 2;
  }

  update(run: RunState, dt: number): void {
    const c = run.carl.pos;
    const dx = c.x - this.root.position.x;
    const dz = c.z - this.root.position.z;
    const near = Math.hypot(dx, dz) < 6;
    turnToward(this.root, near ? { x: dx, z: dz } : { x: 1, z: 0 }, 5, dt);
    const t = performance.now() / 1000;
    const talking = run.dialogue !== null && run.dialogue.lines[run.dialogue.index]?.speaker === 'Mordecai';
    this.head.rotation.x = talking ? Math.sin(t * 13) * 0.07 : Math.sin(t * 1.3) * 0.03;
    this.head.rotation.z = Math.sin(t * 0.9) * 0.05;
    this.arm.rotation.x = -1.0 + Math.sin(t * 1.1) * 0.08 - (talking ? 0.25 : 0);
    this.tail.rotation.y = Math.sin(t * 1.7) * 0.4;
  }
}

/* --------------------------------------------------------------- foreman -- */

export class ForemanActor {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly upper = new THREE.Group();
  private readonly head: THREE.Group;
  private readonly armShield: THREE.Group;
  private readonly armStamp: THREE.Group;
  private readonly legL: THREE.Group;
  private readonly legR: THREE.Group;
  private readonly stars = new THREE.Group();
  private readonly passCard: THREE.Mesh;
  private readonly inkMark: THREE.Mesh;
  private readonly skin = mat(0x74b23c);
  private readonly eyes = new THREE.MeshStandardMaterial({ color: 0xffe14a, emissive: 0xffc400, emissiveIntensity: 1 });
  private walk = 0;
  private hitFlash = 0;

  constructor() {
    const skin = this.skin;
    const apron = mat(0x8a5a2b);
    const shirt = mat(0x3f5a78);
    const hat = mat(0xf2c230, { roughness: 0.5 });
    const dark = mat(0x1f1a16);
    const paper = mat(0xefe6d0);

    this.legL = pivot(0.2, 0.42, 0, box(0.24, 0.42, 0.26, dark, 0, -0.21, 0), box(0.28, 0.12, 0.4, mat(0x3a2a1c), 0, -0.36, 0.06));
    this.legR = pivot(-0.2, 0.42, 0, box(0.24, 0.42, 0.26, dark, 0, -0.21, 0), box(0.28, 0.12, 0.4, mat(0x3a2a1c), 0, -0.36, 0.06));

    const trunk = cyl(0.4, 0.5, 0.72, shirt, 0, 0.78, 0, 8);
    const bib = box(0.62, 0.62, 0.1, apron, 0, 0.76, 0.42);
    const belt = cyl(0.51, 0.51, 0.1, dark, 0, 0.5, 0, 8);

    const earL = cone(0.11, 0.46, skin, 0.42, 0.06, -0.02, 4);
    earL.rotation.z = -Math.PI / 2 + 0.25;
    const earR = cone(0.11, 0.46, skin, -0.42, 0.06, -0.02, 4);
    earR.rotation.z = Math.PI / 2 - 0.25;
    const nose = cone(0.08, 0.3, skin, 0, -0.03, 0.34, 5);
    nose.rotation.x = Math.PI / 2;
    const browL = box(0.2, 0.05, 0.05, dark, 0.13, 0.13, 0.27);
    browL.rotation.z = 0.35;
    const browR = box(0.2, 0.05, 0.05, dark, -0.13, 0.13, 0.27);
    browR.rotation.z = -0.35;
    const hatDome = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), hat);
    hatDome.position.y = 0.14;
    hatDome.castShadow = true;
    const brim = cyl(0.42, 0.42, 0.05, hat, 0, 0.15, 0.06, 10);
    const lamp = ball(0.07, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2c0, emissiveIntensity: 1.5 }), 0, 0.3, 0.3);
    this.head = pivot(
      0,
      1.36,
      0.04,
      ball(0.31, skin, 0, 0, 0, 1.1, 0.9, 1),
      box(0.4, 0.14, 0.2, skin, 0, -0.2, 0.16),
      cone(0.035, 0.12, paper, 0.12, -0.12, 0.26, 4),
      cone(0.035, 0.12, paper, -0.12, -0.12, 0.26, 4),
      earL,
      earR,
      nose,
      browL,
      browR,
      ball(0.05, this.eyes, 0.13, 0.05, 0.27),
      ball(0.05, this.eyes, -0.13, 0.05, 0.27),
      hatDome,
      brim,
      lamp,
    );

    // Clipboard arm: this is what he blocks with.
    const board = box(0.5, 0.66, 0.06, mat(0x6b4a2a), 0, -0.5, 0.16);
    const sheet = box(0.42, 0.52, 0.02, paper, 0, -0.52, 0.2);
    const clip = box(0.2, 0.08, 0.04, mat(0xb8bcc4, { metalness: 0.7, roughness: 0.3 }), 0, -0.22, 0.2);
    this.armShield = pivot(0.5, 1.06, 0.06, box(0.2, 0.5, 0.2, skin, 0, -0.25, 0), board, sheet, clip);
    // Stamp arm.
    const handle = cyl(0.05, 0.05, 0.3, mat(0x5a3c22), 0, -0.58, 0.08, 6);
    const stampHead = box(0.24, 0.14, 0.2, mat(0xb3261e), 0, -0.78, 0.08);
    this.armStamp = pivot(-0.5, 1.06, 0.06, box(0.2, 0.5, 0.2, skin, 0, -0.25, 0), handle, stampHead);

    // The maintenance pass, on a lanyard, where the player can see it.
    const lanyard = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.02, 5, 14), mat(0xd94a3a));
    lanyard.rotation.x = Math.PI / 2 - 0.5;
    lanyard.position.set(0, 1.1, 0.14);
    this.passCard = box(0.2, 0.28, 0.03, new THREE.MeshStandardMaterial({ color: 0xffd84a, emissive: 0xffd84a, emissiveIntensity: 1.3 }), 0, 0.92, 0.5);

    for (let i = 0; i < 3; i++) {
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), new THREE.MeshBasicMaterial({ color: 0xffe14a, toneMapped: false }));
      const a = (i / 3) * Math.PI * 2;
      star.position.set(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5);
      this.stars.add(star);
    }
    this.stars.position.y = 2.0;
    this.stars.visible = false;

    this.inkMark = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 1.7),
      new THREE.MeshBasicMaterial({ map: stampTexture(), transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.inkMark.rotation.x = -Math.PI / 2;
    this.inkMark.position.y = 0.34;
    this.inkMark.visible = false;
    this.inkMark.renderOrder = 3;

    // The upper body hinges at the belt, so leaning into a charge keeps his feet planted.
    const BELT = 0.45;
    const torso = pivot(0, -BELT, 0, trunk, bib, belt, this.head, this.armShield, this.armStamp, lanyard, this.passCard);
    this.upper.position.y = BELT;
    this.upper.add(torso);
    this.body.add(this.legL, this.legR, this.upper);
    this.body.scale.setScalar(1.18);
    this.root.add(this.body, this.stars, this.inkMark);
  }

  flash(): void {
    this.hitFlash = 0.14;
  }

  reset(run: RunState): void {
    this.walk = 0;
    this.hitFlash = 0;
    this.root.visible = true;
    this.root.position.y = 0;
    this.root.rotation.set(0, Math.atan2(run.foreman.facing.x, run.foreman.facing.z), 0);
    this.body.scale.setScalar(1.18);
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    this.inkMark.visible = false;
    this.passCard.visible = true;
    this.stars.visible = false;
  }

  /** Top of his head in world space, for the health bar. */
  headHeight(): number {
    return 2.25;
  }

  update(run: RunState, dt: number): void {
    const f = run.foreman;
    const T = TUNING.foreman;
    const t = performance.now() / 1000;
    this.hitFlash = Math.max(0, this.hitFlash - dt);

    if (f.mode === 'defeated') {
      this.updateDefeat(run);
      return;
    }

    this.root.visible = true;
    place(this.root, f.pos);
    turnToward(this.root, f.facing, f.mode === 'charge' ? 40 : 10, dt);

    if (f.moving) this.walk += dt * (f.mode === 'charge' ? 30 : 9);
    const s = f.moving ? Math.sin(this.walk) : 0;
    const settle = Math.min(1, dt * 12);
    const ease = (obj: THREE.Object3D, key: 'x' | 'y' | 'z', to: number): void => {
      obj.rotation[key] += (to - obj.rotation[key]) * settle;
    };

    let lean = 0;
    let roll = s * 0.12;
    let shield = -1.25; // clipboard up: guarding
    let stamp = -0.2 + s * 0.4;
    let bob = Math.abs(s) * 0.05;
    let headTilt = 0;
    let eyeGlow = 1;
    let shake = 0;

    switch (f.mode) {
      case 'post':
        // Busy stamping forms until someone bothers him.
        shield = -0.9;
        stamp = -0.9 + Math.max(0, Math.sin(t * 5)) * 0.7;
        headTilt = 0.25;
        break;
      case 'eye':
        lean = 0.18;
        eyeGlow = 3.5;
        shield = -0.9;
        break;
      case 'windup': {
        const k = Math.min(1, f.modeT / T.windupTime);
        lean = -0.42 * Math.sin(k * Math.PI * 0.5);
        shield = 0.5;
        stamp = 0.6;
        shake = 0.035 + k * 0.03;
        eyeGlow = 4;
        // Paws the ground like a bull.
        this.legR.rotation.x = Math.sin(t * 22) * 0.6;
        break;
      }
      case 'charge':
        lean = 0.85;
        shield = 0.9;
        stamp = 0.9;
        headTilt = -0.3;
        eyeGlow = 4;
        break;
      case 'recover':
        lean = 0.55;
        shield = 0.15;
        stamp = 0.15;
        bob = Math.abs(Math.sin(t * 9)) * 0.07;
        eyeGlow = 0.5;
        break;
      case 'stunned':
        lean = -0.12;
        roll = Math.sin(t * 7) * 0.22;
        shield = 0.3;
        stamp = 0.3;
        headTilt = Math.sin(t * 7 + 1) * 0.3;
        eyeGlow = 0.3;
        break;
      default:
        break;
    }

    if (f.mode !== 'windup') {
      ease(this.legL, 'x', s * 0.7);
      ease(this.legR, 'x', -s * 0.7);
    } else {
      ease(this.legL, 'x', 0);
    }
    ease(this.upper, 'x', lean);
    ease(this.body, 'z', roll);
    ease(this.armShield, 'x', shield);
    ease(this.armStamp, 'x', stamp);
    ease(this.head, 'x', headTilt);
    this.body.position.set(shake ? (Math.random() - 0.5) * shake * 2 : 0, bob, shake ? (Math.random() - 0.5) * shake * 2 : 0);
    this.body.scale.setScalar(1.18);
    this.eyes.emissiveIntensity = eyeGlow;

    this.stars.visible = f.mode === 'stunned';
    this.stars.rotation.y = t * 5;
    this.stars.position.y = 2.0 + Math.sin(t * 4) * 0.05;

    const flashing = this.hitFlash > 0;
    this.skin.emissive.setHex(flashing ? 0xffffff : f.mode === 'windup' || f.mode === 'eye' ? 0xff2a1a : 0x000000);
    this.skin.emissiveIntensity = flashing ? 0.9 : f.mode === 'windup' ? 0.35 + 0.3 * Math.sin(t * 30) : f.mode === 'eye' ? 0.2 : 0;
    this.inkMark.visible = false;
    this.passCard.visible = true;
  }

  private updateDefeat(run: RunState): void {
    const f = run.foreman;
    const k = f.modeT;
    this.stars.visible = false;
    this.passCard.visible = false;
    this.skin.emissiveIntensity = 0;
    this.eyes.emissiveIntensity = 0.2;
    if (run.encounter.resolution === 'stamped') {
      // Flattened under the press, then whisked up the outbound tube.
      this.root.position.x = f.pos.x;
      this.root.position.z = f.pos.z;
      this.body.rotation.set(0, 0, 0);
      this.body.position.set(0, 0, 0);
      this.body.scale.set(1.18 * 1.45, 1.18 * 0.13, 1.18 * 1.45);
      this.inkMark.visible = true;
      const lift = Math.max(0, k - 1.05);
      this.root.position.y = lift * lift * 60;
      this.root.visible = lift < 0.6;
    } else {
      // Knocked flat, then gone in a puff of undelivered mail.
      const fall = Math.min(1, k / 0.45);
      this.root.position.set(f.pos.x, 0, f.pos.z);
      this.body.rotation.x = -fall * (Math.PI / 2);
      this.body.rotation.z = 0;
      this.body.position.set(0, fall * 0.25, -fall * 0.3);
      const shrink = k < 0.8 ? 1 : Math.max(0, 1 - (k - 0.8) / 0.25);
      this.body.scale.setScalar(1.18 * shrink);
      this.inkMark.visible = false;
      this.root.visible = shrink > 0.01;
    }
  }
}
