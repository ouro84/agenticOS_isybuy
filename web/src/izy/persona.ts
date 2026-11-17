// Répliques d'iZy côté client (M4, lot G) : lecture de GET /api/persona et tirage d'une réplique pour un événement.
//
// Règles (plan M4, section 1, et en-tête de persona.yaml) :
//   - banque glados tirée avec la probabilité `part_glados` (celle de l'événement, sinon celle des réglages), quand
//     l'événement en a une ; `cr_oublie` au-delà de 7 jours tire toujours dans glados (décision D10) ;
//   - variables substituées depuis `formatVars` (signals.ts) ; une réplique dont une variable vaut null, ou manque,
//     est écartée de ce tirage ; s'il n'en reste aucune dans la banque glados, on retombe sur jarvis ; s'il n'en
//     reste aucune du tout, iZy se tait (null) ;
//   - tirage sans répétition immédiate : un sac par couple (événement, banque), permutation aléatoire ; chaque tirage
//     prend la première réplique utilisable ; sac épuisé → nouvelle permutation dont la première réplique diffère
//     de la dernière tirée ; les sacs sont remis à zéro quand persona.yaml change (empreinte différente).
// L'aléa est injectable (`random`) : `test/izy-persona.test.ts` tourne sans DOM ni réseau.
import type { PersonaEvent } from './state.ts';

export interface PersonaSettings {
  part_glados: number;
  panne_heures: number;
  oubli_jours: number;
  inactivite_minutes: number;
}

export interface PersonaEventBanks {
  jarvis: string[];
  glados?: string[];
  part_glados?: number;
}

export interface PersonaIssue {
  file: string;
  line: number;
  field?: string;
  message: string;
  level: 'error' | 'warning';
}

/** Corps de GET /api/persona (copie du contrat de `src/server/persona.ts` : le front n'importe rien de src/). */
export interface PersonaPayload {
  version: number;
  nom: string;
  reglages: PersonaSettings;
  evenements: Partial<Record<PersonaEvent, PersonaEventBanks>>;
  erreurs: PersonaIssue[];
  empreinte: string;
}

export const DEFAULT_PERSONA_SETTINGS: PersonaSettings = { part_glados: 0.35, panne_heures: 24, oubli_jours: 3, inactivite_minutes: 45 };
/** Au-delà de ce nombre de jours, `cr_oublie` tire toujours dans glados (D10). */
export const GLADOS_ALWAYS_AFTER_DAYS = 7;

export const emptyPersona = (): PersonaPayload => ({
  version: 1,
  nom: 'iZy',
  reglages: { ...DEFAULT_PERSONA_SETTINGS },
  evenements: {},
  erreurs: [],
  empreinte: '',
});

/** Lit /api/persona ; `fetchImpl` injectable. Lève si le serveur ne répond pas. */
export async function loadPersona(fetchImpl: typeof fetch = fetch, signal?: AbortSignal): Promise<PersonaPayload> {
  const res = await fetchImpl('/api/persona', { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`/api/persona : ${res.status}`);
  const data = (await res.json()) as Partial<PersonaPayload>;
  return {
    ...emptyPersona(),
    ...data,
    reglages: { ...DEFAULT_PERSONA_SETTINGS, ...data.reglages },
    evenements: data.evenements ?? {},
    erreurs: data.erreurs ?? [],
  };
}

/** Nombre de répliques chargées, toutes banques confondues (`{n}` de `persona_rechargee`). */
export function countLines(persona: PersonaPayload): number {
  let n = 0;
  for (const banks of Object.values(persona.evenements)) {
    if (!banks) continue;
    n += banks.jarvis?.length ?? 0;
    n += banks.glados?.length ?? 0;
  }
  return n;
}

const VARIABLE = /\{([^{}]*)\}/g;

/** Remplace `{x}` par sa valeur ; null si une variable manque ou vaut null (la réplique est écartée). */
export function fillLine(text: string, vars: Readonly<Record<string, string | null>>): string | null {
  let missing = false;
  const out = text.replace(VARIABLE, (_, name: string) => {
    const value = vars[name];
    if (value === null || value === undefined) {
      missing = true;
      return '';
    }
    return value;
  });
  return missing ? null : out;
}

/** Permutation de Fisher-Yates avec l'aléa donné. */
export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface PickOptions {
  /** `cr_oublie` : nombre de jours du CR (au-delà de 7, glados d'office). */
  jours?: number;
}

export interface PersonaPicker {
  /** Nouvelle persona ; les sacs sont vidés si l'empreinte change. */
  setPersona(persona: PersonaPayload): void;
  persona(): PersonaPayload;
  /** Réplique prête à afficher, ou null (aucune banque, aucune réplique utilisable). */
  pick(event: PersonaEvent, vars: Readonly<Record<string, string | null>>, options?: PickOptions): string | null;
}

type Bank = 'jarvis' | 'glados';

export function createPersonaPicker(random: () => number = Math.random, initial: PersonaPayload = emptyPersona()): PersonaPicker {
  let current = initial;
  /** Sac : indices des répliques de la banque, dans l'ordre de tirage. */
  const bags = new Map<string, number[]>();
  const last = new Map<string, number>();

  function gladosShare(event: PersonaEvent, banks: PersonaEventBanks, options: PickOptions): number {
    if (event === 'cr_oublie' && options.jours !== undefined && options.jours > GLADOS_ALWAYS_AFTER_DAYS) return 1;
    const share = banks.part_glados ?? current.reglages.part_glados;
    return Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : DEFAULT_PERSONA_SETTINGS.part_glados;
  }

  /** Tire dans une banque ; null si aucune réplique n'y est utilisable avec ces variables. */
  function draw(event: PersonaEvent, bank: Bank, lines: readonly string[], vars: Readonly<Record<string, string | null>>): string | null {
    const filled = lines.map((line) => fillLine(line, vars));
    const usable = filled.map((text, i) => (text === null ? -1 : i)).filter((i) => i >= 0);
    if (usable.length === 0) return null;
    const key = `${event}:${bank}`;
    let bag = bags.get(key) ?? [];
    let at = bag.findIndex((i) => filled[i] !== null);
    if (at < 0) {
      // Sac épuisé (ou rien d'utilisable dedans) : nouvelle permutation, jamais la dernière réplique en premier.
      bag = shuffle(lines.map((_, i) => i), random);
      const previous = last.get(key);
      at = bag.findIndex((i) => filled[i] !== null);
      if (bag[at] === previous && usable.length > 1) {
        const swap = bag.findIndex((i, k) => k > at && filled[i] !== null);
        [bag[at], bag[swap]] = [bag[swap], bag[at]];
      }
    }
    const index = bag[at];
    bag = bag.filter((_, k) => k !== at);
    bags.set(key, bag);
    last.set(key, index);
    return filled[index];
  }

  return {
    setPersona(persona) {
      if (persona.empreinte !== current.empreinte || persona.empreinte === '') {
        bags.clear();
        last.clear();
      }
      current = persona;
    },
    persona: () => current,
    pick(event, vars, options = {}) {
      const banks = current.evenements[event];
      if (!banks) return null;
      const glados = banks.glados && banks.glados.length > 0 ? banks.glados : null;
      if (glados && random() < gladosShare(event, banks, options)) {
        const line = draw(event, 'glados', glados, vars);
        if (line !== null) return line;
      }
      return draw(event, 'jarvis', banks.jarvis ?? [], vars);
    },
  };
}
