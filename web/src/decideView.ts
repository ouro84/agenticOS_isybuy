// Écran « À décider » (#41, ADR-0038) : logique pure de la vue, sans React. Groupes, retard, titre d'une ligne,
// sélection, déplacement J et K. Les règles de fond (gestes, ordre des groupes) restent dans decideModel.ts et decideApi.ts.

import { DECIDE_ORDER } from './decideApi.ts';
import { piecesChip } from './piecesModel.ts';
import type { DecideItem, DecideKind } from './decideApi.ts';
import { isOverdue } from './decideModel.ts';
import { triggerSource } from './historyRow.ts';
import type { Gesture } from './decideModel.ts';

export const GROUP_TITLES: Record<DecideKind, string> = {
  question: 'Questions',
  proposition: 'Propositions',
  revision: 'Révisions à valider',
  recette: 'Recettes',
  pieces: 'Pièces à trier',
  brouillon: 'Brouillons',
};

const NBSP = ' ';
const DAY_MS = 86_400_000;

export interface DecideGroup {
  kind: DecideKind;
  title: string;
  items: DecideItem[];
}

/** Jour local d'une date, AAAA-MM-JJ. */
export const localDayOf = (date: Date): string =>
  `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Date locale (minuit) d'une échéance AAAA-MM-JJ ; null si le format ou le calendrier ne tient pas (la valeur vient du serveur, relue). */
function dayOf(value: string | null | undefined): Date | null {
  const match = typeof value === 'string' && value.length === 10 ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

const shortDate = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const longDate = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

/** Date abrégée d'une échéance (« mar. 8 déc. ») ; null si illisible. */
export function echeanceShort(echeance: string | null | undefined): string | null {
  const date = dayOf(echeance);
  return date ? shortDate.format(date) : null;
}

export interface EcheanceLabel {
  /** Texte de la puce ; pour une échéance passée, la date seule (« passée » vient après, en `.dech__past`). */
  text: string;
  /** Nom accessible de la puce. */
  name: string;
  when: 'today' | 'tomorrow' | 'future' | 'past';
}

/** Libellé de la puce d'échéance, calculé avec le jour local `today` (AAAA-MM-JJ) ; null sans échéance lisible (D323, D324). */
export function echeanceLabel(echeance: string | null | undefined, today: string): EcheanceLabel | null {
  const date = dayOf(echeance);
  const now = dayOf(today);
  if (!date || !now) return null;
  const diff = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY_MS);
  if (diff === 0) return { text: "pour aujourd'hui", name: "échéance : aujourd'hui", when: 'today' };
  if (diff === 1) return { text: 'pour demain', name: 'échéance : demain', when: 'tomorrow' };
  if (diff > 1) return { text: `pour le ${shortDate.format(date)}`, name: `échéance : ${longDate.format(date)}`, when: 'future' };
  return { text: shortDate.format(date), name: `échéance passée : ${longDate.format(date)}`, when: 'past' };
}

/**
 * Groupes dans l'ordre de `DECIDE_ORDER`, plus ancien d'abord ; un groupe vide est omis ; `hidden` : ids de run déjà décidés.
 * Groupe brouillon seulement (D324, comme le serveur) : échéances du jour `today` ou à venir (la plus proche d'abord), puis
 * sans échéance, puis échéances passées (la plus ancienne d'abord).
 */
export function groupQueue(items: readonly DecideItem[], hidden: ReadonlySet<string> = new Set(), today: string = localDayOf(new Date())): DecideGroup[] {
  const groups: DecideGroup[] = [];
  const byAge = (a: DecideItem, b: DecideItem) => Date.parse(a.waitingSince) - Date.parse(b.waitingSince);
  const band = (it: DecideItem) => {
    const day = dayOf(it.echeance) ? it.echeance! : null;
    return day === null ? 1 : day >= today ? 0 : 2;
  };
  for (const kind of DECIDE_ORDER) {
    const inGroup = items.filter((it) => it.kind === kind && !hidden.has(it.run.id));
    inGroup.sort(
      kind === 'brouillon'
        ? (a, b) => band(a) - band(b) || (band(a) !== 1 && a.echeance !== b.echeance ? (a.echeance! < b.echeance! ? -1 : 1) : 0) || byAge(a, b)
        : byAge,
    );
    if (inGroup.length > 0) groups.push({ kind, title: GROUP_TITLES[kind], items: inGroup });
  }
  return groups;
}

/** Liste à plat dans l'ordre affiché (celui de J et K, et celui de `nextOpen`). */
export const flatten = (groups: readonly DecideGroup[]): DecideItem[] => groups.flatMap((g) => g.items);

/** Jours de retard à afficher (« en retard depuis n jours ») ; null si l'élément n'est pas en retard. */
export function lateDays(item: DecideItem, now: number, oubliJours: number): number | null {
  if (!isOverdue(item, now, oubliJours)) return null;
  return Math.max(1, Math.floor((now - Date.parse(item.waitingSince)) / DAY_MS));
}

export const lateLabel = (days: number): string => `en retard depuis ${days}${NBSP}${days > 1 ? 'jours' : 'jour'}`;

/** « 9 à décider · 3 en retard » : le nombre d'éléments et celui des éléments en retard. */
export function headCounts(items: readonly DecideItem[], now: number, oubliJours: number): { total: number; late: number } {
  return { total: items.length, late: items.filter((it) => isOverdue(it, now, oubliJours)).length };
}

/** Titre d'une ligne : paramètre principal du run s'il y en a un, sinon le nom de l'action. */
export function itemTitle(item: DecideItem): { title: string; action: string | null } {
  const value = item.run.paramPreview?.value.trim();
  return value ? { title: value, action: item.run.label } : { title: item.run.label, action: null };
}

/** Puce de nature de la ligne : « 4 questions », « 3 propositions », « 5 pièces · 3 sujets » ; rien pour une révision ou une recette. */
export function kindChip(item: DecideItem): string | null {
  if (item.kind === 'question' && item.questions) return `${item.questions.total}${NBSP}${item.questions.total > 1 ? 'questions' : 'question'}`;
  if (item.kind === 'proposition' && item.proposals) return `${item.proposals.total}${NBSP}${item.proposals.total > 1 ? 'propositions' : 'proposition'}`;
  if (item.kind === 'pieces' && item.pieces) return piecesChip(item.pieces);
  return null;
}

/**
 * Marque « Lancé par » d'une ligne (#46, ADR-0052) : la source du déclencheur (« sonde-jira »), jamais la clé d'événement ;
 * « auto » quand le run est parti d'un déclencheur sans source lisible ; null pour un run manuel, planifié ou d'une suite.
 */
export function launchedMark(item: DecideItem): string | null {
  if (item.run.automatic !== 'declencheur') return null;
  return triggerSource(item.run.automaticSource) ?? 'auto';
}

/** État de la case d'un groupe : aucun, quelques-uns, tous les éléments cochés. */
export function checkState(items: readonly DecideItem[], checked: ReadonlySet<string>): 'none' | 'some' | 'all' {
  const n = items.filter((it) => checked.has(it.run.id)).length;
  return n === 0 ? 'none' : n === items.length ? 'all' : 'some';
}

/** Coche ou décoche tout un groupe. */
export function toggleGroup(items: readonly DecideItem[], checked: ReadonlySet<string>): Set<string> {
  const next = new Set(checked);
  const all = checkState(items, checked) === 'all';
  for (const it of items) {
    if (all) next.delete(it.run.id);
    else next.add(it.run.id);
  }
  return next;
}

/** Éléments cochés encore présents, dans l'ordre affiché. */
export const selectedItems = (items: readonly DecideItem[], checked: ReadonlySet<string>): DecideItem[] =>
  items.filter((it) => checked.has(it.run.id));

/** J (+1) et K (-1) : id de l'élément voisin ; sans élément ouvert, J prend le premier et K le dernier ; aux bords, on reste. */
export function neighbour(items: readonly DecideItem[], currentId: string | null, delta: 1 | -1): string | null {
  if (items.length === 0) return null;
  const i = currentId === null ? -1 : items.findIndex((it) => it.run.id === currentId);
  if (i < 0) return (delta === 1 ? items[0] : items[items.length - 1])?.run.id ?? null;
  return items[Math.min(items.length - 1, Math.max(0, i + delta))]?.run.id ?? null;
}

/**
 * Élément voisin après le retrait de `removed` (ids de run) : le premier non retiré après le premier retiré, sinon le
 * dernier non retiré avant lui, sinon null. Sert au focus et à l'élément ouvert après une décision ou un lot.
 */
export function nextAfter(items: readonly DecideItem[], removed: ReadonlySet<string>): string | null {
  const first = items.findIndex((it) => removed.has(it.run.id));
  if (first < 0) return null;
  const after = items.slice(first + 1).find((it) => !removed.has(it.run.id));
  if (after) return after.run.id;
  return items.slice(0, first).reverse().find((it) => !removed.has(it.run.id))?.run.id ?? null;
}

/** Ids dont l'aperçu a été vu : seule une ouverture par geste (clic, J ou K, lien profond) compte, pas l'ouverture automatique. */
export function viewedAfterOpen(seen: ReadonlySet<string>, id: string, source: 'user' | 'auto'): ReadonlySet<string> {
  return source === 'user' ? new Set(seen).add(id) : seen;
}

/** Cible d'une saisie de texte, donc touches J et K laissées au champ ; une case, un radio ou un bouton les laissent passer. */
export function typingTarget(el: { tag: string; type: string | null; editable: boolean }): boolean {
  if (el.editable) return true;
  if (el.tag === 'textarea' || el.tag === 'select') return true;
  if (el.tag === 'input') return !['checkbox', 'radio', 'button', 'submit', 'reset'].includes((el.type ?? 'text').toLowerCase());
  return false;
}

/** Ce que l'écran retient d'une décision prise sur place : le texte de la trace et son annulation. */
export interface DecidedInfo {
  verb: string;
  /** Route de l'annulation : DELETE `decision`, `recette` ou `brouillon` ; null quand le geste ne s'annule pas. */
  cancel: 'decision' | 'recette' | 'brouillon' | null;
  /** Une suite a été lancée : « Voir la suite ». */
  follow: boolean;
}

/** Gestes d'un élément, chacun avec sa trace : un envoi de réponses lance une suite, un classement s'annule et n'en lance pas. */
export type DecideEvent =
  | 'questions-sent'
  | 'questions-classified'
  | 'authorized'
  | 'refused'
  | 'revision-classified'
  | 'revision-validated'
  | 'recette-classified'
  | 'recette-done'
  | 'pieces-decided'
  | 'brouillon-classified'
  | 'brouillon-read';

const DECIDED: Record<DecideEvent, DecidedInfo> = {
  'questions-sent': { verb: 'Questions traitées', cancel: null, follow: true },
  'questions-classified': { verb: 'Questions classées', cancel: 'decision', follow: false },
  authorized: { verb: 'Autorisée', cancel: null, follow: true },
  refused: { verb: 'Refusée', cancel: 'decision', follow: false },
  'revision-classified': { verb: 'Révision classée', cancel: 'decision', follow: false },
  'revision-validated': { verb: 'Révision validée', cancel: 'decision', follow: false },
  'recette-classified': { verb: 'Recette classée', cancel: 'recette', follow: false },
  'recette-done': { verb: 'Recette faite', cancel: 'recette', follow: false },
  // Un lien écarté ne se rouvre pas (D302) et un lien joint se retire à la main : aucun geste d'annulation.
  'pieces-decided': { verb: 'Pièces tranchées', cancel: null, follow: false },
  'brouillon-classified': { verb: 'Brouillon classé', cancel: 'brouillon', follow: false },
  'brouillon-read': { verb: 'Brouillon relu', cancel: 'brouillon', follow: false },
};

/** Trace et annulation d'un geste pris sur place (revue finale de #41 : le classement de questions ne passe plus pour un envoi). */
export const decidedInfo = (event: DecideEvent): DecidedInfo => ({ ...DECIDED[event] });

/**
 * Élément visé par un lien profond `/runs?view=a-decider&run=<id>` : l'id du run affiché, ou celui qui reçoit le geste (`decideOn`,
 * la racine d'une révision). Rend l'id du run affiché, ou null quand rien dans la file ne correspond.
 */
export function findWanted(items: readonly DecideItem[], id: string): string | null {
  return (items.find((it) => it.run.id === id) ?? items.find((it) => it.decideOn === id))?.run.id ?? null;
}

/** Bouton de geste de la barre de sélection qui arme le récapitulatif : le focus lui revient à la fermeture. */
export const gestureButtonSelector = (gesture: Gesture): string => `[data-gesture="${gesture}"]`;
