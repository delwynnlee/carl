/**
 * Floor One — entry point. Owns the single animation loop, the fixed-step
 * clock and the title / playing / paused / ended modes. Retries swap in a new
 * RunState; the loop, listeners and scene are created exactly once.
 */
import './style.css';
import { GameAudio } from './audio.ts';
import { floor } from './game/floor.ts';
import { emptyInput, stepRun } from './game/sim.ts';
import type { InputFrame } from './game/sim.ts';
import { createRun, timeRemaining } from './game/state.ts';
import type { GameEvent, RunState } from './game/state.ts';
import { Input } from './input.ts';
import { TouchControls } from './touch.ts';
import { Ui } from './ui.ts';
import { GameView } from './view/view.ts';

type Mode = 'title' | 'playing' | 'paused' | 'ended';

const STEP = 1 / 60;
const MAX_FRAME = 0.1;

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const view = new GameView(canvas);
const audio = new GameAudio();
const input = new Input(window);

let run: RunState = createRun();
let mode: Mode = 'title';
let accumulator = 0;
let last = performance.now();
/** A click on the dialogue's Skip button, delivered on the next step. */
let skipClicked = false;

const ui = new Ui({
  start: () => beginRun(),
  resume: () => setPaused(false),
  again: () => beginRun(),
  skip: () => {
    skipClicked = true;
  },
  mute: () => toggleMute(),
});

// Touch screens get an on-screen stick and buttons. They switch on for a
// coarse pointer, for the first touch anywhere, or with ?touch in the URL.
const touch = new TouchControls(input, () => audio.unlock());
touch.onEnable(() => {
  ui.setTouch(true, run);
  layoutForTouch();
});

function layoutForTouch(): void {
  // Upright phones: lift the picture so Carl sits above the thumbs.
  const portrait = window.innerHeight > window.innerWidth;
  view.setFrameLift(touch.enabled && portrait ? 0.1 : 0);
}

const params = new URLSearchParams(window.location.search);
if (params.has('touch') || window.matchMedia?.('(pointer: coarse)').matches) touch.enable();
window.addEventListener(
  'pointerdown',
  (e) => {
    if (e.pointerType === 'touch') touch.enable();
  },
  { capture: true },
);
// Keep iOS from zooming or rubber-banding the page under the player's thumbs.
// The title, pause and end cards may still scroll on very small screens.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault());
}
document.addEventListener(
  'touchmove',
  (e) => {
    if (!(e.target as Element | null)?.closest?.('.overlay')) e.preventDefault();
  },
  { passive: false },
);

function beginRun(): void {
  audio.unlock();
  audio.setPaused(false);
  run = createRun();
  accumulator = 0;
  last = performance.now();
  skipClicked = false;
  input.release();
  view.reset(run);
  ui.reset();
  ui.hideEnd();
  ui.showPause(false);
  ui.showTitle(false);
  mode = 'playing';
  audio.play('start');
  canvas.focus();
}

function setPaused(paused: boolean): void {
  if (paused && mode === 'playing') {
    mode = 'paused';
    input.release();
    audio.setPaused(true);
    ui.showPause(true);
  } else if (!paused && mode === 'paused') {
    mode = 'playing';
    // Drop whatever real time passed while paused: the clock picks up where it stopped.
    accumulator = 0;
    last = performance.now();
    input.release();
    audio.setPaused(false);
    ui.showPause(false);
  }
}

function toggleMute(): void {
  audio.unlock();
  ui.setMuted(audio.toggleMute());
}

// Losing focus pauses the simulation and the clock together.
window.addEventListener('blur', () => setPaused(true));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setPaused(true);
});
window.addEventListener('resize', () => {
  view.resize();
  layoutForTouch();
});

function pan(x: number): number {
  return Math.max(-1, Math.min(1, (x - run.carl.pos.x) / 12));
}

function dispatch(e: GameEvent): void {
  view.handle(e, run);
  const c = run.carl.pos;
  const f = run.foreman.pos;
  switch (e.type) {
    case 'announce':
      ui.announce(e.id);
      audio.play(e.id === 'warning60' ? 'warning' : 'announce');
      break;
    case 'achievement':
      ui.achievement(e.id);
      audio.play('achievement');
      break;
    case 'bark':
      ui.say(e.id);
      break;
    case 'punch':
      audio.play('punch');
      break;
    case 'punchHit':
      audio.play('hit');
      ui.floater(`-${e.damage}`, e.pos, 2.0, e.stunned ? 'dmg big' : 'dmg');
      break;
    case 'punchBlocked':
      audio.play('block');
      ui.floater('BLOCKED', e.pos, 2.0, 'block');
      break;
    case 'dodge':
      audio.play('dodge');
      break;
    case 'carlHurt':
      audio.play('hurt');
      ui.hurtFlash();
      ui.floater(`-${e.amount}`, c, 2.2, 'hurt');
      break;
    case 'hiss':
      audio.play('hiss', pan(run.donut.pos.x));
      ui.hissCue();
      break;
    case 'windup':
      audio.play('windup', pan(f.x));
      break;
    case 'charge':
      audio.play('charge', pan(f.x));
      break;
    case 'wallCrash':
      audio.play('crash', pan(e.pos.x));
      ui.floater('CRASH!', e.pos, 2.2, 'big');
      break;
    case 'pressStart':
      audio.play('pressDrop', pan(floor.console.x));
      break;
    case 'pressBusy':
      audio.play('pressBusy');
      break;
    case 'pressImpact': {
      audio.play('pressImpact', pan(floor.console.x));
      const pad = { x: (floor.pad.x0 + floor.pad.x1) / 2, z: (floor.pad.z0 + floor.pad.z1) / 2 };
      if (e.hitForeman) ui.floater('RETURN TO SENDER', pad, 1.6, 'stamp', 1.6);
      else if (e.parcel) ui.floater('STAMPED', pad, 1.4, 'stamp', 1.2);
      else if (!e.hitCarl) ui.floater('MISSED', pad, 1.2, 'miss', 1.0);
      break;
    }
    case 'passTaken':
      audio.play('pickup');
      ui.floater('MAINTENANCE PASS', c, 2.3, 'heal', 1.3);
      break;
    case 'readerDenied':
      audio.play('denied', pan(floor.reader.x));
      ui.floater('PASS REQUIRED', floor.reader, 2.2, 'hurt', 1.1);
      break;
    case 'gateOpen':
      audio.play('gate', pan(floor.reader.x));
      ui.floater('ACCESS GRANTED', floor.reader, 2.2, 'heal', 1.4);
      break;
    case 'biscuit':
      audio.play('biscuit');
      ui.floater('+50', c, 2.2, 'heal');
      break;
    case 'dialogueOpen':
      ui.openDialogue(run);
      audio.play('blip');
      break;
    case 'dialogueNext':
      ui.renderDialogue(run);
      audio.play('blip');
      break;
    case 'dialogueClose':
      ui.closeDialogue();
      break;
    case 'bell': {
      // Louder the nearer Carl is: the bell says "mailroom this way".
      const d = Math.hypot(floor.bell.x - c.x, floor.bell.z - c.z);
      const volume = Math.max(0.05, 1 - d / 36) ** 2;
      audio.bell(volume, pan(floor.bell.x));
      if (d < 16) ui.floater('DING · DING', floor.bell, 3.2, 'ding', 1.3);
      break;
    }
    case 'descend':
      ui.fade(1, 2.6);
      break;
    case 'won':
      audio.play('win');
      break;
    case 'lost':
      audio.play('lose');
      if (e.cause === 'time') ui.fade(0.55, 1.2);
      break;
    default:
      break;
  }
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const realDt = Math.min(MAX_FRAME, Math.max(0, (now - last) / 1000));
  last = now;

  const pressed = input.takePressed();
  if (pressed.has('mute')) toggleMute();

  if (mode === 'title') {
    if (pressed.has('confirm') || pressed.has('punch')) beginRun();
  } else if (mode === 'ended') {
    if (pressed.has('confirm') || pressed.has('retry')) beginRun();
  } else if (mode === 'paused') {
    if (pressed.has('pause')) setPaused(false);
  } else if (pressed.has('pause')) {
    setPaused(true);
  }

  let gameDt = 0;
  if (mode === 'playing') {
    accumulator += realDt;
    const move = input.move();
    const events: GameEvent[] = [];
    let first = true;
    while (accumulator >= STEP && mode === 'playing') {
      const frameInput: InputFrame = emptyInput();
      frameInput.moveX = move.x;
      frameInput.moveZ = move.z;
      if (first) {
        // Edge-triggered actions go to the first step only: one press, one action.
        frameInput.punch = pressed.has('punch');
        frameInput.dodge = pressed.has('dodge');
        frameInput.interact = pressed.has('interact');
        frameInput.biscuit = pressed.has('biscuit');
        frameInput.advance = pressed.has('confirm');
        frameInput.skip = pressed.has('skip') || skipClicked;
        skipClicked = false;
        first = false;
      }
      stepRun(run, frameInput, STEP, events);
      accumulator -= STEP;
      gameDt += STEP;
      if (run.phase === 'won' || run.phase === 'lost') {
        mode = 'ended';
        accumulator = 0;
      }
    }
    for (const e of events) dispatch(e);
    if (mode === 'ended') ui.showEnd(run);

    // Continuous beds: stairwell hum by distance, rumble in the final minute.
    const c = run.carl.pos;
    const toStairs = Math.hypot(floor.stairLamp.x - c.x, floor.stairLamp.z - c.z);
    const left = timeRemaining(run);
    audio.ambience(Math.max(0, 1 - toStairs / 14), run.phase === 'playing' && left <= 60 ? 0.35 + 0.65 * (1 - left / 60) : 0);
  } else {
    audio.ambience(0, 0);
  }

  // Animation time: frozen under the pause screen, real time everywhere else
  // so the title backdrop and the end-of-run poses keep moving.
  const animDt = mode === 'paused' ? 0 : mode === 'playing' ? gameDt : realDt;
  view.update(run, animDt, mode === 'title');
  view.render();
  ui.update(run, view, mode === 'playing' ? gameDt : 0);
  touch.update(run, mode === 'playing' && run.phase === 'playing');
  ui.tickFade(realDt);
}

ui.showTitle(true);
view.reset(run);
requestAnimationFrame(frame);

// Opt-in test hook: add ?debug to the URL to inspect or nudge the live run.
if (params.has('debug')) {
  (window as unknown as Record<string, unknown>).__floorOne = {
    get run() {
      return run;
    },
    get mode() {
      return mode;
    },
    view,
  };
}
