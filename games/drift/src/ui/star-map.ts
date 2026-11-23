import { offsetOf } from "../flight/reach.ts";
import { MIN_WARP_DISTANCE } from "../flight/warp.ts";
import { formatDistance } from "../format.ts";
import type { BlackHole, Star } from "../universe/bodies.ts";
import { type Body, describe, nameOf } from "../universe/describe.ts";
import { offsetTo, type Position } from "../universe/position.ts";
import type { UniverseSource } from "../universe/source.ts";
import { LIGHT_YEAR } from "../universe/units.ts";

export type StarMapTab = "sector" | "system";
export type SectorFilter = "all" | "star" | "black-hole" | "scanned";

export interface StarMapContext {
  readonly universe: UniverseSource;
  readonly position: Position;
  readonly time: number;
  readonly currentTarget: Body | null;
  readonly scannedIds: ReadonlySet<number>;
  readonly visitedStarIds: ReadonlySet<number>;
  readonly mapRangeMultiplier: number;
}

interface ProjectedNode {
  readonly body: Body;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly depth: number;
  readonly distanceMetres: number;
}

export interface StarMapCallbacks {
  onPlotTarget(body: Body): void;
  onFlyToTarget(body: Body): void;
  onJumpToTarget(body: Body): void;
}

const BASE_SECTOR_RANGE_LY = 420;
const MAX_STARS_SHOWN = 220;
const MAX_HOLES_SHOWN = 16;
const DEFAULT_YAW = 0.55;
const DEFAULT_PITCH = 0.42;

const COL_INK = "rgb(236 235 230 / 0.88)";
const COL_DIM = "rgb(157 164 176 / 0.72)";
const COL_LINE = "rgb(236 235 230 / 0.12)";
const COL_RING_OUTER = "rgb(232 168 73 / 0.34)";
const COL_ACCENT = "#e8a849";
const COL_SAGE = "#68cfc4";
const COL_WARN = "#e35d4b";

function rgbCss(color: readonly [number, number, number]): string {
  const r = Math.min(255, Math.max(0, Math.round(color[0] * 255)));
  const g = Math.min(255, Math.max(0, Math.round(color[1] * 255)));
  const b = Math.min(255, Math.max(0, Math.round(color[2] * 255)));
  return `rgb(${r} ${g} ${b})`;
}

// Astrometric 3D Sector & System Map rendered on a 2D canvas with orbit drag, hover tooltips, and list nav.
export class StarMapOverlay {
  readonly #canvas: HTMLCanvasElement;
  readonly #hoverTip: HTMLElement;
  readonly #inspector: HTMLElement;
  readonly #rangeNote: HTMLElement;
  readonly #tabSector: HTMLButtonElement;
  readonly #tabSystem: HTMLButtonElement;
  readonly #filterGroup: HTMLElement;
  readonly #resetBtn: HTMLButtonElement;
  readonly #callbacks: StarMapCallbacks;

  #tab: StarMapTab = "sector";
  #filter: SectorFilter = "all";
  #yaw = DEFAULT_YAW;
  #pitch = DEFAULT_PITCH;
  #zoom = 1;
  #systemZoom = 1;
  #dragging = false;
  #dragMoved = false;
  #lastX = 0;
  #lastY = 0;
  #selected: Body | null = null;
  #hovered: ProjectedNode | null = null;
  #nodes: ProjectedNode[] = [];
  #sectorListBodies: { readonly body: Body; readonly distance: number }[] = [];
  #context: StarMapContext | null = null;

  constructor(options: {
    canvas: HTMLCanvasElement;
    hoverTip: HTMLElement;
    inspector: HTMLElement;
    rangeNote: HTMLElement;
    tabSector: HTMLButtonElement;
    tabSystem: HTMLButtonElement;
    filterGroup: HTMLElement;
    resetBtn: HTMLButtonElement;
    callbacks: StarMapCallbacks;
  }) {
    this.#canvas = options.canvas;
    this.#hoverTip = options.hoverTip;
    this.#inspector = options.inspector;
    this.#rangeNote = options.rangeNote;
    this.#tabSector = options.tabSector;
    this.#tabSystem = options.tabSystem;
    this.#filterGroup = options.filterGroup;
    this.#resetBtn = options.resetBtn;
    this.#callbacks = options.callbacks;

    this.#tabSector.addEventListener("click", () => this.setTab("sector"));
    this.#tabSystem.addEventListener("click", () => this.setTab("system"));
    this.#filterGroup.addEventListener("click", (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-filter]");
      if (!btn) {
        return;
      }
      const next = btn.dataset["filter"] as SectorFilter | undefined;
      if (!next) {
        return;
      }
      this.#filter = next;
      for (const item of this.#filterGroup.querySelectorAll<HTMLButtonElement>("[data-filter]")) {
        item.classList.toggle("active", item === btn);
      }
      if (this.#context) {
        this.render(this.#context);
      }
    });
    this.#resetBtn.addEventListener("click", () => {
      this.#yaw = DEFAULT_YAW;
      this.#pitch = DEFAULT_PITCH;
      this.#zoom = 1;
      this.#systemZoom = 1;
      if (this.#context) {
        this.render(this.#context);
      }
    });
    this.#bindCanvasEvents();
  }

  setTab(tab: StarMapTab): void {
    this.#tab = tab;
    this.#tabSector.classList.toggle("active", tab === "sector");
    this.#tabSystem.classList.toggle("active", tab === "system");
    this.#filterGroup.classList.toggle("hidden", tab !== "sector");
    this.#hoverTip.classList.add("hidden");
    if (this.#context) {
      this.render(this.#context);
    }
  }

  render(context: StarMapContext): void {
    this.#context = context;
    if (!this.#selected) {
      this.#selected = context.currentTarget;
    }
    const reachLy = Math.round(BASE_SECTOR_RANGE_LY * context.mapRangeMultiplier);
    this.#rangeNote.textContent = this.#tab === "sector" ? `Sensor Reach: ${reachLy} ly` : "Local System Schematic";
    this.#resizeCanvas();
    if (this.#tab === "sector") {
      this.#drawSector(context);
    } else {
      this.#drawSystem(context);
    }
    this.#renderInspector(context);
  }

  #bindCanvasEvents(): void {
    this.#canvas.addEventListener("mousedown", (event) => {
      if (event.button !== 0) {
        return;
      }
      this.#dragging = true;
      this.#dragMoved = false;
      this.#lastX = event.clientX;
      this.#lastY = event.clientY;
    });
    window.addEventListener("mousemove", (event) => {
      if (!this.#dragging) {
        return;
      }
      const dx = event.clientX - this.#lastX;
      const dy = event.clientY - this.#lastY;
      this.#lastX = event.clientX;
      this.#lastY = event.clientY;
      if (Math.hypot(dx, dy) > 2) {
        this.#dragMoved = true;
      }
      this.#yaw += dx * 0.008;
      this.#pitch = Math.min(1.45, Math.max(-1.45, this.#pitch + dy * 0.008));
      this.#hoverTip.classList.add("hidden");
      if (this.#context) {
        this.render(this.#context);
      }
    });
    window.addEventListener("mouseup", () => {
      this.#dragging = false;
    });
    this.#canvas.addEventListener("mousemove", (event) => {
      if (this.#dragging || !this.#context) {
        return;
      }
      const rect = this.#canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const hit = this.#hitNode(x, y);
      if (hit) {
        this.#hovered = hit;
        this.#hoverTip.textContent = `${nameOf(hit.body)} · ${formatDistance(hit.distanceMetres)}`;
        this.#hoverTip.style.left = `${Math.min(rect.width - 180, Math.max(10, x + 14))}px`;
        this.#hoverTip.style.top = `${Math.min(rect.height - 34, Math.max(10, y - 24))}px`;
        this.#hoverTip.classList.remove("hidden");
      } else {
        this.#hovered = null;
        this.#hoverTip.classList.add("hidden");
      }
    });
    this.#canvas.addEventListener("mouseleave", () => {
      this.#hovered = null;
      this.#hoverTip.classList.add("hidden");
    });
    this.#canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const step = Math.sign(event.deltaY) > 0 ? 0.88 : 1.14;
        if (this.#tab === "sector") {
          this.#zoom = Math.min(6, Math.max(0.45, this.#zoom * step));
        } else {
          this.#systemZoom = Math.min(5, Math.max(0.4, this.#systemZoom * step));
        }
        if (this.#context) {
          this.render(this.#context);
        }
      },
      { passive: false },
    );
    this.#canvas.addEventListener("click", (event) => {
      if (this.#dragMoved || !this.#context) {
        return;
      }
      const rect = this.#canvas.getBoundingClientRect();
      const hit = this.#hitNode(event.clientX - rect.left, event.clientY - rect.top);
      if (hit) {
        this.#selected = hit.body;
        this.render(this.#context);
      }
    });
  }

  #hitNode(x: number, y: number): ProjectedNode | null {
    let best: ProjectedNode | null = null;
    let bestDist = Infinity;
    for (const node of this.#nodes) {
      const d = Math.hypot(node.x - x, node.y - y);
      if (d <= node.radius + 10 && d < bestDist) {
        bestDist = d;
        best = node;
      }
    }
    return best;
  }

  #resizeCanvas(): void {
    const rect = this.#canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(200, Math.floor(rect.width * dpr));
    const height = Math.max(200, Math.floor(rect.height * dpr));
    if (this.#canvas.width !== width || this.#canvas.height !== height) {
      this.#canvas.width = width;
      this.#canvas.height = height;
    }
  }

  #projectPoint(
    vx: number,
    vy: number,
    vz: number,
    cx: number,
    cy: number,
    scale: number,
  ): { x: number; y: number; depth: number; visible: boolean } {
    const cyaw = Math.cos(this.#yaw);
    const syaw = Math.sin(this.#yaw);
    const cpitch = Math.cos(this.#pitch);
    const spitch = Math.sin(this.#pitch);

    const x1 = vx * cyaw - vz * syaw;
    const z1 = vx * syaw + vz * cyaw;
    const y2 = vy * cpitch - z1 * spitch;
    const z2 = vy * spitch + z1 * cpitch;

    const cameraDist = 2.6;
    const perspective = cameraDist / Math.max(0.35, cameraDist + z2);
    return {
      x: cx + x1 * scale * perspective,
      y: cy - y2 * scale * perspective,
      depth: z2,
      visible: z2 > -cameraDist + 0.35,
    };
  }

  #drawSector(context: StarMapContext): void {
    const ctx = this.#canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = this.#canvas.width / dpr;
    const height = this.#canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const reachLy = BASE_SECTOR_RANGE_LY * context.mapRangeMultiplier;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const scale = Math.min(width, height) * 0.41 * this.#zoom;

    // Crossed axes through origin.
    const axisLeft = this.#projectPoint(-1, 0, 0, cx, cy, scale);
    const axisRight = this.#projectPoint(1, 0, 0, cx, cy, scale);
    const axisBack = this.#projectPoint(0, 0, -1, cx, cy, scale);
    const axisFront = this.#projectPoint(0, 0, 1, cx, cy, scale);
    ctx.beginPath();
    ctx.moveTo(axisLeft.x, axisLeft.y);
    ctx.lineTo(axisRight.x, axisRight.y);
    ctx.moveTo(axisBack.x, axisBack.y);
    ctx.lineTo(axisFront.x, axisFront.y);
    ctx.strokeStyle = "rgb(233 228 217 / 0.06)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Coordinate rings with distance markers.
    ctx.font = '11px "IBM Plex Mono", monospace';
    for (const ringFraction of [0.25, 0.55, 1.0]) {
      ctx.beginPath();
      const steps = 64;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const p = this.#projectPoint(Math.cos(a) * ringFraction, 0, Math.sin(a) * ringFraction, cx, cy, scale);
        if (i === 0) {
          ctx.moveTo(p.x, p.y);
        } else {
          ctx.lineTo(p.x, p.y);
        }
      }
      ctx.strokeStyle = ringFraction === 1.0 ? COL_RING_OUTER : COL_LINE;
      ctx.lineWidth = 1;
      ctx.stroke();

      const labelPos = this.#projectPoint(ringFraction, 0, 0, cx, cy, scale);
      ctx.fillStyle = "rgb(157 164 176 / 0.6)";
      ctx.fillText(`${Math.round(reachLy * ringFraction)} ly`, labelPos.x + 6, labelPos.y - 4);
    }

    // 12 radial azimuth ticks along the outer boundary ring.
    const azimuthLabels: Readonly<Record<number, string>> = { 0: "090°", 3: "000°", 6: "270°", 9: "180°" };
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const p0 = this.#projectPoint(Math.cos(a) * 0.97, 0, Math.sin(a) * 0.97, cx, cy, scale);
      const p1 = this.#projectPoint(Math.cos(a) * 1.02, 0, Math.sin(a) * 1.02, cx, cy, scale);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.strokeStyle = i % 3 === 0 ? "rgb(232 168 73 / 0.45)" : "rgb(236 235 230 / 0.18)";
      ctx.lineWidth = 1;
      ctx.stroke();
      const card = azimuthLabels[i];
      if (card) {
        const pt = this.#projectPoint(Math.cos(a) * 1.07, 0, Math.sin(a) * 1.07, cx, cy, scale);
        ctx.fillStyle = "rgb(157 164 176 / 0.52)";
        ctx.fillText(card, pt.x - 10, pt.y + 4);
      }
    }

    const starCandidates: { body: Star; offset: [number, number, number]; distance: number }[] = [];
    for (const star of context.universe.stars) {
      const offset = offsetTo(context.position, star.ly);
      const distance = Math.hypot(offset[0], offset[1], offset[2]);
      const distanceLy = distance / LIGHT_YEAR;
      if (distanceLy <= reachLy || context.scannedIds.has(star.id) || context.visitedStarIds.has(star.id)) {
        starCandidates.push({ body: star, offset, distance });
      }
    }
    starCandidates.sort((a, b) => {
      const scoreA = a.body.luminosity / Math.max(0.01, (a.distance / LIGHT_YEAR) ** 2);
      const scoreB = b.body.luminosity / Math.max(0.01, (b.distance / LIGHT_YEAR) ** 2);
      return scoreB - scoreA;
    });
    const visibleStars = starCandidates.slice(0, MAX_STARS_SHOWN);

    const visibleHoles: { body: BlackHole; offset: [number, number, number]; distance: number }[] =
      context.universe.blackHoles
        .map((hole) => {
          const offset = offsetTo(context.position, hole.ly);
          return { body: hole, offset, distance: Math.hypot(offset[0], offset[1], offset[2]) };
        })
        .sort((a, b) => a.distance - b.distance)
        .slice(0, MAX_HOLES_SHOWN);

    const combined = [...visibleStars, ...visibleHoles].filter((item) => {
      if (this.#filter === "star") {
        return item.body.kind === "star";
      }
      if (this.#filter === "black-hole") {
        return item.body.kind === "black-hole";
      }
      if (this.#filter === "scanned") {
        return context.scannedIds.has(item.body.id);
      }
      return true;
    });

    this.#sectorListBodies = [...combined].sort((a, b) => a.distance - b.distance).slice(0, 60);

    const nodes: ProjectedNode[] = [];
    for (const entry of combined) {
      const nx = entry.offset[0] / LIGHT_YEAR / reachLy;
      const ny = entry.offset[1] / LIGHT_YEAR / reachLy;
      const nz = entry.offset[2] / LIGHT_YEAR / reachLy;
      const clampedScale = Math.hypot(nx, ny, nz);
      const factor = clampedScale > 1.12 ? 1.12 / clampedScale : 1;
      const p = this.#projectPoint(nx * factor, ny * factor, nz * factor, cx, cy, scale);
      if (!p.visible) {
        continue;
      }
      const radius =
        entry.body.kind === "black-hole"
          ? 5.2
          : Math.min(5.2, Math.max(2.1, 2 + Math.log10(Math.max(1, entry.body.luminosity))));
      nodes.push({ body: entry.body, x: p.x, y: p.y, radius, depth: p.depth, distanceMetres: entry.distance });
    }
    nodes.sort((a, b) => b.depth - a.depth);
    this.#nodes = nodes;

    for (const node of nodes) {
      const isSelected = this.#selected?.id === node.body.id;
      const isHovered = this.#hovered?.body.id === node.body.id;
      const isTarget = context.currentTarget?.id === node.body.id;
      const isScanned = context.scannedIds.has(node.body.id);

      const bodyLy = node.body.kind === "planet" ? node.body.star.ly : node.body.ly;
      const baseOffset = offsetTo(context.position, bodyLy);
      const bx = baseOffset[0] / LIGHT_YEAR / reachLy;
      const bz = baseOffset[2] / LIGHT_YEAR / reachLy;
      const mag = Math.hypot(bx, baseOffset[1] / LIGHT_YEAR / reachLy, bz);
      const factor = mag > 1.12 ? 1.12 / mag : 1;
      const floor = this.#projectPoint(bx * factor, 0, bz * factor, cx, cy, scale);
      ctx.beginPath();
      ctx.moveTo(node.x, node.y);
      ctx.lineTo(floor.x, floor.y);
      ctx.strokeStyle = "rgb(233 228 217 / 0.08)";
      ctx.lineWidth = 1;
      ctx.stroke();

      if (node.body.kind === "black-hole") {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
        ctx.fillStyle = "#07080a";
        ctx.fill();
        ctx.strokeStyle = COL_WARN;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else if (node.body.kind === "star") {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
        ctx.fillStyle = rgbCss(node.body.color);
        ctx.fill();
      }

      if (isScanned) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 3, 0, Math.PI * 2);
        ctx.strokeStyle = COL_SAGE;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      if (isTarget || isSelected || isHovered) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 6, 0, Math.PI * 2);
        ctx.strokeStyle = isSelected ? COL_ACCENT : COL_INK;
        ctx.lineWidth = isSelected ? 1.8 : 1.1;
        ctx.stroke();
      }
      if (
        isSelected ||
        isTarget ||
        (node.body.kind === "black-hole" && node.distanceMetres / LIGHT_YEAR <= reachLy * 2.5)
      ) {
        ctx.fillStyle = isSelected ? COL_ACCENT : COL_DIM;
        ctx.font = '11.5px "Barlow", sans-serif';
        ctx.fillText(nameOf(node.body), node.x + node.radius + 8, node.y + 4);
      }
    }

    // Ship marker at origin (0, 0, 0) + dashed course vector toward selected or locked node.
    const shipPt = this.#projectPoint(0, 0, 0, cx, cy, scale);
    const plotted =
      nodes.find((n) => n.body.id === this.#selected?.id) ?? nodes.find((n) => n.body.id === context.currentTarget?.id);
    if (plotted) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(shipPt.x, shipPt.y);
      ctx.lineTo(plotted.x, plotted.y);
      ctx.strokeStyle = "rgb(232 168 73 / 0.55)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.moveTo(shipPt.x, shipPt.y - 7);
    ctx.lineTo(shipPt.x + 5, shipPt.y + 5);
    ctx.lineTo(shipPt.x - 5, shipPt.y + 5);
    ctx.closePath();
    ctx.fillStyle = COL_ACCENT;
    ctx.fill();

    ctx.fillStyle = COL_DIM;
    ctx.font = '11.5px "IBM Plex Mono", monospace';
    ctx.fillText("Drag to orbit · Scroll to zoom · Outer ring " + `${Math.round(reachLy)} ly`, 14, height - 14);
  }

  #drawSystem(context: StarMapContext): void {
    const ctx = this.#canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = this.#canvas.width / dpr;
    const height = this.#canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    let host: Star | null = null;
    let hostDist = Infinity;
    for (const star of context.universe.stars) {
      const d = Math.hypot(...offsetTo(context.position, star.ly));
      if (d < hostDist) {
        hostDist = d;
        host = star;
      }
    }
    if (!host) {
      this.#nodes = [];
      return;
    }

    const planets = context.universe.planetsOf(host);
    const nebulae = context.universe.nebulaeOf(host);
    const maxOrbit = Math.max(
      host.radius * 8,
      ...planets.map((p) => p.orbit),
      ...nebulae.map((n) => Math.hypot(n.localOffset[0], n.localOffset[1], n.localOffset[2]) + n.radius),
    );
    const cx = width * 0.5;
    const cy = height * 0.5;
    const mapRadius = (Math.min(width, height) * 0.42 * this.#systemZoom) / maxOrbit;
    const starOffset = offsetTo(context.position, host.ly);
    const nodes: ProjectedNode[] = [];

    for (const planet of planets) {
      const r = planet.orbit * mapRadius;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = COL_LINE;
      ctx.lineWidth = 1;
      ctx.stroke();

      const worldOff = offsetOf(planet, context.position, context.time);
      const rx = worldOff[0] - starOffset[0];
      const rz = worldOff[2] - starOffset[2];
      nodes.push({
        body: planet,
        x: cx + rx * mapRadius,
        y: cy + rz * mapRadius,
        radius: 5.5,
        depth: 0,
        distanceMetres: Math.hypot(worldOff[0], worldOff[1], worldOff[2]),
      });
    }

    for (const nebula of nebulae) {
      const nx = cx + nebula.localOffset[0] * mapRadius;
      const nz = cy + nebula.localOffset[2] * mapRadius;
      const nr = Math.max(12, nebula.radius * mapRadius);
      ctx.beginPath();
      ctx.arc(nx, nz, nr, 0, Math.PI * 2);
      ctx.fillStyle = "rgb(200 130 120 / 0.14)";
      ctx.fill();
      ctx.strokeStyle = "rgb(217 160 91 / 0.35)";
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      const nebOff = offsetOf(nebula, context.position, context.time);
      nodes.push({
        body: nebula,
        x: nx,
        y: nz,
        radius: 8,
        depth: 0,
        distanceMetres: Math.hypot(nebOff[0], nebOff[1], nebOff[2]),
      });
    }

    nodes.push({ body: host, x: cx, y: cy, radius: 8.5, depth: 0, distanceMetres: hostDist });
    this.#nodes = nodes;

    for (const node of nodes) {
      const isSelected = this.#selected?.id === node.body.id;
      const isHovered = this.#hovered?.body.id === node.body.id;
      const isTarget = context.currentTarget?.id === node.body.id;
      const isScanned = context.scannedIds.has(node.body.id);
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
      if (node.body.kind === "star") {
        ctx.fillStyle = rgbCss(node.body.color);
      } else if (node.body.kind === "nebula") {
        ctx.fillStyle = "rgb(217 160 91 / 0.78)";
      } else if (node.body.kind === "planet") {
        ctx.fillStyle = rgbCss(node.body.palette[1]);
      }
      ctx.fill();
      if (isScanned) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 3, 0, Math.PI * 2);
        ctx.strokeStyle = COL_SAGE;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      if (isSelected || isTarget || isHovered) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 6, 0, Math.PI * 2);
        ctx.strokeStyle = isSelected ? COL_ACCENT : COL_INK;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.fillStyle = isSelected ? COL_ACCENT : COL_DIM;
      ctx.font = '11.5px "Barlow", sans-serif';
      const labelY =
        node.body.kind === "star" ? node.y - node.radius - 7 : node.body.kind === "nebula" ? node.y + 16 : node.y + 4;
      const labelX = node.body.kind === "star" ? node.x - 16 : node.x + node.radius + 7;
      ctx.fillText(nameOf(node.body), labelX, labelY);
    }

    const shipX = cx - starOffset[0] * mapRadius;
    const shipZ = cy - starOffset[2] * mapRadius;
    const plotted =
      nodes.find((n) => n.body.id === this.#selected?.id) ?? nodes.find((n) => n.body.id === context.currentTarget?.id);
    if (plotted) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(shipX, shipZ);
      ctx.lineTo(plotted.x, plotted.y);
      ctx.strokeStyle = "rgb(232 168 73 / 0.55)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.moveTo(shipX, shipZ - 6);
    ctx.lineTo(shipX + 5, shipZ + 5);
    ctx.lineTo(shipX - 5, shipZ + 5);
    ctx.closePath();
    ctx.fillStyle = COL_ACCENT;
    ctx.fill();

    ctx.fillStyle = COL_DIM;
    ctx.font = '11.5px "IBM Plex Mono", monospace';
    ctx.fillText(`Host star: ${nameOf(host)} · Click any world or select from list`, 14, height - 14);
  }

  #renderInspector(context: StarMapContext): void {
    this.#inspector.textContent = "";
    const selected = this.#selected;

    const header = document.createElement("div");
    header.className = "inspector-header";
    const list = document.createElement("div");
    list.className = "inspector-list";

    if (this.#tab === "system") {
      let host: Star | null = null;
      let hostDist = Infinity;
      for (const star of context.universe.stars) {
        const d = Math.hypot(...offsetTo(context.position, star.ly));
        if (d < hostDist) {
          hostDist = d;
          host = star;
        }
      }
      header.textContent = host ? `${nameOf(host)} System` : "System Bodies";
      if (host) {
        const systemBodies: Body[] = [host, ...context.universe.planetsOf(host), ...context.universe.nebulaeOf(host)];
        for (const body of systemBodies) {
          list.appendChild(this.#makeListRow(body, body.kind === "star" ? "Host Star" : describe(body), context));
        }
      }
    } else {
      header.textContent = "Charted Sector Signals";
      for (const item of this.#sectorListBodies) {
        list.appendChild(this.#makeListRow(item.body, formatDistance(item.distance), context));
      }
    }

    this.#inspector.append(header, list);

    const detail = document.createElement("div");
    detail.className = "inspector-detail";
    if (!selected) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "Select a celestial body on the chart or list to inspect telemetry and plot a course.";
      detail.appendChild(empty);
      this.#inspector.appendChild(detail);
      return;
    }

    const offset = offsetOf(selected, context.position, context.time);
    const distance = Math.hypot(offset[0], offset[1], offset[2]);
    const isScanned = context.scannedIds.has(selected.id);
    const canJump = distance >= MIN_WARP_DISTANCE;

    const title = document.createElement("h3");
    title.textContent = nameOf(selected);
    const kind = document.createElement("div");
    kind.className = "muted";
    kind.textContent = describe(selected);
    const distLine = document.createElement("div");
    distLine.className = "meta";
    distLine.textContent = `Distance ${formatDistance(distance)} · ${isScanned ? "Cataloged" : "Unscanned"}`;

    const actions = document.createElement("div");
    actions.className = "actions";

    const plotBtn = document.createElement("button");
    plotBtn.type = "button";
    plotBtn.className = "deck-btn subtle";
    plotBtn.textContent = "Plot Target";
    plotBtn.addEventListener("click", () => this.#callbacks.onPlotTarget(selected));
    actions.appendChild(plotBtn);

    const flyBtn = document.createElement("button");
    flyBtn.type = "button";
    flyBtn.className = "deck-btn primary";
    flyBtn.textContent = canJump ? "Hyperdrive Jump" : "Fly to Target";
    flyBtn.addEventListener("click", () => {
      if (canJump) {
        this.#callbacks.onJumpToTarget(selected);
      } else {
        this.#callbacks.onFlyToTarget(selected);
      }
    });
    actions.appendChild(flyBtn);

    detail.append(title, kind, distLine, actions);
    this.#inspector.appendChild(detail);
  }

  #makeListRow(body: Body, rightText: string, context: StarMapContext): HTMLButtonElement {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "inspector-item";
    if (this.#selected?.id === body.id) {
      item.classList.add("active");
    }
    const left = document.createElement("span");
    left.textContent = `${nameOf(body)}${context.scannedIds.has(body.id) ? " ✓" : ""}`;
    const right = document.createElement("span");
    right.className = "inspector-item-meta";
    right.textContent = rightText;
    item.append(left, right);
    item.addEventListener("click", () => {
      this.#selected = body;
      this.render(context);
    });
    return item;
  }
}
