import { offsetOf } from "../flight/reach.ts";
import { MIN_WARP_DISTANCE } from "../flight/warp.ts";
import { formatDistance } from "../format.ts";
import type { Star } from "../universe/bodies.ts";
import { type Body, describe, nameOf } from "../universe/describe.ts";
import { offsetTo, type Position } from "../universe/position.ts";
import type { UniverseSource } from "../universe/source.ts";
import { LIGHT_YEAR } from "../universe/units.ts";

export type StarMapTab = "sector" | "system";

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

function rgbCss(color: readonly [number, number, number]): string {
  const r = Math.min(255, Math.max(0, Math.round(color[0] * 255)));
  const g = Math.min(255, Math.max(0, Math.round(color[1] * 255)));
  const b = Math.min(255, Math.max(0, Math.round(color[2] * 255)));
  return `rgb(${r} ${g} ${b})`;
}

// Interactive 3D Sector & System Map rendered onto a 2D canvas with orbit drag, zoom, and selection.
export class StarMapOverlay {
  readonly #canvas: HTMLCanvasElement;
  readonly #inspector: HTMLElement;
  readonly #rangeNote: HTMLElement;
  readonly #tabSector: HTMLButtonElement;
  readonly #tabSystem: HTMLButtonElement;
  readonly #callbacks: StarMapCallbacks;

  #tab: StarMapTab = "sector";
  #yaw = 0.55;
  #pitch = 0.42;
  #zoom = 1;
  #systemZoom = 1;
  #dragging = false;
  #dragMoved = false;
  #lastX = 0;
  #lastY = 0;
  #selected: Body | null = null;
  #nodes: ProjectedNode[] = [];
  #context: StarMapContext | null = null;

  constructor(options: {
    canvas: HTMLCanvasElement;
    inspector: HTMLElement;
    rangeNote: HTMLElement;
    tabSector: HTMLButtonElement;
    tabSystem: HTMLButtonElement;
    callbacks: StarMapCallbacks;
  }) {
    this.#canvas = options.canvas;
    this.#inspector = options.inspector;
    this.#rangeNote = options.rangeNote;
    this.#tabSector = options.tabSector;
    this.#tabSystem = options.tabSystem;
    this.#callbacks = options.callbacks;

    this.#tabSector.addEventListener("click", () => this.setTab("sector"));
    this.#tabSystem.addEventListener("click", () => this.setTab("system"));
    this.#bindCanvasEvents();
  }

  setTab(tab: StarMapTab): void {
    this.#tab = tab;
    this.#tabSector.classList.toggle("active", tab === "sector");
    this.#tabSystem.classList.toggle("active", tab === "system");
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
      if (this.#context) {
        this.render(this.#context);
      }
    });
    window.addEventListener("mouseup", () => {
      this.#dragging = false;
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
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      let best: ProjectedNode | null = null;
      let bestDist = Infinity;
      for (const node of this.#nodes) {
        const d = Math.hypot(node.x - x, node.y - y);
        if (d <= node.radius + 10 && d < bestDist) {
          bestDist = d;
          best = node;
        }
      }
      if (best) {
        this.#selected = best.body;
        this.render(this.#context);
      }
    });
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
    const scale = Math.min(width, height) * 0.42 * this.#zoom;

    // Coordinate rings on the galactic ecliptic plane (y = 0).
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
      ctx.strokeStyle = ringFraction === 1.0 ? "rgb(142 197 255 / 0.22)" : "rgb(232 236 245 / 0.08)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const candidates: { body: Star; offset: [number, number, number]; distance: number }[] = [];
    for (const star of context.universe.stars) {
      const offset = offsetTo(context.position, star.ly);
      const distance = Math.hypot(offset[0], offset[1], offset[2]);
      const distanceLy = distance / LIGHT_YEAR;
      if (distanceLy <= reachLy || context.scannedIds.has(star.id) || context.visitedStarIds.has(star.id)) {
        candidates.push({ body: star, offset, distance });
      }
    }
    candidates.sort((a, b) => {
      const scoreA = a.body.luminosity / Math.max(0.01, (a.distance / LIGHT_YEAR) ** 2);
      const scoreB = b.body.luminosity / Math.max(0.01, (b.distance / LIGHT_YEAR) ** 2);
      return scoreB - scoreA;
    });
    const visibleStars = candidates.slice(0, MAX_STARS_SHOWN);

    const visibleHoles = context.universe.blackHoles
      .map((hole) => {
        const offset = offsetTo(context.position, hole.ly);
        return { body: hole, offset, distance: Math.hypot(offset[0], offset[1], offset[2]) };
      })
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_HOLES_SHOWN);

    const combined = [...visibleStars, ...visibleHoles];
    const maxSpanLy = Math.max(
      reachLy,
      ...visibleHoles.slice(0, 6).map((h) => Math.min(reachLy * 4, h.distance / LIGHT_YEAR)),
    );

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
          ? 5.5
          : Math.min(5.5, Math.max(2.2, 2 + Math.log10(Math.max(1, entry.body.luminosity))));
      nodes.push({ body: entry.body, x: p.x, y: p.y, radius, depth: p.depth, distanceMetres: entry.distance });
    }
    nodes.sort((a, b) => b.depth - a.depth);
    this.#nodes = nodes;

    for (const node of nodes) {
      const isSelected = this.#selected?.id === node.body.id;
      const isTarget = context.currentTarget?.id === node.body.id;
      const isScanned = context.scannedIds.has(node.body.id);

      // Subtle vertical stem down to y = 0 plane for spatial readability in 3D.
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
      ctx.strokeStyle = "rgb(232 236 245 / 0.1)";
      ctx.lineWidth = 1;
      ctx.stroke();

      if (node.body.kind === "black-hole") {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
        ctx.fillStyle = "#040508";
        ctx.fill();
        ctx.strokeStyle = "#ffae78";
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
        ctx.strokeStyle = "rgb(126 224 168 / 0.75)";
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      if (isTarget || isSelected) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 6, 0, Math.PI * 2);
        ctx.strokeStyle = isSelected ? "#8ec5ff" : "rgb(232 236 245 / 0.7)";
        ctx.lineWidth = isSelected ? 1.8 : 1.2;
        ctx.stroke();
      }
      if (
        isSelected ||
        isTarget ||
        (node.body.kind === "black-hole" && node.distanceMetres / LIGHT_YEAR <= reachLy * 2.5)
      ) {
        ctx.fillStyle = isSelected ? "#8ec5ff" : "rgb(232 236 245 / 0.72)";
        ctx.font = "12px Nunito, system-ui, sans-serif";
        ctx.fillText(nameOf(node.body), node.x + node.radius + 8, node.y + 4);
      }
    }

    // Ship marker at origin (0, 0, 0).
    const shipPt = this.#projectPoint(0, 0, 0, cx, cy, scale);
    ctx.beginPath();
    ctx.moveTo(shipPt.x, shipPt.y - 7);
    ctx.lineTo(shipPt.x + 5, shipPt.y + 5);
    ctx.lineTo(shipPt.x - 5, shipPt.y + 5);
    ctx.closePath();
    ctx.fillStyle = "#8ec5ff";
    ctx.fill();

    // Horizon label.
    ctx.fillStyle = "rgb(232 236 245 / 0.45)";
    ctx.font = "12px Nunito, system-ui, sans-serif";
    ctx.fillText(`Drag to orbit 3D · Scroll to zoom · Outer ring ${Math.round(reachLy)} ly`, 14, height - 14);
    void maxSpanLy;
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
    const mapRadius = (Math.min(width, height) * 0.43 * this.#systemZoom) / maxOrbit;
    const starOffset = offsetTo(context.position, host.ly);
    const nodes: ProjectedNode[] = [];

    // Orbits.
    for (const planet of planets) {
      const r = planet.orbit * mapRadius;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = "rgb(232 236 245 / 0.14)";
      ctx.lineWidth = 1;
      ctx.stroke();

      const worldOff = offsetOf(planet, context.position, context.time);
      const rx = worldOff[0] - starOffset[0];
      const rz = worldOff[2] - starOffset[2];
      const sx = cx + rx * mapRadius;
      const sy = cy + rz * mapRadius;
      const distMetres = Math.hypot(worldOff[0], worldOff[1], worldOff[2]);
      nodes.push({ body: planet, x: sx, y: sy, radius: 6, depth: 0, distanceMetres: distMetres });
    }

    for (const nebula of nebulae) {
      const nx = cx + nebula.localOffset[0] * mapRadius;
      const nz = cy + nebula.localOffset[2] * mapRadius;
      const nr = Math.max(12, nebula.radius * mapRadius);
      ctx.beginPath();
      ctx.arc(nx, nz, nr, 0, Math.PI * 2);
      ctx.fillStyle = "rgb(180 120 140 / 0.16)";
      ctx.fill();
      ctx.strokeStyle = "rgb(220 150 170 / 0.35)";
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      const nebOff = offsetOf(nebula, context.position, context.time);
      nodes.push({
        body: nebula,
        x: nx,
        y: nz,
        radius: 9,
        depth: 0,
        distanceMetres: Math.hypot(nebOff[0], nebOff[1], nebOff[2]),
      });
    }

    // Host star at center.
    nodes.push({ body: host, x: cx, y: cy, radius: 9, depth: 0, distanceMetres: hostDist });
    this.#nodes = nodes;

    for (const node of nodes) {
      const isSelected = this.#selected?.id === node.body.id;
      const isTarget = context.currentTarget?.id === node.body.id;
      const isScanned = context.scannedIds.has(node.body.id);
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
      if (node.body.kind === "star") {
        ctx.fillStyle = rgbCss(node.body.color);
      } else if (node.body.kind === "nebula") {
        ctx.fillStyle = "rgb(215 140 165 / 0.85)";
      } else if (node.body.kind === "planet") {
        ctx.fillStyle = rgbCss(node.body.palette[1]);
      }
      ctx.fill();
      if (isScanned) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 3, 0, Math.PI * 2);
        ctx.strokeStyle = "rgb(126 224 168 / 0.85)";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      if (isSelected || isTarget) {
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 6, 0, Math.PI * 2);
        ctx.strokeStyle = isSelected ? "#8ec5ff" : "rgb(232 236 245 / 0.7)";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.fillStyle = isSelected ? "#8ec5ff" : "rgb(232 236 245 / 0.78)";
      ctx.font = "12px Nunito, system-ui, sans-serif";
      const labelY = node.body.kind === "star" ? node.y - node.radius - 6 : node.y + 4;
      const labelX = node.body.kind === "star" ? node.x - 14 : node.x + node.radius + 7;
      ctx.fillText(nameOf(node.body), labelX, labelY);
    }

    // Ship position relative to host star.
    const shipX = cx - starOffset[0] * mapRadius;
    const shipZ = cy - starOffset[2] * mapRadius;
    ctx.beginPath();
    ctx.moveTo(shipX, shipZ - 6);
    ctx.lineTo(shipX + 5, shipZ + 5);
    ctx.lineTo(shipX - 5, shipZ + 5);
    ctx.closePath();
    ctx.fillStyle = "#8ec5ff";
    ctx.fill();

    ctx.fillStyle = "rgb(232 236 245 / 0.45)";
    ctx.font = "12px Nunito, system-ui, sans-serif";
    ctx.fillText(`Host star: ${nameOf(host)} · Click any world or nebula to plot`, 14, height - 14);
  }

  #renderInspector(context: StarMapContext): void {
    this.#inspector.textContent = "";
    const selected = this.#selected;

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
      if (host) {
        const heading = document.createElement("div");
        heading.className = "inspector-group-label";
        heading.textContent = `${nameOf(host)} System`;
        this.#inspector.appendChild(heading);

        const list = document.createElement("div");
        list.className = "inspector-list";
        const systemBodies: Body[] = [host, ...context.universe.planetsOf(host), ...context.universe.nebulaeOf(host)];
        for (const body of systemBodies) {
          const item = document.createElement("button");
          item.type = "button";
          item.className = "inspector-item";
          if (selected?.id === body.id) {
            item.classList.add("active");
          }
          const left = document.createElement("span");
          left.textContent = `${nameOf(body)}${context.scannedIds.has(body.id) ? " ✓" : ""}`;
          const right = document.createElement("span");
          right.className = "dim";
          right.textContent = body.kind === "star" ? "Host Star" : describe(body);
          item.append(left, right);
          item.addEventListener("click", () => {
            this.#selected = body;
            this.render(context);
          });
          list.appendChild(item);
        }
        this.#inspector.appendChild(list);
      }
    }

    if (!selected) {
      const empty = document.createElement("p");
      empty.className = "dim";
      empty.textContent = "Click any star, planet, nebula, or black hole on the map to inspect and plot a course.";
      this.#inspector.appendChild(empty);
      return;
    }

    const offset = offsetOf(selected, context.position, context.time);
    const distance = Math.hypot(offset[0], offset[1], offset[2]);
    const isScanned = context.scannedIds.has(selected.id);
    const canJump = distance >= MIN_WARP_DISTANCE;

    const card = document.createElement("div");
    card.className = "inspector-detail";

    const title = document.createElement("h3");
    title.textContent = nameOf(selected);
    const kind = document.createElement("div");
    kind.className = "dim";
    kind.textContent = describe(selected);
    const distLine = document.createElement("div");
    distLine.className = "meta";
    distLine.textContent = `Distance: ${formatDistance(distance)} · ${isScanned ? "Cataloged in Codex" : "Unscanned"}`;

    const actions = document.createElement("div");
    actions.className = "actions";

    const plotBtn = document.createElement("button");
    plotBtn.type = "button";
    plotBtn.className = "btn";
    plotBtn.textContent = "Plot Target";
    plotBtn.addEventListener("click", () => this.#callbacks.onPlotTarget(selected));
    actions.appendChild(plotBtn);

    const flyBtn = document.createElement("button");
    flyBtn.type = "button";
    flyBtn.className = "btn primary";
    flyBtn.textContent = canJump ? "Hyperdrive Jump" : "Fly to Target";
    flyBtn.addEventListener("click", () => {
      if (canJump) {
        this.#callbacks.onJumpToTarget(selected);
      } else {
        this.#callbacks.onFlyToTarget(selected);
      }
    });
    actions.appendChild(flyBtn);

    card.append(title, kind, distLine, actions);
    this.#inspector.appendChild(card);
  }
}
