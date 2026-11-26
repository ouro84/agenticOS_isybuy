// Saison de Noël d'iZy (#82, ADR-0035) : fenêtre de décembre, date simulée, état de saison, table des flocons.
//
// Module pur : ni DOM ni React à l'import (les tests du `tsc` racine l'importent, comme `prefs.ts`). Tout se passe dans
// le navigateur ; le serveur ne connaît ni la date de saison ni la préférence.
//
// - `estSaisonNoel(date)` : du 1er au 31 décembre, heure locale du navigateur.
// - Date simulée : clé `localStorage` cachée `agenticos:izy:date`, `AAAA-MM-JJ` strict. Elle remplace le jour seulement
//   (midi local), active aussi en production (la vérification de #82 se fait sur le build servi). Lue de façon
//   défensive : clé absente, invalide ou stockage qui lève → date réelle, jamais d'exception. Une date valide écrit
//   une fois par chargement un `console.info` pour qu'une clé oubliée se voie.
// - `readSeason(saison, date)` : `inSeason` (décembre) et `active` (décembre et préférence « Tenue de Noël » active).
// - `snowflakes(count)` : table déterministe des flocons (mulberry32, graine 82, aucun `Math.random`), comme les
//   confettis : la même neige à chaque passage.
//
// Exports (contrat des lots B, C, D, E) :
//   SEASON_DATE_KEY, SNOW_FLAKES, SNOW_FLAKES_NARROW, SNOW_NARROW_MAX, SNOW_MS,
//   estSaisonNoel, parseSeasonDate, seasonDate, readSeason, snowflakeCount, snowflakes, types SeasonView, Snowflake.

import type { StorageLike } from '../prefs.ts';

export const SEASON_DATE_KEY = 'agenticos:izy:date';
/** Flocons d'une chute sur une fenêtre de plus de 600 px de large. */
export const SNOW_FLAKES = 30;
/** Flocons d'une chute sur une fenêtre de 600 px ou moins. */
export const SNOW_FLAKES_NARROW = 20;
export const SNOW_NARROW_MAX = 600;
/** Durée maximale d'une chute, départs étalés compris (ms). Aligné sur `--motion-snow`. */
export const SNOW_MS = 4000;

/** Décembre, du 1er 00:00 au 31 23:59:59,999, heure locale du navigateur. */
export function estSaisonNoel(date: Date): boolean {
  return date.getMonth() === 11;
}

const SEASON_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** `AAAA-MM-JJ` strict (pas de `trim`, pas d'heure) → ce jour à 12:00 locales, loin des changements d'heure ; null sinon. */
export function parseSeasonDate(raw: string | null | undefined): Date | null {
  if (typeof raw !== 'string' || !SEASON_DATE_PATTERN.test(raw)) return null;
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(5, 7));
  const day = Number(raw.slice(8, 10));
  if (month < 1 || month > 12) return null;
  const date = new Date(year, month - 1, day, 12);
  // Aller-retour : `2026-02-30` déborderait sur mars, une année avant 100 serait lue en 19xx.
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

export interface SeasonDateOptions {
  /** Défaut : `localStorage` s'il est lisible ; `null` : aucune date simulée. */
  storage?: Pick<StorageLike, 'getItem'> | null;
  /** Défaut : `Date.now`. */
  now?: () => number;
}

function browserStorage(): Pick<StorageLike, 'getItem'> | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

let simulatedNoticeWritten = false;

/** Date simulée valide, sinon la date réelle. Écrit un `console.info` une fois par chargement si elle est simulée. */
export function seasonDate(options: SeasonDateOptions = {}): Date {
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const now = options.now ?? Date.now;
  let simulated: Date | null = null;
  try {
    simulated = parseSeasonDate(storage?.getItem(SEASON_DATE_KEY));
  } catch {
    simulated = null;
  }
  if (!simulated) return new Date(now());
  if (!simulatedNoticeWritten) {
    simulatedNoticeWritten = true;
    const pad = (value: number): string => String(value).padStart(2, '0');
    console.info(`iZy : date simulée ${simulated.getFullYear()}-${pad(simulated.getMonth() + 1)}-${pad(simulated.getDate())} (${SEASON_DATE_KEY})`);
  }
  return simulated;
}

export interface SeasonView {
  /** On est en décembre (date simulée comprise) : l'interrupteur se montre. */
  inSeason: boolean;
  /** En décembre et préférence active : bonnet, guirlande, neige et répliques de saison. */
  active: boolean;
}

export function readSeason(saison: boolean, date: Date): SeasonView {
  const inSeason = estSaisonNoel(date);
  return { inSeason, active: inSeason && saison };
}

/** Flocons d'une chute : 20 à 600 px de large ou moins, 30 au-delà. */
export function snowflakeCount(width: number): number {
  return width <= SNOW_NARROW_MAX ? SNOW_FLAKES_NARROW : SNOW_FLAKES;
}

export interface Snowflake {
  shape: 'star' | 'dot';
  /** Un tiers des flocons sont « près » : plus gros, plus rapides, plus opaques. */
  near: boolean;
  /** Position de départ, % de la largeur (0 à 100). */
  x: number;
  /** Taille en px. */
  size: number;
  /** Départ différé en ms (0 à 1 100). */
  delay: number;
  /** Durée de chute en ms (2 500 à 2 900) ; `delay + duration` reste sous `SNOW_MS`. */
  duration: number;
  /** Part de la hauteur de la fenêtre parcourue (0,6 à 1,05). */
  fall: number;
  /** Dérive latérale en px, signée (14 à 40 en valeur absolue). */
  drift: number;
  /** Rotation en degrés (60 à 150). */
  rotate: number;
  /** 0,95 (près) ou 0,75 (loin). */
  opacity: number;
}

const SNOW_SEED = 82;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (random: () => number, min: number, max: number): number => min + random() * (max - min);
const round = (value: number, decimals: number): number => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

/** Table déterministe (mulberry32, graine 82), neuve à chaque appel. Ordre de tirage par flocon : near, size, delay, duration, x, fall, drift, sens, rotate. */
export function snowflakes(count: number = SNOW_FLAKES): Snowflake[] {
  const random = mulberry32(SNOW_SEED);
  const flakes: Snowflake[] = [];
  for (let i = 0; i < count; i += 1) {
    const shape: Snowflake['shape'] = i % 2 === 0 || i % 5 === 0 ? 'star' : 'dot';
    const near = random() < 0.35;
    const size =
      shape === 'star'
        ? round(near ? between(random, 12, 16) : between(random, 8, 11), 1)
        : round(near ? between(random, 6, 8) : between(random, 3.5, 5.5), 1);
    const delay = Math.round(((i * 7) % count) / count * 1000 + random() * 100);
    const duration = Math.round(near ? between(random, 2500, 2700) : between(random, 2700, 2900));
    const x = Math.min(100, Math.max(0, round((i / count) * 100 + (random() - 0.5) * (100 / count), 2)));
    const fall = round(near ? between(random, 0.85, 1.05) : between(random, 0.6, 0.8), 3);
    const driftSize = Math.round(near ? between(random, 26, 40) : between(random, 14, 28));
    const drift = random() < 0.5 ? -driftSize : driftSize;
    const rotate = Math.round(between(random, 60, 150));
    flakes.push({ shape, near, x, size, delay, duration, fall, drift, rotate, opacity: near ? 0.95 : 0.75 });
  }
  return flakes;
}
