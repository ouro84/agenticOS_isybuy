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
//   - saison de Noël (ADR-0035) : si l'événement a une banque `noel`, que `festive()` (la saison est active, préférence
//     comprise) est vrai et que l'appelant ne l'interdit pas (`PickOptions.festive`), un tirage `random() < part_noel`
//     décide de piocher dans `noel` : glados de `noel` avec la probabilité `reglages.part_glados`, sinon jarvis de
//     `noel` ; sans réplique utilisable dans `noel`, on retombe sur le tirage ordinaire. Sacs propres à `noel`
//     (`<événement>:noel_jarvis`, `<événement>:noel_glados`). Sans banque `noel`, hors saison ou interdit : aucun
//     aléa consommé, les suites de tirages d'avant #82 ne bougent pas.
//   - ton (ADR-0048) : `PickOptions.ton` `confiant` ou `prudent`, quand l'événement a ce sous-bloc, passe avant tout :
//     glados du sous-bloc avec la probabilité `part_glados` de l'événement, sinon jarvis du sous-bloc ; sans réplique
//     utilisable, repli sur Noël puis l'ordinaire. En ton `prudent`, jamais de Noël. Sacs propres
//     (`<événement>:confiant_jarvis`…). Ton `neutre`, absent ou sans sous-bloc : aucun aléa de plus.
//   - `{resume}` (ADR-0048) : sur une fin de run qui porte un résumé, une banque qui a des répliques à `{resume}` ne
//     tire que celles-là ; sans résumé, elles sont écartées comme toute réplique à variable nulle.
// L'aléa est injectable (`random`) : `test/izy-persona.test.ts` tourne sans DOM ni réseau.
import type { RunStatus } from '../api.ts';
import type { IzyExpression, PersonaEvent } from './state.ts';
import type { Tone } from './toneApi.ts';

export interface PersonaSettings {
  part_glados: number;
  /** En saison de Noël, part des tirages pris dans la banque `noel` de l'événement (0 à 1). */
  part_noel: number;
  panne_heures: number;
  oubli_jours: number;
  inactivite_minutes: number;
}

export interface PersonaNoelBanks {
  jarvis: string[];
  glados?: string[];
}

export interface PersonaEventBanks {
  jarvis: string[];
  glados?: string[];
  part_glados?: number;
  noel?: PersonaNoelBanks;
  /** Sous-blocs de ton (ADR-0048), même forme que `noel`. */
  confiant?: PersonaNoelBanks;
  prudent?: PersonaNoelBanks;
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

export const DEFAULT_PERSONA_SETTINGS: PersonaSettings = { part_glados: 0.35, part_noel: 0.4, panne_heures: 24, oubli_jours: 3, inactivite_minutes: 45 };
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
    for (const sub of [banks.noel, banks.confiant, banks.prudent]) n += (sub?.jarvis?.length ?? 0) + (sub?.glados?.length ?? 0);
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
  /** `false` : pas de réplique de saison pour ce tirage (panne, hors ligne, lot avec un échec : voir `festiveAllowed`). */
  festive?: boolean;
  /** Ton de l'historique (ADR-0048) : `confiant` ou `prudent` tire dans le sous-bloc de l'événement s'il en a un. */
  ton?: Tone;
}

/** Fins de run dont `{resume}` est la phrase de l'agent : leurs répliques à `{resume}` passent devant quand il y en a une. */
// Pas run_inconnu : INCONNU veut dire « pas de ligne STATUT », donc jamais de phrase lue.
const RESUME_EVENTS: ReadonlySet<PersonaEvent> = new Set<PersonaEvent>(['run_ok', 'run_partiel', 'run_panne', 'run_a_valider', 'run_a_repondre']);
const USES_RESUME = /\{resume\}/;

export interface PersonaPickerOptions {
  /** La saison de Noël est active, préférence comprise (`seasonFestive` en production). Défaut : jamais. */
  festive?: () => boolean;
}

/**
 * Une réplique de fête est permise pour cette mine d'iZy et ces statuts : jamais en `panne` ni `hors_ligne`, jamais
 * quand un statut autre que `OK` est en jeu (un lot mêlé d'un échec ou d'un partiel, un à valider).
 */
export function festiveAllowed(expression: IzyExpression, statuses: readonly RunStatus[] = []): boolean {
  return expression !== 'panne' && expression !== 'hors_ligne' && statuses.every((status) => status === 'OK');
}

export interface PersonaPicker {
  /** Nouvelle persona ; les sacs sont vidés si l'empreinte change. */
  setPersona(persona: PersonaPayload): void;
  persona(): PersonaPayload;
  /** Réplique prête à afficher, ou null (aucune banque, aucune réplique utilisable). */
  pick(event: PersonaEvent, vars: Readonly<Record<string, string | null>>, options?: PickOptions): string | null;
}

/** Banque d'un sac : les deux de l'événement, de sa saison et de ses tons (sacs propres, clés `<événement>:noel_*`…). */
type Bank = 'jarvis' | 'glados' | 'noel_jarvis' | 'noel_glados' | 'confiant_jarvis' | 'confiant_glados' | 'prudent_jarvis' | 'prudent_glados';

/** Une part de 0 à 1 ; une valeur illisible (NaN, texte) vaut `fallback`. */
function clampShare(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

export function createPersonaPicker(
  random: () => number = Math.random,
  initial: PersonaPayload = emptyPersona(),
  pickerOptions: PersonaPickerOptions = {},
): PersonaPicker {
  const festive = pickerOptions.festive ?? (() => false);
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
    let filled = lines.map((line) => fillLine(line, vars));
    // Un résumé et des répliques à {resume} : seules celles-là restent tirables (ADR-0048).
    if (RESUME_EVENTS.has(event) && vars.resume && lines.some((line, i) => USES_RESUME.test(line) && filled[i] !== null)) {
      filled = filled.map((text, i) => (USES_RESUME.test(lines[i]!) ? text : null));
    }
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
      const tone = options.ton === 'confiant' || options.ton === 'prudent' ? options.ton : null;
      const sub = tone ? banks[tone] : undefined;
      if (tone && sub && (sub.jarvis?.length ?? 0) > 0) {
        if (sub.glados && sub.glados.length > 0 && random() < gladosShare(event, banks, options)) {
          const line = draw(event, `${tone}_glados`, sub.glados, vars);
          if (line !== null) return line;
        }
        const line = draw(event, `${tone}_jarvis`, sub.jarvis, vars);
        if (line !== null) return line;
      }
      const noel = tone === 'prudent' ? undefined : banks.noel;
      const noelJarvis = noel?.jarvis ?? [];
      const noelGlados = noel?.glados ?? [];
      // Aucun aléa consommé sans banque noel, hors saison ou quand l'appelant l'interdit (ordre : banque, option, saison).
      if ((noelJarvis.length > 0 || noelGlados.length > 0) && options.festive !== false && festive()) {
        if (random() < clampShare(current.reglages.part_noel, DEFAULT_PERSONA_SETTINGS.part_noel)) {
          if (noelGlados.length > 0 && random() < clampShare(current.reglages.part_glados, DEFAULT_PERSONA_SETTINGS.part_glados)) {
            const line = draw(event, 'noel_glados', noelGlados, vars);
            if (line !== null) return line;
          }
          const line = draw(event, 'noel_jarvis', noelJarvis, vars);
          if (line !== null) return line;
        }
      }
      const glados = banks.glados && banks.glados.length > 0 ? banks.glados : null;
      if (glados && random() < gladosShare(event, banks, options)) {
        const line = draw(event, 'glados', glados, vars);
        if (line !== null) return line;
      }
      return draw(event, 'jarvis', banks.jarvis ?? [], vars);
    },
  };
}
