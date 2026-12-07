// Lecture et écriture de `reponses.json` d'un run (issue #29). Le serveur en est le seul écrivain (ADR-0010) ; le fichier
// est relu à chaque appel, jamais tenu en mémoire (ADR-0003) et revalidé champ par champ (ADR-0015).

import { existsSync, readFileSync } from 'node:fs';
import { ANSWERS_FILE, carriedSends, readAnswersFile } from '../runs/answers.ts';
import type { Answer, AnswersFile } from '../runs/answers.ts';
import { isRunIdShape, runPath, writeJsonAtomic } from '../runs/store.ts';
import { stripBom } from '../util/guards.ts';

function checkedPath(runId: string): string {
  if (!isRunIdShape(runId)) throw new Error('identifiant de run invalide');
  return runPath(runId, ANSWERS_FILE);
}

/** Fichier de réponses du run ; absent, illisible ou invalide : `null` (jamais d'exception, sauf id mal formé). */
export function loadAnswers(runId: string): AnswersFile | null {
  const file = checkedPath(runId);
  try {
    const text = readFileSync(file, 'utf8');
    return readAnswersFile(JSON.parse(stripBom(text)));
  } catch {
    return null;
  }
}

/** `reponses.json` existe sans être lisible ni valide (M8) : l'envoi vers une autre action est refusé, comme par le CLI. */
export function answersUnreadable(runId: string): boolean {
  return existsSync(checkedPath(runId)) && loadAnswers(runId) === null;
}

function write(runId: string, file: AnswersFile): AnswersFile {
  const target = checkedPath(runId);
  if (readAnswersFile(file) === null) throw new Error('réponses invalides : fichier non écrit');
  writeJsonAtomic(target, file);
  return file;
}

/** Ajoute à `file` les envois antérieurs gardés (champ omis s'il n'y en a aucun). */
function withSends(file: AnswersFile, sends: AnswersFile['previousSends']): AnswersFile {
  const { previousSends: _ignored, ...rest } = file;
  return sends === undefined ? rest : { ...rest, previousSends: sends };
}

/**
 * Enregistre le brouillon (non envoyé) ; `answers` et `note` sont supposés validés par l'appelant, la forme est revérifiée.
 * Un fichier déjà envoyé (suite finie en ECHEC, TIMEOUT ou ARRETE, seul cas où le PUT passe) garde la trace de cet envoi
 * dans `previousSends` avant que `sentAt` et `childRunId` repassent à null.
 */
export function saveDraft(
  runId: string, fingerprint: string, answers: Record<string, Answer>, note: string, now: Date = new Date(),
): AnswersFile {
  return write(runId, withSends({
    schemaVersion: 1, fingerprint, updatedAt: now.toISOString(), sentAt: null, childRunId: null, note, answers,
  }, carriedSends(loadAnswers(runId))));
}

/**
 * Marque le fichier envoyé : réécrit le contenu avec `sentAt` et le run enfant. Les envois antérieurs viennent du fichier
 * sur disque (jamais de `file`), avec son envoi courant s'il en porte un (renvoi sans brouillon intermédiaire).
 */
export function markSent(runId: string, file: AnswersFile, childRunId: string, now: Date = new Date()): AnswersFile {
  return write(runId, withSends({ ...file, sentAt: now.toISOString(), childRunId }, carriedSends(loadAnswers(runId))));
}
