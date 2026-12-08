/**
 * The Three.js scene: renderer, camera, lights, actors and effects. It reads
 * run state and reacts to sim events; it never writes back to the sim.
 */
import * as THREE from 'three';
import { castCircle, floor, heightAt, inRect, rectCenter } from '../game/floor.ts';
import type { Vec2 } from '../game/floor.ts';
import { TUNING, timeRemaining } from '../game/state.ts';
import type { GameEvent, RunState } from '../game/state.ts';
import { CarlActor, DonutActor, ForemanActor, MordecaiActor } from './actors.ts';
import { laneTexture } from './textures.ts';
import { World } from './world.ts';

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

type ParticleKind = 'spark' | 'block' | 'dust' | 'mail' | 'ink' | 'crumb' | 'debris';

interface Particle {
  alive: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  gravity: number;
  flat: boolean;
  spin: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 220;
const CAMERA_OFFSET = new THREE.Vector3(0, 14.6, 10);

export class GameView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 120);
  readonly world = new World();

  private readonly carl = new CarlActor();
  private readonly donut = new DonutActor();
  private readonly mordecai = new MordecaiActor(floor.spawns.mordecai);
  private readonly foreman = new ForemanActor();

  private readonly sun = new THREE.DirectionalLight(0xc4d2ff, 1.5);
  private readonly lane = new THREE.Group();
  private readonly laneMat: THREE.MeshBasicMaterial;
  private readonly laneTex = laneTexture();
  private readonly hissRing: THREE.Mesh;
  private hissRingT = 1;

  private readonly particles: Particle[] = [];
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();

  private readonly camTarget = new THREE.Vector3();
  private zoom = 1;
  /** Extra camera distance for tall portrait screens, so the room still fits across. */
  private frameScale = 1;
  /** Fraction of the screen height to lift the picture by, clear of on-screen thumbs. */
  private frameLift = 0;
  private shake = 0;
  /** Screen shake is cut right down for players who ask for reduced motion. */
  private readonly shakeScale = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0.2 : 1;
  private rumbleT = 0;
  private titleT = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene.background = new THREE.Color(0x07080b);
    this.scene.fog = new THREE.Fog(0x07080b, 30, 58);

    this.scene.add(new THREE.HemisphereLight(0x93a4d6, 0x1b1410, 0.75));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -22;
    sc.right = 22;
    sc.top = 22;
    sc.bottom = -22;
    sc.near = 1;
    sc.far = 60;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);

    this.scene.add(this.world.group);
    this.scene.add(this.carl.root, this.donut.root, this.mordecai.root, this.foreman.root);

    // Charge lane: a strip of scrolling chevrons from the foreman along his line.
    this.laneMat = new THREE.MeshBasicMaterial({
      map: this.laneTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
    });
    const laneMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.laneMat);
    laneMesh.rotation.x = -Math.PI / 2;
    this.lane.add(laneMesh);
    this.lane.visible = false;
    this.lane.position.y = 0.05;
    this.scene.add(this.lane);

    this.hissRing = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.56, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
    );
    this.hissRing.rotation.x = -Math.PI / 2;
    this.hissRing.visible = false;
    this.scene.add(this.hissRing);

    this.particleMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      MAX_PARTICLES,
    );
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        alive: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        size: 0.1,
        gravity: 0,
        flat: false,
        spin: 0,
        color: new THREE.Color(),
      });
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
      this.particleMesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.scene.add(this.particleMesh);

    this.camTarget.set(floor.spawns.carl.x, 0, floor.spawns.carl.z - 2);
    this.resize();
    this.placeCamera(0);
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Keep the play area in view on narrow windows by pulling the camera back.
    this.camera.fov = aspect < 1.5 ? 38 + (1.5 - aspect) * 22 : 38;
    // On a phone held upright, also back off until about 40 degrees show across,
    // so a charge from the side starts on screen.
    const across = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * aspect;
    this.frameScale = Math.min(1.6, Math.max(1, Math.tan(THREE.MathUtils.degToRad(20)) / across));
    if (this.frameLift > 0) this.camera.setViewOffset(w, h, 0, Math.round(this.frameLift * h), w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  /** Lifts the picture by a fraction of the screen height (touch controls cover the bottom). */
  setFrameLift(fraction: number): void {
    if (fraction === this.frameLift) return;
    this.frameLift = fraction;
    this.resize();
  }

  reset(run: RunState): void {
    this.world.reset();
    this.carl.reset(run);
    this.donut.reset(run);
    this.foreman.reset(run);
    this.shake = 0;
    this.rumbleT = 0;
    this.zoom = 1;
    this.hissRingT = 1;
    for (const p of this.particles) p.alive = false;
    // Open on the stairwell behind its grate, then settle on Carl.
    this.camTarget.set(floor.stairLamp.x, 0, floor.gate.z1 - 1.2);
  }

  /* -------------------------------------------------------------- events -- */

  handle(e: GameEvent, run: RunState): void {
    const c = run.carl.pos;
    switch (e.type) {
      case 'punchHit':
        this.foreman.flash();
        this.burst('spark', e.pos.x, 1.2, e.pos.z, e.stunned ? 14 : 9);
        this.shake = Math.max(this.shake, e.stunned ? 0.16 : 0.1);
        break;
      case 'punchBlocked':
        this.burst('block', e.pos.x, 1.1, e.pos.z, 6);
        break;
      case 'dodge':
        this.burst('dust', c.x, 0.15, c.z, 6);
        break;
      case 'carlHurt':
        this.carl.hurt();
        this.burst('spark', c.x, 1.1, c.z, 10);
        this.shake = Math.max(this.shake, 0.45);
        break;
      case 'hiss':
        this.hissRingT = 0;
        break;
      case 'wallCrash':
        this.burst('dust', e.pos.x, 0.6, e.pos.z, 18);
        this.burst('debris', e.pos.x, 1.6, e.pos.z, 6);
        this.shake = Math.max(this.shake, 0.55);
        break;
      case 'pressImpact': {
        const pad = rectCenter(floor.pad);
        this.burst('dust', pad.x, 0.2, pad.z, 22, 1.6);
        this.burst('ink', pad.x, 0.3, pad.z, e.hitForeman ? 18 : 8, 1.4);
        if (e.parcel) this.burst('mail', pad.x, 0.6, pad.z, 8);
        this.shake = Math.max(this.shake, 0.6);
        break;
      }
      case 'foremanResolved':
        this.burst('mail', e.pos.x, 1.0, e.pos.z, e.method === 'fought' ? 26 : 14);
        break;
      case 'passTaken':
        this.burst('spark', c.x, 1.0, c.z, 12);
        break;
      case 'biscuit':
        this.burst('crumb', c.x, 1.6, c.z, 10);
        break;
      case 'readerDenied':
        this.world.flashDenied();
        break;
      case 'bell':
        this.world.ringBell();
        break;
      case 'lost':
        if (e.cause === 'time') {
          this.shake = 1.6;
          for (let i = 0; i < 6; i++) this.burst('debris', c.x + (Math.random() - 0.5) * 12, 7 + Math.random() * 3, c.z + (Math.random() - 0.5) * 9, 9);
        }
        break;
      default:
        break;
    }
  }

  private burst(kind: ParticleKind, x: number, y: number, z: number, count: number, spread = 1): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles.find((q) => !q.alive);
      if (!p) return;
      const a = Math.random() * Math.PI * 2;
      const speed = Math.random();
      p.alive = true;
      p.pos.set(x + Math.cos(a) * 0.2 * spread, y, z + Math.sin(a) * 0.2 * spread);
      p.spin = Math.random() * 6;
      p.flat = false;
      switch (kind) {
        case 'spark':
          p.vel.set(Math.cos(a) * (2 + speed * 4), 1.5 + Math.random() * 3, Math.sin(a) * (2 + speed * 4));
          p.maxLife = 0.28 + Math.random() * 0.2;
          p.size = 0.07 + Math.random() * 0.06;
          p.gravity = 11;
          p.color.setHex(Math.random() < 0.5 ? 0xfff2a8 : 0xffb347);
          break;
        case 'block':
          p.vel.set(Math.cos(a) * (2 + speed * 3), 1 + Math.random() * 2, Math.sin(a) * (2 + speed * 3));
          p.maxLife = 0.25 + Math.random() * 0.15;
          p.size = 0.06 + Math.random() * 0.05;
          p.gravity = 9;
          p.color.setHex(0xbfe0ff);
          break;
        case 'dust':
          p.vel.set(Math.cos(a) * (0.8 + speed * 2.6) * spread, 0.4 + Math.random() * 1.2, Math.sin(a) * (0.8 + speed * 2.6) * spread);
          p.maxLife = 0.45 + Math.random() * 0.4;
          p.size = 0.14 + Math.random() * 0.18;
          p.gravity = -0.6;
          p.color.setHex(0x8d8f99);
          break;
        case 'mail':
          p.vel.set(Math.cos(a) * (1 + speed * 3.4), 3 + Math.random() * 4, Math.sin(a) * (1 + speed * 3.4));
          p.maxLife = 0.9 + Math.random() * 0.7;
          p.size = 0.2 + Math.random() * 0.1;
          p.gravity = 7;
          p.flat = true;
          p.color.setHex(Math.random() < 0.7 ? 0xf4ecd8 : 0xd9c9a3);
          break;
        case 'ink':
          p.vel.set(Math.cos(a) * (1.5 + speed * 3.5) * spread, 0.8 + Math.random() * 2, Math.sin(a) * (1.5 + speed * 3.5) * spread);
          p.maxLife = 0.4 + Math.random() * 0.3;
          p.size = 0.08 + Math.random() * 0.08;
          p.gravity = 10;
          p.color.setHex(0xff3b30);
          break;
        case 'crumb':
          p.vel.set(Math.cos(a) * (0.6 + speed), 1 + Math.random() * 1.6, Math.sin(a) * (0.6 + speed));
          p.maxLife = 0.5 + Math.random() * 0.2;
          p.size = 0.05 + Math.random() * 0.04;
          p.gravity = 9;
          p.color.setHex(0xd9a25a);
          break;
        case 'debris':
          p.vel.set(Math.cos(a) * speed * 1.5, -1 - Math.random() * 2, Math.sin(a) * speed * 1.5);
          p.maxLife = 1.1 + Math.random() * 0.6;
          p.size = 0.1 + Math.random() * 0.22;
          p.gravity = 14;
          p.color.setHex(Math.random() < 0.5 ? 0x5c6070 : 0x3d404b);
          break;
      }
      p.life = p.maxLife;
    }
  }

  private updateParticles(dt: number): void {
    let dirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.alive) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.03 && p.vel.y < 0) {
        p.pos.y = 0.03;
        p.vel.set(p.vel.x * 0.4, -p.vel.y * 0.25, p.vel.z * 0.4);
      }
      const k = p.life / p.maxLife;
      const size = p.size * (k < 0.3 ? k / 0.3 : 1);
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(p.spin * k * 3, p.spin * k * 2, p.spin);
      if (p.flat) this.dummy.scale.set(size * 1.5, size * 0.08, size);
      else this.dummy.scale.setScalar(size);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  /* ------------------------------------------------------------- per frame -- */

  /**
   * Poses everything for the current state. `dt` is animation time: zero while
   * paused, so nothing drifts under the pause screen.
   */
  update(run: RunState, dt: number, onTitle: boolean): void {
    this.world.update(run, dt);
    this.carl.update(run, dt);
    this.donut.update(run, dt);
    this.mordecai.update(run, dt);
    this.foreman.update(run, dt);
    this.updateLane(run, dt);
    this.updateHiss(run, dt);
    this.updateAmbientFx(run, dt);
    this.updateParticles(dt);
    this.updateCamera(run, dt, onTitle);
  }

  private updateLane(run: RunState, dt: number): void {
    const f = run.foreman;
    const T = TUNING.foreman;
    const show = f.mode === 'windup' || f.mode === 'charge';
    this.lane.visible = show;
    if (!show) return;
    const reach = f.mode === 'charge' ? Math.max(0.2, T.chargeMax - f.chargeDist) : T.chargeMax;
    const len = castCircle(f.pos, f.chargeDir, T.radius * 0.9, reach, run.flags.gateOpen) + T.radius;
    const dir = f.chargeDir;
    this.lane.position.x = f.pos.x + (dir.x * len) / 2;
    this.lane.position.z = f.pos.z + (dir.z * len) / 2;
    // Local -z is "up" in the texture, so point it along the charge.
    this.lane.rotation.y = Math.atan2(-dir.x, -dir.z);
    this.lane.scale.set(T.radius * 2 + 0.3, 1, Math.max(0.2, len));
    this.laneTex.repeat.set(1, Math.max(1, len / 1.3));
    this.laneTex.offset.y -= dt * (f.aimLocked ? 5 : 2.2);
    if (f.mode === 'charge') {
      this.laneMat.opacity = 0.55;
      this.laneMat.color.setHex(0xffffff);
    } else {
      const k = Math.min(1, f.modeT / T.windupTime);
      // Soft while he is still tracking, hard and bright once the line is locked.
      this.laneMat.opacity = f.aimLocked ? 1 : 0.3 + 0.35 * k;
      this.laneMat.color.setHex(f.aimLocked && Math.sin(performance.now() / 28) > 0 ? 0xffffff : 0xffc8b8);
    }
  }

  private updateHiss(run: RunState, dt: number): void {
    this.hissRingT = Math.min(1, this.hissRingT + dt / 0.55);
    const k = this.hissRingT;
    const mat = this.hissRing.material as THREE.MeshBasicMaterial;
    this.hissRing.visible = k < 1;
    if (k >= 1) return;
    const d = run.donut.pos;
    this.hissRing.position.set(d.x, 0.08, d.z);
    this.hissRing.scale.setScalar(0.8 + k * 3.2);
    this.hissRing.rotation.z += dt * 3;
    mat.opacity = (1 - k) * 0.95;
  }

  private updateAmbientFx(run: RunState, dt: number): void {
    const c = run.carl;
    if (run.phase === 'playing') {
      if (c.dodgeT > 0 && Math.random() < 0.6) this.burst('dust', c.pos.x, 0.12, c.pos.z, 1);
      if (run.foreman.mode === 'charge' && Math.random() < 0.8) this.burst('dust', run.foreman.pos.x, 0.12, run.foreman.pos.z, 1);
      // The last minute: the floor starts to let go.
      const left = timeRemaining(run);
      if (left <= 60 && dt > 0) {
        const urgency = 1 - left / 60;
        this.rumbleT -= dt;
        if (this.rumbleT <= 0) {
          this.rumbleT = 3.2 - urgency * 2.4;
          this.shake = Math.max(this.shake, 0.18 + urgency * 0.4);
          this.burst('debris', c.pos.x + (Math.random() - 0.5) * 10, 7 + Math.random() * 2, c.pos.z + (Math.random() - 0.5) * 7, 3 + Math.floor(urgency * 6));
        }
      }
    }
    this.shake *= Math.exp(-5.5 * dt);
    if (this.shake < 0.004) this.shake = 0;
  }

  private updateCamera(run: RunState, dt: number, onTitle: boolean): void {
    const c = run.carl.pos;
    const focus = this.tmp.set(c.x, 0, c.z);
    let zoom = 1;

    if (onTitle) {
      // Slow drift across the landing behind the title card.
      this.titleT += dt;
      focus.set(floor.spawns.carl.x + Math.sin(this.titleT * 0.16) * 2.4, 0, floor.spawns.carl.z - 1.4 + Math.cos(this.titleT * 0.11) * 0.8);
      zoom = 0.92;
    } else if (run.phase === 'ending' || run.phase === 'won') {
      const mid = floor.ending;
      focus.set((c.x + run.donut.pos.x) / 2, heightAt(c) * 0.6, Math.min(c.z, mid.carlWait.z) + 1.2);
      zoom = 0.72;
    } else {
      const f = run.foreman;
      const engaged = f.aggro && f.mode !== 'post' && f.mode !== 'defeated';
      if (engaged) {
        // Keep the foreman in frame so his wind-up is never off screen.
        const dx = f.pos.x - c.x;
        const dz = f.pos.z - c.z;
        const d = Math.hypot(dx, dz);
        const pull = Math.min(4.2, d * 0.36);
        if (d > 1e-3) {
          focus.x += (dx / d) * pull;
          focus.z += (dz / d) * pull;
        }
        zoom = 1.12;
      } else if (inRect(c, floor.triggers.mailroomEntry) && run.encounter.resolution === null) {
        // First steps into the mailroom: show the press and the pad.
        const pad = rectCenter(floor.pad);
        focus.x += (pad.x - c.x) * 0.4;
        focus.z += (pad.z - c.z) * 0.4;
        zoom = 1.08;
      }
      // Opening shot: start on the stairwell and ease back to Carl.
      if (run.time < 2.8) {
        const k = Math.min(1, Math.max(0, (run.time - 0.9) / 1.9));
        const s = k * k * (3 - 2 * k);
        focus.x = floor.stairLamp.x + (focus.x - floor.stairLamp.x) * s;
        focus.z = floor.gate.z1 - 1.2 + (focus.z - (floor.gate.z1 - 1.2)) * s;
      }
    }

    const follow = 1 - Math.exp(-(onTitle ? 1.5 : 5.5) * dt);
    this.camTarget.lerp(focus, follow);
    this.zoom += (zoom - this.zoom) * (1 - Math.exp(-2.5 * dt));
    this.placeCamera(dt);
  }

  private placeCamera(dt: number): void {
    const t = this.camTarget;
    const reach = this.zoom * this.frameScale;
    this.camera.position.set(t.x, t.y + CAMERA_OFFSET.y * reach, t.z + CAMERA_OFFSET.z * reach);
    this.camera.lookAt(t.x, t.y + 0.6, t.z);
    if (this.shake > 0 && dt > 0) {
      const amount = this.shake * this.shakeScale;
      this.camera.position.x += (Math.random() - 0.5) * amount;
      this.camera.position.y += (Math.random() - 0.5) * amount * 0.6;
      this.camera.position.z += (Math.random() - 0.5) * amount;
    }
    this.sun.position.set(t.x - 7, 20, t.z + 9);
    this.sun.target.position.set(t.x, 0, t.z);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  /** World point to CSS pixels, for HUD labels pinned to things in the scene. */
  project(pos: Vec2, height: number): ScreenPoint {
    const v = this.tmp.set(pos.x, heightAt(pos) + height, pos.z).project(this.camera);
    const el = this.renderer.domElement;
    return {
      x: (v.x * 0.5 + 0.5) * el.clientWidth,
      y: (-v.y * 0.5 + 0.5) * el.clientHeight,
      visible: v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1,
    };
  }

  foremanLabelHeight(): number {
    return this.foreman.headHeight();
  }
}
