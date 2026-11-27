// Verdicts des gestes d'Arnaud (issue #42, ADR-0039, D195 et D221) : quelle marque de qualité un geste laisse-t-il ?
// Pur : aucune lecture de disque. « Tel quel » = Arnaud a suivi la proposition sans y toucher.

import type { Answer } from '../runs/answers.ts';
import { clipText, inList, REFUSAL_MOTIFS } from './mark.ts';
import type { QualityGesture, QualityMark, RefusalMotif } from './mark.ts';

/** Forme minimale d'une question (compatible avec `Question` de `src/runs/questions.ts`). */
export interface AnswerableQuestion { id: string; issue: unknown; recommended: readonly string[]; type: string }

/** Autoriser : tel quel si tout ce qui est accordable est accordé et qu'Arnaud n'ajoute rien. */
export function authorizeMark(i: { allow: readonly number[]; grantable: readonly number[]; note: string }, at: string): QualityMark {
  const texte = clipText(i.note);
  const all = i.grantable.every((n) => i.allow.includes(n));
  if (all && texte === undefined) return { verdict: 'tel-quel', geste: 'autoriser', at };
  return texte === undefined ? { verdict: 'retouche', geste: 'autoriser', at } : { verdict: 'retouche', geste: 'autoriser', texte, at };
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
const blank = (s: string | undefined) => s === undefined || s.trim() === '';

function onRecommendation(answer: Answer | undefined, recommended: readonly string[]): boolean {
  if (answer === undefined || !blank(answer.comment)) return false;
  if (answer.state === 'reco') return true;
  return answer.state === 'answered' && answer.choice !== undefined && sameSet(answer.choice, recommended) && blank(answer.other);
}

/** Répondre : seules les questions sans `issue` et avec une recommandation sont jugées ; aucune → pas de marque. */
export function answersMark(
  i: { questions: readonly AnswerableQuestion[]; answers: Readonly<Record<string, Answer>>; note: string },
  at: string,
): QualityMark | null {
  const judged = i.questions.filter((question) => !question.issue && question.recommended.length > 0);
  if (judged.length === 0) return null;
  const texte = clipText(i.note);
  const commented = Object.values(i.answers).some((answer) => !blank(answer.comment));
  const all = !commented && judged.every((question) => onRecommendation(Object.hasOwn(i.answers, question.id) ? i.answers[question.id] : undefined, question.recommended));
  if (all && texte === undefined) return { verdict: 'tel-quel', geste: 'repondre', at };
  return texte === undefined ? { verdict: 'retouche', geste: 'repondre', at } : { verdict: 'retouche', geste: 'repondre', texte, at };
}

/** Refuser : rejet, sauf le classement d'un A_REPONDRE (hors racine de révision) qui ne juge rien. */
export function refusalMark(i: { status: string; targetRoot: boolean; motif?: RefusalMotif; texte?: string }, at: string): QualityMark | null {
  if (i.status === 'A_REPONDRE' && !i.targetRoot) return null;
  const mark: QualityMark = { verdict: 'rejete', geste: 'refuser', at };
  if (inList(REFUSAL_MOTIFS, i.motif)) mark.motif = i.motif;
  const texte = i.texte === undefined ? undefined : clipText(i.texte);
  if (texte !== undefined) mark.texte = texte;
  return mark;
}

/** Valider une révision : tel quel. */
export const acceptMark = (at: string): QualityMark => ({ verdict: 'tel-quel', geste: 'valider-revision', at });

/** Recette faite (`doneAt`) : tel quel. Classer (`classedAt`) ne laisse aucune marque. */
export const recetteMark = (at: string): QualityMark => ({ verdict: 'tel-quel', geste: 'recette', at });

/** Un geste défait efface la marque qu'il avait laissée. */
export function clearsOnUndo(mark: QualityMark | null, undone: readonly QualityGesture[]): boolean {
  return mark !== null && undone.includes(mark.geste);
}
