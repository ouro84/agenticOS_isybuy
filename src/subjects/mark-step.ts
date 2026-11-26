// Marquage d'une étape d'un sujet (ADR-0032, § « La commande `agenticos sujet marquer` ») : seul écrivain de
// `<subjectsDir>/<id>/etapes.json` (ADR-0010). Les contrôles se font dans l'ordre de l'ADR ; rien n'est écrit au
// premier refus. La section critique (relecture, modification, écriture atomique) tient le verrou nommé `subjects`.

import path from 'node:path';
import { SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import { acquireQueueLock, LockTimeoutError } from '../runs/lock.ts';
import { writeTextAtomic } from '../runs/store.ts';
import { MAX_STEP_MARKS, readStepMarks, serializeStepMarks, shown as markShown, STEP_MARKS_FILE } from './marks.ts';
import type { StepMark, StepMarkState } from './marks.ts';
import { isReservedName, readSubject, subjectsDir } from './store.ts';

/** Attente du verrou des sujets : l'écriture dure quelques millisecondes (ADR-0032). */
export const SUBJECTS_LOCK_WAIT_MS = 5_000;
const REFUSAL = 'Marquage impossible : ';

export interface MarkStepInput {
  id: string;
  stepId: string;
  /** `null` : annuler la marque. */
  state: StepMarkState | null;
  /** Vrai si le parcours existe au registre et contient l'étape. */
  journeyHas: (journeyId: string, stepId: string) => boolean;
  dir?: string;
  now?: () => Date;
  lockWaitMs?: number;
}
export type MarkStepResult = { ok: true; mark: StepMark | null } | { ok: false; code: 1 | 2; message: string };

const refuse = (message: string): MarkStepResult => ({ ok: false, code: 2, message: `${REFUSAL}${message}` });
const shown = (value: string) => markShown(value, 80);

export async function markStep(input: MarkStepInput): Promise<MarkStepResult> {
  const dir = input.dir ?? subjectsDir();
  const { id, stepId, state } = input;
  // 1. formes
  if (typeof id !== 'string' || !SUBJECT_ID_PATTERN.test(id) || isReservedName(id)) return refuse(`id de sujet invalide : ${shown(String(id))}`);
  if (typeof stepId !== 'string' || !SUBJECT_ID_PATTERN.test(stepId)) return refuse(`id d'étape invalide : ${shown(String(stepId))}`);
  if (state !== null && state !== 'fait' && state !== 'sans-objet') return refuse('état attendu : fait ou sans-objet');
  // 2. sujet lisible
  const read = readSubject(id, dir);
  if (read === null) return refuse(`sujet introuvable : ${id}`);
  if (!read.ok) return refuse(`sujet illisible : ${id} (${read.error})`);
  // 3. sujet actif
  if (read.subject.status !== 'actif') return refuse(`le sujet ${id} est clos, ses marques sont figées`);
  // 4. parcours connu, étape dans ce parcours
  if (!input.journeyHas(read.subject.journeyId, stepId)) {
    return refuse(`étape ${shown(stepId)} absente du parcours ${shown(read.subject.journeyId)} (parcours inconnu du registre ou étape inexistante)`);
  }
  // 5. sous le verrou des sujets
  let lock;
  try {
    lock = await acquireQueueLock({ name: 'subjects', lockDir: dir, waitMs: input.lockWaitMs ?? SUBJECTS_LOCK_WAIT_MS });
  } catch (error) {
    if (error instanceof LockTimeoutError) return { ok: false, code: 1, message: `${REFUSAL}${error.message}` };
    throw error;
  }
  try {
    const current = readStepMarks(id, dir);
    if (!current.ok) return refuse(`${STEP_MARKS_FILE} inutilisable (${current.error}), à corriger ou supprimer à la main`);
    const marks = { ...current.marks };
    if (state === null) {
      if (!Object.hasOwn(marks, stepId)) return { ok: true, mark: null };
      delete marks[stepId];
    } else {
      if (!Object.hasOwn(marks, stepId) && Object.keys(marks).length >= MAX_STEP_MARKS) return refuse(`${MAX_STEP_MARKS} marques au plus par sujet`);
      marks[stepId] = { state, at: (input.now ?? (() => new Date()))().toISOString() };
    }
    try {
      writeTextAtomic(path.join(dir, id, STEP_MARKS_FILE), serializeStepMarks(marks));
    } catch (error) {
      return { ok: false, code: 1, message: `${REFUSAL}écriture impossible (${(error as NodeJS.ErrnoException).code ?? 'erreur'})` };
    }
    return { ok: true, mark: state === null ? null : marks[stepId] };
  } finally {
    lock.release();
  }
}
