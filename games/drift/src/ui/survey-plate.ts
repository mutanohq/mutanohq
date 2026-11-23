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
  rocky: { lit: "#d8be98", mid: "#73614e", band: "#45392d", rim: "rgb(216 190 152 / 0.34)" },
  ocean: { lit: "#9fd0e3", mid: "#285879", band: "#dceef4", rim: "rgb(110 212 200 / 0.52)" },
  ice: { lit: "#e8f4f8", mid: "#6f97aa", band: "#b7d3e0", rim: "rgb(180 228 244 / 0.48)" },
  lava: { lit: "#f0854e", mid: "#502822", band: "#ffa654", rim: "rgb(232 132 73 / 0.48)" },
  "gas-giant": { lit: "#eed4aa", mid: "#9e6b47", band: "#6e4630", rim: "rgb(232 168 73 / 0.38)" },
  "ice-giant": { lit: "#b6e3e8", mid: "#3d7e8d", band: "#73b2be", rim: "rgb(110 212 200 / 0.46)" },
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

function drawOrbitalHalo(ctx: CanvasRenderingContext2D, cx: number, cy: number, tiltDeg: number): void {
  ctx.save();
  ctx.strokeStyle = "rgb(242 239 232 / 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, 86, 0, Math.PI * 2);
  ctx.stroke();

  // Whisper-faint inclined polar axis ticks outside the sphere.
  const rad = ((tiltDeg - 90) * Math.PI) / 180;
  ctx.strokeStyle = "rgb(232 168 73 / 0.36)";
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(rad) * 74, cy + Math.sin(rad) * 74);
  ctx.lineTo(cx + Math.cos(rad) * 86, cy + Math.sin(rad) * 86);
  ctx.moveTo(cx - Math.cos(rad) * 74, cy - Math.sin(rad) * 74);
  ctx.lineTo(cx - Math.cos(rad) * 86, cy - Math.sin(rad) * 86);
  ctx.stroke();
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
    [92, 23, "rgb(232 168 73 / 0.44)", 4.2],
    [80, 20, "rgb(242 239 232 / 0.34)", 2.8],
    [69, 17, "rgb(232 168 73 / 0.22)", 1.8],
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
  const tiltRad = (-24 + rand() * 48) * (Math.PI / 180);
  const r = 52;

  if (ringed) {
    drawRings(ctx, cx, cy, tiltRad, "back");
  }

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  const grad = ctx.createRadialGradient(cx - r * 0.48, cy - r * 0.36, 4, cx, cy, r * 1.38);
  grad.addColorStop(0, palette.lit);
  grad.addColorStop(0.45, palette.mid);
  grad.addColorStop(0.82, "#11151d");
  grad.addColorStop(1, "#050608");
  ctx.fillStyle = grad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  if (entry.planetType === "gas-giant" || entry.planetType === "ice-giant") {
    for (let i = -4; i <= 4; i++) {
      ctx.fillStyle = palette.band;
      ctx.globalAlpha = 0.2 + rand() * 0.22;
      ctx.fillRect(cx - r, cy + i * 11 - 2, r * 2, 4.2);
    }
  } else {
    for (let i = 0; i < 11; i++) {
      const x = cx - r * 0.65 + rand() * r * 1.1;
      const y = cy - r * 0.65 + rand() * r * 1.3;
      const cr = 3.5 + rand() * 8.5;
      ctx.beginPath();
      ctx.arc(x, y, cr, 0, Math.PI * 2);
      ctx.fillStyle = palette.band;
      ctx.globalAlpha = 0.36;
      ctx.fill();
    }
  }

  ctx.globalAlpha = 1;
  const term = ctx.createLinearGradient(cx - r * 0.72, cy - r * 0.3, cx + r * 0.85, cy + r * 0.4);
  term.addColorStop(0, "rgb(5 6 8 / 0)");
  term.addColorStop(0.54, "rgb(5 6 8 / 0.28)");
  term.addColorStop(0.75, "rgb(5 6 8 / 0.88)");
  term.addColorStop(1, "rgb(5 6 8 / 0.98)");
  ctx.fillStyle = term;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.restore();

  if (atmosphere) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 2, Math.PI * 0.62, Math.PI * 1.74);
    ctx.strokeStyle = palette.rim;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  if (ringed) {
    drawRings(ctx, cx, cy, tiltRad, "front");
  }
}

function drawStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, entry: CodexEntry): void {
  const { core, halo, tint } = starColorsFromSummary(entry.summary);

  const glow = ctx.createRadialGradient(cx, cy, 6, cx, cy, 82);
  glow.addColorStop(0, core);
  glow.addColorStop(0.32, halo);
  glow.addColorStop(1, "rgb(0 0 0 / 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 82, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = tint;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - 66, cy);
  ctx.lineTo(cx + 66, cy);
  ctx.moveTo(cx, cy - 66);
  ctx.lineTo(cx, cy + 66);
  ctx.stroke();

  ctx.globalAlpha = 0.24;
  ctx.beginPath();
  ctx.moveTo(cx - 38, cy - 38);
  ctx.lineTo(cx + 38, cy + 38);
  ctx.moveTo(cx + 38, cy - 38);
  ctx.lineTo(cx - 38, cy + 38);
  ctx.stroke();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.fillStyle = core;
  ctx.fill();
}

function drawBlackHole(ctx: CanvasRenderingContext2D, cx: number, cy: number, entry: CodexEntry): void {
  const accreting = entry.tags.includes("accreting");
  if (accreting) {
    const outerGlow = ctx.createRadialGradient(cx, cy, 26, cx, cy, 88);
    outerGlow.addColorStop(0, "rgb(232 168 73 / 0.38)");
    outerGlow.addColorStop(0.65, "rgb(227 93 75 / 0.14)");
    outerGlow.addColorStop(1, "rgb(0 0 0 / 0)");
    ctx.fillStyle = outerGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, 88, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.strokeStyle = "rgb(242 239 232 / 0.65)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, 34, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
    ctx.strokeStyle = "rgb(232 168 73 / 0.45)";
    ctx.beginPath();
    ctx.arc(cx, cy, 34, Math.PI * 0.08, Math.PI * 0.92);
    ctx.stroke();
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 27, 0, Math.PI * 2);
  ctx.fillStyle = "#030406";
  ctx.fill();
  ctx.strokeStyle = accreting ? "#f3ebd9" : "rgb(227 93 75 / 0.85)";
  ctx.lineWidth = 1.8;
  ctx.stroke();

  if (accreting) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.24);
    const doppler = ctx.createLinearGradient(-84, 0, 84, 0);
    doppler.addColorStop(0, "#cfe6ff");
    doppler.addColorStop(0.45, "#e8a849");
    doppler.addColorStop(1, "#a63a2c");
    ctx.beginPath();
    ctx.ellipse(0, 0, 84, 17, 0, 0, Math.PI);
    ctx.strokeStyle = doppler;
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 0, 70, 12, 0, 0, Math.PI);
    ctx.strokeStyle = "rgb(246 242 232 / 0.72)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }
}

function drawNebula(ctx: CanvasRenderingContext2D, cx: number, cy: number, entry: CodexEntry): void {
  const rand = createRandom(entry.id ^ 0x45d9f3b);
  const lobes: readonly [number, number, number, string][] = [
    [-18, -12, 50, "rgb(110 212 200 / 0.28)"],
    [20, 8, 46, "rgb(232 168 73 / 0.28)"],
    [0, -4, 38, "rgb(218 118 98 / 0.24)"],
  ];
  for (const [dx, dy, rad, color] of lobes) {
    const cloud = ctx.createRadialGradient(cx + dx, cy + dy, 3, cx + dx, cy + dy, rad);
    cloud.addColorStop(0, color);
    cloud.addColorStop(1, "rgb(0 0 0 / 0)");
    ctx.fillStyle = cloud;
    ctx.beginPath();
    ctx.arc(cx + dx, cy + dy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "rgb(110 212 200 / 0.45)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(cx - 5, cy, 48, 30, -0.35, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgb(232 168 73 / 0.4)";
  ctx.beginPath();
  ctx.ellipse(cx + 8, cy + 4, 34, 22, 0.42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  for (let i = 0; i < 9; i++) {
    const x = cx + (rand() - 0.5) * 76;
    const y = cy + (rand() - 0.5) * 62;
    ctx.beginPath();
    ctx.arc(x, y, i === 0 ? 2.6 : 1.3, 0, Math.PI * 2);
    ctx.fillStyle = "#f2efe8";
    ctx.fill();
  }
  ctx.restore();
}

// Renders a floating 216x216 celestial illustration without squared frames for the Discovery Codex.
export function renderSurveyPlate(canvas: HTMLCanvasElement, entry: CodexEntry): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  const size = 216;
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

  const backdrop = ctx.createRadialGradient(cx, cy, 12, cx, cy, 98);
  backdrop.addColorStop(0, "rgb(28 36 52 / 0.55)");
  backdrop.addColorStop(1, "rgb(6 8 12 / 0)");
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, size, size);

  const rand = createRandom(entry.id ^ 0x517cc1b7);
  const tiltDeg = 8 + rand() * 28;
  drawOrbitalHalo(ctx, cx, cy, tiltDeg);

  if (entry.kind === "planet") {
    drawPlanet(ctx, cx, cy, entry);
  } else if (entry.kind === "star") {
    drawStar(ctx, cx, cy, entry);
  } else if (entry.kind === "black-hole") {
    drawBlackHole(ctx, cx, cy, entry);
  } else {
    drawNebula(ctx, cx, cy, entry);
  }
}
