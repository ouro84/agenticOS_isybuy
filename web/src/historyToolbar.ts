// Barre d'outils de l'écran Runs sous 820 px (#101, D204) : ce que dit le bouton « Filtres (n) » et ses puces, sans React
// ni DOM. Le compte et les puces viennent de la même liste : ils ne peuvent pas se contredire, ni contredire l'URL.
import type { ActionRef, RunsSubjectRef } from './api.ts';
import { periodOf } from './filters.ts';
import type { FilterState } from './filters.ts';
import { providerLabel } from './provider.ts';

/** Filtres que le panneau range et que les puces retirent. La recherche et les tuiles de statut ont leur place hors du panneau. */
export type ToolbarFilterKey = 'period' | 'subject' | 'provider' | 'action' | 'unread' | 'auto' | 'maintenance';

export interface ToolbarChip {
  key: ToolbarFilterKey;
  text: string;
}

export interface ToolbarContext {
  /** Sujets lisibles (`RunsSubjectRef`) : donnent son titre à la puce ; sans eux, l'id brut. */
  subjects: readonly RunsSubjectRef[];
  actions: readonly ActionRef[];
}

/** « 2026-11-03 » devient « 03/11 » : l'année se tait, la période est récente. */
const shortDate = (iso: string): string => {
  const [, month, day] = iso.split('-');
  return month && day ? `${day}/${month}` : iso;
};

function periodText(form: FilterState): string {
  switch (periodOf(form)) {
    case '24h':
      return '24 heures';
    case '7d':
      return '7 jours';
    case '30d':
      return '30 jours';
    default:
      if (form.from && form.to) return `du ${shortDate(form.from)} au ${shortDate(form.to)}`;
      return form.from ? `depuis le ${shortDate(form.from)}` : `jusqu’au ${shortDate(form.to)}`;
  }
}

/** Puces des filtres actifs, dans l'ordre du panneau : Période, Sujet, Fournisseur, Action, Non lus, Auto, Maintenance. */
export function activeFilterChips(form: FilterState, { subjects, actions }: ToolbarContext): ToolbarChip[] {
  const chips: ToolbarChip[] = [];
  if (periodOf(form) !== 'all') chips.push({ key: 'period', text: `Période : ${periodText(form)}` });
  if (form.subject !== '') {
    const title = subjects.find((subject) => subject.id === form.subject)?.title;
    chips.push({ key: 'subject', text: `Sujet : ${title ? title : form.subject}` });
  }
  if (form.provider !== '') chips.push({ key: 'provider', text: `Fournisseur : ${providerLabel(form.provider)}` });
  if (form.action !== '') chips.push({ key: 'action', text: `Action : ${actions.find((action) => action.id === form.action)?.label ?? form.action}` });
  if (form.unread) chips.push({ key: 'unread', text: 'Non lus' });
  if (form.auto) chips.push({ key: 'auto', text: 'Auto' });
  if (form.maintenance) chips.push({ key: 'maintenance', text: 'Maintenance affichée' });
  return chips;
}

/** Nombre affiché dans « Filtres (n) » : une période compte pour un ; recherche et tuiles de statut ne comptent pas. */
export function activeFilterCount(form: FilterState): number {
  return (
    (periodOf(form) !== 'all' ? 1 : 0) +
    (form.subject !== '' ? 1 : 0) +
    (form.provider !== '' ? 1 : 0) +
    (form.action !== '' ? 1 : 0) +
    (form.unread ? 1 : 0) +
    (form.auto ? 1 : 0) +
    (form.maintenance ? 1 : 0)
  );
}

/** Changement d'état qui retire un filtre. Dans la vue, la période se retire plutôt par `onPeriod('all')` (elle règle aussi le mode « Dates »). */
export function clearFilterPatch(key: ToolbarFilterKey): Partial<FilterState> {
  switch (key) {
    case 'period':
      return { from: '', to: '', last24h: false };
    case 'subject':
      return { subject: '' };
    case 'provider':
      return { provider: '' };
    case 'action':
      return { action: '' };
    case 'unread':
      return { unread: false };
    case 'auto':
      return { auto: false };
    case 'maintenance':
      return { maintenance: false };
  }
}

/** Le menu du filtre Sujet ne prend Échap que ouvert : fermé, la touche remonte au panneau de la barre compacte, qui se referme. */
export const menuTakesEscape = (key: string, open: boolean): boolean => key === 'Escape' && open;
