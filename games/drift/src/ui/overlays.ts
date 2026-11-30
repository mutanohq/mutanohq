import { formatDistance } from "../format.ts";
import type { CodexEntry } from "../game/codex.ts";
import { evaluateMilestones } from "../game/milestones.ts";
import { DEFAULT_SETTINGS, type QualityPreset, type Settings, type WorldSave } from "../game/storage.ts";
import { parseSeed, randomSeed } from "../seed.ts";
import type { Body } from "../universe/describe.ts";
import { offsetTo } from "../universe/position.ts";
import type { UniverseMode } from "../universe/source.ts";
import { StarMapOverlay, type StarMapContext } from "./star-map.ts";
import { renderSurveyPlate } from "./survey-plate.ts";

export type OverlayKind = "none" | "title" | "worlds" | "codex" | "map" | "pause" | "help";
type DeckPanelKind = Exclude<OverlayKind, "none" | "title">;
type CodexFilter = "all" | "planet" | "star" | "black-hole" | "nebula" | "bookmarks" | "milestones";

const SVG_NS = "http://www.w3.org/2000/svg";
const RING_RADIUS = 24;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const DECK_HINTS: Readonly<Record<DeckPanelKind, string>> = {
  map: "Drag to orbit · Scroll to zoom · Click any body to chart a course",
  codex: "Select a world or phenomenon to inspect telemetry and record notes",
  worlds: "Load, rename, or share saved seeds · Changes persist locally",
  pause: "Adjust graphics or camera angle against live space behind the menu",
  help: "Close within scanner range while holding target lock to record discoveries",
};

export interface OverlayHost {
  getWorld(): WorldSave;
  getWorlds(): readonly WorldSave[];
  getSettings(): Settings;
  isMuted(): boolean;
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

function isDeckKind(kind: OverlayKind): kind is DeckPanelKind {
  return kind !== "none" && kind !== "title";
}

function updateRangeFill(input: HTMLInputElement): void {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const val = Number(input.value || 0);
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  input.style.setProperty("--pct", `${Math.min(100, Math.max(0, pct)).toFixed(1)}%`);
}

function createUpgradeRing(current: number, target: number, unlocked: boolean): SVGSVGElement {
  const svg = svgEl("svg", { viewBox: "0 0 64 64", class: "upgrade-ring-svg", "aria-hidden": "true" }) as SVGSVGElement;
  const fraction = Math.min(1, Math.max(0, current / Math.max(1, target)));
  const dashOffset = (RING_CIRCUMFERENCE * (1 - fraction)).toFixed(2);
  svg.append(
    svgEl("circle", { class: "upgrade-ring-track", cx: "32", cy: "32", r: String(RING_RADIUS) }),
    svgEl("circle", {
      class: unlocked ? "upgrade-ring-fill unlocked" : "upgrade-ring-fill",
      cx: "32",
      cy: "32",
      r: String(RING_RADIUS),
      "stroke-dasharray": RING_CIRCUMFERENCE.toFixed(2),
      "stroke-dashoffset": dashOffset,
    }),
  );
  return svg;
}

// Unified controller for Drift's Title Screen and spatial floating game menus.
export class Overlays {
  readonly #host: OverlayHost;
  readonly #titleEl = el("overlay-title");
  readonly #titleMenu = el("title-menu");
  readonly #titleMeta = el("title-world-meta");
  readonly #titleContinue = el<HTMLButtonElement>("title-continue");
  readonly #titleContinueLabel = this.#titleContinue.querySelector(".title-label") as HTMLElement;

  readonly #deckEl = el("overlay-deck");
  readonly #deckShell = el("deck-shell");
  readonly #deckTabs = el("deck-tabs");
  readonly #deckResume = el<HTMLButtonElement>("deck-resume");
  readonly #deckHints = el("deck-hints");
  readonly #deckAudioToggle = el<HTMLButtonElement>("deck-audio-toggle");

  readonly #panels: Readonly<Record<DeckPanelKind, HTMLElement>> = {
    map: el("panel-map"),
    codex: el("panel-codex"),
    worlds: el("panel-worlds"),
    pause: el("panel-pause"),
    help: el("panel-help"),
  };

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
  readonly #settingInvertY = el<HTMLButtonElement>("setting-invert-y");
  readonly #settingPull = el<HTMLButtonElement>("setting-pull");
  readonly #settingInfoDesc = el("setting-info-desc");

  readonly #starMap: StarMapOverlay;

  #active: OverlayKind = "none";
  #codexFilter: CodexFilter = "all";
  #codexQuery = "";
  #selectedEntryId: number | null = null;
  #titleOrigin = false;
  #renamingWorldId: string | null = null;
  #lastTrigger: HTMLElement | null = null;

  constructor(host: OverlayHost) {
    this.#host = host;
    this.#starMap = new StarMapOverlay({
      canvas: el<HTMLCanvasElement>("map-canvas"),
      hoverTip: el("map-hover-tip"),
      inspector: el("map-inspector"),
      selectedCard: el("map-selected-card"),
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
    if (kind === "title" || kind === "none") {
      this.#titleOrigin = false;
    }
    this.#active = kind;
    this.#renamingWorldId = null;
    this.#worldSeedError.textContent = "";

    const showTitle = kind === "title";
    const showDeck = isDeckKind(kind);

    this.#titleEl.classList.toggle("open", showTitle);
    this.#titleEl.setAttribute("aria-hidden", String(!showTitle));
    this.#deckEl.classList.toggle("open", showDeck);
    this.#deckEl.setAttribute("aria-hidden", String(!showDeck));
    this.#deckShell.classList.toggle("live-preview", kind === "pause");
    this.#deckShell.classList.toggle("map-mode", kind === "map");

    for (const [panelKind, node] of Object.entries(this.#panels) as [DeckPanelKind, HTMLElement][]) {
      const visible = kind === panelKind;
      node.hidden = !visible;
      node.classList.toggle("active", visible);
    }
    for (const tab of this.#deckTabs.querySelectorAll<HTMLButtonElement>("[data-deck]")) {
      const isCurrent = tab.dataset["deck"] === kind;
      tab.classList.toggle("active", isCurrent);
      tab.setAttribute("aria-selected", String(isCurrent));
    }

    if (showTitle) {
      this.#renderTitle();
      this.#titleContinue.focus();
    } else if (showDeck) {
      this.#renderDeckChrome(kind);
      if (kind === "worlds") {
        this.#renderWorlds();
      } else if (kind === "codex") {
        this.#renderCodex();
      } else if (kind === "map") {
        this.#starMap.render(this.#host.getMapContext());
      } else if (kind === "pause") {
        this.#renderPause();
      }
      this.#deckShell.focus();
    } else if (previous !== "none" && this.#lastTrigger) {
      this.#lastTrigger.focus();
      this.#lastTrigger = null;
    }

    this.#host.onOverlayChange(kind);
  }

  toggle(kind: DeckPanelKind): void {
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
    if (this.#titleOrigin && this.#active !== "none") {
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
    } else if (isDeckKind(this.#active)) {
      this.#renderDeckChrome(this.#active);
      if (this.#active === "worlds") {
        this.#renderWorlds();
      } else if (this.#active === "codex") {
        this.#renderCodex();
      } else if (this.#active === "map") {
        this.#starMap.render(this.#host.getMapContext());
      } else if (this.#active === "pause") {
        this.#renderPause();
      }
    }
  }

  #wireEvents(): void {
    this.#titleContinue.addEventListener("click", () => this.open("none"));
    el("title-worlds").addEventListener("click", () => {
      this.#titleOrigin = true;
      this.open("worlds");
    });
    el("title-settings").addEventListener("click", () => {
      this.#titleOrigin = true;
      this.open("pause");
    });
    el("title-controls").addEventListener("click", () => {
      this.#titleOrigin = true;
      this.open("help");
    });
    this.#titleMenu.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }
      const items = [...this.#titleMenu.querySelectorAll<HTMLButtonElement>(".title-item")];
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (idx === -1) {
        return;
      }
      event.preventDefault();
      const next = (idx + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      items[next]?.focus();
    });

    el("btn-hud-map").addEventListener("click", () => this.toggle("map"));
    el("btn-hud-codex").addEventListener("click", () => this.toggle("codex"));
    el("btn-hud-pause").addEventListener("click", () => this.toggle("pause"));
    el("btn-hud-help").addEventListener("click", () => this.toggle("help"));
    el("hud-audio").addEventListener("click", () => this.#host.onToggleMute());

    this.#deckTabs.addEventListener("click", (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-deck]");
      const target = btn?.dataset["deck"] as DeckPanelKind | undefined;
      if (target) {
        this.open(target);
      }
    });
    this.#deckResume.addEventListener("click", () => {
      if (this.#titleOrigin) {
        this.open("title");
      } else {
        this.open("none");
      }
    });
    this.#deckAudioToggle.addEventListener("click", () => this.#host.onToggleMute());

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

    this.#codexSearch.addEventListener("input", () => {
      this.#codexQuery = this.#codexSearch.value.trim().toLowerCase();
      this.#renderCodex();
    });
    this.#codexTabs.addEventListener("click", (event) => {
      const target = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-tab]");
      const tab = target?.dataset["tab"] as CodexFilter | undefined;
      if (!target || !tab) {
        return;
      }
      this.#codexFilter = tab;
      for (const btn of this.#codexTabs.querySelectorAll<HTMLButtonElement>(".filter-link")) {
        btn.classList.toggle("active", btn === target);
      }
      this.#renderCodex();
    });

    el("pause-title").addEventListener("click", () => this.open("title"));
    el("setting-reset").addEventListener("click", () => {
      const defaults = { ...DEFAULT_SETTINGS };
      this.#host.onSettingsChange(defaults);
      this.#renderPause();
    });

    this.#qualityGroup.addEventListener("click", (event) => {
      const btn = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-quality]");
      const quality = btn?.dataset["quality"] as QualityPreset | undefined;
      if (!quality) {
        return;
      }
      this.#syncQualityPills(quality);
      this.#host.onSettingsChange({ ...this.#host.getSettings(), quality });
    });

    const pushSliderSettings = (): void => {
      const current = this.#host.getSettings();
      const next: Settings = {
        ...current,
        fov: Number(this.#settingFov.value),
        mouseSensitivity: Number(this.#settingSens.value),
        masterVolume: Number(this.#settingVol.value) / 100,
      };
      this.#syncSettingLabels(next);
      this.#host.onSettingsChange(next);
    };
    this.#settingFov.addEventListener("input", pushSliderSettings);
    this.#settingSens.addEventListener("input", pushSliderSettings);
    this.#settingVol.addEventListener("input", pushSliderSettings);

    this.#settingInvertY.addEventListener("click", () => {
      const current = this.#host.getSettings();
      const next = { ...current, invertY: !current.invertY };
      this.#syncToggle(this.#settingInvertY, next.invertY);
      this.#host.onSettingsChange(next);
    });
    this.#settingPull.addEventListener("click", () => {
      const current = this.#host.getSettings();
      const next = { ...current, blackHolePull: !current.blackHolePull };
      this.#syncToggle(this.#settingPull, next.blackHolePull);
      this.#host.onSettingsChange(next);
    });

    for (const row of el("setting-rows").querySelectorAll<HTMLElement>(".setting-item")) {
      const showHelp = (): void => {
        for (const item of el("setting-rows").querySelectorAll(".setting-item")) {
          item.classList.toggle("active", item === row);
        }
        const desc = row.dataset["desc"];
        if (desc) {
          this.#settingInfoDesc.textContent = desc;
        }
      };
      row.addEventListener("mouseenter", showHelp);
      row.addEventListener("focusin", showHelp);
    }

    this.#deckEl.addEventListener("click", (event) => {
      if (event.target === this.#deckEl) {
        this.handleEscape();
      }
    });
  }

  #renderDeckChrome(kind: DeckPanelKind): void {
    this.#deckResume.innerHTML = this.#titleOrigin ? "Back <kbd>Esc</kbd>" : "Resume <kbd>Esc</kbd>";
    this.#deckHints.textContent = DECK_HINTS[kind];
    const muted = this.#host.isMuted();
    this.#deckAudioToggle.innerHTML = muted ? "Muted · <kbd>M</kbd>" : "Sound on · <kbd>M</kbd>";
    this.#deckAudioToggle.classList.toggle("muted-state", muted);
  }

  #renderTitle(): void {
    const world = this.#host.getWorld();
    const hasProgress = Boolean(world.shipPosition) || world.entries.length > 0;
    this.#titleContinueLabel.textContent = hasProgress ? "Continue" : "Launch";
    this.#titleMeta.textContent =
      world.entries.length > 0 ? `Seed ${world.seed} · ${world.entries.length} discovered` : `Seed ${world.seed}`;
  }

  #renderWorlds(): void {
    const current = this.#host.getWorld();
    const worlds = this.#host.getWorlds();
    this.#worldsList.textContent = "";
    if (worlds.length === 0) {
      const empty = document.createElement("p");
      empty.className = "menu-lead";
      empty.textContent = "No saved worlds yet. Create one on the right to launch.";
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

      if (this.#renamingWorldId === world.id) {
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
        saveBtn.className = "game-pill primary";
        saveBtn.textContent = "Save";
        saveBtn.addEventListener("click", commit);
        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "game-pill subtle";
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
      const dot = document.createElement("span");
      dot.className = world.id === current.id ? "world-dot active" : "world-dot";
      dot.setAttribute("aria-hidden", "true");
      const titleSpan = document.createElement("span");
      titleSpan.textContent = world.name;
      nameLine.append(dot, titleSpan);

      const sub = document.createElement("div");
      sub.className = "world-sub";
      sub.textContent = `Seed ${world.seed} · ${world.entries.length} discovered`;
      info.append(nameLine, sub);

      const actions = document.createElement("div");
      actions.className = "world-actions";

      if (world.id !== current.id) {
        const loadBtn = document.createElement("button");
        loadBtn.type = "button";
        loadBtn.className = "game-pill primary";
        loadBtn.textContent = "Load";
        loadBtn.addEventListener("click", () => {
          this.#host.onSelectWorld(world);
          this.open("none");
        });
        actions.appendChild(loadBtn);
      }

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "game-pill subtle";
      renameBtn.textContent = "Rename";
      renameBtn.addEventListener("click", () => {
        this.#renamingWorldId = world.id;
        this.#renderWorlds();
      });

      const shareBtn = document.createElement("button");
      shareBtn.type = "button";
      shareBtn.className = "game-pill subtle";
      shareBtn.textContent = "Copy link";
      shareBtn.addEventListener("click", () => {
        this.#host.onShareSeed(world.seed);
        shareBtn.textContent = "Copied";
        window.setTimeout(() => {
          shareBtn.textContent = "Copy link";
        }, 1600);
      });

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "game-pill danger";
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
    const isMilestones = this.#codexFilter === "milestones";
    this.#codexSummary.textContent = isMilestones
      ? `${evaluation.unlockedCount} of ${evaluation.milestones.length} unlocked`
      : `${world.entries.length} discovered`;

    this.#codexBody.classList.toggle("milestones-mode", isMilestones);
    this.#codexList.classList.toggle("hidden", isMilestones);
    this.#codexDetail.classList.toggle("hidden", isMilestones);
    this.#codexMilestones.classList.toggle("hidden", !isMilestones);
    this.#codexSearch.classList.toggle("hidden", isMilestones);

    if (isMilestones) {
      this.#codexMilestones.textContent = "";
      for (const m of evaluation.milestones) {
        const node = document.createElement("div");
        node.className = m.unlocked ? "upgrade-node unlocked" : "upgrade-node";

        const ringWrap = document.createElement("div");
        ringWrap.className = "upgrade-ring-wrap";
        ringWrap.appendChild(createUpgradeRing(m.current, m.target, m.unlocked));
        const ringNum = document.createElement("span");
        ringNum.className = "upgrade-ring-label";
        ringNum.textContent = m.unlocked ? "✓" : `${m.current}/${m.target}`;
        ringWrap.appendChild(ringNum);

        const copy = document.createElement("div");
        copy.className = "upgrade-copy";
        const title = document.createElement("div");
        title.className = "upgrade-title";
        title.textContent = m.title;
        const desc = document.createElement("div");
        desc.className = "upgrade-desc";
        desc.textContent = m.description;
        const reward = document.createElement("div");
        reward.className = "upgrade-reward";
        reward.textContent = m.reward;
        copy.append(title, desc, reward);

        node.append(ringWrap, copy);
        this.#codexMilestones.appendChild(node);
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
      empty.className = "codex-empty";
      const msg = document.createElement("p");
      msg.className = "menu-lead";
      msg.textContent =
        world.entries.length === 0
          ? "Nothing discovered yet. Lock any target with T and close within scanner range."
          : "No discoveries match that filter.";
      empty.appendChild(msg);
      if (world.entries.length > 0) {
        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "game-pill subtle";
        clearBtn.textContent = "Show all";
        clearBtn.addEventListener("click", () => {
          this.#codexFilter = "all";
          this.#codexQuery = "";
          this.#codexSearch.value = "";
          for (const btn of this.#codexTabs.querySelectorAll<HTMLButtonElement>(".filter-link")) {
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
      const dot = document.createElement("span");
      dot.className = `body-dot ${entry.kind}`;
      dot.setAttribute("aria-hidden", "true");

      const main = document.createElement("div");
      main.className = "codex-item-main";
      const title = document.createElement("div");
      title.className = "codex-item-title";
      title.textContent = entry.name;
      const sub = document.createElement("div");
      sub.className = "codex-item-sub";
      sub.textContent = entry.summary;
      main.append(title, sub);
      btn.append(dot, main);

      if (entry.bookmarked) {
        const star = document.createElement("span");
        star.className = "codex-bookmark-pip";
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
    const plateCanvas = document.createElement("canvas");
    plateCanvas.className = "codex-plate";
    plateCanvas.setAttribute("aria-hidden", "true");
    renderSurveyPlate(plateCanvas, selected);

    const titleWrap = document.createElement("div");
    titleWrap.className = "codex-hero-copy";
    const title = document.createElement("h3");
    title.className = "codex-entry-title";
    title.textContent = selected.name;
    const summary = document.createElement("div");
    summary.className = "codex-entry-sub";
    summary.textContent = selected.summary;
    const tags = document.createElement("div");
    tags.className = "codex-tags";
    tags.textContent = selected.tags.join(" · ");
    titleWrap.append(title, summary, tags);
    hero.append(plateCanvas, titleWrap);

    const mapCtx = this.#host.getMapContext();
    const distMetres = Math.hypot(...offsetTo(mapCtx.position, selected.ly));
    const grid = document.createElement("div");
    grid.className = "telemetry-grid";
    const allMetrics = [...selected.metrics, { label: "Distance", value: formatDistance(distMetres) }];
    for (const metric of allMetrics) {
      const cell = document.createElement("div");
      cell.className = "telemetry-cell";
      const label = document.createElement("div");
      label.className = "telemetry-label";
      label.textContent = metric.label;
      const val = document.createElement("div");
      val.className = "telemetry-val";
      val.textContent = metric.value;
      cell.append(label, val);
      grid.appendChild(cell);
    }

    const noteWrap = document.createElement("div");
    noteWrap.className = "codex-note-wrap";
    const noteHead = document.createElement("div");
    noteHead.className = "codex-note-head";
    const noteLabel = document.createElement("label");
    noteLabel.htmlFor = "codex-note-input";
    noteLabel.textContent = "Field notes";
    const noteStatus = document.createElement("span");
    noteStatus.className = "codex-note-status";
    noteHead.append(noteLabel, noteStatus);

    const noteInput = document.createElement("textarea");
    noteInput.id = "codex-note-input";
    noteInput.placeholder = "Record landmarks, eclipse angles, or approach bearings...";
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
    actions.className = "codex-actions";
    const flyBtn = document.createElement("button");
    flyBtn.type = "button";
    flyBtn.className = "game-pill primary";
    flyBtn.textContent = "Fly there";
    flyBtn.addEventListener("click", () => {
      this.#host.onPlotCodexEntry(selected, true);
      this.open("none");
    });

    const plotBtn = document.createElement("button");
    plotBtn.type = "button";
    plotBtn.className = "game-pill subtle";
    plotBtn.textContent = "Lock target";
    plotBtn.addEventListener("click", () => {
      this.#host.onPlotCodexEntry(selected, false);
      this.open("none");
    });

    const bookmarkBtn = document.createElement("button");
    bookmarkBtn.type = "button";
    bookmarkBtn.className = "game-pill subtle";
    bookmarkBtn.textContent = selected.bookmarked ? "★ Bookmarked" : "Bookmark";
    bookmarkBtn.addEventListener("click", () => {
      this.#host.onToggleBookmark(selected.id);
      this.#renderCodex();
    });

    actions.append(flyBtn, plotBtn, bookmarkBtn);
    this.#codexDetail.append(hero, grid, noteWrap, actions);
  }

  #renderPause(): void {
    const world = this.#host.getWorld();
    const settings = this.#host.getSettings();
    this.#pauseWorldName.textContent =
      world.name === `Universe ${world.seed}` ? `Seed ${world.seed}` : `${world.name} · Seed ${world.seed}`;
    this.#syncQualityPills(settings.quality);
    this.#settingFov.value = String(settings.fov);
    this.#settingSens.value = String(settings.mouseSensitivity);
    this.#settingVol.value = String(Math.round(settings.masterVolume * 100));
    this.#syncToggle(this.#settingInvertY, settings.invertY);
    this.#syncToggle(this.#settingPull, settings.blackHolePull);
    this.#syncSettingLabels(settings);
  }

  #syncQualityPills(quality: QualityPreset): void {
    for (const btn of this.#qualityGroup.querySelectorAll<HTMLButtonElement>("[data-quality]")) {
      btn.classList.toggle("active", btn.dataset["quality"] === quality);
    }
  }

  #syncToggle(btn: HTMLButtonElement, on: boolean): void {
    btn.classList.toggle("on", on);
    btn.setAttribute("aria-checked", String(on));
  }

  #syncSettingLabels(settings: Settings): void {
    this.#settingFovVal.textContent = `${Math.round(settings.fov)}°`;
    this.#settingSensVal.textContent = `${settings.mouseSensitivity.toFixed(1)}×`;
    this.#settingVolVal.textContent = `${Math.round(settings.masterVolume * 100)}%`;
    updateRangeFill(this.#settingFov);
    updateRangeFill(this.#settingSens);
    updateRangeFill(this.#settingVol);
  }
}
