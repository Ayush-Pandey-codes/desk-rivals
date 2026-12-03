"use client";

import type { DeskSpec, PenSpec } from "@/shared/types";

/**
 * Original procedural artwork for Desk Rivals.
 *
 * Pens, desk surfaces, shadows and effects are all painted at runtime with
 * the Canvas 2D API from the specifications in shared/pens.ts. No third-party
 * sprites are used, and the same painters feed both the WebGL game scene and
 * the React previews in the shop and collection.
 */

export const PEN_TEX_SCALE = 3;
export const PEN_PAD = 7;
export const DESK_EDGE = 18;
export const DESK_FRONT = 30;
const DESK_RADIUS = 22;

/* ------------------------------------------------------------- helpers */

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = parseHex(a);
  const [r2, g2, b2] = parseHex(b);
  const c = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `rgb(${c(r1, r2)}, ${c(g1, g2)}, ${c(b1, b2)})`;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Metal = "chrome" | "gold" | "black";
const METALS: Record<Metal, string[]> = {
  chrome: ["#2f333a", "#aab2be", "#ffffff", "#8d96a4", "#23272d"],
  gold: ["#5a3c0c", "#d4a23a", "#fff3c2", "#c8922a", "#4a3008"],
  black: ["#050506", "#34373d", "#8b9099", "#26282d", "#030304"],
};

function metalGradient(ctx: CanvasRenderingContext2D, y0: number, y1: number, kind: Metal): CanvasGradient {
  const p = METALS[kind];
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, p[0]);
  g.addColorStop(0.2, p[1]);
  g.addColorStop(0.4, p[2]);
  g.addColorStop(0.6, p[1]);
  g.addColorStop(0.84, p[3]);
  g.addColorStop(1, p[4]);
  return g;
}

/** Cylindrical shading across a barrel of the given width. */
function bodyGradient(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number,
  base: string,
  light: string,
  shade: string,
): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, shade);
  g.addColorStop(0.16, base);
  g.addColorStop(0.42, light);
  g.addColorStop(0.62, base);
  g.addColorStop(1, shade);
  return g;
}

function edgeShade(ctx: CanvasRenderingContext2D, y0: number, y1: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, "rgba(0,0,0,0.7)");
  g.addColorStop(0.28, "rgba(0,0,0,0.04)");
  g.addColorStop(0.5, "rgba(255,255,255,0.1)");
  g.addColorStop(0.75, "rgba(0,0,0,0.08)");
  g.addColorStop(1, "rgba(0,0,0,0.78)");
  return g;
}

/* ---------------------------------------------------------------- pens */

export function penCanvasSize(spec: PenSpec): { w: number; h: number } {
  return { w: spec.stats.length + PEN_PAD * 2, h: spec.stats.width * 1.1 + PEN_PAD * 2 };
}

interface Layout {
  L: number;
  W: number;
  rear: number;
  tipEnd: number;
  capLen: number;
  capW: number;
  tipLen: number;
  gripLen: number;
  gripW: number;
  barrelX0: number;
  barrelX1: number;
  gripX0: number;
  tipX0: number;
}

function layout(spec: PenSpec): Layout {
  const L = spec.stats.length;
  const W = spec.stats.width;
  const tip = spec.visual.tip;
  const capLen = L * (tip === "fountain" ? 0.3 : 0.27);
  const tipLen = L * (tip === "fountain" ? 0.15 : tip === "gel" ? 0.12 : 0.1);
  const gripLen = L * 0.14;
  const rear = -L / 2;
  const tipEnd = L / 2;
  const tipX0 = tipEnd - tipLen;
  const gripX0 = tipX0 - gripLen;
  return {
    L,
    W,
    rear,
    tipEnd,
    capLen,
    capW: W * 1.1,
    tipLen,
    gripLen,
    gripW: W * 0.94,
    barrelX0: rear + capLen,
    barrelX1: gripX0,
    gripX0,
    tipX0,
  };
}

/** Paint a pen in unit coordinates: centred on the origin, tip towards +x. */
export function drawPen(ctx: CanvasRenderingContext2D, spec: PenSpec): void {
  const v = spec.visual;
  const p = layout(spec);
  const { W } = p;
  const capMetal: Metal = v.clip === "none" ? "chrome" : v.clip;
  const metalBody = v.material === "metal" || v.material === "gold";
  const bx0 = p.barrelX0 - 2;
  const blen = p.barrelX1 - p.barrelX0 + 4;

  /* ---- barrel ---- */
  ctx.save();
  roundRect(ctx, bx0, -W / 2, blen, W, W * 0.2);
  ctx.clip();
  if (v.material === "clear") {
    // Ink refill visible through the translucent barrel.
    ctx.fillStyle = v.ink ?? "#222";
    roundRect(ctx, p.barrelX0, -W * 0.16, blen, W * 0.32, W * 0.16);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    ctx.fillRect(p.barrelX0, -W * 0.16, blen, W * 0.07);
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = bodyGradient(ctx, -W / 2, W / 2, v.barrel, v.barrelLight, v.barrelShade);
    ctx.fillRect(bx0, -W / 2, blen, W);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.fillRect(p.barrelX0, -W / 2, blen, 0.9);
    ctx.fillRect(p.barrelX0, W / 2 - 0.9, blen, 0.9);
  } else if (v.material === "carbon") {
    const c = W / 2;
    const n = Math.ceil(blen / c);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 2; j++) {
        const x = bx0 + i * c;
        const y = -W / 2 + j * c;
        const dark = (i + j) % 2 === 0;
        ctx.fillStyle = dark ? "#14161a" : "#2b2f36";
        ctx.fillRect(x, y, c + 0.3, c + 0.3);
        ctx.fillStyle = dark ? "rgba(255,255,255,0.03)" : "rgba(255,255,255,0.15)";
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + c, y);
        ctx.lineTo(x, y + c);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.fillStyle = edgeShade(ctx, -W / 2, W / 2);
    ctx.fillRect(bx0, -W / 2, blen, W);
  } else {
    ctx.fillStyle = bodyGradient(ctx, -W / 2, W / 2, v.barrel, v.barrelLight, v.barrelShade);
    ctx.fillRect(bx0, -W / 2, blen, W);
    if (metalBody) {
      const r = rng(spec.id.length * 97 + 3);
      for (let i = 0; i < 16; i++) {
        const y = -W / 2 + r() * W;
        ctx.fillStyle = r() > 0.5 ? `rgba(255,255,255,${0.04 + r() * 0.07})` : `rgba(0,0,0,${0.05 + r() * 0.08})`;
        ctx.fillRect(bx0, y, blen, 0.45);
      }
    }
    if (v.material === "resin") {
      const r = rng(spec.id.length * 31 + 11);
      for (let i = 0; i < 9; i++) {
        const x = bx0 + r() * blen;
        const y = (r() - 0.5) * W * 0.7;
        const rad = 5 + r() * 9;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, mix(v.barrelLight, "#ffffff", 0.2));
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = 0.16;
        ctx.fillStyle = g;
        ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        ctx.globalAlpha = 1;
      }
    }
  }

  if (v.pattern === "hex") {
    ctx.fillStyle = "rgba(255,255,255,0.3)";
    ctx.fillRect(bx0, -0.6, blen, 1.2);
    ctx.fillStyle = "rgba(0,0,0,0.16)";
    ctx.fillRect(bx0, -W * 0.27, blen, 0.5);
    ctx.fillRect(bx0, W * 0.27, blen, 0.5);
  } else if (v.pattern === "rings") {
    const ring = (x: number, w: number) => {
      ctx.fillStyle = metalGradient(ctx, -W / 2, W / 2, v.tipColor === "gold" ? "gold" : "chrome");
      ctx.fillRect(x, -W / 2, w, W);
    };
    ring(p.barrelX0 + 5, 2.4);
    ring(p.barrelX0 + 9, 0.9);
    ring(p.barrelX1 - 10, 2.4);
    ring(p.barrelX1 - 14, 0.9);
  } else if (v.pattern === "engraved") {
    ctx.strokeStyle = v.material === "gold" ? "rgba(90,60,12,0.3)" : "rgba(0,0,0,0.28)";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let x = bx0 - W; x < p.barrelX1; x += 3.2) {
      ctx.moveTo(x, W / 2);
      ctx.lineTo(x + W, -W / 2);
    }
    ctx.stroke();
  } else if (v.pattern === "laurel") {
    const span = blen * 0.52;
    const n = Math.floor(span / 6.5);
    for (let i = 0; i < n; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      ctx.save();
      ctx.translate(p.barrelX0 + 5 + i * 6.5, side * 1.7);
      ctx.rotate(side * 0.62);
      ctx.fillStyle = "rgba(232,188,82,0.95)";
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.3, 1.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Imprint
  let fs = W * 0.46;
  const font = (size: number) =>
    `700 ${size}px "Plus Jakarta Sans Variable", "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif`;
  ctx.font = font(fs);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const maxW = blen * (v.pattern === "laurel" ? 0.38 : 0.8);
  const measured = ctx.measureText(v.imprint).width;
  if (measured > maxW) {
    fs = (fs * maxW) / measured;
    ctx.font = font(fs);
  }
  ctx.fillStyle = v.imprintColor;
  ctx.globalAlpha = v.material === "clear" ? 0.92 : 0.85;
  ctx.fillText(v.imprint, v.pattern === "laurel" ? p.barrelX0 + blen * 0.72 : p.barrelX0 + blen * 0.5, 0.4);
  ctx.globalAlpha = 1;
  ctx.restore();

  /* ---- grip ---- */
  roundRect(ctx, p.gripX0 - 1, -p.gripW / 2, p.gripLen + 2, p.gripW, 1.4);
  ctx.fillStyle = bodyGradient(ctx, -p.gripW / 2, p.gripW / 2, v.grip, mix(v.grip, "#ffffff", 0.35), mix(v.grip, "#000000", 0.55));
  ctx.fill();
  for (let i = 0; i < 6; i++) {
    const x = p.gripX0 + 2 + (i * (p.gripLen - 4)) / 5;
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fillRect(x, -p.gripW / 2 + 0.5, 0.8, p.gripW - 1);
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(x + 0.8, -p.gripW / 2 + 0.5, 0.5, p.gripW - 1);
  }

  /* ---- tip ---- */
  if (v.tip === "fountain") {
    const x0 = p.tipX0;
    const n = p.tipLen;
    ctx.beginPath();
    ctx.moveTo(x0 - 0.5, -p.gripW * 0.42);
    ctx.lineTo(x0 + n * 0.3, -W * 0.36);
    ctx.lineTo(x0 + n * 0.62, -W * 0.2);
    ctx.lineTo(p.tipEnd, 0);
    ctx.lineTo(x0 + n * 0.62, W * 0.2);
    ctx.lineTo(x0 + n * 0.3, W * 0.36);
    ctx.lineTo(x0 - 0.5, p.gripW * 0.42);
    ctx.closePath();
    ctx.fillStyle = metalGradient(ctx, -W * 0.36, W * 0.36, "gold");
    ctx.fill();
    ctx.strokeStyle = "rgba(50,30,5,0.85)";
    ctx.lineWidth = 0.45;
    ctx.beginPath();
    ctx.moveTo(x0 + n * 0.42, 0);
    ctx.lineTo(p.tipEnd - 0.6, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x0 + n * 0.42, 0, 1.1, 0, Math.PI * 2);
    ctx.fillStyle = "#2a1a05";
    ctx.fill();
    ctx.fillStyle = metalGradient(ctx, -p.gripW / 2, p.gripW / 2, "gold");
    ctx.fillRect(x0 - 2.2, -p.gripW / 2, 2.2, p.gripW);
  } else {
    const t = p.tipLen;
    ctx.beginPath();
    ctx.moveTo(p.tipX0 - 0.5, -p.gripW / 2);
    ctx.lineTo(p.tipX0 + t * 0.45, -W * 0.2);
    ctx.lineTo(p.tipEnd - 2, -W * 0.09);
    ctx.quadraticCurveTo(p.tipEnd + 0.6, 0, p.tipEnd - 2, W * 0.09);
    ctx.lineTo(p.tipX0 + t * 0.45, W * 0.2);
    ctx.lineTo(p.tipX0 - 0.5, p.gripW / 2);
    ctx.closePath();
    ctx.fillStyle = metalGradient(ctx, -p.gripW / 2, p.gripW / 2, v.tipColor);
    ctx.fill();
    if (v.tip === "gel") {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = bodyGradient(ctx, -W / 2, W / 2, v.accent, mix(v.accent, "#ffffff", 0.5), mix(v.accent, "#000000", 0.4));
      ctx.fillRect(p.tipX0 - 1, -W, t * 0.42 + 1, W * 2);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(p.tipEnd - 1.1, 0, 1.1, 0, Math.PI * 2);
    ctx.fillStyle = "#16181c";
    ctx.fill();
  }

  /* ---- accent ring between barrel and grip ---- */
  ctx.fillStyle = metalBody
    ? metalGradient(ctx, -W / 2, W / 2, capMetal)
    : bodyGradient(ctx, -W / 2, W / 2, v.accent, mix(v.accent, "#ffffff", 0.55), mix(v.accent, "#000000", 0.45));
  ctx.fillRect(p.gripX0 - 1.8, -W / 2, 1.8, W);

  /* ---- cap ---- */
  roundRect(ctx, p.rear, -p.capW / 2, p.capLen + 1.5, p.capW, p.capW * 0.28);
  ctx.globalAlpha = v.material === "clear" ? 0.78 : 1;
  ctx.fillStyle = bodyGradient(ctx, -p.capW / 2, p.capW / 2, v.cap, v.capLight, v.capShade);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = metalGradient(ctx, -p.capW / 2, p.capW / 2, capMetal);
  ctx.fillRect(p.rear + p.capLen - 2.6, -p.capW / 2, 2.6, p.capW);
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(p.rear + p.capLen - 3.1, -p.capW / 2, 0.5, p.capW);

  /* ---- rear finial / clicker ---- */
  const fw = p.capW * 0.5;
  roundRect(ctx, p.rear - 2.2, -fw / 2, 4.2, fw, 1.6);
  ctx.fillStyle = metalBody
    ? metalGradient(ctx, -fw / 2, fw / 2, capMetal)
    : bodyGradient(ctx, -fw / 2, fw / 2, v.cap, v.capLight, v.capShade);
  ctx.fill();

  /* ---- clip ---- */
  if (v.clip !== "none") {
    const cw = p.capW * 0.26;
    const cy = -p.capW * 0.2;
    const x0 = p.rear + p.capLen * 0.07;
    const len = p.capLen * 0.78;
    ctx.fillStyle = "rgba(0,0,0,0.38)";
    roundRect(ctx, x0 + 0.8, cy - cw / 2 + 1.1, len, cw, cw / 2);
    ctx.fill();
    roundRect(ctx, x0, cy - cw / 2, len, cw, cw / 2);
    ctx.fillStyle = metalGradient(ctx, cy - cw / 2, cy + cw / 2, v.clip);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x0 + len - cw * 0.3, cy, cw * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = metalGradient(ctx, cy - cw * 0.62, cy + cw * 0.62, v.clip);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x0 + len - cw * 0.42, cy - cw * 0.12, cw * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.fill();
  }

  /* ---- gem ---- */
  if (v.gem) {
    const gx = p.rear + p.capLen * 0.24;
    const gy = p.capW * 0.17;
    const r = p.capW * 0.2;
    ctx.save();
    ctx.translate(gx, gy);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = v.gem;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, r);
    ctx.lineTo(-r, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-r * 0.3, -r * 0.35, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fill();
    ctx.restore();
  }

  /* ---- baked highlights ---- */
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.fillRect(p.barrelX0, -W / 2 + W * 0.15, p.barrelX1 - p.barrelX0, W * 0.07);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(p.barrelX0, W / 2 - W * 0.2, p.barrelX1 - p.barrelX0, W * 0.05);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return [c, c.getContext("2d")!];
}

export function renderPenCanvas(spec: PenSpec, scale = PEN_TEX_SCALE): HTMLCanvasElement {
  const size = penCanvasSize(spec);
  const [c, ctx] = makeCanvas(size.w * scale, size.h * scale);
  ctx.scale(scale, scale);
  ctx.translate(size.w / 2, size.h / 2);
  drawPen(ctx, spec);
  return c;
}

/** Soft drop shadow of a pen (used under every pen on the desk). */
export function renderPenShadowCanvas(spec: PenSpec, scale = PEN_TEX_SCALE): HTMLCanvasElement {
  const size = penCanvasSize(spec);
  const [c, ctx] = makeCanvas(size.w * scale, size.h * scale);
  const p = layout(spec);
  const OFF = 20000;
  ctx.scale(scale, scale);
  ctx.shadowColor = "rgba(0,0,0,1)";
  ctx.shadowBlur = 2.4 * scale;
  ctx.shadowOffsetX = OFF;
  ctx.shadowOffsetY = 0;
  ctx.translate(-OFF / scale, 0);
  ctx.fillStyle = "#000";
  roundRect(ctx, p.rear - 2, -p.capW / 2, p.L - p.tipLen * 0.4 + 2, p.capW, p.capW / 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(p.tipX0, -p.gripW / 2);
  ctx.lineTo(p.tipEnd, 0);
  ctx.lineTo(p.tipX0, p.gripW / 2);
  ctx.closePath();
  ctx.fill();
  return c;
}

/** Thin specular streak that slides across the barrel as the pen rotates. */
export function renderPenSpecCanvas(spec: PenSpec, scale = PEN_TEX_SCALE): HTMLCanvasElement {
  const size = penCanvasSize(spec);
  const [c, ctx] = makeCanvas(size.w * scale, size.h * scale);
  const p = layout(spec);
  const OFF = 20000;
  ctx.scale(scale, scale);
  ctx.shadowColor = "rgba(255,255,255,1)";
  ctx.shadowBlur = 1.3 * scale;
  ctx.shadowOffsetX = OFF;
  ctx.translate(-OFF / scale, 0);
  ctx.fillStyle = "#fff";
  roundRect(ctx, p.rear + p.capLen * 0.15, -0.55, p.L * 0.68, 1.1, 0.55);
  ctx.fill();
  return c;
}

/* ---------------------------------------------------------------- desks */

export function deskCanvasSize(desk: DeskSpec): { w: number; h: number } {
  return { w: desk.width + DESK_EDGE * 2, h: desk.height + DESK_EDGE * 2 + DESK_FRONT };
}

/** Sprite origin that puts the centre of the playing surface at (0,0). */
export function deskOrigin(desk: DeskSpec): { x: number; y: number } {
  const size = deskCanvasSize(desk);
  return { x: (DESK_EDGE + desk.width / 2) / size.w, y: (DESK_EDGE + desk.height / 2) / size.h };
}

function paintWoodFallback(ctx: CanvasRenderingContext2D, desk: DeskSpec, W: number, H: number): void {
  const base = desk.wood === "walnut" ? "#4a2f1d" : desk.wood === "maple" ? "#e9d3a8" : "#c79a5f";
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  const r = rng(desk.id.length * 131 + 7);
  for (let i = 0; i < 260; i++) {
    const y = r() * H;
    const amp = 2 + r() * 6;
    ctx.strokeStyle = r() > 0.5 ? `rgba(60,35,15,${0.04 + r() * 0.1})` : `rgba(255,235,200,${0.03 + r() * 0.07})`;
    ctx.lineWidth = 0.6 + r() * 2.2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= W; x += 60) ctx.lineTo(x, y + Math.sin(x * 0.006 + i) * amp);
    ctx.stroke();
  }
}

export function renderDeskCanvas(
  desk: DeskSpec,
  scale: number,
  wood: HTMLImageElement | HTMLCanvasElement | null,
): HTMLCanvasElement {
  const size = deskCanvasSize(desk);
  const [c, ctx] = makeCanvas(size.w * scale, size.h * scale);
  const W = desk.width;
  const H = desk.height;
  const E = DESK_EDGE;
  const F = DESK_FRONT;
  ctx.scale(scale, scale);
  ctx.translate(E, E);

  // Desk front face – gives the surface visible thickness.
  roundRect(ctx, -E, -E, W + E * 2, H + E * 2 + F, DESK_RADIUS);
  const front = ctx.createLinearGradient(0, H + E - 4, 0, H + E + F);
  front.addColorStop(0, desk.wood === "walnut" ? "#3a2415" : "#8a6238");
  front.addColorStop(0.35, desk.wood === "walnut" ? "#2a180d" : "#6b4a29");
  front.addColorStop(1, "#170e07");
  ctx.fillStyle = front;
  ctx.fill();

  // Top surface with rounded corners.
  ctx.save();
  roundRect(ctx, -E, -E, W + E * 2, H + E * 2, DESK_RADIUS);
  ctx.clip();
  ctx.fillStyle = desk.wood === "walnut" ? "#2c1a0e" : desk.wood === "maple" ? "#b99b6b" : "#8f6a3d";
  ctx.fillRect(-E, -E, W + E * 2, H + E * 2);

  // Playing surface.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  if (wood && wood.width > 0) {
    const iw = wood.width;
    const ih = wood.height;
    const target = W / H;
    let sw = iw;
    let sh = iw / target;
    if (sh > ih) {
      sh = ih;
      sw = ih * target;
    }
    ctx.drawImage(wood, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, W, H);
  } else {
    paintWoodFallback(ctx, desk, W, H);
  }
  // Grade the photo texture towards the desk style.
  ctx.globalCompositeOperation = "multiply";
  ctx.globalAlpha = desk.wood === "walnut" ? 0.78 : desk.wood === "maple" ? 0.32 : 0.22;
  ctx.fillStyle = desk.wood === "walnut" ? "#7a5236" : desk.wood === "maple" ? "#f3e2c0" : "#f0d9b5";
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;

  // Honest wear: scratches, ink blots and a faint ring.
  const r = rng(desk.id.length * 17 + 5);
  for (let i = 0; i < 70; i++) {
    const x = r() * W;
    const y = r() * H;
    const a = r() * Math.PI;
    const len = 15 + r() * 150;
    ctx.strokeStyle = r() > 0.45 ? `rgba(255,245,225,${0.03 + r() * 0.07})` : `rgba(20,10,5,${0.04 + r() * 0.08})`;
    ctx.lineWidth = 0.35 + r() * 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  for (let i = 0; i < 4; i++) {
    const x = 80 + r() * (W - 160);
    const y = 60 + r() * (H - 120);
    const rad = 2.5 + r() * 5;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, i % 2 ? "rgba(15,25,70,0.45)" : "rgba(10,10,12,0.45)");
    g.addColorStop(0.7, "rgba(15,20,45,0.2)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
    for (let k = 0; k < 5; k++) {
      ctx.fillStyle = "rgba(15,20,45,0.3)";
      ctx.beginPath();
      ctx.arc(x + (r() - 0.5) * 22, y + (r() - 0.5) * 22, 0.5 + r() * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.strokeStyle = "rgba(40,25,10,0.07)";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(W * 0.78, H * 0.26, 38, 0.2, Math.PI * 1.85);
  ctx.stroke();

  // Varnish sheen.
  const sheen = ctx.createLinearGradient(0, 0, W, H);
  sheen.addColorStop(0, "rgba(255,240,215,0.16)");
  sheen.addColorStop(0.35, "rgba(255,240,215,0.03)");
  sheen.addColorStop(0.6, "rgba(0,0,0,0.02)");
  sheen.addColorStop(1, "rgba(0,0,0,0.14)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // Soft inner shading so the edges read as slightly rounded.
  const edge = 16;
  const shade = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, "rgba(20,10,4,0.34)");
    g.addColorStop(1, "rgba(20,10,4,0)");
    ctx.fillStyle = g;
    ctx.fillRect(rx, ry, rw, rh);
  };
  shade(0, 0, edge, 0, 0, 0, edge, H);
  shade(W, 0, W - edge, 0, W - edge, 0, edge, H);
  shade(0, 0, 0, edge, 0, 0, W, edge);
  shade(0, H, 0, H - edge, 0, H - edge, W, edge);
  ctx.fillStyle = "rgba(255,240,215,0.22)";
  ctx.fillRect(0, 0, W, 1.2);
  ctx.fillRect(0, 0, 1.2, H);
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.fillRect(0, H - 1.2, W, 1.2);
  ctx.fillRect(W - 1.2, 0, 1.2, H);
  ctx.restore();

  // Bevel on the rim.
  ctx.strokeStyle = "rgba(255,238,205,0.28)";
  ctx.lineWidth = 2;
  roundRect(ctx, -E + 1.5, -E + 1.5, W + E * 2 - 3, H + E * 2 - 3, DESK_RADIUS - 1.5);
  ctx.stroke();
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.lineWidth = 1.2;
  roundRect(ctx, -E + 0.6, -E + 0.6, W + E * 2 - 1.2, H + E * 2 - 1.2, DESK_RADIUS);
  ctx.stroke();

  // Rails.
  const rail = (x: number, y: number, w: number, h: number, horizontal: boolean) => {
    const g = horizontal ? ctx.createLinearGradient(0, y, 0, y + h) : ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, "#3d424b");
    g.addColorStop(0.25, "#c9d0db");
    g.addColorStop(0.5, "#f4f7fc");
    g.addColorStop(0.8, "#7b8492");
    g.addColorStop(1, "#2a2e35");
    ctx.fillStyle = g;
    roundRect(ctx, x, y, w, h, 3);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
    // bolts
    const bolts = horizontal ? Math.max(2, Math.round(w / 260)) : Math.max(2, Math.round(h / 260));
    for (let i = 0; i < bolts; i++) {
      const t = (i + 0.5) / bolts;
      const bx = horizontal ? x + w * t : x + w / 2;
      const by = horizontal ? y + h / 2 : y + h * t;
      ctx.beginPath();
      ctx.arc(bx, by, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = "#4a505b";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(bx - 0.6, by - 0.6, 1, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.fill();
    }
  };
  const rw = E - 3;
  if (desk.rails.left) rail(-E + 1.5, -E + 6, rw, H + E * 2 - 12, false);
  if (desk.rails.right) rail(W + 1.5, -E + 6, rw, H + E * 2 - 12, false);
  if (desk.rails.top) rail(-E + 6, -E + 1.5, W + E * 2 - 12, rw, true);
  if (desk.rails.bottom) rail(-E + 6, H + 1.5, W + E * 2 - 12, rw, true);
  ctx.restore();
  return c;
}

export function renderDeskShadowCanvas(desk: DeskSpec, scale: number): HTMLCanvasElement {
  const pad = 90;
  const size = deskCanvasSize(desk);
  const [c, ctx] = makeCanvas((size.w + pad * 2) * scale, (size.h + pad * 2) * scale);
  const OFF = 20000;
  ctx.scale(scale, scale);
  ctx.shadowColor = "rgba(0,0,0,1)";
  ctx.shadowBlur = 34 * scale;
  ctx.shadowOffsetX = OFF;
  ctx.translate(-OFF / scale + pad, pad);
  ctx.fillStyle = "#000";
  roundRect(ctx, 0, 0, size.w, size.h, DESK_RADIUS);
  ctx.fill();
  return c;
}

/* -------------------------------------------------------------- effects */

export function renderDotCanvas(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(32, 32);
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,240,200,0.75)");
  g.addColorStop(1, "rgba(255,220,150,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  return c;
}

export function renderGlowCanvas(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.save();
  ctx.translate(128, 64);
  ctx.scale(1, 0.5);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 128);
  g.addColorStop(0, "rgba(255,255,255,0.9)");
  g.addColorStop(0.4, "rgba(255,255,255,0.3)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 128, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return c;
}

export function renderVignetteCanvas(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(512, 512);
  const g = ctx.createRadialGradient(256, 256, 90, 256, 256, 360);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(0.6, "rgba(10,6,3,0.28)");
  g.addColorStop(1, "rgba(6,4,2,0.78)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  return c;
}

export function renderWarmCanvas(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, "rgba(255,214,150,0.34)");
  g.addColorStop(0.5, "rgba(255,200,130,0.1)");
  g.addColorStop(1, "rgba(255,190,120,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return c;
}
