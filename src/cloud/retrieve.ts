// Fin d'un run de rapatriement (`fournit: depots`, #7, ADR-0056), côté worker : relit les dépôts enregistrés par
// `ArtifactData list` dans le dossier du run, lance un run par dépôt nouveau (`agenticos run <action> --depot`), décrit et
// lance les passages de routine sans dépôt (`--passage`), écrit `cloud.json` (routines lues, pour la fiche d'une action).
// Tout ce qui est lu (fichiers déposés, bloc `cloud` du message final) est une donnée NON FIABLE : revalidée, bornée.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { currentConfig } from '../config.ts';
import { loadPosteRegistry } from '../federation/poste.ts';
import { ID_PATTERN } from '../registry/schema.ts';
import { readJsonFile } from '../runs/reader.ts';
import { extractFencedJson } from '../runs/feed-block.ts';
import { AGENTICOS_ROOT, runPath, writeJsonAtomic } from '../runs/store.ts';
import { DEPOT_FILE_MAX_BYTES, DEPOT_MAX_AGE_MS, DEPOTS_DIR, depotAction, importedCloudKeys, importKey, PASSAGES_DIR, readBoundedJson, readDepot } from './depot.ts';
import type { Passage } from './depot.ts';
import { ROUTINE_PREFIX } from './routine.ts';
import { depotIdTime, isIsoInstant, PASSAGE_SESSION_PATTERN } from './run-cloud.ts';

export const CLOUD_FILE = 'cloud.json';
const MAX_CLOUD_BLOCK_BYTES = 64 * 1024;
const MAX_ROUTINES = 32;
const MAX_PASSAGES = 10;
const MAX_DEPOT_FILES = 200;
/**
 * Dépôts lancés au plus par action et par rapatriement, les plus récents d'abord ; les autres attendent le suivant. Un
 * flot de documents déposés dans la page ne lance pas des centaines de runs d'un coup.
 */
export const MAX_DEPOTS_PER_ACTION = 5;
/** Fenêtre des passages sans dépôt (ADR-0056) : 7 jours, comme les exécutions que lit `list_runs` ; un week-end y tient. */
export const PASSAGE_WINDOW_MS = 7 * 86_400_000;
/** Statut d'un passage qui tourne encore : il n'est pas jugé, son dépôt peut arriver. */
const RUNNING_STATUS = /^(running|pending|queued|starting|in[_ -]?progress|active)$/i;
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

export interface DepotListing {
  /** Dépôts valides et nouveaux, à lancer : `MAX_DEPOTS_PER_ACTION` au plus par action, les plus récents d'abord. */
  toImport: Array<{ docId: string; action: string; debut: string }>;
  /** Dépôts nouveaux écartés (forme, taille) : chacun donne un run PANNE « dépôt écarté », une fois. */
  rejected: Array<{ docId: string; action: string; debut: string; motif: string }>;
  /** Départ de tout dépôt au nom valide d'une action cloud, même écarté : un passage qui en a un n'est pas « sans dépôt ». */
  covering: Array<{ action: string; debut: string }>;
}

/**
 * Dépôts enregistrés dans le dossier du run. Le nom est filtré avant toute lecture : action `cloud: true` du registre,
 * départ de moins de 30 jours ; les plus récents d'abord, les déjà rapatriés sautés, puis chaque fichier relu (taille
 * bornée) et revalidé.
 */
export function listDepots(
  id: string, cloudActions: ReadonlySet<string>, imported: ReadonlySet<string>, now: number, note: (line: string) => void,
): DepotListing {
  const listing: DepotListing = { toImport: [], rejected: [], covering: [] };
  let names: string[];
  try {
    names = readdirSync(runPath(id, DEPOTS_DIR));
  } catch {
    return listing;
  }
  const named: Array<{ name: string; docId: string; action: string; time: number }> = [];
  for (const name of names) {
    const docId = name.endsWith('.json') ? name.slice(0, -5) : '';
    const action = depotAction(docId);
    const time = depotIdTime(docId);
    if (action === null || time === null) {
      note(`dépôts : fichier ${JSON.stringify(name.slice(0, 80))} écarté (nom hors forme)`);
      continue;
    }
    if (!cloudActions.has(action)) {
      note(`dépôt ${docId} : ${action} n'est pas une action cloud: true du registre`);
      continue;
    }
    if (now - time > DEPOT_MAX_AGE_MS) continue;
    named.push({ name, docId, action, time });
  }
  named.sort((a, b) => b.time - a.time || a.docId.localeCompare(b.docId));
  const launched = new Map<string, number>();
  let deferred = 0;
  let read = 0;
  for (const entry of named) {
    const debut = new Date(entry.time).toISOString();
    listing.covering.push({ action: entry.action, debut });
    if (imported.has(importKey(entry.action, `depot:${entry.docId}`)) || imported.has(importKey(entry.action, `passage:${entry.docId}`))) continue;
    const count = launched.get(entry.action) ?? 0;
    if (count >= MAX_DEPOTS_PER_ACTION || read >= MAX_DEPOT_FILES) {
      deferred++;
      continue;
    }
    read++;
    launched.set(entry.action, count + 1);
    const file = readBoundedJson(runPath(id, path.join(DEPOTS_DIR, entry.name)), DEPOT_FILE_MAX_BYTES);
    const depot = file.ok ? readDepot(file.value, entry.action) : file.missing ? 'dépôt : fichier disparu' : `dépôt : illisible (${file.error})`;
    if (typeof depot === 'string') {
      note(`dépôts : ${entry.docId} écarté (${depot})`);
      listing.rejected.push({ docId: entry.docId, action: entry.action, debut, motif: depot.slice(0, 280) });
      continue;
    }
    listing.toImport.push({ docId: entry.docId, action: entry.action, debut: depot.debut });
  }
  if (deferred > 0) note(`dépôts : ${deferred} de plus, rapatriés aux prochaines vérifications (${MAX_DEPOTS_PER_ACTION} par action à la fois)`);
  return listing;
}

/** Passages finis dans la fenêtre de 7 jours, sans dépôt de la même action dont le départ tombe dans le passage. */
export function passagesWithoutDepot(block: CloudBlock, depots: ReadonlyArray<{ action: string; debut: string }>, now: number): Array<{ action: string; passage: CloudPassage }> {
  const missing: Array<{ action: string; passage: CloudPassage }> = [];
  for (const routine of block.routines) {
    for (const passage of routine.passages) {
      if (passage.debut === null || passage.fin === null) continue;
      if (passage.statut !== null && RUNNING_STATUS.test(passage.statut.trim())) continue;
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
 * Fin d'un rapatriement OK ou PARTIEL, avant que le worker n'écrive son issue : `cloud.json`, un run par dépôt nouveau
 * d'une action `cloud: true` du registre, un run PANNE par dépôt écarté et par passage sans dépôt. Chaque lancement est
 * noté au transcript. Rend les échecs (lancement refusé hors doublon, registre ou `runs/` illisible) : le worker finit
 * alors en PARTIEL, pour qu'un compte rendu perdu se voie. Ne lève jamais.
 */
export function processRetrieval(
  id: string, finalText: string, note: (line: string) => void,
  options: { launcher?: Launcher; now?: Date; registryFile?: string; runsDir?: string } = {},
): string[] {
  const problems: string[] = [];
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
      const registry = loadPosteRegistry(options.registryFile ?? currentConfig().values.registry);
      cloudActions = new Set(registry.actions.filter((action) => action.runner === 'claude' && action.cloud === true).map((action) => action.id));
    } catch (error) {
      const reason = `registre illisible (${(error as Error).message.slice(0, 120)}), rien de rapatrié`;
      note(`cloud : ${reason}`);
      problems.push(reason);
      return problems;
    }
    const scan = importedCloudKeys(now.getTime(), options.runsDir);
    if (scan.unreadable !== null) {
      const reason = `${scan.unreadable}, rien de rapatrié`;
      note(`cloud : ${reason}`);
      problems.push(reason);
      return problems;
    }
    const imported = new Set(scan.keys.keys());
    const listing = listDepots(id, cloudActions, imported, now.getTime(), note);
    const launch = (label: string, args: string[]) => {
      const result = launcher(args);
      const run = /^Run (\S+)/m.exec(result.stdout)?.[1];
      if (result.code === 0 && run) note(`${label} : run ${run}`);
      else if (result.code === 4) note(`${label} : déjà rapatrié`);
      else {
        const reason = `${label} : refusé (code ${result.code ?? 'inconnu'}) ${lastLine(result.stderr)}`.trim();
        note(reason);
        problems.push(reason);
      }
    };
    const writePassage = (file: Passage) => {
      mkdirSync(runPath(id, PASSAGES_DIR), { recursive: true });
      writeJsonAtomic(runPath(id, path.join(PASSAGES_DIR, `${file.session}.json`)), file);
      launch(`${file.motif === undefined ? 'passage' : 'dépôt écarté'} ${file.session}`, [file.action, '--passage', `${id}:${file.session}`]);
    };
    for (const depot of listing.toImport) launch(`dépôt ${depot.docId}`, [depot.action, '--depot', `${id}:${depot.docId}`]);
    for (const depot of listing.rejected) {
      writePassage({
        schemaVersion: 1, action: depot.action, session: depot.docId, creeLe: depot.debut,
        message: `Dépôt ${depot.docId} écarté : ${depot.motif}.`, motif: depot.motif,
      });
    }
    if (typeof block === 'string' || !block.routinesLues) return problems;
    for (const { action, passage } of passagesWithoutDepot(block, listing.covering, now.getTime())) {
      if (!cloudActions.has(action) || imported.has(importKey(action, `passage:${passage.session}`))) continue;
      writePassage({
        schemaVersion: 1, action, session: passage.session, creeLe: passage.debut!,
        message: [
          `Passage ${passage.statut ?? 'au statut inconnu'}, de ${passage.debut} à ${passage.fin}.`,
          passage.lien !== null ? `Journal sur claude.ai : ${passage.lien}` : '',
        ].filter(Boolean).join('\n'),
      });
    }
  } catch (error) {
    const reason = `rapatriement interrompu (${(error as Error).message.slice(0, 200)})`;
    note(`cloud : ${reason}`);
    problems.push(reason);
  }
  return problems;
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

