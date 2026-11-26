// Filtres de la liste des sujets (ADR-0033, D76, D94, D114) : état du formulaire, lecture et écriture de l'URL
// (`/sujets?statut=&parcours=&etape=&q=&reprendre=1`), filtrage côté navigateur, texte de la raison « à reprendre ».
// Le serveur calcule `currentStep` et `toResume` ; ici on ne fait que filtrer et mettre en phrase.
import type { ResumeItem, SubjectItem } from './api.ts';

export interface SubjectFilters {
  statut: 'actif' | 'clos' | null;
  parcours: string | null;
  etape: string | null;
  q: string;
  reprendre: boolean;
}

export const EMPTY_SUBJECT_FILTERS: SubjectFilters = { statut: null, parcours: null, etape: null, q: '', reprendre: false };

/** Même motif que `SUBJECT_ID_PATTERN` du serveur (src/registry/schema.ts) : id de sujet, de parcours ou d'étape. */
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_QUERY = 100;
const MARKS = /\p{M}+/gu;

/** Clé de comparaison de la recherche : NFD, diacritiques retirés, minuscules. */
export function searchKey(text: string): string {
  return text.normalize('NFD').replace(MARKS, '').toLowerCase();
}

const cleanId = (value: string | null): string | null => (value !== null && ID_PATTERN.test(value) ? value : null);

/** Lit la query string. Une valeur hors forme est ignorée (et donc retirée à la prochaine écriture), un paramètre inconnu aussi. */
export function parseSubjectFilters(search: string): SubjectFilters {
  const params = new URLSearchParams(search);
  const statut = params.get('statut');
  return {
    statut: statut === 'actif' || statut === 'clos' ? statut : null,
    parcours: cleanId(params.get('parcours')),
    etape: cleanId(params.get('etape')),
    q: (params.get('q') ?? '').trim().slice(0, MAX_QUERY).trim(),
    reprendre: params.get('reprendre') === '1',
  };
}

/** Query string des filtres : chaîne vide, ou `?statut=…&parcours=…&etape=…&q=…&reprendre=1` (paramètres vides absents). */
export function serializeSubjectFilters(filters: SubjectFilters): string {
  const params = new URLSearchParams();
  if (filters.statut !== null) params.set('statut', filters.statut);
  if (filters.parcours !== null) params.set('parcours', filters.parcours);
  if (filters.etape !== null) params.set('etape', filters.etape);
  if (filters.q !== '') params.set('q', filters.q);
  if (filters.reprendre) params.set('reprendre', '1');
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}

/** Sujets qui tiennent tous les filtres, dans l'ordre reçu. La recherche porte sur le titre, l'id ou une clé Jira, champ par champ. */
export function applySubjectFilters(items: readonly SubjectItem[], filters: SubjectFilters): SubjectItem[] {
  const wanted = searchKey(filters.q.trim());
  return items.filter((item) => {
    if (filters.statut !== null && item.status !== filters.statut) return false;
    if (filters.parcours !== null && item.journeyId !== filters.parcours) return false;
    if (filters.etape !== null && item.currentStep?.stepId !== filters.etape) return false;
    // Un serveur plus ancien que le front ne renvoie pas encore `toResume` ni `currentStep` : lecture défensive.
    if (filters.reprendre && (item.toResume ?? []).length === 0) return false;
    if (wanted === '') return true;
    return [item.title, item.id, ...item.jira].some((field) => searchKey(field).includes(wanted));
  });
}

/** Valeur du compteur du bouton « Filtres » : statut, parcours, étape et « à reprendre » ; jamais la recherche (D114). */
export function activeFilterCount(filters: SubjectFilters): number {
  return [filters.statut !== null, filters.parcours !== null, filters.etape !== null, filters.reprendre].filter(Boolean).length;
}

/** Retire un filtre (puce retirable) ; retirer le parcours retire aussi l'étape, qui n'a de sens qu'avec lui. */
export function clearFilter(filters: SubjectFilters, key: 'statut' | 'parcours' | 'etape' | 'reprendre'): SubjectFilters {
  switch (key) {
    case 'statut':
      return { ...filters, statut: null };
    case 'parcours':
      return { ...filters, parcours: null, etape: null };
    case 'etape':
      return { ...filters, etape: null };
    case 'reprendre':
      return { ...filters, reprendre: false };
  }
}

/** Parcours proposés par le panneau : un par id, libellé du registre sinon l'id, dans l'ordre d'apparition. */
export function journeyOptions(items: readonly SubjectItem[]): { id: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const item of items) if (!seen.has(item.journeyId)) seen.set(item.journeyId, item.journey?.label ?? item.journeyId);
  return [...seen].map(([id, label]) => ({ id, label }));
}

/**
 * Étapes proposées après le choix d'un parcours : celles où en sont ses sujets, sans doublon, réduites par le filtre
 * « Statut » (avec `clos`, seulement les étapes de sujets clos). Triées par libellé (`localeCompare('fr')`, id en
 * départage) : l'ordre du parcours n'est pas dans `SubjectItem`, et l'ordre d'apparition suivrait la récence des sujets.
 */
export function stepOptions(items: readonly SubjectItem[], journeyId: string, statut: SubjectFilters['statut'] = null): { id: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const item of items) {
    const step = item.currentStep ?? null;
    if (item.journeyId !== journeyId || step === null) continue;
    if (statut !== null && item.status !== statut) continue;
    if (!seen.has(step.stepId)) seen.set(step.stepId, step.label);
  }
  return [...seen].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, 'fr') || a.id.localeCompare(b.id));
}

const NBSP = ' ';
const count =(n: number, one: string, many: string): string => `${n}${NBSP}${n > 1 ? many : one}`;

/**
 * Raison « à reprendre » écrite sur la ligne d'un sujet (D114), en texte brut : « 3 questions à répondre »,
 * « 2 propositions à valider », « révision à valider », « Recette en échec, sans rejeu » (étape du parcours, sinon action ;
 * « en panne » pour PANNE, « hors délai » pour TIMEOUT). Libellés d'étape et d'action : ceux du registre.
 */
export function resumeText(item: ResumeItem): string {
  switch (item.reason) {
    case 'questions':
      return `${count(item.count, 'question', 'questions')} à répondre`;
    case 'propositions':
      return `${count(item.count, 'proposition', 'propositions')} à valider`;
    case 'revision':
      return 'révision à valider';
    case 'echec': {
      const verdict = item.status === 'PANNE' ? 'en panne' : item.status === 'TIMEOUT' ? 'hors délai' : 'en échec';
      return `${item.stepLabel ?? item.actionLabel} ${verdict}, sans rejeu`;
    }
  }
}
