// Rattrapage des pièces d'un run terminé (#250) : `izy-os pieces rattraper <id>`. Avec le worker (relevé de fin de run), c'est
// le seul écrivain de `meta.outputs`; le serveur n'y écrit rien. Le rattrapage ne sert qu'à un run fini qui n'a aucune pièce
// enregistrée (hors du `cwd`, avant #250) : il relit les globs de l'action COURANTE du registre (ADR-0015, jamais l'instantané
// de meta.json) sur la fenêtre fermée `startedAt` → `endedAt`, et n'écrase jamais des pièces déjà là.

import { existsSync } from 'node:fs';
import { isRunIdShape } from '../contract/ids.ts';
import type { Registry } from '../registry/schema.ts';
import { collectOutputs } from '../runners/outputs.ts';
import { isFinal } from './status.ts';
import { readMeta, runPath, updateMeta } from './store.ts';

export type RattrapageResult = { ok: true; count: number } | { ok: false; reason: string };

const refuse = (reason: string): RattrapageResult => ({ ok: false, reason });

/** Date lisible : une fin illisible ouvrirait la fenêtre par le haut dans `collectOutputs`, le rattrapage ne l'atteint jamais ainsi. */
const isDate = (value: unknown): value is string => typeof value === 'string' && value !== '' && !Number.isNaN(Date.parse(value));

export function rattraperPieces(id: string, registry: Registry): RattrapageResult {
  if (!isRunIdShape(id)) return refuse('id de run invalide');
  if (!existsSync(runPath(id, 'meta.json'))) return refuse('run introuvable');
  let meta;
  try {
    meta = readMeta(id);
  } catch {
    return refuse('meta.json illisible');
  }
  if (typeof meta.status !== 'string' || !isFinal(meta.status)) return refuse('le run n\'est pas terminé');
  const action = registry.actions.find((candidate) => candidate.id === meta.actionId);
  if (action === undefined) return refuse(`action « ${String(meta.actionId).slice(0, 80)} » absente du registre`);
  if (!isDate(meta.startedAt) || !isDate(meta.endedAt)) return refuse('début ou fin du run manquant ou illisible');
  if (meta.outputs !== null && meta.outputs !== undefined && !(Array.isArray(meta.outputs) && meta.outputs.length === 0)) {
    return refuse('le run a déjà des pièces (le rattrapage n\'écrase jamais)');
  }
  const found = collectOutputs(action, meta.startedAt, meta.endedAt);
  if (found.length > 0) updateMeta(id, { outputs: found });
  return { ok: true, count: found.length };
}
