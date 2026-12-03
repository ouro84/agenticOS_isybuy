// Modèles de fréquence d'une tâche planifiée (#75, ADR-0051) : pur, sans Node, partagé par le serveur, le CLI et
// l'interface (l'aperçu des prochains passages se calcule dans le navigateur).
//
// Quatre modèles seulement : quotidien, jours ouvrés, hebdomadaire (1 à 4 semaines), toutes les N heures (1 à 23) dans
// une plage de la journée. Heure à la minute. Un modèle se traduit en déclencheur natif du Planificateur ; un déclencheur
// lu se reconnaît en modèle, sinon la tâche est « hors modèles » et reste en lecture seule.

export const MODEL_TYPES = ['quotidien', 'jours-ouvres', 'hebdomadaire', 'toutes-les-n-heures'] as const;
export type ModelType = (typeof MODEL_TYPES)[number];

export const WEEKDAYS = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export const WEEKDAY_NAMES: Record<Weekday, string> = {
  lun: 'lundi', mar: 'mardi', mer: 'mercredi', jeu: 'jeudi', ven: 'vendredi', sam: 'samedi', dim: 'dimanche',
};
/** Bit de `DaysOfWeek` du Planificateur : dimanche 1, lundi 2, mardi 4… samedi 64. */
const DAY_BIT: Record<Weekday, number> = { dim: 1, lun: 2, mar: 4, mer: 8, jeu: 16, ven: 32, sam: 64 };
export const WORKDAYS_MASK = DAY_BIT.lun | DAY_BIT.mar | DAY_BIT.mer | DAY_BIT.jeu | DAY_BIT.ven;
/** Indice `Date#getDay` (dimanche 0) de chaque jour. */
const DAY_INDEX: Record<Weekday, number> = { dim: 0, lun: 1, mar: 2, mer: 3, jeu: 4, ven: 5, sam: 6 };

export const WEEKS_MIN = 1;
export const WEEKS_MAX = 4;
export const HOURS_MIN = 1;
export const HOURS_MAX = 23;

export type Frequency =
  | { type: 'quotidien'; heure: string }
  | { type: 'jours-ouvres'; heure: string }
  | { type: 'hebdomadaire'; jours: Weekday[]; heure: string; semaines: number }
  | { type: 'toutes-les-n-heures'; heures: number; debut: string; fin: string; jours: 'tous' | 'ouvres' };

/** `HH:MM`, de 00:00 à 23:59. */
export const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE_PATTERN = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const timeOf = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isInt = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export type Checked<T> = { ok: true; value: T } | { ok: false; reason: string };

const KEYS: Record<ModelType, readonly string[]> = {
  quotidien: ['type', 'heure'],
  'jours-ouvres': ['type', 'heure'],
  hebdomadaire: ['type', 'jours', 'heure', 'semaines'],
  'toutes-les-n-heures': ['type', 'heures', 'debut', 'fin', 'jours'],
};

/**
 * Valide un modèle reçu (corps d'une requête, options du CLI). Forme fermée : une clé en trop, un jour inconnu, une heure
 * hors `HH:MM` sont refusés. Rend la forme canonique : jours dans l'ordre de la semaine, et « hebdomadaire du lundi au
 * vendredi, chaque semaine » devient « jours ouvrés » (c'est le même déclencheur, qu'une relecture reconnaîtrait ainsi).
 * Une plage de répétition doit durer au moins l'intervalle : le Planificateur refuse sinon la tâche.
 */
export function validateFrequency(input: unknown): Checked<Frequency> {
  if (!isPlain(input)) return { ok: false, reason: 'modèle attendu : un objet' };
  const type = input.type;
  if (typeof type !== 'string' || !(MODEL_TYPES as readonly string[]).includes(type)) {
    return { ok: false, reason: `modèle inconnu (${MODEL_TYPES.join(', ')} attendus)` };
  }
  const model = type as ModelType;
  const extra = Object.keys(input).find((key) => !KEYS[model].includes(key));
  if (extra !== undefined) return { ok: false, reason: `champ inattendu pour ${model} : ${extra.slice(0, 40)}` };
  const time = (field: string): string | null => (typeof input[field] === 'string' && TIME_PATTERN.test(input[field]) ? input[field] : null);
  if (model === 'quotidien' || model === 'jours-ouvres') {
    const heure = time('heure');
    return heure === null ? { ok: false, reason: 'heure attendue au format HH:MM, de 00:00 à 23:59' } : { ok: true, value: { type: model, heure } };
  }
  if (model === 'hebdomadaire') {
    const heure = time('heure');
    if (heure === null) return { ok: false, reason: 'heure attendue au format HH:MM, de 00:00 à 23:59' };
    if (!isInt(input.semaines, WEEKS_MIN, WEEKS_MAX)) return { ok: false, reason: `semaines : entier de ${WEEKS_MIN} à ${WEEKS_MAX} attendu` };
    const raw = input.jours;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 7 || !raw.every((day) => typeof day === 'string' && (WEEKDAYS as readonly string[]).includes(day))) {
      return { ok: false, reason: `jours : un à sept jours parmi ${WEEKDAYS.join(', ')} attendus` };
    }
    const jours = WEEKDAYS.filter((day) => raw.includes(day));
    if (jours.length !== raw.length) return { ok: false, reason: 'jours : un jour donné deux fois' };
    const mask = jours.reduce((sum, day) => sum | DAY_BIT[day], 0);
    if (mask === WORKDAYS_MASK && input.semaines === 1) return { ok: true, value: { type: 'jours-ouvres', heure } };
    return { ok: true, value: { type: 'hebdomadaire', jours, heure, semaines: input.semaines } };
  }
  const debut = time('debut');
  const fin = time('fin');
  if (debut === null || fin === null) return { ok: false, reason: 'plage attendue au format HH:MM, de 00:00 à 23:59' };
  if (!isInt(input.heures, HOURS_MIN, HOURS_MAX)) return { ok: false, reason: `heures : entier de ${HOURS_MIN} à ${HOURS_MAX} attendu` };
  if (input.jours !== 'tous' && input.jours !== 'ouvres') return { ok: false, reason: 'jours : tous ou ouvres attendu' };
  if (minutesOf(debut) >= minutesOf(fin)) return { ok: false, reason: 'la plage doit commencer avant sa fin, le même jour' };
  if (minutesOf(fin) - minutesOf(debut) < input.heures * 60) {
    return { ok: false, reason: `la plage doit durer au moins ${input.heures} h pour une répétition toutes les ${input.heures} h` };
  }
  return { ok: true, value: { type: model, heures: input.heures, debut, fin, jours: input.jours } };
}

// --- Déclencheur natif ----------------------------------------------------------------------------------------------

/** Déclencheur à écrire : données seules, le script constant en fait l'objet du Planificateur. */
export interface NativeTrigger {
  kind: 'daily' | 'weekly';
  /** `YYYY-MM-DDTHH:MM:00`, heure locale, sans décalage. */
  startBoundary: string;
  daysInterval?: number;
  weeksInterval?: number;
  /** Masque `DaysOfWeek` (dimanche 1 … samedi 64). */
  daysOfWeek?: number;
  repetition?: { interval: string; duration: string };
}

/** `PT9H`, `PT9H30M`, `PT30M` : durée ISO 8601 en heures et minutes. */
export function isoDuration(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `PT${hours > 0 ? `${hours}H` : ''}${minutes > 0 ? `${minutes}M` : ''}`;
}

/** Traduit un modèle déjà validé. `startDate` (`YYYY-MM-DD`) fixe le jour d'ancrage : il compte pour les semaines d'un intervalle de 2 à 4. */
export function toNativeTrigger(frequency: Frequency, startDate: string): NativeTrigger {
  if (!DATE_PATTERN.test(startDate)) throw new Error('date d’ancrage invalide');
  const at = (time: string) => `${startDate}T${time}:00`;
  switch (frequency.type) {
    case 'quotidien':
      return { kind: 'daily', startBoundary: at(frequency.heure), daysInterval: 1 };
    case 'jours-ouvres':
      return { kind: 'weekly', startBoundary: at(frequency.heure), weeksInterval: 1, daysOfWeek: WORKDAYS_MASK };
    case 'hebdomadaire':
      return {
        kind: 'weekly', startBoundary: at(frequency.heure), weeksInterval: frequency.semaines,
        daysOfWeek: frequency.jours.reduce((sum, day) => sum | DAY_BIT[day], 0),
      };
    case 'toutes-les-n-heures': {
      const repetition = { interval: `PT${frequency.heures}H`, duration: isoDuration(minutesOf(frequency.fin) - minutesOf(frequency.debut)) };
      return frequency.jours === 'tous'
        ? { kind: 'daily', startBoundary: at(frequency.debut), daysInterval: 1, repetition }
        : { kind: 'weekly', startBoundary: at(frequency.debut), weeksInterval: 1, daysOfWeek: WORKDAYS_MASK, repetition };
    }
  }
}

// --- Déclencheur lu -----------------------------------------------------------------------------------------------

/** Déclencheur tel que le script de lecture le rend : chaînes du Planificateur, jamais interprétées avant `recognizeTriggers`. */
export interface RawTrigger {
  /** Classe CIM sans préfixe : Daily, Weekly, Time, Logon, Boot, Monthly… */
  type: string;
  startBoundary: string | null;
  endBoundary: string | null;
  enabled: boolean;
  randomDelay: string | null;
  repetitionInterval: string | null;
  repetitionDuration: string | null;
  daysInterval: number | null;
  weeksInterval: number | null;
  daysOfWeek: number | null;
}

const START_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/;
const DURATION_PATTERN = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;
const EMPTY_DURATIONS = new Set(['', 'PT0S', 'P0D', 'PT0M', 'PT0H']);

/** Minutes d'une durée ISO 8601 sans secondes ; null si elle est illisible ou a des secondes. */
export function durationMinutes(value: string): number | null {
  const match = DURATION_PATTERN.exec(value);
  if (!match || value === 'P' || value.endsWith('T')) return null;
  if (match[4] !== undefined && Number(match[4]) !== 0) return null;
  return Number(match[1] ?? 0) * 1440 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

export interface Recognized {
  /** Modèle reconnu ; null : hors modèles. */
  frequency: Frequency | null;
  /** Jour d'ancrage (`YYYY-MM-DD`) du déclencheur reconnu, pour garder la phase d'un intervalle de semaines. */
  startDate: string | null;
  /** Libellé lisible du ou des déclencheurs lus (toujours rendu : sert à dire pourquoi une tâche est hors modèles). */
  label: string;
}

const daysOf = (mask: number): string[] => WEEKDAYS.filter((day) => (mask & DAY_BIT[day]) !== 0).map((day) => WEEKDAY_NAMES[day]);
const frenchList = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`);
const hoursOf = (minutes: number): string => (minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${minutes % 60}`);

/** Un déclencheur en français, pour un réglage hors modèles. */
export function describeTrigger(trigger: RawTrigger): string {
  const start = START_PATTERN.exec(trigger.startBoundary ?? '');
  const at = start ? ` à ${start[2]}:${start[3]}` : '';
  let text: string;
  switch (trigger.type) {
    case 'Daily': text = trigger.daysInterval !== null && trigger.daysInterval > 1 ? `tous les ${trigger.daysInterval} jours${at}` : `tous les jours${at}`; break;
    case 'Weekly': {
      const days = trigger.daysOfWeek !== null ? frenchList(daysOf(trigger.daysOfWeek)) : 'jours non lus';
      const every = trigger.weeksInterval !== null && trigger.weeksInterval > 1 ? `, toutes les ${trigger.weeksInterval} semaines` : '';
      text = `hebdomadaire, ${days}${at}${every}`;
      break;
    }
    case 'Time': text = start ? `une fois le ${start[1]}${at}` : 'une fois'; break;
    case 'Logon': text = 'à l’ouverture de session'; break;
    case 'Boot': text = 'au démarrage de l’ordinateur'; break;
    case 'Monthly': case 'MonthlyDOW': text = `mensuel${at}`; break;
    case 'Idle': text = 'quand l’ordinateur est inactif'; break;
    case 'Event': text = 'sur un événement système'; break;
    case 'SessionStateChange': text = 'sur un changement de session'; break;
    default: text = `déclencheur de type ${trigger.type.slice(0, 30)}`;
  }
  const repetitionMinutes = trigger.repetitionInterval !== null && !EMPTY_DURATIONS.has(trigger.repetitionInterval) ? durationMinutes(trigger.repetitionInterval) : null;
  if (repetitionMinutes !== null && repetitionMinutes > 0) {
    const duration = trigger.repetitionDuration !== null && !EMPTY_DURATIONS.has(trigger.repetitionDuration) ? durationMinutes(trigger.repetitionDuration) : null;
    text += `, répété toutes les ${hoursOf(repetitionMinutes)}${duration !== null && duration > 0 ? ` pendant ${hoursOf(duration)}` : ' sans fin'}`;
  } else if (trigger.repetitionInterval !== null && !EMPTY_DURATIONS.has(trigger.repetitionInterval)) {
    text += ', répétition illisible';
  }
  if (trigger.endBoundary !== null && trigger.endBoundary !== '') text += ', avec une date de fin';
  if (trigger.randomDelay !== null && !EMPTY_DURATIONS.has(trigger.randomDelay)) text += ', avec un délai aléatoire';
  if (!trigger.enabled) text += ' (désactivé)';
  return text;
}

/** Libellé de l'ensemble des déclencheurs d'une tâche. */
export function describeTriggers(triggers: readonly RawTrigger[]): string {
  if (triggers.length === 0) return 'aucun déclencheur';
  if (triggers.length === 1) return describeTrigger(triggers[0]!);
  return `${triggers.length} déclencheurs : ${triggers.map(describeTrigger).join(' ; ')}`;
}

/**
 * Reconnaît un modèle : l'unique déclencheur, actif, sans date de fin ni délai aléatoire, a l'une des formes écrites par
 * `toNativeTrigger` (secondes à zéro). Tout le reste est hors modèles. Aller-retour : `recognize(toNativeTrigger(f))` rend `f`.
 */
export function recognizeTriggers(triggers: readonly RawTrigger[]): Recognized {
  const label = describeTriggers(triggers);
  const out = (frequency: Frequency | null, startDate: string | null = null): Recognized => ({ frequency, startDate, label });
  if (triggers.length !== 1) return out(null);
  const trigger = triggers[0]!;
  if (!trigger.enabled || (trigger.endBoundary !== null && trigger.endBoundary !== '')) return out(null);
  if (trigger.randomDelay !== null && !EMPTY_DURATIONS.has(trigger.randomDelay)) return out(null);
  const start = START_PATTERN.exec(trigger.startBoundary ?? '');
  if (!start || start[4] !== '00') return out(null);
  const heure = `${start[2]}:${start[3]}`;
  if (!TIME_PATTERN.test(heure)) return out(null);
  const startDate = start[1]!;
  const hasRepetition = (trigger.repetitionInterval !== null && !EMPTY_DURATIONS.has(trigger.repetitionInterval))
    || (trigger.repetitionDuration !== null && !EMPTY_DURATIONS.has(trigger.repetitionDuration));

  let days: 'tous' | 'ouvres' | null = null;
  let mask = 0;
  let semaines = 0;
  if (trigger.type === 'Daily') {
    if (trigger.daysInterval !== 1) return out(null);
    days = 'tous';
  } else if (trigger.type === 'Weekly') {
    semaines = trigger.weeksInterval ?? 0;
    mask = trigger.daysOfWeek ?? 0;
    if (!isInt(semaines, WEEKS_MIN, WEEKS_MAX) || !isInt(mask, 1, 127)) return out(null);
    if (mask === WORKDAYS_MASK && semaines === 1) days = 'ouvres';
  } else {
    return out(null);
  }

  if (hasRepetition) {
    if (days === null) return out(null);
    const interval = /^PT(\d+)H$/.exec(trigger.repetitionInterval ?? '');
    const span = durationMinutes(trigger.repetitionDuration ?? '');
    if (!interval || span === null || span <= 0) return out(null);
    const heures = Number(interval[1]);
    const end = minutesOf(heure) + span;
    if (!isInt(heures, HOURS_MIN, HOURS_MAX) || span < heures * 60 || end > 23 * 60 + 59) return out(null);
    return out({ type: 'toutes-les-n-heures', heures, debut: heure, fin: timeOf(end), jours: days }, startDate);
  }
  if (trigger.type === 'Daily') return out({ type: 'quotidien', heure }, startDate);
  if (days === 'ouvres') return out({ type: 'jours-ouvres', heure }, startDate);
  const jours = WEEKDAYS.filter((day) => (mask & DAY_BIT[day]) !== 0);
  return out({ type: 'hebdomadaire', jours, heure, semaines }, startDate);
}

// --- Libellé et prochains passages ----------------------------------------------------------------------------------

/** Réglage en une phrase : « Quotidien à 07:30 », « Hebdomadaire, mardi à 12:45, toutes les 2 semaines »… */
export function describeFrequency(frequency: Frequency): string {
  switch (frequency.type) {
    case 'quotidien': return `Quotidien à ${frequency.heure}`;
    case 'jours-ouvres': return `Jours ouvrés à ${frequency.heure}`;
    case 'hebdomadaire': {
      const every = frequency.semaines > 1 ? `, toutes les ${frequency.semaines} semaines` : '';
      return `Hebdomadaire, ${frenchList(frequency.jours.map((day) => WEEKDAY_NAMES[day]))} à ${frequency.heure}${every}`;
    }
    case 'toutes-les-n-heures':
      return `Toutes les ${frequency.heures} h de ${frequency.debut} à ${frequency.fin}, ${frequency.jours === 'tous' ? 'tous les jours' : 'jours ouvrés'}`;
  }
}

const dayNumber = (date: Date): number => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;

/**
 * Prochains passages d'un modèle après `from`, en heure locale (aperçu avant enregistrement ; le Planificateur fait foi
 * pour le « prochain passage » réel). `anchorDate` (`YYYY-MM-DD`, défaut : le jour de `from`) donne la semaine 0 d'un
 * intervalle de plusieurs semaines ; les semaines se comptent du lundi.
 */
export function nextOccurrences(frequency: Frequency, from: Date, count: number, anchorDate?: string): Date[] {
  let anchor = anchorDate !== undefined && DATE_PATTERN.test(anchorDate)
    ? new Date(Number(anchorDate.slice(0, 4)), Number(anchorDate.slice(5, 7)) - 1, Number(anchorDate.slice(8, 10)))
    : from;
  // Sans ancre, la phase d'un intervalle de semaines part du premier passage (le prochain jour choisi), pas de la semaine en cours :
  // c'est aussi le StartBoundary que `startDateOf` écrit.
  if ((anchorDate === undefined || !DATE_PATTERN.test(anchorDate)) && frequency.type === 'hebdomadaire' && frequency.semaines > 1) {
    const first = nextOccurrences({ ...frequency, semaines: 1 }, from, 1)[0];
    if (first) anchor = first;
  }
  const anchorMonday = dayNumber(anchor) - ((anchor.getDay() + 6) % 7);
  const times = frequency.type === 'toutes-les-n-heures'
    ? Array.from({ length: Math.floor((minutesOf(frequency.fin) - minutesOf(frequency.debut)) / (frequency.heures * 60)) + 1 }, (_, k) => minutesOf(frequency.debut) + k * frequency.heures * 60)
    : [minutesOf(frequency.heure)];
  const matches = (day: Date): boolean => {
    const weekday = day.getDay();
    switch (frequency.type) {
      case 'quotidien': return true;
      case 'jours-ouvres': return weekday >= 1 && weekday <= 5;
      case 'toutes-les-n-heures': return frequency.jours === 'tous' || (weekday >= 1 && weekday <= 5);
      case 'hebdomadaire': {
        if (!frequency.jours.some((name) => DAY_INDEX[name] === weekday)) return false;
        const week = Math.floor((dayNumber(day) - ((weekday + 6) % 7) - anchorMonday) / 7);
        return week >= 0 && week % frequency.semaines === 0;
      }
    }
  };
  const found: Date[] = [];
  for (let offset = 0; offset < 400 && found.length < count; offset++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset);
    if (!matches(day)) continue;
    // « Toutes les N heures » : le StartBoundary est le début de plage du premier jour où il est à venir (startDateOf) ; les créneaux
    // restants d'une plage déjà commencée ne tournent donc pas, et l'aperçu ne les annonce pas.
    if (frequency.type === 'toutes-les-n-heures' && new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(times[0] / 60), times[0] % 60).getTime() <= from.getTime()) continue;
    for (const minutes of times) {
      const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60);
      if (at.getTime() > from.getTime() && found.length < count) found.push(at);
    }
  }
  return found;
}

const dateText = (date: Date): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/**
 * Jour du StartBoundary à écrire : celui du prochain passage STRICTEMENT futur du modèle, jamais l'heure déjà passée d'aujourd'hui
 * (avec le rattrapage `StartWhenAvailable`, le Planificateur lancerait l'action aussitôt). Pour « toutes les N semaines »,
 * `anchorDate` (jour d'ancrage lu) garde la phase : le jour rendu est décalé d'un multiple de N semaines. Pour « toutes les N
 * heures », l'heure du déclencheur reste le début de plage (la relecture la reconnaît ainsi) : c'est le premier jour concerné dont
 * le début est à venir.
 */
export function startDateOf(frequency: Frequency, now: Date, anchorDate?: string): string {
  if (frequency.type === 'toutes-les-n-heures') {
    const h = Number(frequency.debut.slice(0, 2));
    const m = Number(frequency.debut.slice(3, 5));
    for (let offset = 0; offset < 8; offset++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      const weekday = day.getDay();
      if (frequency.jours === 'ouvres' && (weekday === 0 || weekday === 6)) continue;
      if (new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime() > now.getTime()) return dateText(day);
    }
  }
  const next = nextOccurrences(frequency, now, 1, anchorDate)[0];
  return dateText(next ?? now);
}
