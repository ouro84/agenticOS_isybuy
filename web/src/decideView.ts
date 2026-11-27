// Écran « À décider » (#41, ADR-0038) : logique pure de la vue, sans React. Groupes, retard, titre d'une ligne,
// sélection, déplacement J et K. Les règles de fond (gestes, ordre des groupes) restent dans decideModel.ts et decideApi.ts.

import { DECIDE_ORDER } from './decideApi.ts';
import type { DecideItem, DecideKind } from './decideApi.ts';
import { isOverdue } from './decideModel.ts';

export const GROUP_TITLES: Record<DecideKind, string> = {
  question: 'Questions',
  proposition: 'Propositions',
  revision: 'Révisions à valider',
  recette: 'Recettes',
};

const NBSP = ' ';
const DAY_MS = 86_400_000;

export interface DecideGroup {
  kind: DecideKind;
  title: string;
  items: DecideItem[];
}

/** Groupes dans l'ordre de `DECIDE_ORDER`, plus ancien d'abord ; un groupe vide est omis ; `hidden` : ids de run déjà décidés. */
export function groupQueue(items: readonly DecideItem[], hidden: ReadonlySet<string> = new Set()): DecideGroup[] {
  const groups: DecideGroup[] = [];
  for (const kind of DECIDE_ORDER) {
    const inGroup = items
      .filter((it) => it.kind === kind && !hidden.has(it.run.id))
      .sort((a, b) => Date.parse(a.waitingSince) - Date.parse(b.waitingSince));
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

/** Puce de nature de la ligne : « 4 questions », « 3 propositions » ; rien pour une révision ou une recette. */
export function kindChip(item: DecideItem): string | null {
  if (item.kind === 'question' && item.questions) return `${item.questions.total}${NBSP}${item.questions.total > 1 ? 'questions' : 'question'}`;
  if (item.kind === 'proposition' && item.proposals) return `${item.proposals.total}${NBSP}${item.proposals.total > 1 ? 'propositions' : 'proposition'}`;
  return null;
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

/** Id du run demandé par `?run=<id>` ; null sans paramètre. */
export function runParam(search: string): string | null {
  const id = new URLSearchParams(search).get('run');
  return id !== null && id !== '' ? id : null;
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
