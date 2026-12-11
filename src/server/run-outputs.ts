// Pièces produites d'un run et de ses ancêtres (#98, #250, ADR-0033, ADR-0015). Les états se calculent contre l'action du
// REGISTRE COURANT de chaque run (jamais un instantané de meta.json) ; les chemins absolus restent côté serveur, la
// réponse ne porte que `(runId, n)` et un nom d'affichage.

import path from 'node:path';
import type { AncestorOutputs, OutputLink, OutputState } from '../contract/runs.ts';
import type { Action } from '../registry/schema.ts';
import type { RunMeta } from '../runs/store.ts';
import { isOutputPathShape } from '../subjects/documents.ts';
import { MAX_CHAIN_STEPS } from './index.ts';
import type { IndexedRun, RunIndex } from './index.ts';
import { realRootCache, resolveRunOutput, safeDisplayName } from './open.ts';
import type { OpenFs, RealRootOf } from './open.ts';
import { MAX_RUN_OUTPUTS } from './reading.ts';

/** Groupes d'ancêtres au plus dans le détail d'une suite. */
export const MAX_ANCESTOR_GROUPS = 10;
/** Pièces héritées au plus, tous ancêtres confondus (les propres pièces du run ont leur plafond, `MAX_RUN_OUTPUTS`). */
export const MAX_INHERITED_OUTPUTS = 50;

/** État de la pièce `n` d'un run contre l'action du registre : `ok`, ou le motif de refus (`not-file` devient `absent`). */
export function outputStateOf(
  meta: Pick<RunMeta, 'actionId' | 'outputs'>, n: number, action: Action | undefined, fs: OpenFs | undefined, realRootOf: RealRootOf,
): OutputState {
  if (n >= MAX_RUN_OUTPUTS) return 'unknown';
  const resolved = resolveRunOutput(meta, String(n), action, fs, realRootOf);
  if (resolved.ok) return 'ok';
  return resolved.reason === 'not-file' ? 'absent' : resolved.reason;
}

/**
 * État de chaque fichier produit d'un run (#98), même ordre que `meta.outputs`, plafonné à `MAX_RUN_OUTPUTS`. Un seul
 * `realpath` par racine : `realRootOf` partagé par l'appelant, sinon un mémo local à l'appel.
 */
export function outputStatesOf(
  entry: IndexedRun, action: Action | undefined, fs?: OpenFs, realRootOf: RealRootOf = realRootCache(fs),
): OutputState[] {
  const outputs: unknown = entry.meta.outputs;
  if (!Array.isArray(outputs)) return [];
  return outputs.map((_, n) => outputStateOf(entry.meta, n, action, fs, realRootOf));
}

/**
 * Ancêtres d'un run : parent d'abord, puis grand-parent, jusqu'à la racine. S'arrête sur un parent absent de l'index, sur
 * un run déjà vu (boucle de `parentRunId` réécrits) et après `MAX_CHAIN_STEPS` runs. Lecture seule de l'index.
 */
export function ancestorsOf(index: Pick<RunIndex, 'get'>, entry: IndexedRun): IndexedRun[] {
  const found: IndexedRun[] = [];
  const seen = new Set<string>([entry.folder]);
  let cursor = entry.meta.parentRunId;
  while (typeof cursor === 'string' && cursor !== '' && found.length < MAX_CHAIN_STEPS) {
    const parent = index.get(cursor);
    if (parent === undefined || seen.has(parent.folder)) break;
    seen.add(parent.folder);
    found.push(parent);
    cursor = parent.meta.parentRunId;
  }
  return found;
}

/** Clé de dédoublonnage d'une pièce : chemin normalisé, en minuscules (Windows ignore la casse). */
const keyOf = (file: string): string => path.normalize(file).toLowerCase();

export interface InheritedContext {
  index: Pick<RunIndex, 'get'>;
  /** Action du registre courant d'un run (undefined si retirée). */
  actionOf: (meta: IndexedRun['meta']) => Action | undefined;
  documentsFs?: OpenFs;
  /** Mémo des racines réelles de la requête, partagé avec le calcul des pièces propres. */
  realRootOf?: RealRootOf;
}

/**
 * Pièces des ancêtres d'un run, groupées par run d'origine, le plus proche d'abord (#250). Seuls les ancêtres qui ont au
 * moins une pièce apparaissent. Un fichier n'est cité qu'une fois, sous le premier qui le porte : les pièces propres de
 * `entry` priment, puis l'ancêtre le plus proche. `n` est la position dans le `meta.outputs` du run d'origine. 10 groupes
 * et 50 pièces au plus ; les états se calculent contre l'action de chaque ancêtre.
 */
export function inheritedOutputsOf(entry: IndexedRun, context: InheritedContext): AncestorOutputs[] {
  const ancestors = ancestorsOf(context.index, entry);
  if (ancestors.length === 0) return [];
  const realRootOf = context.realRootOf ?? realRootCache(context.documentsFs);
  const seen = new Set<string>();
  const own: unknown = entry.meta.outputs;
  if (Array.isArray(own)) for (const file of own) if (isOutputPathShape(file)) seen.add(keyOf(file));
  const groups: AncestorOutputs[] = [];
  let total = 0;
  for (const ancestor of ancestors) {
    if (groups.length >= MAX_ANCESTOR_GROUPS || total >= MAX_INHERITED_OUTPUTS) break;
    const outputs: unknown = ancestor.meta.outputs;
    if (!Array.isArray(outputs)) continue;
    const action = context.actionOf(ancestor.meta);
    const listed: OutputLink[] = [];
    outputs.forEach((file: unknown, n) => {
      if (!isOutputPathShape(file)) return;
      const key = keyOf(file);
      if (seen.has(key)) return;
      // Une pièce écartée par un plafond ne masque pas la même pièce chez un ancêtre plus loin.
      if (n >= MAX_RUN_OUTPUTS || total + listed.length >= MAX_INHERITED_OUTPUTS) return;
      seen.add(key);
      listed.push({ n, name: safeDisplayName(file), state: outputStateOf(ancestor.meta, n, action, context.documentsFs, realRootOf) });
    });
    if (listed.length === 0) continue;
    total += listed.length;
    groups.push({ runId: ancestor.folder, actionId: ancestor.meta.actionId, createdAt: ancestor.meta.createdAt, outputs: listed });
  }
  return groups;
}
