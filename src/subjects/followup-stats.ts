// Écarts d'affichage d'un suivi post-livraison (#159, ADR-0057) : calculés par le code de l'OS depuis les chiffres rangés
// dans `suivi.json`, jamais par le modèle. Fonctions pures, sans entrée/sortie : l'écran lit le résultat tel quel.
// Les moyennes ne comptent que les semaines relevées ; un écart sans base (référence absente ou nulle) vaut `null`.

import { followedMondays, referenceMondays } from './followup.ts';
import type { Livraison, Week } from './followup.ts';

/** Écart de tendance : au-delà de ± 10 % de la moyenne de référence, les sessions montent ou baissent. */
export const TREND_THRESHOLD_PCT = 10;

export interface Fig {
  ref: number | null;
  depuisMep: number | null;
  pct: number | null;
  dernier: number | null;
  dernierVsRefPct: number | null;
  dernierVsPrecPct: number | null;
}
export interface FigPts {
  ref: number | null;
  depuisMep: number | null;
  ptsDepuisMep: number | null;
  dernier: number | null;
  dernierVsRefPts: number | null;
  dernierVsPrecPts: number | null;
}
export interface Q { ref: number | null; apres: number | null; pct: number | null }
export interface GestureGap {
  nom: string;
  /** Vrai : geste du périmètre figé à l'ouverture ; faux : geste apparu dans les relevés. */
  spec: boolean;
  ref: number;
  apres: number;
  pct: number | null;
  nouveau: boolean;
  /** 8 semaines de référence puis 12 suivies ; `null` = semaine non relevée. */
  serie: (number | null)[];
}
export interface Ecarts {
  tendance: 'good' | 'bad' | 'flat' | 'none';
  sessions: Fig;
  utilisateurs: Fig;
  part: FigPts;
  clients: { ref: number | null; dernier: number | null };
  qualite: { erreurs: Q; frustration: Q; chargement: Q } | null;
  gestes: GestureGap[];
}

const round1 = (value: number): number => Math.round(value * 10) / 10;
/**
 * Part d'écran (#131) : deux décimales. Une page peu vue pèse 0,02 % à 0,04 % de l'appli ; arrondie au dixième, sa
 * référence tombait à 0 et l'écran affichait « moyenne de référence 0,0 % ».
 */
const round2 = (value: number): number => Math.round(value * 100) / 100;

function mean(values: readonly (number | null)[], round = round1): number | null {
  const kept = values.filter((value): value is number => value !== null);
  return kept.length === 0 ? null : round(kept.reduce((sum, value) => sum + value, 0) / kept.length);
}
/** Écart relatif en %, `null` sans base. */
function pctOf(value: number | null, base: number | null): number | null {
  if (value === null || base === null || base === 0) return null;
  return round1(((value - base) / base) * 100);
}
function diff(value: number | null, base: number | null, round = round1): number | null {
  return value === null || base === null ? null : round(value - base);
}

function figOf(reference: readonly Week[], followed: readonly Week[], pick: (week: Week) => number | null, round = round1): Fig {
  const ref = mean(reference.map(pick), round);
  const depuisMep = mean(followed.map(pick), round);
  const last = followed.length > 0 ? followed[followed.length - 1] : null;
  const dernier = last === null ? null : pick(last);
  const previous = last === null ? null : [...reference, ...followed].find((week) => week.debut === previousMonday(last.debut)) ?? null;
  return {
    ref, depuisMep, pct: pctOf(depuisMep, ref), dernier, dernierVsRefPct: pctOf(dernier, ref),
    dernierVsPrecPct: previous === null ? null : pctOf(dernier, pick(previous)),
  };
}

function previousMonday(monday: string): string {
  const [year, month, day] = monday.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day - 7)).toISOString().slice(0, 10);
}

function quality(reference: readonly Week[], followed: readonly Week[], pick: (week: Week) => number | null): Q {
  const ref = mean(reference.map(pick));
  const apres = mean(followed.map(pick));
  return { ref, apres, pct: pctOf(apres, ref) };
}

/** Écarts d'une livraison ouverte ou close ; `null` pour une livraison en attente (aucun chiffre). */
export function computeEcarts(livraison: Livraison): Ecarts | null {
  if (livraison.perimetre === null) return null;
  const reference = livraison.reference;
  const followed = livraison.semaines;
  const sessions = figOf(reference, followed, (week) => week.sessions);
  const utilisateurs = figOf(reference, followed, (week) => week.utilisateurs);
  const partFig = figOf(reference, followed, (week) => week.part, round2);
  const part: FigPts = {
    ref: partFig.ref, depuisMep: partFig.depuisMep, ptsDepuisMep: diff(partFig.depuisMep, partFig.ref, round2), dernier: partFig.dernier,
    dernierVsRefPts: diff(partFig.dernier, partFig.ref, round2),
    dernierVsPrecPts: ((): number | null => {
      const last = followed.length > 0 ? followed[followed.length - 1] : null;
      if (last === null) return null;
      const previous = [...reference, ...followed].find((week) => week.debut === previousMonday(last.debut));
      return previous === undefined ? null : diff(last.part, previous.part, round2);
    })(),
  };
  const lastWeek = followed.length > 0 ? followed[followed.length - 1] : null;

  let tendance: Ecarts['tendance'] = 'none';
  if (followed.length >= 2 && sessions.ref !== null && sessions.depuisMep !== null) {
    if (sessions.ref === 0) tendance = sessions.depuisMep > 0 ? 'good' : 'flat';
    else {
      const pct = ((sessions.depuisMep - sessions.ref) / sessions.ref) * 100;
      tendance = pct > TREND_THRESHOLD_PCT ? 'good' : pct < -TREND_THRESHOLD_PCT ? 'bad' : 'flat';
    }
  }

  const withQuality = [...reference, ...followed].some((week) => week.qualite !== null);
  const qualite = !withQuality ? null : {
    erreurs: quality(reference, followed, (week) => week.qualite?.erreurs ?? null),
    frustration: quality(reference, followed, (week) => week.qualite?.frustration ?? null),
    chargement: quality(reference, followed, (week) => week.qualite?.chargement_p75_ms ?? null),
  };

  // Gestes : ceux du périmètre d'abord, puis ceux que les relevés ont fait apparaître, dans l'ordre d'apparition.
  const names: { nom: string; spec: boolean }[] = livraison.perimetre.gestes.map((nom) => ({ nom, spec: true }));
  for (const week of [...reference, ...followed]) {
    for (const gesture of week.gestes) if (!names.some((entry) => entry.nom === gesture.nom)) names.push({ nom: gesture.nom, spec: false });
  }
  const refMondays = referenceMondays(livraison.version.mep);
  const followedDays = followedMondays(livraison.version.mep);
  const refByStart = new Map(reference.map((week) => [week.debut, week] as const));
  const followedByStart = new Map(followed.map((week) => [week.debut, week] as const));
  // Semaine non relevée, geste absent de la semaine ou geste masqué (moins de 5) : `null`, que les moyennes ignorent.
  const sessionsOf = (week: Week | undefined, nom: string): number | null => (week === undefined ? null : week.gestes.find((gesture) => gesture.nom === nom)?.sessions ?? null);
  const gestes: GestureGap[] = names.map(({ nom, spec }) => {
    const serie = [...refMondays.map((day) => sessionsOf(refByStart.get(day), nom)), ...followedDays.map((day) => sessionsOf(followedByStart.get(day), nom))];
    const ref = mean(serie.slice(0, refMondays.length)) ?? 0;
    const apres = mean(serie.slice(refMondays.length)) ?? 0;
    return { nom, spec, ref, apres, pct: pctOf(apres, ref), nouveau: ref === 0 && apres > 0, serie };
  });

  return {
    tendance, sessions, utilisateurs, part,
    clients: { ref: mean(reference.map((week) => week.clients)), dernier: lastWeek === null ? null : lastWeek.clients },
    qualite, gestes,
  };
}
