import { formatDistance } from "../format.ts";
import type { CodexEntry } from "../game/codex.ts";
import { evaluateMilestones } from "../game/milestones.ts";
import { DEFAULT_SETTINGS, type QualityPreset, type Settings, type WorldSave } from "../game/storage.ts";
import { parseSeed, randomSeed } from "../seed.ts";
import type { Body } from "../universe/describe.ts";
import { offsetTo } from "../universe/position.ts";
import type { UniverseMode } from "../universe/source.ts";
import { StarMapOverlay, type StarMapContext } from "./star-map.ts";

export type OverlayKind = "none" | "title" | "worlds" | "codex" | "map" | "pause" | "help";
type CodexFilter = "all" | "planet" | "star" | "black-hole" | "nebula" | "bookmarks" | "milestones";

export interface OverlayHost {
  getWorld(): WorldSave;
  getWorlds(): readonly WorldSave[];
  getSettings(): Settings;
  getMapContext(): StarMapContext;
  onOverlayChange(open: OverlayKind): void;
  onSelectWorld(world: WorldSave): void;
  onCreateWorld(options: { name: string; seed: number; mode: UniverseMode }): void;
  onRenameWorld(id: string, name: string): void;
  onDeleteWorld(id: string): void;
  onShareSeed(seed: number): void;
  onToggleMute(): void;
  onToggleBookmark(entryId: number): void;
  onUpdateNote(entryId: number, note: string): void;
  onPlotCodexEntry(entry: CodexEntry, fly: boolean): void;
  onPlotBody(body: Body, action: "plot" | "fly" | "jump"): void;
  onSettingsChange(next: Settings): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) {
    throw new Error(`Missing #${id} element.`);
  }
  return found as T;
}

function svgEl(tag: string, attrs: Readonly<Record<string, string>>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, v);
  }
  return node;
}

// Bespoke vector instrument glyph for each cataloged body type.
function createBodyEmblem(entry: CodexEntry): SVGSVGElement {
  const svg = svgEl("svg", { viewBox: "0 0 72 72", class: "codex-emblem", "aria-hidden": "true" }) as SVGSVGElement;
  if (entry.kind === "black-hole") {
    svg.append(
      svgEl("ellipse", {
        cx: "36",
        cy: "36",
        rx: "30",
        ry: "10",
        transform: "rotate(-18 36 36)",
        fill: "none",
        stroke: "#dd8855",
        "stroke-width": "1.6",
      }),
      svgEl("circle", { cx: "36", cy: "36", r: "14", fill: "#07080a", stroke: "#d9a05b", "stroke-width": "1.5" }),
      svgEl("circle", {
        cx: "36",
        cy: "36",
        r: "21",
        fill: "none",
        stroke: "rgb(233 228 217 / 0.22)",
        "stroke-dasharray": "3 3",
      }),
    );
    return svg;
  }
  if (entry.kind === "star") {
    svg.append(
      svgEl("circle", { cx: "36", cy: "36", r: "13", fill: "#d9a05b" }),
      svgEl("circle", { cx: "36", cy: "36", r: "22", fill: "none", stroke: "rgb(217 160 91 / 0.35)" }),
      svgEl("line", { x1: "36", y1: "4", x2: "36", y2: "68", stroke: "rgb(233 228 217 / 0.28)" }),
      svgEl("line", { x1: "4", y1: "36", x2: "68", y2: "36", stroke: "rgb(233 228 217 / 0.28)" }),
    );
    return svg;
  }
  if (entry.kind === "nebula") {
    svg.append(
      svgEl("circle", {
        cx: "31",
        cy: "36",
        r: "19",
        fill: "none",
        stroke: "rgb(217 160 91 / 0.65)",
        "stroke-dasharray": "4 3",
      }),
      svgEl("circle", {
        cx: "43",
        cy: "34",
        r: "15",
        fill: "none",
        stroke: "rgb(233 228 217 / 0.4)",
        "stroke-dasharray": "2 4",
      }),
      svgEl("circle", { cx: "36", cy: "36", r: "4", fill: "#e9e4d9" }),
    );
    return svg;
  }
  // Planet emblem with optional atmospheric rim and ring ellipse.
  svg.append(
    svgEl("circle", {
      cx: "36",
      cy: "36",
      r: "17",
      fill: "rgb(233 228 217 / 0.1)",
      stroke: "#e9e4d9",
      "stroke-width": "1.4",
    }),
    svgEl("path", { d: "M36 19 A17 17 0 0 0 36 53 Z", fill: "rgb(7 8 10 / 0.72)" }),
  );
  if (entry.tags.includes("atmosphere")) {
    svg.append(svgEl("circle", { cx: "36", cy: "36", r: "21", fill: "none", stroke: "rgb(118 190 150 / 0.55)" }));
  }
  if (entry.tags.includes("ringed")) {
    svg.append(
      svgEl("ellipse", {
        cx: "36",
        cy: "36",
        rx: "31",
        ry: "8",
        transform: "rotate(-20 36 36)",
        fill: "none",
        stroke: "#d9a05b",
        "stroke-width": "1.4",
      }),
    );
  }
  return svg;
}

// Unified modal, title, codex, map, and flight-console UI controller.
export class Overlays {
  readonly #host: OverlayHost;
  readonly #titleEl = el("overlay-title");
  readonly #worldsEl = el("overlay-worlds");
  readonly #codexEl = el("overlay-codex");
  readonly #mapEl = el("overlay-map");
  readonly #pauseEl = el("overlay-pause");
  readonly #helpEl = el("hud-help");

  readonly #titleMeta = el("title-world-meta");
  readonly #titleContinue = el<HTMLButtonElement>("title-continue");
  readonly #worldsList = el("worlds-list");
  readonly #worldNewName = el<HTMLInputElement>("world-new-name");
  readonly #worldNewSeed = el<HTMLInputElement>("world-new-seed");
  readonly #worldSeedError = el("world-seed-error");
  readonly #worldNewMode = el<HTMLSelectElement>("world-new-mode");

  readonly #codexSummary = el("codex-summary");
  readonly #codexSearch = el<HTMLInputElement>("codex-search");
  readonly #codexTabs = el("codex-tabs");
  readonly #codexBody = el("codex-content");
  readonly #codexList = el("codex-list");
  readonly #codexDetail = el("codex-detail");
  readonly #codexMilestones = el("codex-milestones");

  readonly #pauseWorldName = el("pause-world-name");
  readonly #qualityGroup = el("setting-quality-group");
  readonly #settingFov = el<HTMLInputElement>("setting-fov");
  readonly #settingFovVal = el("setting-fov-val");
  readonly #settingSens = el<HTMLInputElement>("setting-sens");
  readonly #settingSensVal = el("setting-sens-val");
  readonly #settingVol = el<HTMLInputElement>("setting-vol");
  readonly #settingVolVal = el("setting-vol-val");
  readonly #settingInvertY = el<HTMLInputElement>("setting-invert-y");
  readonly #settingPull = el<HTMLInputElement>("setting-pull");

  readonly #starMap: StarMapOverlay;

  #active: OverlayKind = "none";
  #codexFilter: CodexFilter = "all";
  #codexQuery = "";
  #selectedEntryId: number | null = null;
  #worldsOrigin: "title" | "pause" = "title";
  #renamingWorldId: string | null = null;
  #lastTrigger: HTMLElement | null = null;

  constructor(host: OverlayHost) {
    this.#host = host;
    this.#starMap = new StarMapOverlay({
      canvas: el<HTMLCanvasElement>("map-canvas"),
      hoverTip: el("map-hover-tip"),
      inspector: el("map-inspector"),
      rangeNote: el("map-range-note"),
      tabSector: el<HTMLButtonElement>("map-tab-sector"),
      tabSystem: el<HTMLButtonElement>("map-tab-system"),
      filterGroup: el("map-filters"),
      resetBtn: el<HTMLButtonElement>("map-reset-view"),
      callbacks: {
        onPlotTarget: (body) => {
          this.#host.onPlotBody(body, "plot");
          this.open("none");
        },
        onFlyToTarget: (body) => {
          this.#host.onPlotBody(body, "fly");
          this.open("none");
        },
        onJumpToTarget: (body) => {
          this.#host.onPlotBody(body, "jump");
          this.open("none");
        },
      },
    });
    this.#wireEvents();
  }

  get active(): OverlayKind {
    return this.#active;
  }

  get isBlocking(): boolean {
    return this.#active !== "none";
  }

  open(kind: OverlayKind): void {
    const previous = this.#active;
    if (previous === "none" && kind !== "none" && document.activeElement instanceof HTMLElement) {
      this.#lastTrigger = document.activeElement;
    }
    this.#active = kind;
    this.#renamingWorldId = null;
    this.#worldSeedError.textContent = "";

    const setShown = (node: HTMLElement, visible: boolean): void => {
      node.classList.toggle("open", visible);
      node.setAttribute("aria-hidden", String(!visible));
    };

    setShown(this.#titleEl, kind === "title");
    setShown(this.#worldsEl, kind === "worlds");
    setShown(this.#codexEl, kind === "codex");
    setShown(this.#mapEl, kind === "map");
    setShown(this.#pauseEl, kind === "pause");
    this.#helpEl.classList.toggle("open", kind === "help");

    if (kind === "title") {
      this.#renderTitle();
      this.#titleContinue.focus();
    } else if (kind === "worlds") {
      this.#renderWorlds();
      el("worlds-close").focus();
    } else if (kind === "codex") {
      this.#renderCodex();
      el("codex-close").focus();
    } else if (kind === "map") {
      this.#starMap.render(this.#host.getMapContext());
      el("map-close").focus();
    } else if (kind === "pause") {
      this.#renderPause();
      el("pause-resume").focus();
    } else if (kind === "help") {
      el("help-close").focus();
    } else if (previous !== "none" && this.#lastTrigger) {
      this.#lastTrigger.focus();
      this.#lastTrigger = null;
    }

    this.#host.onOverlayChange(kind);
  }

  toggle(kind: Exclude<OverlayKind, "none" | "title">): void {
    if (this.#active === "title") {
      return;
    }
    this.open(this.#active === kind ? "none" : kind);
  }

  handleEscape(): void {
    if (this.#active === "title") {
      return;
    }
    if (this.#active === "worlds" && this.#renamingWorldId !== null) {
      this.#renamingWorldId = null;
      this.#renderWorlds();
      return;
    }
    if (this.#active === "worlds" && this.#worldsOrigin === "title") {
      this.open("title");
      return;
    }
    if (this.#active !== "none") {
      this.open("none");
      return;
    }
    this.open("pause");
  }

  refreshIfOpen(): void {
    if (this.#active === "title") {
      this.#renderTitle();
    } else if (this.#active === "worlds") {
      this.#renderWorlds();
    } else if (this.#active === "codex") {
      this.#renderCodex();
    } else if (this.#active === "map") {
      this.#starMap.render(this.#host.getMapContext());
    } else if (this.#active === "pause") {
      this.#renderPause();
    }
  }

  #wireEvents(): void {
    this.#titleContinue.addEventListener("click", () => this.open("none"));
    el("title-worlds").addEventListener("click", () => {
      this.#worldsOrigin = "title";
      this.open("worlds");
    });
    el("title-settings").addEventListener("click", () => {
      this.#worldsOrigin = "pause";
      this.open("pause");
    });

    el("btn-hud-map").addEventListener("click", () => this.toggle("map"));
    el("btn-hud-codex").addEventListener("click", () => this.toggle("codex"));
    el("btn-hud-pause").addEventListener("click", () => this.toggle("pause"));
    el("btn-hud-help").addEventListener("click", () => this.toggle("help"));
    el("hud-audio").addEventListener("click", () => this.#host.onToggleMute());
    el("help-close").addEventListener("click", () => this.open("none"));

    el("worlds-close").addEventListener("click", () => {
      this.open(this.#worldsOrigin === "title" ? "title" : "none");
    });
    el("world-random-seed").addEventListener("click", () => {
      this.#worldNewSeed.value = String(randomSeed(Math.random));
      this.#worldSeedError.textContent = "";
    });
    this.#worldNewSeed.addEventListener("input", () => {
      if (this.#worldSeedError.textContent) {
        this.#worldSeedError.textContent = "";
      }
    });
    el("worlds-create-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const seedText = this.#worldNewSeed.value.trim();
      let seed: number;
      if (seedText.length > 0) {
        const parsed = parseSeed(seedText);
        if (parsed === null) {
          this.#worldSeedError.textContent = "Enter a whole seed between 0 and 4294967295.";
          this.#worldNewSeed.focus();
          return;
        }
        seed = parsed;
      } else {
        seed = randomSeed(Math.random);
      }
      const name = this.#worldNewName.value.trim() || `Universe ${seed}`;
      const mode: UniverseMode = this.#worldNewMode.value === "real" ? "real" : "procedural";
      this.#worldNewName.value = "";
      this.#worldNewSeed.value = "";
      this.#worldSeedError.textContent = "";
      this.#host.onCreateWorld({ name, seed, mode });
      this.open("none");
    });

    el("codex-close").addEventListener("click", () => this.open("none"));
    this.#codexSearch.addEventListener("input", () => {
      this.#codexQuery = this.#codexSearch.value.trim().toLowerCase();
      this.#renderCodex();
    });
    this.#codexTabs.addEventListener("click", (event) => {
      const target = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-tab]");
      if (!target) {
        return;
      }
      const tab = target.dataset["tab"] as CodexFilter | undefined;
      if (!tab) {
        return;
      }
      this.#codexFilter = tab;
      for (const btn of this.#codexTabs.querySelectorAll<HTMLButtonElement>(".tab")) {
        btn.classList.toggle("active", btn === target);
      }
      this.#renderCodex();
    });

    el("map-close").addEventListener("click", () => this.open("none"));

    el("pause-resume").addEventListener("click", () => this.open("none"));
    el("pause-map").addEventListener("click", () => this.open("map"));
    el("pause-codex").addEventListener("click", () => this.open("codex"));
    el("pause-worlds").addEventListener("click", () => {
      this.#worldsOrigin = "pause";
      this.open("worlds");
    });
    el("pause-title").addEventListener("click", () => this.open("title"));

    this.#qualityGroup.addEventListener("click", (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-quality]");
      if (!btn) {
        return;
      }
      const quality = btn.dataset["quality"] as QualityPreset | undefined;
      if (!quality) {
        return;
      }
      const next = { ...this.#host.getSettings(), quality };
      this.#syncQualityButtons(quality);
      this.#host.onSettingsChange(next);
    });

    el("setting-reset").addEventListener("click", () => {
      const defaults = { ...DEFAULT_SETTINGS };
      this.#host.onSettingsChange(defaults);
      this.#renderPause();
    });

    const pushSettings = (): void => {
      const current = this.#host.getSettings();
      const next: Settings = {
        ...current,
        fov: Number(this.#settingFov.value),
        mouseSensitivity: Number(this.#settingSens.value),
        invertY: this.#settingInvertY.checked,
        masterVolume: Number(this.#settingVol.value) / 100,
        blackHolePull: this.#settingPull.checked,
      };
      this.#syncSettingLabels(next);
      this.#host.onSettingsChange(next);
    };
    this.#settingFov.addEventListener("input", pushSettings);
    this.#settingSens.addEventListener("input", pushSettings);
    this.#settingVol.addEventListener("input", pushSettings);
    this.#settingInvertY.addEventListener("change", pushSettings);
    this.#settingPull.addEventListener("change", pushSettings);

    for (const overlay of [this.#worldsEl, this.#codexEl, this.#mapEl, this.#pauseEl]) {
      overlay.addEventListener("click", (event) => {
        if (event.target === overlay) {
          this.handleEscape();
        }
      });
    }
  }

  #renderTitle(): void {
    const world = this.#host.getWorld();
    const milestones = evaluateMilestones(world.entries);
    this.#titleContinue.textContent =
      world.shipPosition || world.entries.length > 0 ? "Continue Flight" : "Launch Ship";
    this.#titleMeta.textContent = "";

    const rows: readonly [string, string][] = [
      ["Sector", world.name],
      ["Seed", String(world.seed)],
      [
        "Telemetry",
        `${world.entries.length} cataloged · ${milestones.unlockedCount}/${milestones.milestones.length} milestones`,
      ],
    ];
    for (const [label, value] of rows) {
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      this.#titleMeta.append(dt, dd);
    }
  }

  #renderWorlds(): void {
    const current = this.#host.getWorld();
    const worlds = this.#host.getWorlds();
    this.#worldsList.textContent = "";
    if (worlds.length === 0) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "No saved worlds yet. Create one to launch.";
      this.#worldsList.appendChild(empty);
      return;
    }

    for (const world of worlds) {
      const row = document.createElement("div");
      row.className = "world-row";
      if (world.id === current.id) {
        row.classList.add("active");
      }

      const info = document.createElement("div");
      info.className = "world-info";

      const isRenaming = this.#renamingWorldId === world.id;
      if (isRenaming) {
        const input = document.createElement("input");
        input.type = "text";
        input.maxLength = 40;
        input.className = "inline-rename";
        input.value = world.name;
        const commit = (): void => {
          const next = input.value.trim();
          this.#renamingWorldId = null;
          if (next) {
            this.#host.onRenameWorld(world.id, next);
          }
          this.#renderWorlds();
        };
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            this.#renamingWorldId = null;
            this.#renderWorlds();
          }
        });
        info.appendChild(input);

        const actions = document.createElement("div");
        actions.className = "world-actions";
        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "btn primary";
        saveBtn.textContent = "Save";
        saveBtn.addEventListener("click", commit);
        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "btn";
        cancelBtn.textContent = "Cancel";
        cancelBtn.addEventListener("click", () => {
          this.#renamingWorldId = null;
          this.#renderWorlds();
        });
        actions.append(saveBtn, cancelBtn);
        row.append(info, actions);
        this.#worldsList.appendChild(row);
        window.queueMicrotask(() => {
          input.focus();
          input.select();
        });
        continue;
      }

      const nameLine = document.createElement("div");
      nameLine.className = "world-name";
      const titleSpan = document.createElement("span");
      titleSpan.textContent = world.name;
      nameLine.appendChild(titleSpan);
      if (world.id === current.id) {
        const badge = document.createElement("span");
        badge.className = "world-active-tag";
        badge.textContent = "Active";
        nameLine.appendChild(badge);
      }
      const sub = document.createElement("div");
      sub.className = "world-sub";
      sub.textContent = `Seed ${world.seed} · ${world.entries.length} cataloged`;
      info.append(nameLine, sub);

      const actions = document.createElement("div");
      actions.className = "world-actions";

      if (world.id !== current.id) {
        const loadBtn = document.createElement("button");
        loadBtn.type = "button";
        loadBtn.className = "btn primary";
        loadBtn.textContent = "Load";
        loadBtn.addEventListener("click", () => {
          this.#host.onSelectWorld(world);
          this.open("none");
        });
        actions.appendChild(loadBtn);
      }

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "btn";
      renameBtn.textContent = "Rename";
      renameBtn.addEventListener("click", () => {
        this.#renamingWorldId = world.id;
        this.#renderWorlds();
      });

      const shareBtn = document.createElement("button");
      shareBtn.type = "button";
      shareBtn.className = "btn";
      shareBtn.textContent = "Copy Link";
      shareBtn.addEventListener("click", () => {
        this.#host.onShareSeed(world.seed);
        shareBtn.textContent = "Copied";
        window.setTimeout(() => {
          shareBtn.textContent = "Copy Link";
        }, 1600);
      });

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "btn danger";
      deleteBtn.textContent = "Delete";
      deleteBtn.disabled = worlds.length <= 1;
      deleteBtn.addEventListener("click", () => {
        this.#host.onDeleteWorld(world.id);
        this.#renderWorlds();
      });

      actions.append(renameBtn, shareBtn, deleteBtn);
      row.append(info, actions);
      this.#worldsList.appendChild(row);
    }
  }

  #renderCodex(): void {
    const world = this.#host.getWorld();
    const evaluation = evaluateMilestones(world.entries);
    this.#codexSummary.textContent =
      `${world.name} · ${world.entries.length} bodies cataloged · ` +
      `${evaluation.unlockedCount}/${evaluation.milestones.length} milestones unlocked`;

    const isMilestones = this.#codexFilter === "milestones";
    this.#codexBody.classList.toggle("milestones-mode", isMilestones);
    this.#codexList.classList.toggle("hidden", isMilestones);
    this.#codexDetail.classList.toggle("hidden", isMilestones);
    this.#codexMilestones.classList.toggle("hidden", !isMilestones);
    this.#codexSearch.disabled = isMilestones;

    if (isMilestones) {
      this.#codexMilestones.textContent = "";
      for (const m of evaluation.milestones) {
        const row = document.createElement("div");
        row.className = "milestone-row";
        if (m.unlocked) {
          row.classList.add("unlocked");
        }
        const infoCol = document.createElement("div");
        const title = document.createElement("div");
        title.className = "milestone-title";
        title.textContent = m.title;
        const desc = document.createElement("div");
        desc.className = "milestone-desc";
        desc.textContent = m.description;
        infoCol.append(title, desc);

        const reward = document.createElement("div");
        reward.className = "milestone-reward";
        reward.textContent = m.reward;

        const progCol = document.createElement("div");
        progCol.className = "milestone-progress-col";
        const count = document.createElement("div");
        count.className = "milestone-count";
        count.textContent = m.unlocked ? "Unlocked" : `${m.current} / ${m.target}`;
        const bar = document.createElement("div");
        bar.className = "milestone-bar";
        const fill = document.createElement("div");
        fill.className = "milestone-fill";
        fill.style.width = `${Math.round((m.current / Math.max(1, m.target)) * 100)}%`;
        bar.appendChild(fill);
        progCol.append(count, bar);

        row.append(infoCol, reward, progCol);
        this.#codexMilestones.appendChild(row);
      }
      return;
    }

    const query = this.#codexQuery;
    const filtered = world.entries
      .filter((entry) => {
        if (this.#codexFilter === "bookmarks" && !entry.bookmarked) {
          return false;
        }
        if (this.#codexFilter !== "all" && this.#codexFilter !== "bookmarks" && entry.kind !== this.#codexFilter) {
          return false;
        }
        if (query.length > 0) {
          const hay = `${entry.name} ${entry.summary} ${entry.tags.join(" ")}`.toLowerCase();
          return hay.includes(query);
        }
        return true;
      })
      .sort((a, b) => b.discoveredAt - a.discoveredAt);

    if (this.#selectedEntryId === null || !filtered.some((e) => e.id === this.#selectedEntryId)) {
      this.#selectedEntryId = filtered[0]?.id ?? null;
    }

    this.#codexList.textContent = "";
    this.#codexDetail.textContent = "";

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      const msg = document.createElement("p");
      msg.className = "muted";
      msg.textContent =
        world.entries.length === 0
          ? "No celestial bodies cataloged yet. Target a body with T and approach within scanner range."
          : "No cataloged entries match the active filter.";
      empty.appendChild(msg);
      if (world.entries.length > 0) {
        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "btn";
        clearBtn.textContent = "Clear filters";
        clearBtn.addEventListener("click", () => {
          this.#codexFilter = "all";
          this.#codexQuery = "";
          this.#codexSearch.value = "";
          for (const btn of this.#codexTabs.querySelectorAll<HTMLButtonElement>(".tab")) {
            btn.classList.toggle("active", btn.dataset["tab"] === "all");
          }
          this.#renderCodex();
        });
        empty.appendChild(clearBtn);
      }
      this.#codexDetail.appendChild(empty);
      return;
    }

    for (const entry of filtered) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "codex-item";
      if (entry.id === this.#selectedEntryId) {
        btn.classList.add("active");
      }
      const main = document.createElement("div");
      main.className = "codex-item-main";
      const title = document.createElement("div");
      title.className = "codex-item-title";
      title.textContent = entry.name;
      const sub = document.createElement("div");
      sub.className = "codex-item-sub";
      sub.textContent = entry.summary;
      main.append(title, sub);
      btn.appendChild(main);

      if (entry.bookmarked) {
        const star = document.createElement("span");
        star.className = "mono";
        star.textContent = "★";
        btn.appendChild(star);
      }
      btn.addEventListener("click", () => {
        this.#selectedEntryId = entry.id;
        this.#renderCodex();
      });
      this.#codexList.appendChild(btn);
    }

    const selected = filtered.find((e) => e.id === this.#selectedEntryId);
    if (!selected) {
      return;
    }

    const hero = document.createElement("div");
    hero.className = "codex-hero";
    const emblem = createBodyEmblem(selected);
    const titleWrap = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = selected.name;
    const summary = document.createElement("div");
    summary.className = "muted";
    summary.textContent = selected.summary;
    const tags = document.createElement("div");
    tags.className = "codex-tags";
    tags.textContent = selected.tags.join(" · ");
    titleWrap.append(title, summary, tags);
    hero.append(emblem, titleWrap);

    const metrics = document.createElement("dl");
    metrics.className = "codex-metrics";
    for (const metric of selected.metrics) {
      const dt = document.createElement("dt");
      dt.textContent = metric.label;
      const dd = document.createElement("dd");
      dd.textContent = metric.value;
      metrics.append(dt, dd);
    }

    const mapCtx = this.#host.getMapContext();
    const distMetres = Math.hypot(...offsetTo(mapCtx.position, selected.ly));
    const distDt = document.createElement("dt");
    distDt.textContent = "Sector Distance";
    const distDd = document.createElement("dd");
    distDd.textContent = formatDistance(distMetres);
    metrics.append(distDt, distDd);

    const noteWrap = document.createElement("div");
    noteWrap.className = "codex-note-wrap";
    const noteHead = document.createElement("div");
    noteHead.className = "codex-note-head";
    const noteLabel = document.createElement("label");
    noteLabel.textContent = "Field Notes";
    const noteStatus = document.createElement("span");
    noteStatus.className = "codex-note-status";
    noteHead.append(noteLabel, noteStatus);

    const noteInput = document.createElement("textarea");
    noteInput.placeholder = "Record surface landmarks, eclipse angles, or waypoints...";
    noteInput.value = selected.note;
    let noteTimer: number | null = null;
    noteInput.addEventListener("input", () => {
      this.#host.onUpdateNote(selected.id, noteInput.value);
      noteStatus.textContent = "Saved";
      if (noteTimer !== null) {
        window.clearTimeout(noteTimer);
      }
      noteTimer = window.setTimeout(() => {
        noteStatus.textContent = "";
      }, 1400);
    });
    noteWrap.append(noteHead, noteInput);

    const actions = document.createElement("div");
    actions.className = "actions";
    const bookmarkBtn = document.createElement("button");
    bookmarkBtn.type = "button";
    bookmarkBtn.className = "btn";
    bookmarkBtn.textContent = selected.bookmarked ? "★ Bookmarked" : "Bookmark";
    bookmarkBtn.addEventListener("click", () => {
      this.#host.onToggleBookmark(selected.id);
      this.#renderCodex();
    });

    const plotBtn = document.createElement("button");
    plotBtn.type = "button";
    plotBtn.className = "btn";
    plotBtn.textContent = "Plot Target";
    plotBtn.addEventListener("click", () => {
      this.#host.onPlotCodexEntry(selected, false);
      this.open("none");
    });

    const flyBtn = document.createElement("button");
    flyBtn.type = "button";
    flyBtn.className = "btn primary";
    flyBtn.textContent = "Plot & Fly";
    flyBtn.addEventListener("click", () => {
      this.#host.onPlotCodexEntry(selected, true);
      this.open("none");
    });

    actions.append(bookmarkBtn, plotBtn, flyBtn);
    this.#codexDetail.append(hero, metrics, noteWrap, actions);
  }

  #renderPause(): void {
    const world = this.#host.getWorld();
    const settings = this.#host.getSettings();
    this.#pauseWorldName.textContent =
      world.name === `Universe ${world.seed}` ? world.name : `${world.name} · Seed ${world.seed}`;
    this.#syncQualityButtons(settings.quality);
    this.#settingFov.value = String(settings.fov);
    this.#settingSens.value = String(settings.mouseSensitivity);
    this.#settingVol.value = String(Math.round(settings.masterVolume * 100));
    this.#settingInvertY.checked = settings.invertY;
    this.#settingPull.checked = settings.blackHolePull;
    this.#syncSettingLabels(settings);
  }

  #syncQualityButtons(quality: QualityPreset): void {
    for (const btn of this.#qualityGroup.querySelectorAll<HTMLButtonElement>("[data-quality]")) {
      btn.classList.toggle("active", btn.dataset["quality"] === quality);
    }
  }

  #syncSettingLabels(settings: Settings): void {
    this.#settingFovVal.textContent = `${Math.round(settings.fov)}°`;
    this.#settingSensVal.textContent = `${settings.mouseSensitivity.toFixed(1)}x`;
    this.#settingVolVal.textContent = `${Math.round(settings.masterVolume * 100)}%`;
  }
}
