// Bloc `evenements` d'un compte rendu (issue #46, D285 et D289) : événements que la sonde a relevés et dont chacun peut
// déclencher un run. Donnée NON FIABLE : pur, sans exception ; une entrée invalide est écartée seule, avec un
// avertissement qui dit pourquoi sans recopier la valeur fautive. Les clés JSON sont en français.
// `ref` et `cible` ne servent qu'à composer la clé d'ADR-0050 et les params du gabarit, jamais une consigne.

import { KEY_PATTERN } from '../autonomy/triggers.ts';
import { capWarnings, parseArrayBlock } from './blocks.ts';
import { cut, own, sanitize } from './proposals.ts';

export const MAX_EVENTS = 50;
export const MAX_EVENTS_BLOCK_BYTES = 64 * 1024;
export const EVENT_TYPE_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const EVENT_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;

const KNOWN_FIELDS = ['type', 'ref', 'cible'];

export interface TriggerEvent {
  type: string;
  ref: string;
  cible: string | null;
}

export interface ParsedEvents {
  absent: boolean;
  events: TriggerEvent[];
  error: string | null;
  warnings: string[];
}

/** Clé d'événement `<type>:<ref>` : type et ref au motif de l'événement, clé au motif d'ADR-0050, sinon `null`. */
export function eventKey(type: string, ref: string): string | null {
  if (typeof type !== 'string' || typeof ref !== 'string') return null;
  if (!EVENT_TYPE_PATTERN.test(type) || !EVENT_REF_PATTERN.test(ref)) return null;
  const key = `${type}:${ref}`;
  return KEY_PATTERN.test(key) ? key : null;
}

/** Valeur au motif, `null` si facultative et absente, `undefined` si invalide. */
function field(item: Record<string, unknown>, key: string, pattern: RegExp, required: boolean): string | null | undefined {
  const raw = own(item, key);
  if (raw === undefined || raw === null) return required ? undefined : null;
  if (typeof raw !== 'string' || !pattern.test(raw)) return undefined;
  return raw;
}

/** Extrait et valide le bloc `evenements` d'un compte rendu. Ne lève jamais. */
export function parseEvents(report: string): ParsedEvents {
  try {
    const block = parseArrayBlock(report, 'evenements', { maxBytes: MAX_EVENTS_BLOCK_BYTES, maxItems: MAX_EVENTS });
    const warnings = [...block.warnings];
    if (block.absent || block.error !== null) return { absent: block.absent, events: [], error: block.error, warnings };
    const events: TriggerEvent[] = [];
    const seen = new Set<string>();
    for (const [index, item] of block.items.entries()) {
      const label = `Événement ${index + 1}`;
      for (const k of Object.keys(item)) {
        if (!KNOWN_FIELDS.includes(k)) warnings.push(`${label} : champ « ${cut(sanitize(k, false), 40)} » ignoré.`);
      }
      const type = field(item, 'type', EVENT_TYPE_PATTERN, true);
      if (typeof type !== 'string') { warnings.push(`${label} écarté : type absent ou hors motif (minuscules, chiffres, tiret, 40 caractères).`); continue; }
      const ref = field(item, 'ref', EVENT_REF_PATTERN, true);
      if (typeof ref !== 'string') { warnings.push(`${label} écarté : ref absente ou hors motif (lettres, chiffres, . : _ -, 80 caractères).`); continue; }
      const cible = field(item, 'cible', EVENT_REF_PATTERN, false);
      if (cible === undefined) { warnings.push(`${label} écarté : cible hors motif (lettres, chiffres, . : _ -, 80 caractères).`); continue; }
      const key = eventKey(type, ref);
      if (key === null) { warnings.push(`${label} écarté : clé type:ref hors motif.`); continue; }
      if (seen.has(key)) { warnings.push(`${label} écarté : clé déjà présente, la première est gardée.`); continue; }
      seen.add(key);
      events.push({ type, ref, cible });
    }
    return { absent: false, events, error: null, warnings: capWarnings(warnings) };
  } catch {
    return { absent: false, events: [], error: 'Analyse du bloc evenements impossible.', warnings: [] };
  }
}
