// Corrections réinjectées (issue #43, ADR-0046) : lecture de `runs/` et écriture du fichier par `agenticos run`, relecture
// par le worker. Le chemin se déduit toujours de l'id du run (jamais d'un meta.json) ; le contenu des fichiers relus est
// une donnée modifiable (OneDrive) : `buildCorrections` le revérifie et le borne, et seuls deux nombres en ressortent
// vers la consigne (`correctionsLine`).

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  buildCorrections, CORRECTIONS_DIR, CORRECTIONS_FILE, correctionsLine, readCorrectionsCounts, type CorrectionSource,
} from '../quality/corrections.ts';
import type { Action, ClaudeSnapshot } from '../registry/schema.ts';
import { ANSWERS_FILE, readAnswersFile } from './answers.ts';
import { isRunIdShape, normalizeMeta, runPath, runsDir, writeJsonAtomic, type RunAuthorization, type RunMeta } from './store.ts';

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));

function tryRead<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/** Runs de `runs/` utiles à `actionId` : les siens, avec marques, réponses et autorisation de leur suite autorisée. */
export function collectCorrectionSources(actionId: string, dir: string = runsDir()): CorrectionSource[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const metas: RunMeta[] = [];
  for (const name of names) {
    if (!isRunIdShape(name)) continue;
    const meta = tryRead(() => normalizeMeta(readJson(path.join(dir, name, 'meta.json'))));
    if (meta !== null && meta.id === name) metas.push(meta);
  }
  // Autorisation d'un run = celle de sa suite autorisée (ADR-0015) ; la plus récente si plusieurs (ré-autorisation).
  const authorizations = new Map<string, RunAuthorization>();
  for (const meta of metas) {
    if (meta.parentRunId && meta.authorization) authorizations.set(meta.parentRunId, meta.authorization);
  }
  const sources: CorrectionSource[] = [];
  for (const meta of metas) {
    if (meta.actionId !== actionId) continue;
    const marks = tryRead(() => readJson(path.join(dir, meta.id, 'marks.json')));
    if (marks === null) continue;
    const answersFile = path.join(dir, meta.id, ANSWERS_FILE);
    const answers = existsSync(answersFile) ? tryRead(() => readAnswersFile(readJson(answersFile))) : null;
    sources.push({
      id: meta.id, actionId: meta.actionId, status: meta.status, cause: meta.cause, subjectId: meta.subjectId ?? null,
      proposals: meta.proposals ?? null, questions: meta.questions ?? null, marks, answers,
      authorization: authorizations.get(meta.id) ?? null,
    });
  }
  return sources;
}

/**
 * Écrit `runs/<id>/corrections/corrections.json` (ADR-0046) si l'instantané déclare `corrections` et que le run n'a pas
 * de parent ; rien si aucune décision n'est retenue. Lève sur une écriture impossible : l'appelant journalise et lance.
 */
export function writeRunCorrections(id: string, action: Action, parentRunId: string | null, operator: string, now: number = Date.now()): 'written' | 'none' {
  if (action.runner !== 'claude' || parentRunId) return 'none';
  const rule = (action as ClaudeSnapshot).corrections;
  if (rule === undefined || !isRunIdShape(id)) return 'none';
  const file = buildCorrections({
    actionId: action.id, rule, now, operator, sources: collectCorrectionSources(action.id).filter((source) => source.id !== id),
  });
  if (file === null) return 'none';
  const folder = runPath(id, CORRECTIONS_DIR);
  mkdirSync(folder, { recursive: true });
  writeJsonAtomic(path.join(folder, CORRECTIONS_FILE), file);
  return 'written';
}

/**
 * Ligne et dossier à donner au runner (ADR-0046) : fichier du run relu et revalidé, dossier réel (ni lien ni jonction).
 * Absent, illisible, hors forme ou vide : null, et le run part sans corrections.
 */
export function correctionsContextFor(id: string, operator: string): { addDir: string; line: string } | null {
  if (!isRunIdShape(id)) return null;
  const folder = runPath(id, CORRECTIONS_DIR);
  const stat = tryRead(() => lstatSync(folder));
  if (stat === null || !stat.isDirectory() || stat.isSymbolicLink()) return null;
  const file = path.join(folder, CORRECTIONS_FILE);
  const counts = tryRead(() => readCorrectionsCounts(readJson(file)));
  if (counts === null) return null;
  return { addDir: folder, line: correctionsLine(file, counts, operator) };
}
