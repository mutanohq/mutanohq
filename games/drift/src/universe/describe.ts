import { formatQuantity } from "../format.ts";
import type { BlackHole, Star } from "./bodies.ts";
import type { Nebula, NebulaVariant } from "./nebulae.ts";
import type { Planet, PlanetType } from "./planets.ts";
import { createRandom } from "./random.ts";
import { spectralType } from "./spectral.ts";

export type Body = Star | BlackHole | Planet | Nebula;

const ONSETS = [
  "",
  "b",
  "c",
  "d",
  "f",
  "g",
  "h",
  "k",
  "l",
  "m",
  "n",
  "p",
  "r",
  "s",
  "t",
  "v",
  "z",
  "th",
  "kr",
  "sh",
  "dr",
  "gl",
  "st",
  "y",
];
const VOWELS = ["a", "e", "i", "o", "u", "a", "e", "o", "ae", "ai", "ei", "ou", "y"];
const CODAS = ["", "", "", "n", "r", "s", "l", "x", "th", "m", "nd", "rn"];

function pick(random: () => number, options: readonly string[]): string {
  return options[Math.floor(random() * options.length)]!;
}

function nameFromId(id: number): string {
  const random = createRandom(id);
  const syllables = 2 + (random() < 0.35 ? 1 : 0);
  let name = "";
  for (let i = 0; i < syllables; i++) {
    name +=
      pick(random, ONSETS) + pick(random, VOWELS) + (i === syllables - 1 || random() < 0.3 ? pick(random, CODAS) : "");
  }
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// A body's name: invented from its id for stars and black holes; for planets, their star's name and a letter
// from "b" outward, as astronomers name exoplanets.
export function nameOf(body: Body): string {
  if (body.kind === "planet") {
    return `${nameFromId(body.star.id)} ${String.fromCharCode(98 + body.index)}`;
  }
  return nameFromId(body.id);
}

function dwarfKind(letter: string): string {
  switch (letter) {
    case "O":
    case "B":
      return "blue main-sequence star";
    case "A":
      return "white star";
    case "F":
      return "yellow-white star";
    case "G":
      return "yellow dwarf";
    case "K":
      return "orange dwarf";
    case "M":
      return "red dwarf";
    default:
      return "brown dwarf";
  }
}

function describeStar(star: Star): string {
  const type = spectralType(star.temperature);
  switch (star.stage) {
    case "white-dwarf":
      return "white dwarf";
    case "main-sequence":
      return `${type} V · ${dwarfKind(type.charAt(0))}`;
    case "giant": {
      const isSupergiant = star.luminosity > 1e4;
      const colour = star.temperature < 5200 ? "red" : star.temperature >= 10_000 ? "blue" : "yellow";
      return `${type} ${isSupergiant ? "I" : "III"} · ${colour} ${isSupergiant ? "supergiant" : "giant"}`;
    }
  }
}

function describeBlackHole(hole: BlackHole): string {
  const kind =
    hole.mass >= 1e5 ? "supermassive black hole" : hole.mass >= 100 ? "intermediate-mass black hole" : "black hole";
  return `${kind} · ${formatQuantity(hole.mass)} M☉ · ${hole.disk ? "accreting" : "dormant"}`;
}

const PLANET_KINDS: Record<PlanetType, string> = {
  rocky: "rocky planet",
  lava: "lava world",
  ocean: "ocean world",
  ice: "ice world",
  "gas-giant": "gas giant",
  "ice-giant": "ice giant",
};

const NEBULA_KINDS: Record<NebulaVariant, string> = {
  emission: "emission nebula",
  reflection: "reflection nebula",
  dark: "dark dust nebula",
};

// What a body is, in a few words for the HUD.
export function describe(body: Body): string {
  switch (body.kind) {
    case "star":
      return describeStar(body);
    case "black-hole":
      return describeBlackHole(body);
    case "planet":
      return body.ring ? `${PLANET_KINDS[body.type]} · ringed` : PLANET_KINDS[body.type];
    case "nebula":
      return NEBULA_KINDS[body.variant];
  }
}
