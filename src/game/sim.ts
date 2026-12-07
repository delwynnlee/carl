/**
 * The simulation. Advances a RunState by a slice of game time and reports what
 * happened as events. No meshes, DOM or audio in here: the view and sound are
 * driven entirely from the state and the event list.
 */
import { findPath, floor, inRect, lineClear, moveCircle, rectCenter, resolveCircle } from './floor.ts';
import type { Vec2 } from './floor.ts';
import { TUNING } from './state.ts';
import type { Foreman, ForemanMode, GameEvent, HurtSource, LossCause, Prompt, Resolution, RunState } from './state.ts';
import { LOSS_TEXT, MORDECAI_AFTER, MORDECAI_INTRO, MORDECAI_REPEAT, OBJECTIVES, PROMPTS } from './text.ts';
import type { DialogueLine } from './text.ts';

/** One step's worth of player intent. Action flags are true for one step per key press. */
export interface InputFrame {
  moveX: number;
  moveZ: number;
  punch: boolean;
  dodge: boolean;
  interact: boolean;
  biscuit: boolean;
  /** Enter: advances dialogue. */
  advance: boolean;
  /** Q: skips dialogue. */
  skip: boolean;
}

export function emptyInput(): InputFrame {
  return {
    moveX: 0,
    moveZ: 0,
    punch: false,
    dodge: false,
    interact: false,
    biscuit: false,
    advance: false,
    skip: false,
  };
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/* ------------------------------------------------------------------ run -- */

export function stepRun(run: RunState, input: InputFrame, dt: number, out: GameEvent[]): void {
  if (run.phase === 'won' || run.phase === 'lost') return;
  if (run.phase === 'ending') {
    stepEnding(run, dt, out);
    return;
  }

  if (!run.flags.welcomed) {
    run.flags.welcomed = true;
    out.push({ type: 'announce', id: 'welcome' });
  }
  run.time += dt;
  const remaining = TUNING.collapseSeconds - run.time;
  if (!run.flags.warned60 && remaining <= 60) {
    run.flags.warned60 = true;
    out.push({ type: 'announce', id: 'warning60' });
  }
  if (remaining <= 0) {
    lose(run, 'time', LOSS_TEXT.time, out);
    return;
  }

  tickCarlTimers(run, dt);
  if (run.dialogue) stepDialogue(run, input, out);
  else stepCarl(run, input, dt, out);
  stepForeman(run, dt, out);
  stepPress(run, dt, out);
  stepDonut(run, dt);
  stepWorld(run, dt, out);

  if (run.phase !== 'playing') {
    run.prompt = null;
    return;
  }
  if (run.carl.health <= 0) {
    lose(run, 'health', run.carl.lastHurtBy === 'press' ? LOSS_TEXT.press : LOSS_TEXT.charge, out);
    return;
  }
  run.prompt = run.dialogue ? null : findPrompt(run);
}

function lose(run: RunState, cause: LossCause, detail: string, out: GameEvent[]): void {
  run.phase = 'lost';
  run.loss = { cause, detail };
  run.prompt = null;
  run.dialogue = null;
  out.push({ type: 'lost', cause });
}

export function objectiveFor(run: RunState): string {
  if (run.phase === 'won' || run.phase === 'ending') return run.phase === 'won' ? OBJECTIVES.done : OBJECTIVES.descend;
  if (run.flags.gateOpen) return OBJECTIVES.descend;
  if (run.inventory.pass) return OBJECTIVES.openGate;
  if (run.encounter.resolution) return OBJECTIVES.takePass;
  if (run.foreman.aggro) return OBJECTIVES.fight;
  if (run.flags.metMordecai || run.flags.enteredMailroom) return OBJECTIVES.getPass;
  return OBJECTIVES.talk;
}

/* ----------------------------------------------------------------- Carl -- */

function tickCarlTimers(run: RunState, dt: number): void {
  const c = run.carl;
  c.punchCooldown = Math.max(0, c.punchCooldown - dt);
  c.dodgeCooldown = Math.max(0, c.dodgeCooldown - dt);
  c.invuln = Math.max(0, c.invuln - dt);
}

function stepCarl(run: RunState, input: InputFrame, dt: number, out: GameEvent[]): void {
  const c = run.carl;
  const T = TUNING.carl;
  const gate = run.flags.gateOpen;

  if (input.biscuit) eatBiscuit(run, out);
  if (input.interact) {
    interact(run, out);
    if (run.dialogue) return;
  }

  let mx = input.moveX;
  let mz = input.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 0) {
    mx /= len;
    mz /= len;
  }
  c.moving = false;

  if (c.stagger > 0) {
    c.stagger = Math.max(0, c.stagger - dt);
    moveCircle(c.pos, c.knock.x * dt, c.knock.z * dt, T.radius, gate);
    const decay = Math.exp(-7 * dt);
    c.knock.x *= decay;
    c.knock.z *= decay;
  } else if (c.dodgeT > 0) {
    c.dodgeT = Math.max(0, c.dodgeT - dt);
    moveCircle(c.pos, c.dodgeDir.x * T.dodgeSpeed * dt, c.dodgeDir.z * T.dodgeSpeed * dt, T.radius, gate);
    c.moving = true;
  } else if (input.dodge && c.dodgeCooldown <= 0) {
    const dir = len > 0 ? { x: mx, z: mz } : { ...c.facing };
    c.dodgeDir = dir;
    c.facing = { ...dir };
    c.dodgeT = T.dodgeTime;
    c.dodgeCooldown = T.dodgeCooldown;
    c.invuln = Math.max(c.invuln, T.dodgeInvuln);
    c.punchT = -1;
    out.push({ type: 'dodge' });
  } else {
    if (input.punch && c.punchT < 0 && c.punchCooldown <= 0) startPunch(run, out);
    if (len > 0) {
      const punching = c.punchT >= 0;
      const speed = punching ? T.speed * 0.35 : T.speed;
      if (!punching) c.facing = { x: mx, z: mz };
      moveCircle(c.pos, mx * speed * dt, mz * speed * dt, T.radius, gate);
      c.moving = true;
    }
  }

  if (c.punchT >= 0) {
    c.punchT += dt;
    if (!c.punchResolved && c.punchT >= T.punchHitAt) {
      c.punchResolved = true;
      resolvePunch(run, out);
    }
    if (c.punchT >= T.punchTime) c.punchT = -1;
  }
}

function startPunch(run: RunState, out: GameEvent[]): void {
  const c = run.carl;
  const f = run.foreman;
  // A little aim help: if the foreman is roughly in front, square up to him.
  if (f.mode !== 'defeated') {
    const dx = f.pos.x - c.pos.x;
    const dz = f.pos.z - c.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-4 && d < TUNING.carl.punchReach + 0.4 && (dx * c.facing.x + dz * c.facing.z) / d > 0.2) {
      c.facing = { x: dx / d, z: dz / d };
    }
  }
  c.punchT = 0;
  c.punchResolved = false;
  c.punchCooldown = TUNING.carl.punchCooldown;
  out.push({ type: 'punch' });
}

function resolvePunch(run: RunState, out: GameEvent[]): void {
  const c = run.carl;
  const f = run.foreman;
  const T = TUNING.carl;
  if (f.mode === 'defeated' || f.mode === 'charge') return;
  const dx = f.pos.x - c.pos.x;
  const dz = f.pos.z - c.pos.z;
  const d = Math.hypot(dx, dz);
  if (d > T.punchReach) return;
  if (d > 1e-4 && (dx * c.facing.x + dz * c.facing.z) / d < T.punchArc) return;

  const open = f.mode === 'windup' || f.mode === 'recover' || f.mode === 'stunned';
  if (!open) {
    out.push({ type: 'punchBlocked', pos: { ...f.pos } });
    wakeForeman(run, out);
    if (!run.flags.toldAboutBlock) {
      run.flags.toldAboutBlock = true;
      out.push({ type: 'announce', id: 'blocked' });
    }
    return;
  }
  const stunned = f.mode === 'stunned';
  const damage = T.punchDamage * (stunned ? TUNING.foreman.stunMultiplier : 1);
  f.health = Math.max(0, f.health - damage);
  out.push({ type: 'punchHit', pos: { ...f.pos }, damage, stunned });
  if (f.health <= 0) resolveForeman(run, 'fought', out);
}

function hurtCarl(run: RunState, amount: number, source: HurtSource, dir: Vec2, out: GameEvent[]): void {
  const c = run.carl;
  c.health = Math.max(0, c.health - amount);
  c.lastHurtBy = source;
  c.invuln = TUNING.carl.hurtInvuln;
  c.stagger = 0.28;
  c.knock = { x: dir.x * 10, z: dir.z * 10 };
  c.punchT = -1;
  c.dodgeT = 0;
  out.push({ type: 'carlHurt', amount, source });
  if (source === 'charge' && !run.flags.barkedHurt) {
    run.flags.barkedHurt = true;
    out.push({ type: 'bark', id: 'firstHurt' });
  }
}

function eatBiscuit(run: RunState, out: GameEvent[]): void {
  const c = run.carl;
  if (run.inventory.biscuits <= 0) return;
  if (c.health >= TUNING.carl.maxHealth) {
    out.push({ type: 'announce', id: 'biscuitFull' });
    return;
  }
  run.inventory.biscuits -= 1;
  c.health = Math.min(TUNING.carl.maxHealth, c.health + TUNING.biscuitHeal);
  out.push({ type: 'biscuit' }, { type: 'announce', id: 'biscuitEaten' });
}

/* --------------------------------------------------------- interactions -- */

/** True while the foreman is squarely on the pad: this is what the HUD calls out. */
function foremanOnPad(run: RunState): boolean {
  return run.encounter.resolution === null && inRect(run.foreman.pos, floor.pad, 0.1);
}

/** The press head covers the whole pad, so it catches him if most of him is under it. */
function foremanUnderPress(run: RunState): boolean {
  return run.encounter.resolution === null && inRect(run.foreman.pos, floor.pad, 0.4);
}

/** The interaction Carl would perform if E were pressed right now. */
export function findPrompt(run: RunState): Prompt | null {
  const c = run.carl;
  let best: Prompt | null = null;
  let bestD = Infinity;
  const offer = (d: number, prompt: Prompt): void => {
    if (d < bestD) {
      bestD = d;
      best = prompt;
    }
  };

  const enc = run.encounter;
  if (enc.passPos && run.time >= enc.passReadyAt) {
    const d = dist(c.pos, enc.passPos);
    if (d < 1.7) {
      // The pass always wins a tie so the press console cannot hide it.
      offer(d - 1, { id: 'pass', label: PROMPTS.take, pos: enc.passPos, height: 1.1, enabled: true, urgent: false });
    }
  }

  const dConsole = dist(c.pos, floor.console);
  if (dConsole < TUNING.interactRange && !inRect(c.pos, floor.pad)) {
    const ready = run.press.phase === 'ready';
    const now = ready && foremanOnPad(run);
    offer(dConsole, {
      id: 'console',
      label: !ready ? PROMPTS.consoleBusy : now ? PROMPTS.consoleNow : PROMPTS.consoleReady,
      pos: floor.console,
      height: 1.75,
      enabled: ready,
      urgent: now,
    });
  }

  const dMordecai = dist(c.pos, floor.spawns.mordecai);
  if (dMordecai < 2.3) {
    offer(dMordecai, {
      id: 'mordecai',
      label: PROMPTS.talk,
      pos: floor.spawns.mordecai,
      height: 2.0,
      enabled: true,
      urgent: false,
    });
  }

  // Standing anywhere against the grate counts as reaching for the reader.
  const dReader = dist(c.pos, floor.reader);
  if (!run.flags.gateOpen && (dReader < TUNING.interactRange || inRect(c.pos, floor.gate, 1.2))) {
    offer(dReader, {
      id: 'reader',
      label: run.inventory.pass ? PROMPTS.readerPass : PROMPTS.readerNoPass,
      pos: floor.reader,
      height: 1.9,
      enabled: true,
      urgent: false,
    });
  }
  return best;
}

function interact(run: RunState, out: GameEvent[]): void {
  const prompt = findPrompt(run);
  if (!prompt) return;
  switch (prompt.id) {
    case 'pass':
      run.inventory.pass = true;
      run.encounter.passPos = null;
      out.push({ type: 'passTaken' }, { type: 'announce', id: 'passTaken' }, { type: 'bark', id: 'passTaken' });
      break;
    case 'console':
      if (run.press.phase === 'ready') {
        run.press.phase = 'dropping';
        run.press.t = 0;
        run.press.uses += 1;
        out.push({ type: 'pressStart' });
      } else {
        out.push({ type: 'pressBusy' });
      }
      break;
    case 'mordecai': {
      const lines = !run.flags.metMordecai
        ? MORDECAI_INTRO
        : run.inventory.pass || run.flags.gateOpen
          ? MORDECAI_AFTER
          : MORDECAI_REPEAT;
      openDialogue(run, lines, out);
      break;
    }
    case 'reader':
      if (run.inventory.pass) {
        run.flags.gateOpen = true;
        out.push({ type: 'gateOpen' }, { type: 'announce', id: 'gateOpen' }, { type: 'bark', id: 'gateOpen' });
      } else {
        run.flags.readerDenials += 1;
        const n = Math.min(3, run.flags.readerDenials) as 1 | 2 | 3;
        out.push({ type: 'readerDenied' }, { type: 'announce', id: `readerDenied${n}` });
        if (run.flags.readerDenials === 1) out.push({ type: 'bark', id: 'readerDenied' });
      }
      break;
  }
}

function openDialogue(run: RunState, lines: readonly DialogueLine[], out: GameEvent[]): void {
  const c = run.carl;
  run.dialogue = { lines, index: 0, givesBiscuit: !run.flags.biscuitGiven };
  c.moving = false;
  c.punchT = -1;
  c.dodgeT = 0;
  const m = floor.spawns.mordecai;
  const d = dist(c.pos, m);
  if (d > 1e-4) c.facing = { x: (m.x - c.pos.x) / d, z: (m.z - c.pos.z) / d };
  out.push({ type: 'dialogueOpen' });
}

function stepDialogue(run: RunState, input: InputFrame, out: GameEvent[]): void {
  const d = run.dialogue;
  if (!d) return;
  run.carl.moving = false;
  if (input.skip) {
    closeDialogue(run, out);
    return;
  }
  if (input.interact || input.punch || input.advance) {
    d.index += 1;
    if (d.index >= d.lines.length) closeDialogue(run, out);
    else out.push({ type: 'dialogueNext' });
  }
}

/** Ends the exchange. Skipping still hands over the biscuit and the objective. */
function closeDialogue(run: RunState, out: GameEvent[]): void {
  run.dialogue = null;
  run.flags.metMordecai = true;
  out.push({ type: 'dialogueClose' });
  if (!run.flags.biscuitGiven) {
    run.flags.biscuitGiven = true;
    run.inventory.biscuits += 1;
    out.push({ type: 'announce', id: 'biscuitGiven' });
  }
}

/* -------------------------------------------------------------- foreman -- */

/**
 * The one place the foreman encounter ends. Both the fist and the press route
 * through here, so the pass can only ever drop once.
 */
export function resolveForeman(run: RunState, method: Resolution, out: GameEvent[]): void {
  if (run.encounter.resolution !== null) return;
  const f = run.foreman;
  run.encounter.resolution = method;
  setMode(f, 'defeated');
  f.health = 0;
  f.aggro = false;
  f.moving = false;

  let spot: Vec2;
  if (method === 'stamped') {
    spot = rectCenter(floor.pad);
  } else {
    spot = { ...f.pos };
    resolveCircle(spot, 0.45, run.flags.gateOpen);
  }
  run.encounter.passPos = spot;
  run.encounter.passReadyAt = run.time + (method === 'stamped' ? 1.5 : 0.9);
  run.encounter.passDrops += 1;
  run.achievements.push(method);
  out.push(
    { type: 'foremanResolved', method, pos: { ...f.pos } },
    { type: 'achievement', id: method },
    { type: 'bark', id: method },
  );
}

function setMode(f: Foreman, mode: ForemanMode): void {
  f.mode = mode;
  f.modeT = 0;
}

function wakeForeman(run: RunState, out: GameEvent[]): void {
  if (run.foreman.aggro || run.encounter.resolution !== null) return;
  run.foreman.aggro = true;
  run.timers.foremanWake = -1;
  out.push({ type: 'announce', id: 'foremanWakes' });
}

function aimAtCarl(run: RunState): void {
  const f = run.foreman;
  const dx = run.carl.pos.x - f.pos.x;
  const dz = run.carl.pos.z - f.pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) return;
  f.chargeDir = { x: dx / d, z: dz / d };
  f.facing = { ...f.chargeDir };
}

/**
 * Would a charge launched now reach a Carl who stays put? Rehearses it with
 * the movement the real charge uses, so a Carl pressed against a wall is still
 * a target while one behind the counter is not.
 */
function chargeWouldConnect(run: RunState): boolean {
  const f = run.foreman;
  const c = run.carl.pos;
  const T = TUNING.foreman;
  const gate = run.flags.gateOpen;
  const reach = T.radius + TUNING.carl.radius + 0.08;
  const total = dist(f.pos, c);
  if (total <= reach) return true;
  const dir = { x: (c.x - f.pos.x) / total, z: (c.z - f.pos.z) / total };
  const ghost = { ...f.pos };
  const step = 0.2;
  for (let travelled = 0; travelled < total; travelled += step) {
    const bx = ghost.x;
    const bz = ghost.z;
    const touched = moveCircle(ghost, dir.x * step, dir.z * step, T.radius, gate);
    if (dist(ghost, c) <= reach) return true;
    const progress = (ghost.x - bx) * dir.x + (ghost.z - bz) * dir.z;
    if (touched && progress < step * 0.85) return false;
  }
  return false;
}

function stepForeman(run: RunState, dt: number, out: GameEvent[]): void {
  const f = run.foreman;
  const c = run.carl;
  const T = TUNING.foreman;
  const gate = run.flags.gateOpen;
  f.modeT += dt;
  f.moving = false;
  if (f.mode === 'defeated') return;

  const carlInside = inRect(c.pos, floor.triggers.foremanLeash);
  const d = dist(f.pos, c.pos);

  switch (f.mode) {
    case 'post':
      if (f.aggro && carlInside) {
        setMode(f, 'walk');
        f.cooldown = T.firstCooldown;
      }
      break;

    case 'return': {
      if (carlInside) {
        setMode(f, 'walk');
        f.cooldown = Math.max(f.cooldown, 0.6);
        break;
      }
      const post = floor.spawns.foreman;
      if (dist(f.pos, post) < 0.15) {
        setMode(f, 'post');
        f.facing = { x: -1, z: 0 };
        break;
      }
      f.moving = navigate(f, post, T.radius, T.walkSpeed, dt, gate);
      break;
    }

    case 'walk': {
      f.cooldown -= dt;
      if (!carlInside) {
        f.leashT += dt;
        if (f.leashT > 1.2) {
          f.leashT = 0;
          setMode(f, 'return');
          break;
        }
      } else {
        f.leashT = 0;
      }
      if (f.cooldown <= 0 && carlInside && d < T.chargeRange && chargeWouldConnect(run)) {
        setMode(f, 'eye');
        f.aimLocked = false;
        aimAtCarl(run);
        // Donut calls it before he has even started to wind up.
        run.donut.hissT = 0.95;
        out.push({ type: 'hiss' });
        break;
      }
      if (d > T.holdDistance) {
        f.moving = navigate(f, c.pos, T.radius, T.walkSpeed, dt, gate);
      } else if (d > 1e-4) {
        f.facing = { x: (c.pos.x - f.pos.x) / d, z: (c.pos.z - f.pos.z) / d };
      }
      break;
    }

    case 'eye':
      aimAtCarl(run);
      if (f.modeT >= T.eyeTime) {
        setMode(f, 'windup');
        out.push({ type: 'windup' });
      }
      break;

    case 'windup':
      if (f.modeT < T.lockAt) aimAtCarl(run);
      else f.aimLocked = true;
      if (f.modeT >= T.windupTime) {
        setMode(f, 'charge');
        f.aimLocked = true;
        f.chargeDist = 0;
        out.push({ type: 'charge' });
      }
      break;

    case 'charge': {
      const step = T.chargeSpeed * dt;
      const bx = f.pos.x;
      const bz = f.pos.z;
      const touched = moveCircle(f.pos, f.chargeDir.x * step, f.chargeDir.z * step, T.radius, gate);
      const progress = (f.pos.x - bx) * f.chargeDir.x + (f.pos.z - bz) * f.chargeDir.z;
      f.chargeDist += Math.max(0, progress);
      f.moving = true;
      if (c.invuln <= 0 && dist(f.pos, c.pos) < T.radius + TUNING.carl.radius + 0.08) {
        hurtCarl(run, T.chargeDamage, 'charge', f.chargeDir, out);
        setMode(f, 'recover');
        f.cooldown = T.cooldownAfterRecover;
        break;
      }
      if (touched && progress < step * 0.85) {
        setMode(f, 'stunned');
        f.cooldown = T.cooldownAfterStun;
        out.push({ type: 'wallCrash', pos: { ...f.pos } });
        break;
      }
      if (f.chargeDist >= T.chargeMax) {
        setMode(f, 'recover');
        f.cooldown = T.cooldownAfterRecover;
      }
      break;
    }

    case 'recover':
      if (f.modeT >= T.recoverTime) setMode(f, 'walk');
      break;

    case 'stunned':
      if (f.modeT >= T.stunTime) setMode(f, 'walk');
      break;
  }

  // Bodies do not overlap, except mid-charge (that is a hit) or mid-dodge.
  if (f.mode !== 'charge' && c.dodgeT <= 0) {
    const dx = c.pos.x - f.pos.x;
    const dz = c.pos.z - f.pos.z;
    const now = Math.hypot(dx, dz);
    const min = T.radius + TUNING.carl.radius;
    if (now < min && now > 1e-4) {
      const push = min - now;
      moveCircle(c.pos, (dx / now) * push, (dz / now) * push, TUNING.carl.radius, gate);
    }
  }
}

/* ---------------------------------------------------------- navigation -- */

interface Navigator {
  pos: Vec2;
  facing: Vec2;
  path: Vec2[];
  repathT: number;
}

/**
 * Walks an agent toward a target: straight there when the way is clear,
 * otherwise along a tile path, cutting corners wherever it can see ahead.
 */
function navigate(a: Navigator, target: Vec2, radius: number, speed: number, dt: number, gate: boolean): boolean {
  const probe = Math.min(radius * 0.9, 0.48);
  let aim = target;
  if (lineClear(a.pos, target, probe, gate)) {
    a.path.length = 0;
    a.repathT = 0;
  } else {
    a.repathT -= dt;
    if (a.repathT <= 0 || a.path.length === 0) {
      a.path = findPath(a.pos, target, gate);
      a.repathT = 0.3;
    }
    if (a.path.length === 0) return false;
    let pick = 0;
    for (let i = Math.min(a.path.length - 1, 10); i > 0; i--) {
      if (lineClear(a.pos, a.path[i], probe, gate)) {
        pick = i;
        break;
      }
    }
    if (pick > 0) a.path.splice(0, pick);
    else if (a.path.length > 1 && dist(a.pos, a.path[0]) < 0.2) a.path.shift();
    aim = a.path[0];
  }
  const dx = aim.x - a.pos.x;
  const dz = aim.z - a.pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) return false;
  const step = Math.min(speed * dt, d);
  a.facing = { x: dx / d, z: dz / d };
  moveCircle(a.pos, (dx / d) * step, (dz / d) * step, radius, gate);
  return true;
}

/* ---------------------------------------------------------------- Donut -- */

function stepDonut(run: RunState, dt: number): void {
  const d = run.donut;
  const c = run.carl;
  const T = TUNING.donut;
  d.hissT = Math.max(0, d.hissT - dt);
  d.moving = false;

  if (d.hissT > 0.25) {
    // She plants her feet and faces the threat while she hisses.
    const f = run.foreman;
    const gap = dist(d.pos, f.pos);
    if (gap > 1e-4) d.facing = { x: (f.pos.x - d.pos.x) / gap, z: (f.pos.z - d.pos.z) / gap };
    return;
  }

  const gap = dist(d.pos, c.pos);
  if (!d.following && gap > T.startFollow) d.following = true;
  if (d.following && gap < T.stopFollow) {
    d.following = false;
    d.path.length = 0;
  }
  if (!d.following) return;
  d.moving = navigate(d, c.pos, T.radius, gap > 6 ? T.sprint : T.speed, dt, run.flags.gateOpen);
}

/* ---------------------------------------------------------------- press -- */

function stepPress(run: RunState, dt: number, out: GameEvent[]): void {
  const p = run.press;
  const T = TUNING.press;
  if (p.phase === 'ready') return;
  p.t += dt;
  switch (p.phase) {
    case 'dropping':
      if (p.t >= T.dropTime) {
        p.phase = 'down';
        p.t = 0;
        pressImpact(run, out);
      }
      break;
    case 'down':
      if (p.t >= T.downTime) {
        p.phase = 'rising';
        p.t = 0;
      }
      break;
    case 'rising':
      if (p.t >= T.riseTime) {
        p.phase = 'reink';
        p.t = 0;
        if (p.parcel === 'stamped') p.parcel = 'gone';
      }
      break;
    case 'reink':
      if (p.t >= T.reinkTime) {
        p.phase = 'ready';
        p.t = 0;
      }
      break;
  }
}

function pressImpact(run: RunState, out: GameEvent[]): void {
  const p = run.press;
  const c = run.carl;
  const parcel = p.parcel === 'waiting';
  if (parcel) p.parcel = 'stamped';

  const hitForeman = foremanUnderPress(run);
  if (hitForeman) resolveForeman(run, 'stamped', out);

  let hitCarl = false;
  if (inRect(c.pos, floor.pad) && c.invuln <= 0) {
    hitCarl = true;
    const centre = rectCenter(floor.pad);
    const dx = c.pos.x - centre.x;
    const dz = c.pos.z - centre.z;
    const d = Math.hypot(dx, dz);
    const dir = d > 1e-3 ? { x: dx / d, z: dz / d } : { x: -1, z: 0 };
    hurtCarl(run, TUNING.press.selfDamage, 'press', dir, out);
    out.push({ type: 'announce', id: 'pressSelf' });
  }
  out.push({ type: 'pressImpact', hitForeman, hitCarl, parcel });
  if (!hitForeman && !hitCarl && !parcel && p.uses === 1) out.push({ type: 'announce', id: 'pressEmpty' });
}

/* ---------------------------------------------------------------- world -- */

function stepWorld(run: RunState, dt: number, out: GameEvent[]): void {
  const c = run.carl;
  const t = run.timers;

  if (t.startBark > 0) {
    t.startBark -= dt;
    if (t.startBark <= 0 && !run.flags.metMordecai && !run.flags.enteredMailroom) out.push({ type: 'bark', id: 'start' });
  }

  if (!run.flags.enteredMailroom && inRect(c.pos, floor.triggers.mailroomEntry)) {
    run.flags.enteredMailroom = true;
    t.demoStamp = 0.7;
    t.foremanWake = 3.4;
    out.push({ type: 'announce', id: 'mailroom' }, { type: 'bark', id: 'mailroom' });
  }
  if (t.demoStamp > 0) {
    t.demoStamp -= dt;
    if (t.demoStamp <= 0) {
      t.demoStamp = -1;
      if (run.press.phase === 'ready') {
        run.press.phase = 'dropping';
        run.press.t = 0;
        out.push({ type: 'pressStart' });
      }
    }
  }
  if (t.foremanWake > 0) {
    t.foremanWake -= dt;
    // Walking behind his counter, or right up to him, gets his attention early.
    if (t.foremanWake <= 0 || c.pos.x > 52 || dist(c.pos, run.foreman.pos) < 4.5) wakeForeman(run, out);
  }

  t.bell -= dt;
  if (t.bell <= 0) {
    t.bell += TUNING.bellEvery;
    out.push({ type: 'bell' });
  }

  if (run.flags.gateOpen && inRect(c.pos, floor.triggers.stairThreshold)) startEnding(run, out);
}

/* --------------------------------------------------------------- ending -- */

function startEnding(run: RunState, out: GameEvent[]): void {
  const c = run.carl;
  run.phase = 'ending';
  run.finalTime = run.time;
  run.ending = { stage: 'gather', t: 0 };
  run.dialogue = null;
  run.prompt = null;
  c.punchT = -1;
  c.dodgeT = 0;
  c.stagger = 0;
  c.invuln = 0;
  run.donut.hissT = 0;
  out.push({ type: 'endingStart' });
}

interface Walker {
  pos: Vec2;
  facing: Vec2;
  moving: boolean;
}

/** Scripted straight-line walk. Returns true once the walker is on its mark. */
function walkTo(a: Walker, target: Vec2, speed: number, dt: number): boolean {
  const dx = target.x - a.pos.x;
  const dz = target.z - a.pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) {
    a.moving = false;
    return true;
  }
  const step = Math.min(speed * dt, d);
  a.facing = { x: dx / d, z: dz / d };
  a.pos.x += (dx / d) * step;
  a.pos.z += (dz / d) * step;
  a.moving = true;
  return false;
}

function stepEnding(run: RunState, dt: number, out: GameEvent[]): void {
  const e = run.ending;
  if (!e) return;
  const c = run.carl;
  const d = run.donut;
  const marks = floor.ending;
  e.t += dt;

  switch (e.stage) {
    case 'gather': {
      // Carl waits on the threshold; Donut catches up from wherever she is.
      const carlThere = walkTo(c, marks.carlWait, 3.2, dt);
      let donutThere = dist(d.pos, marks.donutWait) < 0.3;
      if (!donutThere) {
        if (e.t > 6) {
          d.pos = { ...marks.donutWait };
          donutThere = true;
        } else {
          d.moving = navigate(d, marks.donutWait, TUNING.donut.radius, 9.5, dt, true);
        }
      } else {
        d.moving = false;
      }
      if (carlThere && !donutThere) {
        const gap = dist(c.pos, d.pos);
        if (gap > 1e-4) c.facing = { x: (d.pos.x - c.pos.x) / gap, z: (d.pos.z - c.pos.z) / gap };
      }
      if (carlThere && donutThere) {
        e.stage = 'beat';
        e.t = 0;
        d.facing = { x: 0, z: -1 };
        out.push({ type: 'bark', id: 'threshold' });
      }
      break;
    }
    case 'beat':
      c.moving = false;
      d.moving = false;
      if (e.t > 0.35) c.facing = { x: 0, z: -1 };
      if (e.t >= 1.0) {
        e.stage = 'descend';
        e.t = 0;
        out.push({ type: 'descend' });
      }
      break;
    case 'descend': {
      const carlDown = walkTo(c, marks.carlBottom, 2.0, dt);
      const donutDown = walkTo(d, marks.donutBottom, 2.0, dt);
      if ((carlDown && donutDown) || e.t > 6) {
        run.phase = 'won';
        out.push({ type: 'won' });
      }
      break;
    }
  }
}
