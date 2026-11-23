import type { CodexEntry } from "../game/codex.ts";
import type { PlanetType } from "../universe/planets.ts";
import { createRandom } from "../universe/random.ts";

interface PlanetColors {
  readonly lit: string;
  readonly mid: string;
  readonly band: string;
  readonly rim: string;
}

const PLANET_PALETTES: Readonly<Record<PlanetType, PlanetColors>> = {
  rocky: { lit: "#d4ba96", mid: "#72614e", band: "#44382c", rim: "rgb(212 186 150 / 0.3)" },
  ocean: { lit: "#9dcce0", mid: "#285879", band: "#d8ebf2", rim: "rgb(104 207 196 / 0.52)" },
  ice: { lit: "#e6f2f7", mid: "#6f97aa", band: "#b7d3e0", rim: "rgb(176 226 242 / 0.45)" },
  lava: { lit: "#f0854e", mid: "#502822", band: "#ffa654", rim: "rgb(232 132 73 / 0.48)" },
  "gas-giant": { lit: "#ecd2a7", mid: "#9e6b47", band: "#6e4630", rim: "rgb(232 168 73 / 0.38)" },
  "ice-giant": { lit: "#b3e1e6", mid: "#3d7e8d", band: "#73b2be", rim: "rgb(104 207 196 / 0.46)" },
};

function starColorsFromSummary(summary: string): { core: string; halo: string; tint: string } {
  const head = summary.trim().charAt(0).toUpperCase();
  if (head === "O" || head === "B") {
    return { core: "#f2f7ff", halo: "rgb(142 188 255 / 0.55)", tint: "#8ebcff" };
  }
  if (head === "A") {
    return { core: "#f7faff", halo: "rgb(210 228 255 / 0.5)", tint: "#d2e4ff" };
  }
  if (head === "F" || head === "G") {
    return { core: "#fff4d9", halo: "rgb(245 204 128 / 0.52)", tint: "#f5cc80" };
  }
  if (head === "K") {
    return { core: "#ffdfb3", halo: "rgb(235 152 72 / 0.55)", tint: "#eb9848" };
  }
  return { core: "#ffd0ba", halo: "rgb(227 93 75 / 0.55)", tint: "#e35d4b" };
}

function drawReticleFrame(ctx: CanvasRenderingContext2D, cx: number, cy: number, tiltDeg: number): void {
  ctx.save();
  ctx.strokeStyle = "rgb(236 235 230 / 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, 62, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgb(236 235 230 / 0.08)";
  ctx.beginPath();
  ctx.arc(cx, cy, 48, 0, Math.PI * 2);
  ctx.stroke();

  // Outer cardinal degree ticks.
  ctx.strokeStyle = "rgb(236 235 230 / 0.28)";
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    const inner = i % 3 === 0 ? 58 : 60;
    const outer = i % 3 === 0 ? 67 : 64;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    ctx.stroke();
  }

  // Oblique axial reference line.
  const rad = ((tiltDeg - 90) * Math.PI) / 180;
  ctx.setLineDash([2, 4]);
  ctx.strokeStyle = "rgb(232 168 73 / 0.25)";
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(rad) * 56, cy - Math.sin(rad) * 56);
  ctx.lineTo(cx + Math.cos(rad) * 56, cy + Math.sin(rad) * 56);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawRings(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  tiltRad: number,
  half: "back" | "front",
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tiltRad);
  const start = half === "back" ? Math.PI : 0;
  const end = half === "back" ? Math.PI * 2 : Math.PI;
  const bands: readonly [number, number, string, number][] = [
    [60, 15, "rgb(232 168 73 / 0.42)", 3.2],
    [52, 13, "rgb(236 235 230 / 0.34)", 2.2],
    [45, 11.2, "rgb(232 168 73 / 0.2)", 1.5],
  ];
  for (const [rx, ry, stroke, width] of bands) {
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, start, end);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.restore();
}

function drawPlanet(ctx: CanvasRenderingContext2D, cx: number, cy: number, entry: CodexEntry): void {
  const rand = createRandom(entry.id ^ 0x9e3779b9);
  const palette = PLANET_PALETTES[entry.planetType ?? "rocky"];
  const ringed = entry.tags.includes("ringed");
  const atmosphere = entry.tags.includes("atmosphere");
  const tiltRad = (-26 + rand() * 52) * (Math.PI / 180);
  const r = 34;

  if (ringed) {
    drawRings(ctx, cx, cy, tiltRad, "back");
  }

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  const grad = ctx.createRadialGradient(cx - r * 0.48, cy - r * 0.36, 3, cx, cy, r * 1.35);
  grad.addColorStop(0, palette.lit);
  grad.addColorStop(0.45, palette.mid);
  grad.addColorStop(0.82, "#11151d");
  grad.addColorStop(1, "#050608");
  ctx.fillStyle = grad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // Subtle surface structure: bands for giants, fissures/craters for solid worlds.
  if (entry.planetType === "gas-giant" || entry.planetType === "ice-giant") {
    for (let i = -3; i <= 3; i++) {
      ctx.fillStyle = palette.band;
      ctx.globalAlpha = 0.2 + rand() * 0.22;
      ctx.fillRect(cx - r, cy + i * 9 - 2, r * 2, 3.2);
    }
  } else {
    for (let i = 0; i < 9; i++) {
      const x = cx - r * 0.65 + rand() * r * 1.1;
      const y = cy - r * 0.65 + rand() * r * 1.3;
      const cr = 2.5 + rand() * 6;
      ctx.beginPath();
      ctx.arc(x, y, cr, 0, Math.PI * 2);
      ctx.fillStyle = palette.band;
      ctx.globalAlpha = 0.36;
      ctx.fill();
    }
  }

  // Harsh cosmic night-side terminator mask.
  ctx.globalAlpha = 1;
  const term = ctx.createLinearGradient(cx - r * 0.7, cy - r * 0.3, cx + r * 0.85, cy + r * 0.4);
  term.addColorStop(0, "rgb(5 6 8 / 0)");
  term.addColorStop(0.55, "rgb(5 6 8 / 0.28)");
  term.addColorStop(0.76, "rgb(5 6 8 / 0.88)");
  term.addColorStop(1, "rgb(5 6 8 / 0.98)");
  ctx.fillStyle = term;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.restore();

  if (atmosphere) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 1.5, Math.PI * 0.62, Math.PI * 1.74);
    ctx.strokeStyle = palette.rim;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  }

  if (ringed) {
    drawRings(ctx, cx, cy, tiltRad, "front");
  }
}

function drawStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, entry: CodexEntry): void {
  const { core, halo, tint } = starColorsFromSummary(entry.summary);

  const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 56);
  glow.addColorStop(0, core);
  glow.addColorStop(0.32, halo);
  glow.addColorStop(1, "rgb(0 0 0 / 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 56, 0, Math.PI * 2);
  ctx.fill();

  // Optical diffraction crosshairs.
  ctx.save();
  ctx.strokeStyle = tint;
  ctx.globalAlpha = 0.65;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - 46, cy);
  ctx.lineTo(cx + 46, cy);
  ctx.moveTo(cx, cy - 46);
  ctx.lineTo(cx, cy + 46);
  ctx.stroke();

  ctx.globalAlpha = 0.28;
  ctx.beginPath();
  ctx.moveTo(cx - 26, cy - 26);
  ctx.lineTo(cx + 26, cy + 26);
  ctx.moveTo(cx + 26, cy - 26);
  ctx.lineTo(cx - 26, cy + 26);
  ctx.stroke();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.fillStyle = core;
  ctx.fill();
}

function drawBlackHole(ctx: CanvasRenderingContext2D, cx: number, cy: number, entry: CodexEntry): void {
  const accreting = entry.tags.includes("accreting");
  if (accreting) {
    const outerGlow = ctx.createRadialGradient(cx, cy, 18, cx, cy, 62);
    outerGlow.addColorStop(0, "rgb(232 168 73 / 0.36)");
    outerGlow.addColorStop(0.65, "rgb(227 93 75 / 0.14)");
    outerGlow.addColorStop(1, "rgb(0 0 0 / 0)");
    ctx.fillStyle = outerGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.fill();

    // Lensed upper and lower gravitationally warped disk arcs.
    ctx.save();
    ctx.strokeStyle = "rgb(236 235 230 / 0.65)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    ctx.strokeStyle = "rgb(232 168 73 / 0.45)";
    ctx.beginPath();
    ctx.arc(cx, cy, 24, Math.PI * 0.08, Math.PI * 0.92);
    ctx.stroke();
    ctx.restore();
  }

  // Event horizon core.
  ctx.beginPath();
  ctx.arc(cx, cy, 19, 0, Math.PI * 2);
  ctx.fillStyle = "#030406";
  ctx.fill();
  ctx.strokeStyle = accreting ? "#f3ebd9" : "rgb(227 93 75 / 0.85)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (accreting) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.24);
    const doppler = ctx.createLinearGradient(-58, 0, 58, 0);
    doppler.addColorStop(0, "#cfe6ff");
    doppler.addColorStop(0.45, "#e8a849");
    doppler.addColorStop(1, "#a63a2c");
    ctx.beginPath();
    ctx.ellipse(0, 0, 58, 12, 0, 0, Math.PI);
    ctx.strokeStyle = doppler;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 0, 48, 8.5, 0, 0, Math.PI);
    ctx.strokeStyle = "rgb(246 242 232 / 0.72)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }
}

function drawNebula(ctx: CanvasRenderingContext2D, cx: number, cy: number, entry: CodexEntry): void {
  const rand = createRandom(entry.id ^ 0x45d9f3b);
  const lobes: readonly [number, number, number, string][] = [
    [-12, -8, 34, "rgb(104 207 196 / 0.28)"],
    [14, 6, 32, "rgb(232 168 73 / 0.28)"],
    [0, -2, 26, "rgb(218 118 98 / 0.24)"],
  ];
  for (const [dx, dy, rad, color] of lobes) {
    const cloud = ctx.createRadialGradient(cx + dx, cy + dy, 2, cx + dx, cy + dy, rad);
    cloud.addColorStop(0, color);
    cloud.addColorStop(1, "rgb(0 0 0 / 0)");
    ctx.fillStyle = cloud;
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Density contour ellipses.
  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = "rgb(104 207 196 / 0.48)";
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.ellipse(cx - 4, cy, 34, 21, -0.35, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgb(232 168 73 / 0.42)";
  ctx.beginPath();
  ctx.ellipse(cx + 6, cy + 3, 24, 16, 0.42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Embedded cluster starlight points.
  for (let i = 0; i < 7; i++) {
    const x = cx + (rand() - 0.5) * 52;
    const y = cy + (rand() - 0.5) * 44;
    ctx.beginPath();
    ctx.arc(x, y, i === 0 ? 2.2 : 1.1, 0, Math.PI * 2);
    ctx.fillStyle = "#ecebe6";
    ctx.fill();
  }
  ctx.restore();
}

// Renders an optical astrometric survey plate into a 168x168 canvas for the Discovery Codex.
export function renderSurveyPlate(canvas: HTMLCanvasElement, entry: CodexEntry): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  const size = 168;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const px = Math.round(size * dpr);
  if (canvas.width !== px || canvas.height !== px) {
    canvas.width = px;
    canvas.height = px;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;

  const backdrop = ctx.createRadialGradient(cx, cy, 10, cx, cy, 78);
  backdrop.addColorStop(0, "rgb(24 30 42 / 0.72)");
  backdrop.addColorStop(1, "rgb(6 8 12 / 0)");
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, size, size);

  const rand = createRandom(entry.id ^ 0x517cc1b7);
  const tiltDeg = 8 + rand() * 28;
  drawReticleFrame(ctx, cx, cy, tiltDeg);

  if (entry.kind === "planet") {
    drawPlanet(ctx, cx, cy, entry);
  } else if (entry.kind === "star") {
    drawStar(ctx, cx, cy, entry);
  } else if (entry.kind === "black-hole") {
    drawBlackHole(ctx, cx, cy, entry);
  } else {
    drawNebula(ctx, cx, cy, entry);
  }

  // Corner registration brackets.
  ctx.strokeStyle = "rgb(236 235 230 / 0.32)";
  ctx.lineWidth = 1.2;
  const m = 10;
  const leg = 10;
  ctx.beginPath();
  ctx.moveTo(m, m + leg);
  ctx.lineTo(m, m);
  ctx.lineTo(m + leg, m);
  ctx.moveTo(size - m - leg, m);
  ctx.lineTo(size - m, m);
  ctx.lineTo(size - m, m + leg);
  ctx.moveTo(m, size - m - leg);
  ctx.lineTo(m, size - m);
  ctx.lineTo(m + leg, size - m);
  ctx.moveTo(size - m - leg, size - m);
  ctx.lineTo(size - m, size - m);
  ctx.lineTo(size - m, size - m - leg);
  ctx.stroke();
}
