// Filtres de l'historique : état du formulaire, lecture et écriture de l'URL.
import type { RunFilters, RunStatus } from './api.ts';

/** Ordre d'affichage des puces : ce qui demande une action d'abord. */
export const FILTER_STATUSES: RunStatus[] = [
  'A_VALIDER',
  'PANNE',
  'ECHEC',
  'TIMEOUT',
  'ARRETE',
  'INCONNU',
  'PARTIEL',
  'OK',
  'EN_COURS',
];

export interface FilterState {
  q: string;
  action: string;
  status: RunStatus[];
  /** AAAA-MM-JJ, ou chaîne vide. */
  from: string;
  to: string;
}

export const EMPTY_FILTERS: FilterState = { q: '', action: '', status: [], from: '', to: '' };

export type Period = 'all' | '7d' | '30d' | 'custom';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUS_SET = new Set<string>(FILTER_STATUSES);

const cleanDate = (value: string | null): string => {
  const trimmed = (value ?? '').trim();
  return DATE.test(trimmed) ? trimmed : '';
};

export function parseFilters(search: string): FilterState {
  const params = new URLSearchParams(search);
  const wanted = new Set(
    params
      .getAll('status')
      .flatMap((value) => value.split(','))
      .map((value) => value.trim())
      .filter((value) => STATUS_SET.has(value)),
  );
  return {
    q: (params.get('q') ?? '').slice(0, 200),
    action: (params.get('action') ?? '').trim(),
    status: FILTER_STATUSES.filter((status) => wanted.has(status)),
    from: cleanDate(params.get('from')),
    to: cleanDate(params.get('to')),
  };
}

/** Query string canonique (sans « ? »), vide quand aucun filtre n'est actif. */
export function toSearch(filters: FilterState): string {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.action) params.set('action', filters.action);
  if (filters.status.length > 0) params.set('status', filters.status.join(','));
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  return params.toString().replaceAll('%2C', ',');
}

export function toApiFilters(filters: FilterState): RunFilters {
  const api: RunFilters = {};
  if (filters.q) api.q = filters.q;
  if (filters.action) api.action = filters.action;
  if (filters.status.length > 0) api.status = filters.status;
  if (filters.from) api.from = filters.from;
  if (filters.to) api.to = filters.to;
  return api;
}

export const isActive = (filters: FilterState): boolean => toSearch(filters) !== '';

/** Date locale AAAA-MM-JJ, `daysAgo` jours avant aujourd'hui. */
export function localDate(daysAgo: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function periodOf(filters: FilterState): Period {
  if (!filters.from && !filters.to) return 'all';
  if (!filters.to && filters.from === localDate(6)) return '7d';
  if (!filters.to && filters.from === localDate(29)) return '30d';
  return 'custom';
}
