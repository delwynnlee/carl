/**
 * Run state. Plain data only: nothing in here knows about Three.js, the DOM or
 * audio. The simulation (sim.ts) mutates it; the view reads it.
 */
import { floor } from './floor.ts';
import type { Vec2 } from './floor.ts';
import type { AchievementId, AnnouncementId, BarkId, DialogueLine } from './text.ts';

export const TUNING = {
  /** Seconds from the start of a run until the floor collapses. */
  collapseSeconds: 8 * 60,
  interactRange: 1.9,
  biscuitHeal: 50,
  bellEvery: 6,
  carl: {
    radius: 0.38,
    maxHealth: 100,
    speed: 4.6,
    punchTime: 0.3,
    punchHitAt: 0.1,
    punchCooldown: 0.42,
    punchReach: 1.85,
    /** Cosine of the half-angle of the punch arc. */
    punchArc: Math.cos((70 * Math.PI) / 180),
    punchDamage: 10,
    dodgeTime: 0.22,
    dodgeSpeed: 14,
    dodgeCooldown: 0.8,
    dodgeInvuln: 0.34,
    hurtInvuln: 0.9,
  },
  donut: {
    radius: 0.24,
    speed: 5.6,
    sprint: 8.5,
    startFollow: 2.1,
    stopFollow: 1.45,
  },
  foreman: {
    radius: 0.55,
    maxHealth: 120,
    walkSpeed: 2.7,
    chargeSpeed: 13,
    chargeMax: 10,
    chargeRange: 7.5,
    chargeDamage: 30,
    /** Donut hisses for this long before the wind-up even starts. */
    eyeTime: 0.35,
    windupTime: 0.75,
    /** The charge direction locks this far into the wind-up. */
    lockAt: 0.52,
    recoverTime: 1.0,
    stunTime: 2.0,
    stunMultiplier: 1.5,
    firstCooldown: 0.9,
    cooldownAfterRecover: 2.2,
    cooldownAfterStun: 1.4,
    // Just outside touching distance, so wherever he stops he can still charge.
    holdDistance: 0.98,
  },
  press: {
    dropTime: 0.35,
    downTime: 0.55,
    riseTime: 0.5,
    reinkTime: 1.6,
    selfDamage: 15,
  },
} as const;

export type Phase = 'playing' | 'ending' | 'won' | 'lost';
export type Resolution = AchievementId;
export type LossCause = 'health' | 'time';
export type HurtSource = 'charge' | 'press';

export interface Carl {
  pos: Vec2;
  facing: Vec2;
  health: number;
  moving: boolean;
  /** Seconds into the current punch, or -1 when not punching. */
  punchT: number;
  punchResolved: boolean;
  punchCooldown: number;
  /** Seconds left in the current dodge. */
  dodgeT: number;
  dodgeDir: Vec2;
  dodgeCooldown: number;
  invuln: number;
  /** Seconds of knock-back left. */
  stagger: number;
  knock: Vec2;
  lastHurtBy: HurtSource | null;
}

export interface Donut {
  pos: Vec2;
  facing: Vec2;
  moving: boolean;
  following: boolean;
  /** Seconds left in the current hiss. */
  hissT: number;
  path: Vec2[];
  repathT: number;
}

export type ForemanMode =
  | 'post'
  | 'walk'
  | 'eye'
  | 'windup'
  | 'charge'
  | 'recover'
  | 'stunned'
  | 'return'
  | 'defeated';

export interface Foreman {
  pos: Vec2;
  facing: Vec2;
  health: number;
  mode: ForemanMode;
  /** Seconds spent in the current mode. */
  modeT: number;
  aggro: boolean;
  cooldown: number;
  chargeDir: Vec2;
  chargeDist: number;
  /** True once the charge direction has stopped tracking Carl. */
  aimLocked: boolean;
  leashT: number;
  moving: boolean;
  path: Vec2[];
  repathT: number;
}

export type PressPhase = 'ready' | 'dropping' | 'down' | 'rising' | 'reink';

export interface Press {
  phase: PressPhase;
  t: number;
  /** The test parcel that sits on the pad until the first stamp. */
  parcel: 'waiting' | 'stamped' | 'gone';
  uses: number;
}

export type PromptId = 'mordecai' | 'pass' | 'reader' | 'console';

export interface Prompt {
  id: PromptId;
  label: string;
  /** World position the prompt hovers over. */
  pos: Vec2;
  height: number;
  enabled: boolean;
  urgent: boolean;
}

export interface Dialogue {
  lines: readonly DialogueLine[];
  index: number;
  /** What ending this exchange hands over. */
  givesBiscuit: boolean;
}

export interface RunState {
  phase: Phase;
  /** Elapsed game time in seconds. Only advances while the sim is stepped. */
  time: number;
  carl: Carl;
  donut: Donut;
  foreman: Foreman;
  press: Press;
  inventory: {
    biscuits: number;
    pass: boolean;
  };
  flags: {
    metMordecai: boolean;
    biscuitGiven: boolean;
    enteredMailroom: boolean;
    gateOpen: boolean;
    readerDenials: number;
    welcomed: boolean;
    warned60: boolean;
    toldAboutBlock: boolean;
    barkedHurt: boolean;
  };
  encounter: {
    resolution: Resolution | null;
    /** Where the pass is lying, while it is on the floor. */
    passPos: Vec2 | null;
    passReadyAt: number;
    /** How many times the pass has been dropped. Must never exceed one. */
    passDrops: number;
  };
  timers: {
    bell: number;
    startBark: number;
    demoStamp: number;
    foremanWake: number;
  };
  dialogue: Dialogue | null;
  prompt: Prompt | null;
  ending: { stage: 'gather' | 'beat' | 'descend'; t: number } | null;
  /** Clock value when Carl crossed the threshold. */
  finalTime: number | null;
  loss: { cause: LossCause; detail: string } | null;
  achievements: AchievementId[];
}

export type GameEvent =
  | { type: 'announce'; id: AnnouncementId }
  | { type: 'achievement'; id: AchievementId }
  | { type: 'bark'; id: BarkId }
  | { type: 'punch' }
  | { type: 'punchHit'; pos: Vec2; damage: number; stunned: boolean }
  | { type: 'punchBlocked'; pos: Vec2 }
  | { type: 'dodge' }
  | { type: 'carlHurt'; amount: number; source: HurtSource }
  | { type: 'hiss' }
  | { type: 'windup' }
  | { type: 'charge' }
  | { type: 'wallCrash'; pos: Vec2 }
  | { type: 'pressStart' }
  | { type: 'pressBusy' }
  | { type: 'pressImpact'; hitForeman: boolean; hitCarl: boolean; parcel: boolean }
  | { type: 'foremanResolved'; method: Resolution; pos: Vec2 }
  | { type: 'passTaken' }
  | { type: 'readerDenied' }
  | { type: 'gateOpen' }
  | { type: 'biscuit' }
  | { type: 'dialogueOpen' }
  | { type: 'dialogueNext' }
  | { type: 'dialogueClose' }
  | { type: 'bell' }
  | { type: 'endingStart' }
  | { type: 'descend' }
  | { type: 'won' }
  | { type: 'lost'; cause: LossCause };

export function createRun(): RunState {
  const s = floor.spawns;
  return {
    phase: 'playing',
    time: 0,
    carl: {
      pos: { ...s.carl },
      facing: { x: 0, z: -1 },
      health: TUNING.carl.maxHealth,
      moving: false,
      punchT: -1,
      punchResolved: false,
      punchCooldown: 0,
      dodgeT: 0,
      dodgeDir: { x: 0, z: -1 },
      dodgeCooldown: 0,
      invuln: 0,
      stagger: 0,
      knock: { x: 0, z: 0 },
      lastHurtBy: null,
    },
    donut: {
      pos: { ...s.donut },
      facing: { x: -0.6, z: -0.8 },
      moving: false,
      following: false,
      hissT: 0,
      path: [],
      repathT: 0,
    },
    foreman: {
      pos: { ...s.foreman },
      facing: { x: -1, z: 0 },
      health: TUNING.foreman.maxHealth,
      mode: 'post',
      modeT: 0,
      aggro: false,
      cooldown: 0,
      chargeDir: { x: -1, z: 0 },
      chargeDist: 0,
      aimLocked: false,
      leashT: 0,
      moving: false,
      path: [],
      repathT: 0,
    },
    press: { phase: 'ready', t: 0, parcel: 'waiting', uses: 0 },
    inventory: { biscuits: 0, pass: false },
    flags: {
      metMordecai: false,
      biscuitGiven: false,
      enteredMailroom: false,
      gateOpen: false,
      readerDenials: 0,
      welcomed: false,
      warned60: false,
      toldAboutBlock: false,
      barkedHurt: false,
    },
    encounter: { resolution: null, passPos: null, passReadyAt: 0, passDrops: 0 },
    timers: { bell: 2.5, startBark: 3.2, demoStamp: -1, foremanWake: -1 },
    dialogue: null,
    prompt: null,
    ending: null,
    finalTime: null,
    loss: null,
    achievements: [],
  };
}

export function timeRemaining(run: RunState): number {
  const elapsed = run.finalTime ?? run.time;
  return Math.max(0, TUNING.collapseSeconds - elapsed);
}

export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds - 1e-6));
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Elapsed-time format with tenths, for the results screen. */
export function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
