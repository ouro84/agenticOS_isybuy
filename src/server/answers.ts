// Lecture et écriture de `reponses.json` d'un run (issue #29). Le serveur en est le seul écrivain (ADR-0010) ; le fichier
// est relu à chaque appel, jamais tenu en mémoire (ADR-0003) et revalidé champ par champ (ADR-0015).

import { readFileSync } from 'node:fs';
import { ANSWERS_FILE, readAnswersFile } from '../runs/answers.ts';
import type { Answer, AnswersFile } from '../runs/answers.ts';
import { isRunIdShape, runPath, writeJsonAtomic } from '../runs/store.ts';

function checkedPath(runId: string): string {
  if (!isRunIdShape(runId)) throw new Error('identifiant de run invalide');
  return runPath(runId, ANSWERS_FILE);
}

/** Fichier de réponses du run ; absent, illisible ou invalide : `null` (jamais d'exception, sauf id mal formé). */
export function loadAnswers(runId: string): AnswersFile | null {
  const file = checkedPath(runId);
  try {
    const text = readFileSync(file, 'utf8');
    return readAnswersFile(JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text));
  } catch {
    return null;
  }
}

function write(runId: string, file: AnswersFile): AnswersFile {
  const target = checkedPath(runId);
  if (readAnswersFile(file) === null) throw new Error('réponses invalides : fichier non écrit');
  writeJsonAtomic(target, file);
  return file;
}

/** Enregistre le brouillon (non envoyé) ; `answers` et `note` sont supposés validés par l'appelant, la forme est revérifiée. */
export function saveDraft(
  runId: string, fingerprint: string, answers: Record<string, Answer>, note: string, now: Date = new Date(),
): AnswersFile {
  return write(runId, {
    schemaVersion: 1, fingerprint, updatedAt: now.toISOString(), sentAt: null, childRunId: null, note, answers,
  });
}

/** Marque le fichier envoyé : réécrit le même contenu avec `sentAt` et le run enfant. */
export function markSent(runId: string, file: AnswersFile, childRunId: string, now: Date = new Date()): AnswersFile {
  return write(runId, { ...file, sentAt: now.toISOString(), childRunId });
}
