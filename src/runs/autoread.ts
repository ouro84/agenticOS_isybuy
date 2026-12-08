// Lu d'office (#217, ADR-0061) : runs dont le compte rendu n'apprend rien à Arnaud quand tout va bien. Ils sortent de la
// boîte CR, des toasts et du compte des non-lus, sans qu'aucune marque ne soit écrite : la règle se calcule à la
// lecture, sur l'instantané d'action et le statut du meta.json, données synchronisées donc non fiables, qui ne servent
// qu'à l'affichage et à la décision d'un toast, jamais à une ligne de commande.

import type { AutoReadReason } from '../contract/runs.ts';
import { OS_PROVIDER } from '../registry/provider.ts';
import { isQuietTodoRead } from './todo.ts';

export type { AutoReadReason };

/** Issues de départ qui laissent la sonde visible : l'événement est perdu. Un doublon n'en est pas un. */
const FAILED_DEPARTURES: ReadonlySet<unknown> = new Set(['erreur', 'refuse', 'invalide']);

export interface AutoReadInput {
  action: unknown;
  provider: unknown;
  status: string;
  /** Départs d'une sonde déjà revalidés (`readDeclenchements`) : `null` dit un champ présent mais mal formé. */
  declenchements?: readonly { issue: unknown }[] | null;
}

/**
 * Raison du « lu d'office » d'un run final, ou null s'il se lit comme tout run. Les lectures silencieuses gardent leur
 * règle (OK ou PARTIEL, OK seul pour `depots`) ; les sondes, la maintenance de l'OS et les relevés ne le sont qu'en `OK`.
 * Une sonde dont un départ est en `erreur`, `refuse` ou `invalide`, ou dont la trace des départs est illisible, reste
 * visible. Un geste automatique, un run lancé par une sonde ou un run d'un autre fournisseur ne sont jamais lus d'office.
 */
export function autoReadReason(input: AutoReadInput): AutoReadReason | null {
  if (isQuietTodoRead(input.action, input.status)) return 'lecture';
  if (input.status !== 'OK' || typeof input.action !== 'object' || input.action === null) return null;
  const action = input.action as { declenche?: unknown; provides?: unknown };
  if (Array.isArray(action.declenche) && action.declenche.length > 0) {
    if (input.declenchements === null) return null;
    return (input.declenchements ?? []).some((entry) => FAILED_DEPARTURES.has(entry.issue)) ? null : 'sonde';
  }
  if (input.provider === OS_PROVIDER) return 'maintenance';
  if (action.provides === 'releves') return 'releve';
  return null;
}
