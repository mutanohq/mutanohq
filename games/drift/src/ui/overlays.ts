import { formatDistance } from "../format.ts";
import type { CodexEntry } from "../game/codex.ts";
import { evaluateMilestones } from "../game/milestones.ts";
import type { QualityPreset, Settings, WorldSave } from "../game/storage.ts";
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
  onToggleBookmark(entryId: number): void;
  onUpdateNote(entryId: number, note: string): void;
  onPlotCodexEntry(entry: CodexEntry, fly: boolean): void;
  onPlotBody(body: Body, action: "plot" | "fly" | "jump"): void;
  onSettingsChange(next: Settings): void;
}

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) {
    throw new Error(`Missing #${id} element.`);
  }
  return found as T;
}

// Unified modal/title UI controller enforcing mutually exclusive overlay states and cursor separation.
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
  readonly #worldNewMode = el<HTMLSelectElement>("world-new-mode");

  readonly #codexSummary = el("codex-summary");
  readonly #codexTabs = el("codex-tabs");
  readonly #codexBody = el("codex-content");
  readonly #codexList = el("codex-list");
  readonly #codexDetail = el("codex-detail");
  readonly #codexMilestones = el("codex-milestones");

  readonly #pauseWorldName = el("pause-world-name");
  readonly #settingQuality = el<HTMLSelectElement>("setting-quality");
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
  #selectedEntryId: number | null = null;
  #worldsOrigin: "title" | "pause" = "title";

  constructor(host: OverlayHost) {
    this.#host = host;
    this.#starMap = new StarMapOverlay({
      canvas: el<HTMLCanvasElement>("map-canvas"),
      inspector: el("map-inspector"),
      rangeNote: el("map-range-note"),
      tabSector: el<HTMLButtonElement>("map-tab-sector"),
      tabSystem: el<HTMLButtonElement>("map-tab-system"),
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
    this.#active = kind;
    this.#titleEl.classList.toggle("open", kind === "title");
    this.#worldsEl.classList.toggle("open", kind === "worlds");
    this.#codexEl.classList.toggle("open", kind === "codex");
    this.#mapEl.classList.toggle("open", kind === "map");
    this.#pauseEl.classList.toggle("open", kind === "pause");
    this.#helpEl.classList.toggle("open", kind === "help");

    if (kind === "title") {
      this.#renderTitle();
    } else if (kind === "worlds") {
      this.#renderWorlds();
    } else if (kind === "codex") {
      this.#renderCodex();
    } else if (kind === "map") {
      this.#starMap.render(this.#host.getMapContext());
    } else if (kind === "pause") {
      this.#renderPause();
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
    // Title screen.
    this.#titleContinue.addEventListener("click", () => this.open("none"));
    el("title-worlds").addEventListener("click", () => {
      this.#worldsOrigin = "title";
      this.open("worlds");
    });
    el("title-settings").addEventListener("click", () => {
      this.#worldsOrigin = "pause";
      this.open("pause");
    });

    // HUD top-right quick links.
    el("btn-hud-map").addEventListener("click", () => this.toggle("map"));
    el("btn-hud-codex").addEventListener("click", () => this.toggle("codex"));
    el("btn-hud-pause").addEventListener("click", () => this.toggle("pause"));

    // Worlds modal.
    el("worlds-close").addEventListener("click", () => {
      this.open(this.#worldsOrigin === "title" ? "title" : "none");
    });
    el("world-random-seed").addEventListener("click", () => {
      this.#worldNewSeed.value = String(randomSeed(Math.random));
    });
    el("worlds-create-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const seedText = this.#worldNewSeed.value.trim();
      const seed = seedText.length > 0 ? (parseSeed(seedText) ?? randomSeed(Math.random)) : randomSeed(Math.random);
      const name = this.#worldNewName.value.trim() || `Universe ${seed}`;
      const mode: UniverseMode = this.#worldNewMode.value === "real" ? "real" : "procedural";
      this.#worldNewName.value = "";
      this.#worldNewSeed.value = "";
      this.#host.onCreateWorld({ name, seed, mode });
      this.open("none");
    });

    // Codex tabs.
    el("codex-close").addEventListener("click", () => this.open("none"));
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

    // Map close.
    el("map-close").addEventListener("click", () => this.open("none"));

    // Pause & Settings.
    el("pause-resume").addEventListener("click", () => this.open("none"));
    el("pause-map").addEventListener("click", () => this.open("map"));
    el("pause-codex").addEventListener("click", () => this.open("codex"));
    el("pause-worlds").addEventListener("click", () => {
      this.#worldsOrigin = "pause";
      this.open("worlds");
    });
    el("pause-title").addEventListener("click", () => this.open("title"));

    const pushSettings = (): void => {
      const current = this.#host.getSettings();
      const next: Settings = {
        ...current,
        quality: this.#settingQuality.value as QualityPreset,
        fov: Number(this.#settingFov.value),
        mouseSensitivity: Number(this.#settingSens.value),
        invertY: this.#settingInvertY.checked,
        masterVolume: Number(this.#settingVol.value) / 100,
        blackHolePull: this.#settingPull.checked,
      };
      this.#syncSettingLabels(next);
      this.#host.onSettingsChange(next);
    };
    this.#settingQuality.addEventListener("change", pushSettings);
    this.#settingFov.addEventListener("input", pushSettings);
    this.#settingSens.addEventListener("input", pushSettings);
    this.#settingVol.addEventListener("input", pushSettings);
    this.#settingInvertY.addEventListener("change", pushSettings);
    this.#settingPull.addEventListener("change", pushSettings);

    // Click outside modal closes overlays cleanly.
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
    this.#titleContinue.textContent = world.shipPosition || world.entries.length > 0 ? "Continue" : "Launch Ship";
    this.#titleMeta.textContent =
      `${world.name} · Seed ${world.seed} · ${world.entries.length} discovered · ` +
      `${milestones.unlockedCount}/${milestones.milestones.length} milestones`;
  }

  #renderWorlds(): void {
    const current = this.#host.getWorld();
    const worlds = this.#host.getWorlds();
    this.#worldsList.textContent = "";
    if (worlds.length === 0) {
      const empty = document.createElement("p");
      empty.className = "dim";
      empty.textContent = "No saved worlds yet. Create one on the right to start exploring.";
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
      const name = document.createElement("div");
      name.className = "world-name";
      name.textContent = world.id === current.id ? `${world.name} (Active)` : world.name;
      const sub = document.createElement("div");
      sub.className = "world-sub";
      sub.textContent = `Seed ${world.seed} · ${world.entries.length} discoveries`;
      info.append(name, sub);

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
        const next = window.prompt("Rename world:", world.name);
        if (next && next.trim()) {
          this.#host.onRenameWorld(world.id, next.trim());
          this.#renderWorlds();
        }
      });

      const shareBtn = document.createElement("button");
      shareBtn.type = "button";
      shareBtn.className = "btn";
      shareBtn.textContent = "Copy Link";
      shareBtn.addEventListener("click", () => this.#host.onShareSeed(world.seed));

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

    if (isMilestones) {
      this.#codexMilestones.textContent = "";
      for (const m of evaluation.milestones) {
        const card = document.createElement("div");
        card.className = "milestone-row";
        if (m.unlocked) {
          card.classList.add("unlocked");
        }
        const head = document.createElement("div");
        head.className = "milestone-head";
        const title = document.createElement("span");
        title.textContent = m.title;
        const status = document.createElement("span");
        status.className = m.unlocked ? "" : "dim";
        status.textContent = m.unlocked ? "Unlocked" : `${m.current} / ${m.target}`;
        head.append(title, status);

        const desc = document.createElement("div");
        desc.className = "dim";
        desc.textContent = m.description;

        const reward = document.createElement("div");
        reward.className = "milestone-reward";
        reward.textContent = m.reward;

        const bar = document.createElement("div");
        bar.className = "milestone-bar";
        const fill = document.createElement("div");
        fill.className = "milestone-fill";
        fill.style.width = `${Math.round((m.current / Math.max(1, m.target)) * 100)}%`;
        bar.appendChild(fill);

        card.append(head, desc, reward, bar);
        this.#codexMilestones.appendChild(card);
      }
      return;
    }

    const filtered = world.entries
      .filter((entry) => {
        if (this.#codexFilter === "all") {
          return true;
        }
        if (this.#codexFilter === "bookmarks") {
          return entry.bookmarked;
        }
        return entry.kind === this.#codexFilter;
      })
      .sort((a, b) => b.discoveredAt - a.discoveredAt);

    if (this.#selectedEntryId === null || !filtered.some((e) => e.id === this.#selectedEntryId)) {
      this.#selectedEntryId = filtered[0]?.id ?? null;
    }

    this.#codexList.textContent = "";
    this.#codexDetail.textContent = "";

    if (filtered.length === 0) {
      const empty = document.createElement("p");
      empty.className = "dim";
      empty.textContent =
        world.entries.length === 0
          ? "No discoveries yet. Target any planet, star, nebula, or black hole with T and approach within scan range."
          : "No entries match this filter.";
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
      const title = document.createElement("span");
      title.className = "codex-item-title";
      title.textContent = `${entry.bookmarked ? "★ " : ""}${entry.name}`;
      const sub = document.createElement("span");
      sub.className = "codex-item-sub";
      sub.textContent = entry.summary;
      btn.append(title, sub);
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

    const title = document.createElement("h3");
    title.textContent = selected.name;
    const summary = document.createElement("div");
    summary.className = "dim";
    summary.textContent = selected.summary;

    const tags = document.createElement("div");
    tags.className = "codex-tags";
    for (const tag of selected.tags) {
      const span = document.createElement("span");
      span.className = "tag";
      span.textContent = tag;
      tags.appendChild(span);
    }

    const metrics = document.createElement("dl");
    metrics.className = "codex-metrics";
    for (const metric of selected.metrics) {
      const dt = document.createElement("dt");
      dt.className = "codex-metric-label";
      dt.textContent = metric.label;
      const dd = document.createElement("dd");
      dd.style.margin = "0";
      dd.textContent = metric.value;
      metrics.append(dt, dd);
    }

    const mapCtx = this.#host.getMapContext();
    const distMetres = Math.hypot(...offsetTo(mapCtx.position, selected.ly));
    const distLine = document.createElement("div");
    distLine.className = "dim";
    distLine.textContent = `Current Sector Distance: ${formatDistance(distMetres)}`;

    const noteWrap = document.createElement("div");
    noteWrap.className = "codex-note-wrap";
    const noteLabel = document.createElement("label");
    noteLabel.className = "dim";
    noteLabel.textContent = "Field Notes";
    const noteInput = document.createElement("textarea");
    noteInput.placeholder = "Record landmarks, eclipse angles, or return notes...";
    noteInput.value = selected.note;
    noteInput.addEventListener("input", () => {
      this.#host.onUpdateNote(selected.id, noteInput.value);
    });
    noteWrap.append(noteLabel, noteInput);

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
    this.#codexDetail.append(title, summary, tags, metrics, distLine, noteWrap, actions);
  }

  #renderPause(): void {
    const world = this.#host.getWorld();
    const settings = this.#host.getSettings();
    this.#pauseWorldName.textContent = `${world.name} · Seed ${world.seed}`;
    this.#settingQuality.value = settings.quality;
    this.#settingFov.value = String(settings.fov);
    this.#settingSens.value = String(settings.mouseSensitivity);
    this.#settingVol.value = String(Math.round(settings.masterVolume * 100));
    this.#settingInvertY.checked = settings.invertY;
    this.#settingPull.checked = settings.blackHolePull;
    this.#syncSettingLabels(settings);
  }

  #syncSettingLabels(settings: Settings): void {
    this.#settingFovVal.textContent = `${Math.round(settings.fov)}°`;
    this.#settingSensVal.textContent = `${settings.mouseSensitivity.toFixed(1)}x`;
    this.#settingVolVal.textContent = `${Math.round(settings.masterVolume * 100)}%`;
  }
}
