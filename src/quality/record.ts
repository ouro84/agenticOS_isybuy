// Enregistrement de la mesure de qualité après les gestes d'Arnaud (issue #42, ADR-0039, D220).
// Des middlewares Hono, posés AVANT chaque route de geste : la route répond, inchangée ; puis, sur une réponse de succès
// seulement, le middleware relit le corps déjà lu (cache de HonoRequest) et la réponse clonée, et écrit la marque. Il ne
// touche jamais `c.res` ; un échec est journalisé (et signalé dans /api/health par MarksStore), jamais renvoyé au client.

import type { MiddlewareHandler } from 'hono';
import type { Question } from '../runs/questions.ts';
import { validateAnswers } from '../runs/answers.ts';
import type { MarksStore } from '../server/marks.ts';
import type { QualityGesture, QualityMark, RefusalMotif } from './mark.ts';
import { acceptMark, answersMark, authorizeMark, recetteMark, refusalMark } from './verdicts.ts';

export interface QualityRecorderDeps {
  marks: Pick<MarksStore, 'recordQuality' | 'clearQuality'>;
  /** Run de l'index (dossier et statut) ; null s'il n'existe plus. Jamais d'écriture. */
  runOf: (id: string) => { folder: string; status: string } | null;
  /** Propositions du parent, recalculées : empreinte et numéros accordables. */
  proposalsOf: (id: string) => { fingerprint: string; grantable: number[] } | null;
  /** Questions servies (celles que la saisie a vues), sans celles qu'un envoi a traitées. */
  questionsOf: (id: string) => readonly Question[] | null;
  isTargetRoot: (id: string) => boolean;
  /** Marques du run telles que l'index les tient (lecture seule) : base de la vérification au moment d'écrire. */
  marksOf?: (id: string) => Record<string, unknown> | null;
  /** Exécute l'écriture après la réponse ; `setImmediate` par défaut, injectable pour les tests. */
  defer?: (task: () => void) => void;
  now: () => number;
  log: (message: string) => void;
  /** Mesure perdue avant l'écriture : signalée dans /api/health (`qualite:<id>`). Facultatif (doubles de test). */
  report?: (id: string, message: string) => void;
}

export type QualityMiddlewareName = 'authorize' | 'answer' | 'decision' | 'decisionUndo' | 'recette' | 'recetteUndo';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

interface Gesture {
  method: 'POST' | 'DELETE';
  status: 200 | 202;
  /** Rend la marque à poser, `undefined` pour retirer celle des gestes défaits, `null` pour ne rien faire. */
  act: (input: { id: string; folder: string; body: Record<string, unknown>; reply: Record<string, unknown>; deps: QualityRecorderDeps }) => QualityMark | null | readonly QualityGesture[];
  /** La base est-elle toujours celle de la réponse ? Sinon une requête plus récente est passée : on n'écrit rien. Absent : toujours vrai. */
  current?: (marks: Record<string, unknown>, reply: Record<string, unknown>) => boolean;
}

const field = (marks: Record<string, unknown>, key: string): Record<string, unknown> | null => (isRecord(marks[key]) ? marks[key] : null);

const iso = (deps: QualityRecorderDeps) => new Date(deps.now()).toISOString();

const GESTURES: Record<QualityMiddlewareName, Gesture> = {
  authorize: {
    method: 'POST', status: 202,
    act: ({ id, body, deps }) => {
      const proposals = deps.proposalsOf(id);
      if (proposals === null || body.expect !== proposals.fingerprint) {
        throw new Error(`propositions changées depuis l’autorisation (${id})`);
      }
      const allow = Array.isArray(body.allow) ? body.allow.filter((n): n is number => typeof n === 'number') : [];
      return authorizeMark({ allow, grantable: proposals.grantable, note: typeof body.note === 'string' ? body.note : '' }, iso(deps));
    },
  },
  answer: {
    method: 'POST', status: 202,
    act: ({ id, body, deps }) => {
      const questions = deps.questionsOf(id);
      if (questions === null) throw new Error(`questions servies introuvables (${id})`);
      const valid = validateAnswers(questions, body.answers);
      if (!valid.ok) throw new Error(`réponses relues invalides (${valid.reason})`);
      return answersMark({ questions, answers: valid.answers, note: typeof body.note === 'string' ? body.note : '' }, iso(deps));
    },
  },
  decision: {
    method: 'POST', status: 200,
    act: ({ id, folder, body, reply, deps }) => {
      const decision = reply.decision;
      if (!isRecord(decision) || typeof decision.at !== 'string') return null;
      if (decision.outcome === 'accepted') return acceptMark(decision.at);
      if (decision.outcome !== 'refused') return null;
      const status = deps.runOf(id)?.status ?? '';
      return refusalMark({
        status, targetRoot: deps.isTargetRoot(folder),
        ...(typeof body.motif === 'string' && { motif: body.motif as RefusalMotif }),
        ...(typeof body.texte === 'string' && { texte: body.texte }),
      }, decision.at);
    },
    current: (marks, reply) => {
      const posted = field(reply, 'decision');
      const now = field(marks, 'decision');
      return posted !== null && now !== null && now.outcome === posted.outcome && now.at === posted.at;
    },
  },
  decisionUndo: {
    method: 'DELETE', status: 200,
    act: ({ reply }) => (reply.decision === null ? ['refuser', 'valider-revision'] : null),
    current: (marks) => field(marks, 'decision') === null,
  },
  recette: {
    method: 'POST', status: 200,
    act: ({ reply }) => {
      const recette = reply.recette;
      if (!isRecord(recette)) return null;
      if (typeof recette.doneAt === 'string') return recetteMark(recette.doneAt);
      // « Classer » après « Recette faite », sans Annuler : la marque tel-quel de la recette ne dit plus rien.
      return typeof recette.classedAt === 'string' ? ['recette'] : null;
    },
    current: (marks, reply) => {
      const posted = field(reply, 'recette');
      const now = field(marks, 'recette');
      if (posted === null || now === null) return false;
      return typeof posted.doneAt === 'string' ? now.doneAt === posted.doneAt : typeof posted.classedAt === 'string' && now.classedAt === posted.classedAt;
    },
  },
  recetteUndo: {
    method: 'DELETE', status: 200,
    act: ({ reply }) => (reply.recette === null ? ['recette'] : null),
    current: (marks) => field(marks, 'recette') === null,
  },
};

function middlewareOf(name: QualityMiddlewareName, deps: QualityRecorderDeps): MiddlewareHandler {
  const gesture = GESTURES[name];
  const lost = (id: string, error: unknown) => {
    const message = `mesure de qualité non enregistrée : ${messageOf(error)}`;
    try {
      deps.log(message);
      deps.report?.(id, message);
    } catch {
      // Un journal qui lève ne change rien à la réponse.
    }
  };
  return async (c, next) => {
    await next(); // la route répond, inchangée
    const id = c.req.param('id') ?? '';
    let write: (() => void) | null = null;
    try {
      if (c.req.method !== gesture.method || c.res.status !== gesture.status) return;
      const run = deps.runOf(id);
      if (run === null) return;
      let body: Record<string, unknown> = {};
      if (gesture.method === 'POST') {
        const parsed: unknown = JSON.parse(new TextDecoder().decode(await c.req.arrayBuffer())); // cache de HonoRequest
        if (!isRecord(parsed)) return;
        body = parsed;
      }
      const replied: unknown = await c.res.clone().json(); // jamais c.res lui-même
      if (!isRecord(replied)) return;
      const outcome = gesture.act({ id, folder: run.folder, body, reply: replied, deps });
      if (outcome === null) return;
      write = () => {
        // Une requête plus récente est passée entre la réponse et cette écriture : sa marque l'emporte, rien n'est écrit.
        const marks = deps.marksOf?.(run.folder);
        if (gesture.current && marks !== undefined && !gesture.current(marks ?? {}, replied)) {
          deps.log(`mesure de qualité non écrite : ${id} a changé depuis la réponse`);
          return;
        }
        const result = Array.isArray(outcome)
          ? deps.marks.clearQuality(run.folder, outcome as readonly QualityGesture[])
          : deps.marks.recordQuality(run.folder, outcome as QualityMark);
        if (!result.ok) deps.log(`mesure de qualité non enregistrée : ${result.error}`);
      };
    } catch (error) {
      lost(id, error);
      return;
    }
    // La marque est calculée ; l'écriture part APRÈS la réponse (une tentative, jamais d'attente dans la requête).
    const pending = write;
    if (pending !== null) {
      (deps.defer ?? setImmediate)(() => {
        try {
          pending();
        } catch (error) {
          lost(id, error);
        }
      });
    }
  };
}

export function qualityMiddlewares(deps: QualityRecorderDeps): Record<QualityMiddlewareName, MiddlewareHandler> {
  return {
    authorize: middlewareOf('authorize', deps), answer: middlewareOf('answer', deps), decision: middlewareOf('decision', deps),
    decisionUndo: middlewareOf('decisionUndo', deps), recette: middlewareOf('recette', deps), recetteUndo: middlewareOf('recetteUndo', deps),
  };
}
