/**
 * Player input from the keyboard and the on-screen touch controls. Movement is
 * read from held keys or the thumb stick; every other action is edge-triggered,
 * so one key press or one tap produces exactly one action no matter how long it
 * is held or how many times the run has been restarted.
 */

export type Action = 'punch' | 'dodge' | 'interact' | 'biscuit' | 'pause' | 'confirm' | 'skip' | 'mute' | 'retry';

const ACTIONS: Record<string, Action> = {
  Space: 'punch',
  ShiftLeft: 'dodge',
  ShiftRight: 'dodge',
  KeyE: 'interact',
  KeyH: 'biscuit',
  Escape: 'pause',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  KeyQ: 'skip',
  KeyM: 'mute',
  KeyR: 'retry',
};

const MOVES: Record<string, readonly [number, number]> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

export class Input {
  private readonly held = new Set<string>();
  private readonly pressed = new Set<Action>();
  /** Thumb-stick direction, screen-relative; zero when no thumb is on it. */
  private stick = { x: 0, z: 0 };
  private readonly releaseListeners: (() => void)[] = [];

  constructor(target: Window) {
    target.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const known = e.code in ACTIONS || e.code in MOVES;
      if (!known) return;
      // Keep Space and the arrows from scrolling or re-clicking a focused button.
      e.preventDefault();
      if (e.repeat) return;
      if (e.code in MOVES) this.held.add(e.code);
      const action = ACTIONS[e.code];
      if (action) this.pressed.add(action);
    });
    target.addEventListener('keyup', (e) => {
      this.held.delete(e.code);
    });
  }

  /** Screen-relative move direction from the keys held right now, else the stick. */
  move(): { x: number; z: number } {
    let x = 0;
    let z = 0;
    for (const code of this.held) {
      const m = MOVES[code];
      if (m) {
        x += m[0];
        z += m[1];
      }
    }
    if (x !== 0 || z !== 0) return { x: Math.sign(x), z: Math.sign(z) };
    return { ...this.stick };
  }

  /** Sets the thumb-stick direction (screen x to the right, z down the screen). */
  setStick(x: number, z: number): void {
    this.stick = { x, z };
  }

  /** An on-screen button press: the same one-shot action a key press makes. */
  trigger(action: Action): void {
    this.pressed.add(action);
  }

  /** Called whenever input is dropped, so on-screen controls can let go too. */
  onRelease(listener: () => void): void {
    this.releaseListeners.push(listener);
  }

  /** Returns the actions pressed since the last call, and forgets them. */
  takePressed(): Set<Action> {
    const out = new Set(this.pressed);
    this.pressed.clear();
    return out;
  }

  /** Drops held keys and the stick: used on pause and blur so nothing sticks. */
  release(): void {
    this.held.clear();
    this.pressed.clear();
    this.stick = { x: 0, z: 0 };
    for (const listener of this.releaseListeners) listener();
  }
}
