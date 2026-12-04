// Fin d'un run de rapatriement (`fournit: depots`, #7, ADR-0056), côté worker : relit les dépôts enregistrés par
// `ArtifactData list` dans le dossier du run, lance un run par dépôt nouveau (`agenticos run <action> --depot`), décrit et
// lance les passages de routine sans dépôt (`--passage`), écrit `cloud.json` (routines lues, pour la fiche d'une action).
// Tout ce qui est lu (fichiers déposés, bloc `cloud` du message final) est une donnée NON FIABLE : revalidée, bornée.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { currentConfig } from '../config.ts';
import { loadRegistry } from '../registry/load.ts';
import { ID_PATTERN } from '../registry/schema.ts';
import { readJsonFile } from '../runs/auto.ts';
import { extractFencedJson } from '../runs/feed-block.ts';
import { AGENTICOS_ROOT, runPath, writeJsonAtomic } from '../runs/store.ts';
import { DEPOTS_DIR, depotAction, PASSAGES_DIR, readDepot } from './depot.ts';
import type { Passage } from './depot.ts';
import { ROUTINE_PREFIX } from './routine.ts';
import { DEPOT_DOC_PATTERN, isIsoInstant, PASSAGE_SESSION_PATTERN } from './run-cloud.ts';

export const CLOUD_FILE = 'cloud.json';
const MAX_CLOUD_BLOCK_BYTES = 64 * 1024;
const MAX_ROUTINES = 32;
const MAX_PASSAGES = 10;
const MAX_DEPOT_FILES = 200;
/** Fenêtre des passages sans dépôt (ADR-0056) : au-delà, un passage n'est plus rapatrié. */
export const PASSAGE_WINDOW_MS = 72 * 3_600_000;
/** Marge autour d'un passage pour y rattacher un dépôt (`debut` du dépôt entre le début et la fin du passage). */
const PASSAGE_SLACK_MS = 120_000;
const TEXT_MAX = 200;
const CLI_PATH = path.join(AGENTICOS_ROOT, 'src', 'cli.ts');
const CHILD_TIMEOUT_MS = 120_000;

export interface CloudPassage {
  session: string;
  statut: string | null;
  debut: string | null;
  fin: string | null;
  lien: string | null;
}

export interface CloudRoutine {
  /** Action nommée par la routine (nom sans le préfixe `iZy OS · `). */
  action: string;
  nom: string;
  id: string | null;
  horaire: string | null;
  active: boolean | null;
  prochain: string | null;
  passages: CloudPassage[];
}

export interface CloudBlock {
  depots: number | null;
  routinesLues: boolean;
  routines: CloudRoutine[];
}

/** Contenu de `cloud.json` : routines lues au rapatriement, le dernier passage de chacune. */
export interface CloudFile {
  schemaVersion: 1;
  luLe: string;
  routines: Array<Omit<CloudRoutine, 'passages'> & { dernier: CloudPassage | null }>;
}

const plain = (value: unknown, max = TEXT_MAX): string | null =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(value) ? value.trim() : null;
const httpsUrl = (value: unknown): string | null => {
  const text = plain(value, 500);
  if (text === null) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.hostname === 'claude.ai' ? url.href : null;
  } catch {
    return null;
  }
};
const iso = (value: unknown): string | null => (isIsoInstant(value) ? value : typeof value === 'string' && !Number.isNaN(Date.parse(value)) && /^\d{4}-\d{2}-\d{2}T/.test(value) ? new Date(value).toISOString() : null);

function readPassage(raw: unknown): CloudPassage | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.session !== 'string' || !PASSAGE_SESSION_PATTERN.test(value.session)) return null;
  return { session: value.session, statut: plain(value.statut, 40), debut: iso(value.debut), fin: iso(value.fin), lien: httpsUrl(value.lien) };
}

function readRoutine(raw: unknown): CloudRoutine | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const nom = plain(value.nom);
  if (nom === null || !nom.startsWith(ROUTINE_PREFIX)) return null;
  const action = nom.slice(ROUTINE_PREFIX.length);
  if (!ID_PATTERN.test(action) || action.length > 80) return null;
  const id = typeof value.id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value.id) ? value.id : null;
  const passages = Array.isArray(value.passages) ? value.passages.slice(0, MAX_PASSAGES).map(readPassage).filter((item): item is CloudPassage => item !== null) : [];
  return {
    action, nom, id, horaire: plain(value.horaire, 120), active: typeof value.active === 'boolean' ? value.active : null,
    prochain: iso(value.prochain), passages,
  };
}

/** Bloc ```cloud du message final : forme revalidée, routines hors préfixe ou hors forme écartées. Rend la raison d'un refus. */
export function parseCloudBlock(text: string): CloudBlock | string {
  const found = extractFencedJson(text, 'cloud', MAX_CLOUD_BLOCK_BYTES);
  if (!found.ok) return found.error;
  const { data } = found;
  const depots = typeof data.depots === 'number' && Number.isInteger(data.depots) && data.depots >= 0 ? data.depots : null;
  const routinesLues = data.routinesLues === true;
  const list = Array.isArray(data.routines) ? data.routines.slice(0, MAX_ROUTINES) : [];
  const routines = routinesLues ? list.map(readRoutine).filter((item): item is CloudRoutine => item !== null) : [];
  return { depots, routinesLues, routines };
}

export function cloudFileContent(block: CloudBlock, now: Date): CloudFile {
  return {
    schemaVersion: 1, luLe: now.toISOString(),
    routines: block.routines.map(({ passages, ...routine }) => ({ ...routine, dernier: passages.find((passage) => passage.fin !== null) ?? passages[0] ?? null })),
  };
}

/** Dépôts enregistrés dans le dossier du run, revalidés ; un fichier hors forme est noté et écarté. */
export function listDepots(id: string, note: (line: string) => void): Array<{ docId: string; action: string; debut: string }> {
  let names: string[];
  try {
    names = readdirSync(runPath(id, DEPOTS_DIR));
  } catch {
    return [];
  }
  const found: Array<{ docId: string; action: string; debut: string }> = [];
  for (const name of names.sort().slice(0, MAX_DEPOT_FILES)) {
    const docId = name.endsWith('.json') ? name.slice(0, -5) : '';
    const action = depotAction(docId);
    if (!DEPOT_DOC_PATTERN.test(docId) || action === null) {
      note(`dépôts : fichier ${JSON.stringify(name.slice(0, 80))} écarté (nom hors forme)`);
      continue;
    }
    const read = readJsonFile(runPath(id, path.join(DEPOTS_DIR, name)));
    const depot = read.ok ? readDepot(read.value, action) : 'illisible';
    if (typeof depot === 'string') {
      note(`dépôts : ${docId} écarté (${depot})`);
      continue;
    }
    found.push({ docId, action, debut: depot.debut });
  }
  if (names.length > MAX_DEPOT_FILES) note(`dépôts : ${names.length} fichiers, ${MAX_DEPOT_FILES} lus`);
  return found;
}

/** Passages finis dans la fenêtre de 72 h, sans dépôt de la même action dont le départ tombe dans le passage. */
export function passagesWithoutDepot(block: CloudBlock, depots: ReadonlyArray<{ action: string; debut: string }>, now: number): Array<{ action: string; passage: CloudPassage }> {
  const missing: Array<{ action: string; passage: CloudPassage }> = [];
  for (const routine of block.routines) {
    for (const passage of routine.passages) {
      if (passage.debut === null || passage.fin === null) continue;
      const start = Date.parse(passage.debut);
      const end = Date.parse(passage.fin);
      if (now - end > PASSAGE_WINDOW_MS || end < start) continue;
      const covered = depots.some((depot) => {
        if (depot.action !== routine.action) return false;
        const at = Date.parse(depot.debut);
        return at >= start - PASSAGE_SLACK_MS && at <= end + PASSAGE_SLACK_MS;
      });
      if (!covered) missing.push({ action: routine.action, passage });
    }
  }
  return missing;
}

export type Launcher = (args: string[]) => { code: number | null; stdout: string; stderr: string };

/** Lancement par le chemin unique des runs (ADR-0002) : `node cli.ts run …`, détaché, un à la fois. */
const realLauncher: Launcher = (args) => {
  const result = spawnSync(process.execPath, [CLI_PATH, 'run', ...args, '--detach'], {
    cwd: AGENTICOS_ROOT, encoding: 'utf8', timeout: CHILD_TIMEOUT_MS, windowsHide: true,
  });
  return { code: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
};

const lastLine = (text: string): string => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).pop()?.slice(0, 200) ?? '';

/**
 * Fin d'un rapatriement OK ou PARTIEL : `cloud.json`, un run par dépôt d'une action `cloud: true` du registre, un run
 * PANNE par passage sans dépôt. Chaque lancement est noté au transcript ; un dépôt déjà rapatrié rend le code 4 (aucun
 * run). Ne lève jamais.
 */
export function processRetrieval(
  id: string, finalText: string, note: (line: string) => void,
  options: { launcher?: Launcher; now?: Date; registryFile?: string } = {},
): void {
  try {
    const now = options.now ?? new Date();
    const launcher = options.launcher ?? realLauncher;
    const block = parseCloudBlock(finalText);
    if (typeof block === 'string') {
      note(`cloud : ${block} ; dépôts relus quand même, aucun passage`);
    } else if (block.routinesLues) {
      writeJsonAtomic(runPath(id, CLOUD_FILE), cloudFileContent(block, now));
    }
    let cloudActions: Set<string>;
    try {
      const registry = loadRegistry(options.registryFile ?? currentConfig().values.registry);
      cloudActions = new Set(registry.actions.filter((action) => action.runner === 'claude' && action.cloud === true).map((action) => action.id));
    } catch (error) {
      note(`cloud : registre illisible (${(error as Error).message.slice(0, 120)}), rien de rapatrié`);
      return;
    }
    const depots = listDepots(id, note);
    const launch = (label: string, args: string[]) => {
      const result = launcher(args);
      const run = /^Run (\S+)/m.exec(result.stdout)?.[1];
      if (result.code === 0 && run) note(`${label} : run ${run}`);
      else if (result.code === 4) note(`${label} : déjà rapatrié`);
      else note(`${label} : refusé (code ${result.code ?? 'inconnu'}) ${lastLine(result.stderr)}`);
    };
    for (const depot of depots) {
      if (!cloudActions.has(depot.action)) {
        note(`dépôt ${depot.docId} : ${depot.action} n'est pas une action cloud: true du registre`);
        continue;
      }
      launch(`dépôt ${depot.docId}`, [depot.action, '--depot', `${id}:${depot.docId}`]);
    }
    if (typeof block === 'string' || !block.routinesLues) return;
    for (const { action, passage } of passagesWithoutDepot(block, depots, now.getTime())) {
      if (!cloudActions.has(action)) continue;
      const file: Passage = {
        schemaVersion: 1, action, session: passage.session, creeLe: passage.debut!,
        message: [
          `Passage ${passage.statut ?? 'au statut inconnu'}, de ${passage.debut} à ${passage.fin}.`,
          passage.lien !== null ? `Journal sur claude.ai : ${passage.lien}` : '',
        ].filter(Boolean).join('\n'),
      };
      mkdirSync(runPath(id, PASSAGES_DIR), { recursive: true });
      writeJsonAtomic(runPath(id, path.join(PASSAGES_DIR, `${passage.session}.json`)), file);
      launch(`passage ${passage.session}`, [action, '--passage', `${id}:${passage.session}`]);
    }
  } catch (error) {
    note(`cloud : rapatriement interrompu (${(error as Error).message.slice(0, 200)})`);
  }
}

/** `cloud.json` d'un run de rapatriement, relu et revalidé (donnée synchronisée), ou null. */
export function readCloudFile(id: string): CloudFile | null {
  const read = readJsonFile(runPath(id, CLOUD_FILE));
  if (!read.ok || typeof read.value !== 'object' || read.value === null) return null;
  const value = read.value as Record<string, unknown>;
  if (value.schemaVersion !== 1 || !isIsoInstant(value.luLe) || !Array.isArray(value.routines)) return null;
  const routines = value.routines.slice(0, MAX_ROUTINES).flatMap((raw) => {
    const routine = readRoutine({ ...(raw as object), passages: [] });
    if (routine === null) return [];
    const { passages: _none, ...rest } = routine;
    return [{ ...rest, dernier: readPassage((raw as { dernier?: unknown }).dernier) }];
  });
  return { schemaVersion: 1, luLe: value.luLe, routines };
}

