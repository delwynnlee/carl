/**
 * On-screen controls for phones and tablets: a floating thumb stick on the
 * left half of the screen and PUNCH / DODGE / USE / EAT buttons on the right.
 * Everything feeds the same Input the keyboard does, so the simulation cannot
 * tell the two apart and a tap is one action, exactly like a key press.
 */
import type { RunState } from './game/state.ts';
import type { Action, Input } from './input.ts';

/** How far the knob travels from the centre of the stick, in CSS pixels. */
const STICK_RADIUS = 52;
/** Below this fraction of a full push the stick reads as centred. */
const DEAD_ZONE = 0.22;
/** Past this distance the stick's base slides after the thumb. */
const FOLLOW = 1.3;

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

export class TouchControls {
  private readonly root = el('touch');
  private readonly zone = el('stick-zone');
  private readonly base = el('stick');
  private readonly knob = el('stick-knob');
  private readonly use = el('t-use');
  private readonly useLabel = el('t-use-label');
  private readonly eat = el('t-eat');
  private readonly eatCount = el('t-eat-count');
  private readonly dodge = el('t-dodge');

  private on = false;
  private stickId: number | null = null;
  private origin = { x: 0, y: 0 };
  private readonly shown = new Map<HTMLElement, string>();
  private readonly listeners: (() => void)[] = [];

  private readonly input: Input;
  /** Runs on any touch of the controls: the first one is a chance to unlock audio. */
  private readonly onTouch: () => void;

  constructor(input: Input, onTouch: () => void) {
    this.input = input;
    this.onTouch = onTouch;
    this.zone.addEventListener('pointerdown', (e) => this.stickDown(e));
    this.zone.addEventListener('pointermove', (e) => this.stickMove(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.zone.addEventListener(type, (e) => {
        if (e.pointerId === this.stickId) this.stickUp();
      });
    }

    for (const button of document.querySelectorAll<HTMLElement>('[data-action]')) {
      const action = button.dataset.action as Action;
      button.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.onTouch();
        this.input.trigger(action);
        button.classList.add('down');
        try {
          button.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic pointers cannot be captured; the press still counts.
        }
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
        button.addEventListener(type, () => button.classList.remove('down'));
      }
      button.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    // A tap on Mordecai's dialogue box moves the exchange on a line.
    el('dialogue').addEventListener('pointerdown', (e) => {
      if ((e.target as Element).closest('button')) return;
      this.onTouch();
      this.input.trigger('confirm');
    });

    input.onRelease(() => this.stickUp());
  }

  get enabled(): boolean {
    return this.on;
  }

  /** Switches the page to the touch layout. Stays on once a touch is seen. */
  enable(): void {
    if (this.on) return;
    this.on = true;
    document.body.classList.add('touch');
    for (const listener of this.listeners) listener();
  }

  onEnable(listener: () => void): void {
    this.listeners.push(listener);
  }

  /** Shows the pad only while there is a run to steer, and keeps the buttons in step with it. */
  update(run: RunState, active: boolean): void {
    if (!this.on) return;
    if (this.root.hidden === active) {
      this.root.hidden = !active;
      if (!active) this.stickUp();
    }
    if (!active) return;

    const prompt = run.prompt;
    const talking = run.dialogue !== null;
    const useState = talking ? 'ready' : prompt ? (prompt.urgent ? 'urgent' : prompt.enabled ? 'ready' : 'idle') : 'idle';
    this.setClass(this.use, `tbtn use ${useState}`);
    this.setText(this.useLabel, talking ? 'NEXT' : 'USE');

    const biscuits = run.inventory.biscuits;
    this.setClass(this.eat, `tbtn eat${biscuits > 0 ? '' : ' empty'}`);
    this.setText(this.eatCount, biscuits > 0 ? `×${biscuits}` : '');

    const cooling = run.carl.dodgeCooldown > 0 || run.carl.dodgeT > 0;
    this.setClass(this.dodge, `tbtn dodge${cooling ? ' cooling' : ''}`);
  }

  /* DOM writes only on change: these run every frame. */
  private setClass(node: HTMLElement, value: string): void {
    if (this.shown.get(node) === value) return;
    this.shown.set(node, value);
    node.className = value;
  }

  private setText(node: HTMLElement, value: string): void {
    if (this.shown.get(node) === value) return;
    this.shown.set(node, value);
    node.textContent = value;
  }

  /* ------------------------------------------------------------ the stick -- */

  private stickDown(e: PointerEvent): void {
    if (this.stickId !== null) return;
    e.preventDefault();
    this.onTouch();
    this.stickId = e.pointerId;
    try {
      this.zone.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointers cannot be captured.
    }
    // The stick appears under the thumb, kept fully on screen.
    const margin = STICK_RADIUS + 14;
    this.origin = {
      x: Math.min(Math.max(e.clientX, margin), window.innerWidth - margin),
      y: Math.min(Math.max(e.clientY, margin), window.innerHeight - margin),
    };
    this.base.classList.add('active');
    this.stickMove(e);
  }

  private stickMove(e: PointerEvent): void {
    if (e.pointerId !== this.stickId) return;
    let dx = e.clientX - this.origin.x;
    let dy = e.clientY - this.origin.y;
    let d = Math.hypot(dx, dy);
    const reach = STICK_RADIUS * FOLLOW;
    if (d > reach) {
      // Drag the base along so the thumb never runs off the end of the stick.
      this.origin.x += (dx / d) * (d - reach);
      this.origin.y += (dy / d) * (d - reach);
      dx = e.clientX - this.origin.x;
      dy = e.clientY - this.origin.y;
      d = reach;
    }
    const k = d > STICK_RADIUS ? STICK_RADIUS / d : 1;
    const size = this.base.offsetWidth || STICK_RADIUS * 2.4;
    this.base.style.left = `${this.origin.x - size / 2}px`;
    this.base.style.top = `${this.origin.y - size / 2}px`;
    this.base.style.bottom = 'auto';
    this.knob.style.transform = `translate(calc(-50% + ${dx * k}px), calc(-50% + ${dy * k}px))`;
    if (d / STICK_RADIUS < DEAD_ZONE) this.input.setStick(0, 0);
    else this.input.setStick(dx / d, dy / d);
  }

  private stickUp(): void {
    this.stickId = null;
    this.input.setStick(0, 0);
    this.base.classList.remove('active');
    this.base.style.left = '';
    this.base.style.top = '';
    this.base.style.bottom = '';
    this.knob.style.transform = '';
  }
}
