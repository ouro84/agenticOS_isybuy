// Vues du suivi post-livraison d'un sujet (#159, ADR-0057) : ce que `GET /api/subjects/:id/suivi` et le résumé de
// `GET /api/subjects/:id` rendent. Pur : lit un `FollowupRead` déjà relu et revalidé par `readFollowup`, ne touche à
// aucun fichier. Les écarts viennent du code de l'OS (`computeEcarts`), jamais du modèle.

import { computeEcarts } from '../subjects/followup-stats.ts';
import type { Ecarts } from '../subjects/followup-stats.ts';
import { followedMondays, referenceMondays, stateOf } from '../subjects/followup.ts';
import type { DeliveryState, FollowupRead, Livraison, OtherDelivery, Perimeter, Verdict, Week } from '../subjects/followup.ts';

export interface FollowupView {
  version: { id: string; nom: string; mep: string };
  etat: DeliveryState;
  ouvertLe: string;
  perimetre: Perimeter | null;
  reference: Week[];
  semaines: Week[];
  autresLivraisons: OtherDelivery[];
  resume: string | null;
  dernierReleve: string | null;
  runs: string[];
  attente: { texte: string; runId: string } | null;
  clotureDemandeeLe: string | null;
  bilan: { verdict: Verdict; texte: string; le: string; runId: string } | null;
  ecarts: Ecarts | null;
  /** Run de l'action de suivi en cours pour ce sujet, posé seulement sur une livraison dont la clôture est demandée (un relevé ordinaire n'affiche pas « Bilan en cours »), `null` sinon. */
  closing: { runId: string; status: string } | null;
}

export interface FollowupResponse {
  subjectId: string;
  title: string;
  actionId: string | null;
  livraisons: FollowupView[];
  warnings: string[];
  unreadable: boolean;
}

export interface FollowupSummaryItem {
  versionId: string;
  nom: string;
  mep: string;
  etat: DeliveryState;
  semaines: number;
  resume: string | null;
  dernierSessions: number | null;
  dernierVsRefPct: number | null;
  /** 8 cases de référence puis 12 cases indexées par lundi suivi ; `null` : semaine non relevée. */
  sparkline: (number | null)[];
  verdict: string | null;
  attenteRunId: string | null;
}

/** Ouvertes d'abord par MEP décroissante, puis en attente, puis closes (même ordre). */
const RANK: Record<DeliveryState, number> = { ouvert: 0, attente: 1, clos: 2 };
export function sortedLivraisons(livraisons: Record<string, Livraison>): Livraison[] {
  return Object.values(livraisons).sort((a, b) => {
    const rank = RANK[stateOf(a)] - RANK[stateOf(b)];
    if (rank !== 0) return rank;
    if (a.version.mep !== b.version.mep) return a.version.mep < b.version.mep ? 1 : -1;
    return a.version.id < b.version.id ? -1 : a.version.id > b.version.id ? 1 : 0;
  });
}

export function followupViewOf(livraison: Livraison, closing: FollowupView['closing']): FollowupView {
  const etat = stateOf(livraison);
  return {
    version: { ...livraison.version },
    etat,
    ouvertLe: livraison.ouvertLe,
    perimetre: livraison.perimetre,
    reference: livraison.reference,
    semaines: livraison.semaines,
    autresLivraisons: livraison.autresLivraisons,
    resume: livraison.resume,
    dernierReleve: livraison.dernierReleve,
    runs: livraison.runs,
    attente: livraison.attente,
    clotureDemandeeLe: livraison.clotureDemandeeLe,
    bilan: livraison.bilan,
    ecarts: computeEcarts(livraison),
    closing: etat === 'clos' || livraison.clotureDemandeeLe === null ? null : closing,
  };
}

/** Réponse de `GET /api/subjects/:id/suivi`. Fichier illisible : `unreadable`, aucune livraison, la raison en avertissement. */
export function followupResponse(
  subject: { id: string; title: string }, actionId: string | null, read: FollowupRead, closing: FollowupView['closing'],
): FollowupResponse {
  if (!read.ok) {
    return { subjectId: subject.id, title: subject.title, actionId, livraisons: [], warnings: [`suivi.json illisible : ${read.error}`], unreadable: true };
  }
  return {
    subjectId: subject.id, title: subject.title, actionId,
    livraisons: sortedLivraisons(read.livraisons).map((livraison) => followupViewOf(livraison, closing)),
    warnings: read.warnings, unreadable: false,
  };
}

/** 8 cases de référence puis 12 cases suivies, une par lundi calendaire ; `null` quand la semaine n'est pas relevée. */
export function sparklineOf(livraison: Livraison): (number | null)[] {
  const refByStart = new Map(livraison.reference.map((week) => [week.debut, week.sessions] as const));
  const followedByStart = new Map(livraison.semaines.map((week) => [week.debut, week.sessions] as const));
  const mep = livraison.version.mep;
  return [
    ...referenceMondays(mep).map((day) => refByStart.get(day) ?? null),
    ...followedMondays(mep).map((day) => followedByStart.get(day) ?? null),
  ];
}

/** Résumé de l'encart de la fiche ; `null` sans livraison (pas de suivi.json) ou fichier illisible : la fiche s'ouvre sans encart. */
export function followupSummary(read: FollowupRead): { livraisons: FollowupSummaryItem[] } | null {
  if (!read.ok) return null;
  const sorted = sortedLivraisons(read.livraisons);
  if (sorted.length === 0) return null;
  return {
    livraisons: sorted.map((livraison): FollowupSummaryItem => {
      const ecarts = computeEcarts(livraison);
      const last = livraison.semaines.length > 0 ? livraison.semaines[livraison.semaines.length - 1] : null;
      return {
        versionId: livraison.version.id, nom: livraison.version.nom, mep: livraison.version.mep, etat: stateOf(livraison),
        semaines: livraison.semaines.length, resume: livraison.resume,
        dernierSessions: last === null ? null : last.sessions,
        dernierVsRefPct: ecarts === null ? null : ecarts.sessions.dernierVsRefPct,
        sparkline: sparklineOf(livraison),
        verdict: livraison.bilan === null ? null : livraison.bilan.verdict,
        attenteRunId: livraison.attente === null ? null : livraison.attente.runId,
      };
    }),
  };
}

/** Pastille « Suivi · écart » d'une ligne de la liste des sujets (#131) : la livraison en tête de l'encart, sans courbe. */
export interface FollowupBadge {
  versionId: string;
  nom: string;
  etat: DeliveryState;
  dernierVsRefPct: number | null;
}

/** Pastille de la liste ; `null` sans livraison ou fichier illisible (comme l'encart de la fiche). */
export function followupBadge(read: FollowupRead): FollowupBadge | null {
  const first = followupSummary(read)?.livraisons[0];
  return first === undefined ? null : { versionId: first.versionId, nom: first.nom, etat: first.etat, dernierVsRefPct: first.dernierVsRefPct };
}
