/**
 * Procedural canvas textures. Every piece of art in the game is drawn here or
 * built from primitives, so there are no external image assets.
 */
import * as THREE from 'three';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return [c, ctx];
}

function finish(c: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const SIGN_FONT = '900 %px "Arial Black", "Helvetica Neue", Arial, sans-serif';

function font(px: number): string {
  return SIGN_FONT.replace('%', String(px));
}

export type Glyph = 'stairs' | 'envelope' | 'shield' | 'none';

function drawGlyph(ctx: CanvasRenderingContext2D, glyph: Glyph, x: number, y: number, s: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = s * 0.11;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (glyph === 'stairs') {
    // Descending steps with a down arrow.
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, -s * 0.4);
    ctx.lineTo(-s * 0.17, -s * 0.4);
    ctx.lineTo(-s * 0.17, -s * 0.05);
    ctx.lineTo(s * 0.16, -s * 0.05);
    ctx.lineTo(s * 0.16, s * 0.3);
    ctx.lineTo(s * 0.5, s * 0.3);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s * 0.18, -s * 0.5);
    ctx.lineTo(s * 0.5, -s * 0.18);
    ctx.moveTo(s * 0.5, -s * 0.18);
    ctx.lineTo(s * 0.5, -s * 0.42);
    ctx.moveTo(s * 0.5, -s * 0.18);
    ctx.lineTo(s * 0.26, -s * 0.18);
    ctx.stroke();
  } else if (glyph === 'envelope') {
    ctx.strokeRect(-s * 0.5, -s * 0.32, s, s * 0.64);
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, -s * 0.32);
    ctx.lineTo(0, s * 0.08);
    ctx.lineTo(s * 0.5, -s * 0.32);
    ctx.stroke();
  } else if (glyph === 'shield') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.4, -s * 0.42);
    ctx.lineTo(s * 0.4, -s * 0.42);
    ctx.lineTo(s * 0.4, s * 0.05);
    ctx.quadraticCurveTo(s * 0.35, s * 0.4, 0, s * 0.5);
    ctx.quadraticCurveTo(-s * 0.35, s * 0.4, -s * 0.4, s * 0.05);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.16, 0);
    ctx.lineTo(-s * 0.02, s * 0.16);
    ctx.lineTo(s * 0.2, -s * 0.16);
    ctx.stroke();
  }
  ctx.restore();
}

export interface SignOptions {
  lines: string[];
  color: string;
  background?: string;
  border?: string;
  glyph?: Glyph;
  /** Canvas pixels per world unit of sign width. */
  width?: number;
  height?: number;
  fontScale?: number;
}

/** A wall or hanging sign: text, optional pictogram, optional plate. */
export function signTexture(o: SignOptions): THREE.CanvasTexture {
  const w = o.width ?? 512;
  const h = o.height ?? 160;
  const [c, ctx] = canvas(w, h);
  if (o.background) {
    ctx.fillStyle = o.background;
    ctx.fillRect(0, 0, w, h);
  }
  if (o.border) {
    ctx.strokeStyle = o.border;
    ctx.lineWidth = Math.max(6, h * 0.06);
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
  }
  const glyph = o.glyph ?? 'none';
  const glyphSize = glyph === 'none' ? 0 : h * 0.6;
  const textLeft = glyph === 'none' ? 0 : glyphSize + h * 0.3;
  if (glyph !== 'none') drawGlyph(ctx, glyph, h * 0.2 + glyphSize / 2, h / 2, glyphSize, o.color);

  const lineH = (h * 0.8) / o.lines.length;
  let px = lineH * 0.82 * (o.fontScale ?? 1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = o.color;
  const avail = w - textLeft - h * 0.2;
  ctx.font = font(px);
  const widest = Math.max(...o.lines.map((l) => ctx.measureText(l).width));
  if (widest > avail) px *= avail / widest;
  ctx.font = font(px);
  o.lines.forEach((line, i) => {
    ctx.fillText(line, textLeft + (w - textLeft) / 2, h * 0.1 + lineH * (i + 0.5) + px * 0.04);
  });
  return finish(c);
}

export interface FloorMarkOptions {
  text: string;
  color: string;
  glyph?: Glyph;
  /** Arrow drawn at either end of the stencil. */
  arrow?: 'left' | 'right' | 'up' | 'down' | 'none';
  width?: number;
  height?: number;
}

/** Stencilled paint on the floor: worn text, a pictogram and a direction arrow. */
export function floorMarkTexture(o: FloorMarkOptions): THREE.CanvasTexture {
  const w = o.width ?? 512;
  const h = o.height ?? 128;
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = o.color;
  ctx.strokeStyle = o.color;
  const arrow = o.arrow ?? 'none';
  const glyph = o.glyph ?? 'none';
  const pad = h * 0.12;
  let left = pad;
  let right = w - pad;
  const a = h * 0.34;

  const drawArrow = (cx: number, dir: 'left' | 'right' | 'up' | 'down'): void => {
    ctx.save();
    ctx.translate(cx, h / 2);
    ctx.rotate(dir === 'right' ? 0 : dir === 'left' ? Math.PI : dir === 'up' ? -Math.PI / 2 : Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(a, 0);
    ctx.lineTo(-a * 0.2, -a * 0.9);
    ctx.lineTo(-a * 0.2, -a * 0.35);
    ctx.lineTo(-a, -a * 0.35);
    ctx.lineTo(-a, a * 0.35);
    ctx.lineTo(-a * 0.2, a * 0.35);
    ctx.lineTo(-a * 0.2, a * 0.9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  if (arrow === 'left' || arrow === 'up') {
    drawArrow(left + a, arrow);
    left += a * 2 + pad;
  } else if (arrow === 'right' || arrow === 'down') {
    drawArrow(right - a, arrow);
    right -= a * 2 + pad;
  }
  if (glyph !== 'none') {
    const s = h * 0.62;
    if (arrow === 'right' || arrow === 'down') {
      drawGlyph(ctx, glyph, left + s / 2, h / 2, s, o.color);
      left += s + pad;
    } else {
      drawGlyph(ctx, glyph, right - s / 2, h / 2, s, o.color);
      right -= s + pad;
    }
  }
  let px = h * 0.56;
  ctx.font = font(px);
  const avail = right - left;
  const tw = ctx.measureText(o.text).width;
  if (tw > avail) px *= avail / tw;
  ctx.font = font(px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(o.text, (left + right) / 2, h / 2 + px * 0.04);

  // Wear: scuff the paint so it reads as stencilled, not printed.
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 260; i++) {
    ctx.globalAlpha = 0.25 + Math.random() * 0.5;
    ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 5, 1 + Math.random() * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  return finish(c);
}

/** Chevron row for the "this way to the stairs" floor marking. */
export function chevronTexture(color: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 128);
  ctx.strokeStyle = color;
  ctx.lineWidth = 16;
  ctx.lineJoin = 'miter';
  for (let i = 0; i < 3; i++) {
    const y = 104 - i * 36;
    ctx.globalAlpha = 0.45 + i * 0.25;
    ctx.beginPath();
    ctx.moveTo(48, y);
    ctx.lineTo(128, y - 44);
    ctx.lineTo(208, y);
    ctx.stroke();
  }
  return finish(c);
}

/** Black-and-yellow hazard border with the pad's name, for the sorting pad. */
export function padTexture(): THREE.CanvasTexture {
  const s = 768;
  const [c, ctx] = canvas(s, s);
  ctx.fillStyle = '#14161b';
  ctx.fillRect(0, 0, s, s);

  // Diagonal hazard stripes, clipped to a border band.
  const band = 78;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, s, s);
  ctx.rect(band, band, s - band * 2, s - band * 2);
  ctx.clip('evenodd');
  ctx.fillStyle = '#f2c230';
  ctx.fillRect(0, 0, s, s);
  ctx.fillStyle = '#16171b';
  for (let x = -s; x < s * 2; x += 96) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 48, 0);
    ctx.lineTo(x + 48 - s, s);
    ctx.lineTo(x - s, s);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Target cross and corner brackets: "something lands here".
  ctx.strokeStyle = '#f2c230';
  ctx.lineWidth = 10;
  const m = band + 46;
  const L = 86;
  for (const [cx, cy, sx, sy] of [
    [m, m, 1, 1],
    [s - m, m, -1, 1],
    [m, s - m, 1, -1],
    [s - m, s - m, -1, -1],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(cx + L * sx, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + L * sy);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2 + 26, 120, 0, Math.PI * 2);
  ctx.moveTo(s / 2 - 160, s / 2 + 26);
  ctx.lineTo(s / 2 + 160, s / 2 + 26);
  ctx.moveTo(s / 2, s / 2 - 134);
  ctx.lineTo(s / 2, s / 2 + 186);
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#f2c230';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(74);
  ctx.fillText('SORTING PAD', s / 2, band + 96);
  ctx.font = font(40);
  ctx.fillText('PRESS LANDS HERE', s / 2, s - band - 62);
  return finish(c);
}

/** The red rubber-stamp mark itself. */
export function stampTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 512);
  ctx.translate(256, 256);
  ctx.rotate(-0.22);
  ctx.strokeStyle = '#ff3b30';
  ctx.fillStyle = '#ff3b30';
  ctx.lineWidth = 16;
  ctx.strokeRect(-226, -120, 452, 240);
  ctx.lineWidth = 6;
  ctx.strokeRect(-206, -100, 412, 200);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(84);
  ctx.fillText('RETURN', 0, -42);
  ctx.font = font(66);
  ctx.fillText('TO SENDER', 0, 48);
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 500; i++) {
    ctx.globalAlpha = 0.3 + Math.random() * 0.6;
    ctx.fillRect(-256 + Math.random() * 512, -256 + Math.random() * 512, 2 + Math.random() * 7, 1 + Math.random() * 3);
  }
  return finish(c);
}

/** Scrolling chevrons for the foreman's charge lane. */
export function laneTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = 'rgba(255, 60, 40, 0.34)';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(255, 236, 200, 0.95)';
  ctx.beginPath();
  ctx.moveTo(14, 100);
  ctx.lineTo(64, 40);
  ctx.lineTo(114, 100);
  ctx.lineTo(114, 70);
  ctx.lineTo(64, 10);
  ctx.lineTo(14, 70);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 60, 40, 1)';
  ctx.fillRect(0, 0, 9, 128);
  ctx.fillRect(119, 0, 9, 128);
  const tex = finish(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** White boxers with red hearts. */
export function boxersTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 64);
  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#e0342f';
  const heart = (x: number, y: number, s: number): void => {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.35);
    ctx.bezierCurveTo(x - s, y - s * 0.3, x - s * 0.45, y - s * 0.95, x, y - s * 0.35);
    ctx.bezierCurveTo(x + s * 0.45, y - s * 0.95, x + s, y - s * 0.3, x, y + s * 0.35);
    ctx.fill();
  };
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 6; col++) {
      heart(12 + col * 22 + (row % 2) * 11, 14 + row * 20, 7);
    }
  }
  ctx.fillStyle = '#d8d3c8';
  ctx.fillRect(0, 0, 128, 6);
  const tex = finish(c);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** Soft radial glow, for light pools and pickup beams. */
export function glowTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return finish(c);
}

/** Pigeonhole shelving for the mailroom's back wall. */
export function pigeonholeTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 128);
  ctx.fillStyle = '#5a4128';
  ctx.fillRect(0, 0, 256, 128);
  const colors = ['#efe6d0', '#d9c9a3', '#c8d6e0', '#e8b9a0', '#1c1611', '#1c1611'];
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 8; x++) {
      ctx.fillStyle = '#1c1611';
      ctx.fillRect(x * 32 + 3, y * 32 + 3, 26, 26);
      const n = Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = colors[Math.floor(Math.random() * colors.length)];
        ctx.fillRect(x * 32 + 5 + i * 6, y * 32 + 8 + Math.random() * 6, 4, 20);
      }
    }
  }
  return finish(c);
}

/** A row of book spines for the guild shelf. */
export function booksTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 128);
  ctx.fillStyle = '#3d2a18';
  ctx.fillRect(0, 0, 256, 128);
  const colors = ['#8a2f2a', '#2f5d8a', '#3d7a4a', '#b8912f', '#5a3a7a', '#a35a2a', '#cfc4a8'];
  for (let shelf = 0; shelf < 2; shelf++) {
    let x = 6;
    while (x < 246) {
      const bw = 8 + Math.random() * 10;
      const bh = 40 + Math.random() * 14;
      ctx.fillStyle = colors[Math.floor(Math.random() * colors.length)];
      ctx.fillRect(x, shelf * 64 + 58 - bh, bw - 1, bh);
      x += bw;
    }
    ctx.fillStyle = '#241708';
    ctx.fillRect(0, shelf * 64 + 58, 256, 6);
  }
  return finish(c);
}

/** Woven rug for the safe room. */
export function rugTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 160);
  ctx.fillStyle = '#7a2e2a';
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = '#d9a441';
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, 232, 136);
  ctx.strokeStyle = '#2e4a6b';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, 208, 112);
  ctx.fillStyle = '#d9a441';
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.translate(48 + i * 40, 80);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-10, -10, 20, 20);
    ctx.restore();
  }
  return finish(c);
}
