/**
 * DOM layer: HUD, pinned labels, dialogue box and the title / pause / end
 * screens. Timers in here run on game time, so they freeze with the sim.
 */
import { floor, inRect, rectCenter, regionAt } from './game/floor.ts';
import type { Vec2 } from './game/floor.ts';
import { objectiveFor } from './game/sim.ts';
import { TUNING, formatClock, formatElapsed, timeRemaining } from './game/state.ts';
import type { RunState } from './game/state.ts';
import { ACHIEVEMENTS, ANNOUNCEMENTS, BARKS, TITLE, withControls } from './game/text.ts';
import type { AchievementId, AnnouncementId, BarkId } from './game/text.ts';
import type { GameView } from './view/view.ts';

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

const CONTROLS: readonly [string, string][] = [
  ['WASD / Arrows', 'move'],
  ['Space', 'punch'],
  ['Shift', 'dodge'],
  ['E', 'interact'],
  ['H', 'eat biscuit'],
  ['Esc', 'pause'],
];

const TOUCH_CONTROLS: readonly [string, string][] = [
  ['Left thumb', 'drag to move'],
  ['PUNCH', 'punch'],
  ['DODGE', 'dodge'],
  ['USE', 'interact'],
  ['EAT', 'eat biscuit'],
  ['Pause', 'button by the clock'],
];

interface FeedEntry {
  node: HTMLElement;
  ttl: number;
}

interface Floater {
  node: HTMLElement;
  pos: Vec2;
  height: number;
  age: number;
  life: number;
}

const FOE_STATE: Record<string, string> = {
  walk: '· guarding',
  post: '· guarding',
  return: '· guarding',
  eye: '· !',
  windup: '· WINDING UP',
  charge: '· CHARGING',
  recover: '· winded',
  stunned: '· STUNNED',
};

export class Ui {
  private readonly hud = el('hud');
  private readonly hpFill = el('hp-fill');
  private readonly hpBar = el('hp-bar');
  private readonly hpNum = el('hp-num');
  private readonly biscuit = el('inv-biscuit');
  private readonly pass = el('inv-pass');
  private readonly clock = el('clock');
  private readonly clockPanel = el('clock-panel');
  private readonly clockLabel = el('clock-label');
  private readonly objective = el('objective');
  private readonly location = el('location');
  private readonly feed = el('feed');
  private readonly achievementBox = el('achievement');
  private readonly dialogue = el('dialogue');
  private readonly speaker = el('dialogue-speaker');
  private readonly line = el('dialogue-text');
  private readonly labels = el('labels');
  private readonly prompt = el('prompt');
  private readonly promptText = el('prompt-text');
  private readonly bark = el('bark');
  private readonly hiss = el('hiss');
  private readonly foe = el('foe');
  private readonly foeFill = el('foe-fill');
  private readonly foeState = el('foe-state');
  private readonly padFlag = el('pad-flag');
  private readonly hurt = el('hurt');
  private readonly fadeEl = el('fade');
  private readonly title = el('title');
  private readonly pause = el('pause');
  private readonly end = el('end');
  private readonly muteBtn = el<HTMLButtonElement>('mute');

  private entries: FeedEntry[] = [];
  private floaters: Floater[] = [];
  private achievementTtl = 0;
  private barkTtl = 0;
  private hissTtl = 0;
  private fadeFrom = 0;
  private fadeTo = 0;
  private fadeT = 1;
  private fadeDur = 1;
  private lastObjective = '';
  /** Touch layout: lines that name a control use the on-screen button names. */
  private touch = false;
  /** Last value written to each node, so the DOM is only touched on change. */
  private readonly shown = new Map<HTMLElement, string>();

  constructor(handlers: { start: () => void; resume: () => void; again: () => void; skip: () => void; mute: () => void }) {
    el('title-tagline').textContent = TITLE.tagline;
    el('title-name').textContent = TITLE.name;
    el('title-premise').textContent = TITLE.premise;
    el('title-credit').textContent = TITLE.credit;
    for (const id of ['title-controls', 'pause-controls']) {
      const list = el(id);
      for (const [set, className] of [
        [CONTROLS, 'kb-only'],
        [TOUCH_CONTROLS, 'touch-only'],
      ] as const) {
        for (const [key, what] of set) {
          const li = document.createElement('li');
          li.className = className;
          const b = document.createElement('b');
          b.textContent = key;
          li.append(b, ` ${what}`);
          list.append(li);
        }
      }
    }
    const keys = el('keys');
    for (const [key, what] of CONTROLS) {
      const span = document.createElement('span');
      const kbd = document.createElement('kbd');
      kbd.textContent = key;
      span.append(kbd, ` ${what}`);
      keys.append(span);
    }

    el('start').addEventListener('click', handlers.start);
    el('resume').addEventListener('click', handlers.resume);
    el('again').addEventListener('click', handlers.again);
    el('dialogue-skip').addEventListener('click', handlers.skip);
    this.muteBtn.addEventListener('click', handlers.mute);
  }

  /* --------------------------------------------------------------- screens -- */

  setTouch(on: boolean, run: RunState): void {
    this.touch = on;
    if (run.dialogue) this.renderDialogue(run);
  }

  showTitle(show: boolean): void {
    this.title.hidden = !show;
    this.hud.hidden = show;
    this.labels.hidden = show;
  }

  showPause(show: boolean): void {
    this.pause.hidden = !show;
    document.body.classList.toggle('paused', show);
    if (show) el('resume').focus();
  }

  setMuted(muted: boolean): void {
    this.muteBtn.firstChild!.textContent = `Sound: ${muted ? 'off' : 'on'} `;
  }

  showEnd(run: RunState): void {
    // A run can end mid-exchange (the clock does not wait for Mordecai).
    this.closeDialogue();
    this.prompt.hidden = true;
    const card = this.end.querySelector('.card') as HTMLElement;
    const stats = el('end-stats');
    stats.replaceChildren();
    const row = (label: string, value: string, hero = false): void => {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      if (hero) dd.className = 'hero';
      stats.append(dt, dd);
    };
    const again = el('again');

    if (run.phase === 'won') {
      const elapsed = run.finalTime ?? run.time;
      card.className = 'card end-card won';
      el('end-eyebrow').textContent = 'Carl and Princess Donut took the stairs';
      el('end-title').textContent = 'FLOOR ONE CLEARED';
      el('end-detail').textContent = 'That is the end of this demo. The dungeon has seventeen more floors and none of them have a biscuit.';
      row('Your time', formatElapsed(elapsed), true);
      row('Left on the clock', formatClock(TUNING.collapseSeconds - elapsed));
      const id = run.achievements[0];
      if (id) row('Achievement', ACHIEVEMENTS[id].title);
      row('Health', `${Math.ceil(run.carl.health)} / ${TUNING.carl.maxHealth}`);
      again.replaceChildren('Play again ', this.kbd('Enter'));
    } else {
      const byTime = run.loss?.cause === 'time';
      card.className = 'card end-card lost';
      el('end-eyebrow').textContent = byTime ? 'Out of time' : 'Out of health';
      el('end-title').textContent = byTime ? 'FLOOR COLLAPSED' : 'CRAWLER DOWN';
      el('end-detail').textContent = run.loss?.detail ?? '';
      row('You lasted', formatElapsed(run.time));
      row('Left on the clock', formatClock(timeRemaining(run)));
      row('Health', `${Math.ceil(run.carl.health)} / ${TUNING.carl.maxHealth}`);
      again.replaceChildren('Retry now ', this.kbd('Enter'));
    }
    this.end.hidden = false;
    again.focus();
  }

  hideEnd(): void {
    this.end.hidden = true;
  }

  private kbd(text: string): HTMLElement {
    const k = document.createElement('kbd');
    k.textContent = text;
    return k;
  }

  /** Clears everything left over from the previous run. */
  reset(): void {
    for (const e of this.entries) e.node.remove();
    this.entries = [];
    for (const f of this.floaters) f.node.remove();
    this.floaters = [];
    this.achievementTtl = 0;
    this.achievementBox.hidden = true;
    this.barkTtl = 0;
    this.bark.hidden = true;
    this.hissTtl = 0;
    this.hiss.hidden = true;
    this.dialogue.hidden = true;
    this.hud.classList.remove('talking');
    this.prompt.hidden = true;
    this.foe.hidden = true;
    this.padFlag.hidden = true;
    this.hurt.classList.remove('hit');
    this.fadeT = 1;
    this.fadeTo = 0;
    this.fadeEl.style.opacity = '0';
    this.lastObjective = '';
  }

  /* ---------------------------------------------------------------- events -- */

  announce(id: AnnouncementId): void {
    const text = withControls(ANNOUNCEMENTS[id], this.touch);
    const node = document.createElement('div');
    node.className = 'ai';
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = 'DUNGEON AI';
    node.append(tag, text);
    // A new line hurries the old one out, so the corner never grows into the play area.
    for (const e of this.entries) e.ttl = Math.min(e.ttl, 1.6);
    this.feed.append(node);
    this.entries.push({ node, ttl: 4.5 + text.length * 0.045 });
    while (this.entries.length > 2) this.entries.shift()?.node.remove();
  }

  achievement(id: AchievementId): void {
    const a = ACHIEVEMENTS[id];
    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.textContent = 'NEW ACHIEVEMENT';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = a.title;
    const body = document.createElement('div');
    body.textContent = a.body;
    const reward = document.createElement('div');
    reward.className = 'reward';
    reward.textContent = a.reward;
    this.achievementBox.replaceChildren(tag, name, body, reward);
    this.achievementBox.hidden = false;
    // Restart the pop animation.
    this.achievementBox.style.animation = 'none';
    void this.achievementBox.offsetWidth;
    this.achievementBox.style.animation = '';
    this.achievementTtl = 11;
  }

  say(id: BarkId): void {
    const text = BARKS[id];
    this.bark.textContent = text;
    this.bark.hidden = false;
    this.barkTtl = 2.6 + text.length * 0.05;
  }

  hissCue(): void {
    this.hiss.hidden = false;
    this.hissTtl = 0.95;
  }

  hurtFlash(): void {
    this.hurt.classList.remove('hit');
    void this.hurt.offsetWidth;
    this.hurt.classList.add('hit');
  }

  /** Pop-up text pinned to a point in the world. */
  floater(text: string, pos: Vec2, height: number, kind: string, life = 0.9): void {
    const node = document.createElement('div');
    node.className = `pin floater ${kind}`;
    node.textContent = text;
    this.labels.append(node);
    this.floaters.push({ node, pos: { ...pos }, height, age: 0, life });
    while (this.floaters.length > 14) this.floaters.shift()?.node.remove();
  }

  fade(to: number, seconds: number): void {
    this.fadeFrom = Number(this.fadeEl.style.opacity || '0');
    this.fadeTo = to;
    this.fadeT = 0;
    this.fadeDur = Math.max(0.01, seconds);
  }

  openDialogue(run: RunState): void {
    this.dialogue.hidden = false;
    this.hud.classList.add('talking');
    this.renderDialogue(run);
  }

  renderDialogue(run: RunState): void {
    const d = run.dialogue;
    if (!d) return;
    const l = d.lines[d.index];
    this.speaker.textContent = l.speaker === 'Donut' ? 'Princess Donut' : l.speaker;
    this.speaker.classList.toggle('donut', l.speaker === 'Donut');
    this.line.textContent = withControls(l.text, this.touch);
  }

  closeDialogue(): void {
    this.dialogue.hidden = true;
    this.hud.classList.remove('talking');
  }

  /* ------------------------------------------------------------- per frame -- */

  private pin(node: HTMLElement, view: GameView, pos: Vec2, height: number, anchor: 'above' | 'centre' = 'above'): boolean {
    const p = view.project(pos, height);
    if (!p.visible) return false;
    const w = node.offsetWidth;
    const h = node.offsetHeight;
    const x = Math.round(Math.min(Math.max(p.x - w / 2, 6), window.innerWidth - w - 6));
    const y = Math.round(anchor === 'above' ? p.y - h : p.y - h / 2);
    node.style.transform = `translate(${x}px, ${y}px)`;
    return true;
  }

  /** True (and remembered) when a node's displayed value needs to change. */
  private changed(node: HTMLElement, value: string): boolean {
    if (this.shown.get(node) === value) return false;
    this.shown.set(node, value);
    return true;
  }

  /**
   * Pins a label beside Donut where it does not cover Carl: above her on the
   * side away from him if that fits on screen, otherwise the next free corner.
   */
  private pinBeside(node: HTMLElement, view: GameView, run: RunState): boolean {
    const d = view.project(run.donut.pos, 0.75);
    if (!d.visible) return false;
    const head = view.project(run.carl.pos, 2.0);
    const feet = view.project(run.carl.pos, 0);
    const half = Math.max(18, (feet.y - head.y) * 0.45);
    const carl = { x0: feet.x - half, x1: feet.x + half, y0: head.y - 6, y1: feet.y + 8 };
    const w = node.offsetWidth;
    const h = node.offsetHeight;
    const maxX = window.innerWidth - w - 6;
    const maxY = window.innerHeight - h - 6;
    const away = feet.x <= d.x;
    const spots = [
      { right: away, above: true },
      { right: !away, above: true },
      { right: away, above: false },
      { right: !away, above: false },
    ].map((s) => ({
      ...s,
      x: Math.round(Math.min(Math.max(s.right ? d.x + 16 : d.x - 16 - w, 6), maxX)),
      y: Math.round(Math.min(Math.max(s.above ? d.y - h - 4 : d.y + 16, 6), maxY)),
    }));
    const clear = (s: { x: number; y: number }): boolean => s.x + w < carl.x0 || s.x > carl.x1 || s.y + h < carl.y0 || s.y > carl.y1;
    const spot = spots.find(clear) ?? spots[0];
    node.style.transformOrigin = `${spot.right ? 'left' : 'right'} ${spot.above ? 'bottom' : 'top'}`;
    node.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
    node.classList.toggle('flip', !spot.right);
    node.classList.toggle('below', !spot.above);
    return true;
  }

  /** `dt` is game time: zero while paused. */
  update(run: RunState, view: GameView, dt: number): void {
    const c = run.carl;

    // Health.
    const hp = Math.ceil(c.health);
    if (this.changed(this.hpNum, String(hp))) {
      this.hpNum.textContent = String(hp);
      this.hpFill.style.width = `${(c.health / TUNING.carl.maxHealth) * 100}%`;
      this.hpFill.classList.toggle('low', c.health <= 30);
      this.hpBar.setAttribute('aria-valuenow', String(hp));
    }

    // Inventory.
    // Touch screens get shorter chips: the EAT button already shows the count.
    const biscuits = run.inventory.biscuits;
    if (this.changed(this.biscuit, `${biscuits}:${this.touch}`)) {
      this.biscuit.className = biscuits > 0 ? 'chip have' : 'chip';
      const label = this.touch ? `Biscuit ×${biscuits}` : ` Healing biscuit ×${biscuits}`;
      this.biscuit.replaceChildren(...(biscuits > 0 ? [this.kbd('H'), label] : ['No biscuit']));
    }
    if (this.changed(this.pass, `${run.inventory.pass}:${this.touch}`)) {
      this.pass.className = run.inventory.pass ? 'chip have pass' : 'chip';
      this.pass.textContent = run.inventory.pass ? (this.touch ? '✓ Pass' : '✓ Maintenance pass') : 'No pass';
    }

    // Clock.
    const left = timeRemaining(run);
    const clockText = formatClock(left);
    if (this.changed(this.clock, clockText)) this.clock.textContent = clockText;
    const stopped = run.finalTime !== null;
    const clockLabel = stopped ? 'CLOCK STOPPED' : left <= 60 ? 'COLLAPSE IMMINENT' : 'FLOOR COLLAPSES IN';
    if (this.changed(this.clockLabel, clockLabel)) this.clockLabel.textContent = clockLabel;
    const clockClass = `panel clock${stopped ? ' stopped' : left <= 60 ? ' danger' : left <= 120 ? ' warn' : ''}`;
    if (this.changed(this.clockPanel, clockClass)) this.clockPanel.className = clockClass;

    // Objective and location.
    const objective = objectiveFor(run);
    if (objective !== this.lastObjective) {
      this.lastObjective = objective;
      this.objective.textContent = objective;
      this.objective.classList.remove('fresh');
      void this.objective.offsetWidth;
      this.objective.classList.add('fresh');
    }
    const where = regionAt(c.pos)?.name ?? '';
    if (this.changed(this.location, where)) this.location.textContent = where ? `◆ ${where}` : '';

    // Interaction prompt, next to the thing it acts on.
    const prompt = run.phase === 'playing' ? run.prompt : null;
    if (prompt) {
      const promptClass = `pin prompt${prompt.urgent ? ' urgent' : prompt.enabled ? '' : ' off'}`;
      if (this.changed(this.promptText, prompt.label)) this.promptText.textContent = prompt.label;
      if (this.changed(this.prompt, promptClass)) this.prompt.className = promptClass;
      this.prompt.hidden = false;
      if (!this.pin(this.prompt, view, prompt.pos, prompt.height)) this.prompt.hidden = true;
    } else {
      this.prompt.hidden = true;
    }

    // Foreman's health bar and state, over his head.
    const f = run.foreman;
    const showFoe = run.phase === 'playing' && f.mode !== 'defeated' && (f.aggro || f.health < TUNING.foreman.maxHealth);
    if (showFoe) {
      this.foe.hidden = false;
      if (this.changed(this.foeFill, String(f.health))) this.foeFill.style.width = `${(f.health / TUNING.foreman.maxHealth) * 100}%`;
      if (this.changed(this.foeState, f.mode)) this.foeState.textContent = FOE_STATE[f.mode] ?? '';
      if (!this.pin(this.foe, view, f.pos, view.foremanLabelHeight())) this.foe.hidden = true;
    } else {
      this.foe.hidden = true;
    }

    // "ON THE PAD" flag: text to go with the strobing outline.
    const onPad = run.phase === 'playing' && run.encounter.resolution === null && f.aggro && inRect(f.pos, floor.pad, 0.1);
    if (onPad) {
      this.padFlag.hidden = false;
      const centre = rectCenter(floor.pad);
      if (!this.pin(this.padFlag, view, { x: centre.x, z: floor.pad.z1 + 0.35 }, 0.1, 'centre')) this.padFlag.hidden = true;
    } else {
      this.padFlag.hidden = true;
    }

    // Donut's speech bubble and hiss cue sit beside her, on the side away from Carl.
    this.barkTtl -= dt;
    if (this.barkTtl <= 0 || run.dialogue) this.bark.hidden = true;
    if (!this.bark.hidden && !this.pinBeside(this.bark, view, run)) this.bark.hidden = true;
    this.hissTtl -= dt;
    if (this.hissTtl <= 0) this.hiss.hidden = true;
    if (!this.hiss.hidden) {
      this.bark.hidden = true;
      const wobble = 1 + Math.sin(performance.now() / 28) * 0.06;
      if (this.pinBeside(this.hiss, view, run)) this.hiss.style.transform += ` scale(${wobble})`;
      else this.hiss.hidden = true;
    }

    // Floaters drift up and fade.
    for (const fl of this.floaters) {
      fl.age += dt;
      const k = fl.age / fl.life;
      if (k >= 1) {
        fl.node.remove();
        continue;
      }
      if (this.pin(fl.node, view, fl.pos, fl.height + k * 0.9)) {
        fl.node.style.opacity = String(k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
      } else {
        fl.node.style.opacity = '0';
      }
    }
    this.floaters = this.floaters.filter((fl) => fl.age < fl.life);

    // Dungeon AI feed and achievement card expire on game time.
    for (const e of this.entries) {
      e.ttl -= dt;
      if (e.ttl <= 0.5) e.node.classList.add('leaving');
      if (e.ttl <= 0) e.node.remove();
    }
    this.entries = this.entries.filter((e) => e.ttl > 0);
    if (this.achievementTtl > 0) {
      this.achievementTtl -= dt;
      if (this.achievementTtl <= 0) this.achievementBox.hidden = true;
    }
  }

  /** Screen fades run on real time so they finish under the end screen. */
  tickFade(realDt: number): void {
    if (this.fadeT >= 1) return;
    this.fadeT = Math.min(1, this.fadeT + realDt / this.fadeDur);
    this.fadeEl.style.opacity = String(this.fadeFrom + (this.fadeTo - this.fadeFrom) * this.fadeT);
  }
}
