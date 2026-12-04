// Suivi post-livraison d'un sujet (#159, ADR-0057, D370 à D386) : `<subjectsDir>/<id>/suivi.json`, un suivi par livraison
// (fixVersion). Ce module est le SEUL écrivain du fichier (ADR-0010) : il est appelé par le worker en fin de run de
// l'action `fournit: releves` (`recordReleves`) et par `agenticos sujet suivi clore` (`requestClose`) ; le serveur n'écrit
// rien dans `sujets/`. La section critique (relecture, fusion, écriture atomique) tient le verrou nommé `subjects`.
//
// Le bloc `releves` d'un compte rendu et `suivi.json` sont des données NON FIABLES (ADR-0015) : la même validation sert à
// l'entrée et à la relecture. Une entrée fautive est écartée seule avec un avertissement qui dit pourquoi sans recopier la
// valeur fautive ; un fichier illisible rend le suivi « illisible » sans exception.

import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import { acquireQueueLock, LockTimeoutError } from '../runs/lock.ts';
import { cut, isRecord, own, sanitize } from '../runs/proposals.ts';
import { isRunIdShape, writeTextAtomic } from '../runs/store.ts';
import { isReservedName, readSubject, subjectsDir } from './store.ts';

export const FOLLOWUP_FILE = 'suivi.json';
export const MAX_FOLLOWUP_BYTES = 512 * 1024;
export const MAX_FOLLOWUP_LIVRAISONS = 20;
export const REFERENCE_WEEKS = 8;
export const FOLLOWED_WEEKS = 12;
export const MAX_VERSION_NAME = 60;
export const MAX_PAGES = 10;
export const MAX_PAGE_LENGTH = 200;
export const MAX_PERIMETER_GESTURES = 10;
export const MAX_GESTURE_NAME = 80;
export const MAX_WEEK_GESTURES = 15;
export const MAX_SOURCE = 200;
export const MAX_OTHER_DELIVERIES = 20;
export const MAX_SUMMARY = 200;
export const MAX_WAITING = 300;
export const MAX_VERDICT_TEXT = 1500;
export const MAX_NUMBER = 1e9;
export const MAX_RUNS_PER_DELIVERY = 100;
export const FOLLOWUP_LOCK_WAIT_MS = 5_000;
export const VERDICTS = ['succes', 'mitige', 'echec', 'indetermine'] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface VersionRef { id: string; nom: string; mep: string }
/** `sessions: null` : geste masqué (moins de 5 sessions, seuil de l'OS) ou non chiffré. */
export interface Gesture { nom: string; sessions: number | null }
export interface Quality { erreurs: number; frustration: number; chargement_p75_ms: number }
export interface Week {
  debut: string;
  sessions: number;
  utilisateurs: number | null;
  part: number | null;
  clients: number | null;
  gestes: Gesture[];
  qualite: Quality | null;
}
export interface Perimeter { pages: string[]; gestes: string[]; source: string | null }
export interface OtherDelivery { nom: string; mep: string }
export interface Livraison {
  version: VersionRef;
  ouvertLe: string;
  /** `null` : livraison en attente (la spec n'a pas donné d'écran). */
  perimetre: Perimeter | null;
  reference: Week[];
  semaines: Week[];
  autresLivraisons: OtherDelivery[];
  resume: string | null;
  dernierReleve: string | null;
  runs: string[];
  attente: { texte: string; runId: string } | null;
  clotureDemandeeLe: string | null;
  bilan: { verdict: Verdict; texte: string; le: string; runId: string } | null;
}
export type DeliveryState = 'ouvert' | 'attente' | 'clos';
export function stateOf(livraison: Livraison): DeliveryState {
  return livraison.bilan !== null ? 'clos' : livraison.perimetre === null ? 'attente' : 'ouvert';
}

export type FollowupRead =
  | { ok: true; livraisons: Record<string, Livraison>; warnings: string[] }
  | { ok: false; error: string };

// ---------------------------------------------------------------------------------------------------------------------
// Calendrier : tout en dates AAAA-MM-JJ, arithmétique en UTC (pas de fuseau d'une date nue), « aujourd'hui » à Paris.

const DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const ISO_DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:[.][0-9]+)?)?(?:Z|[+-][0-9]{2}:[0-9]{2})$/;
const DAY_MS = 86_400_000;
const VERSION_ID = /^[0-9]{1,12}$/;
const BREAKS = /[\n\r\u2028\u2029]/;
const FORMAT_CHARS = /\p{Cf}/gu;

/** Millisecondes UTC de minuit d'une date réelle `AAAA-MM-JJ`, ou null (31 février, 2026-13-01, forme libre…). */
function dayNumber(date: unknown): number | null {
  if (typeof date !== 'string' || !DATE_PATTERN.test(date)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const ms = Date.UTC(year, month - 1, day);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) return null;
  return ms;
}
const formatDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
export const isRealDate = (date: unknown): date is string => dayNumber(date) !== null;
export const addDays = (date: string, days: number): string => formatDay((dayNumber(date) ?? 0) + days * DAY_MS);
/** Lundi de la semaine qui contient la date. */
export function mondayOf(date: string): string {
  const ms = dayNumber(date) ?? 0;
  const dow = new Date(ms).getUTCDay(); // 0 dimanche
  return formatDay(ms - ((dow + 6) % 7) * DAY_MS);
}
export const isMonday = (date: string): boolean => new Date(dayNumber(date) ?? 0).getUTCDay() === 1;
/** Date du jour à Paris (AAAA-MM-JJ). */
export function parisToday(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}
/** Semaine close : son dimanche est passé à Paris, donc aujourd'hui est au moins le lundi suivant. */
export function isWeekClosed(monday: string, now: Date): boolean {
  return parisToday(now) >= addDays(monday, 7);
}
/** Les 8 lundis précédant la semaine de la MEP. */
export function referenceMondays(mep: string): string[] {
  const monday = mondayOf(mep);
  return Array.from({ length: REFERENCE_WEEKS }, (_, i) => addDays(monday, -7 * (REFERENCE_WEEKS - i)));
}
/** Les 12 lundis suivant la semaine de la MEP. */
export function followedMondays(mep: string): string[] {
  const monday = mondayOf(mep);
  return Array.from({ length: FOLLOWED_WEEKS }, (_, i) => addDays(monday, 7 * (i + 1)));
}

// ---------------------------------------------------------------------------------------------------------------------
// Briques de validation. Une brique rend la valeur nettoyée ou une chaîne de raison (jamais la valeur fautive).

type Checked<T> = { ok: true; value: T } | { ok: false; reason: string };
const good = <T>(value: T): Checked<T> => ({ ok: true, value });
const bad = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

/** Texte d'une ligne : invisibles et caractères de format retirés, bords nettoyés. Multi-ligne, vide ou trop long : refusé. */
function lineOf(raw: unknown, max: number, label: string): Checked<string> {
  if (typeof raw !== 'string') return bad(`${label} : texte attendu`);
  if (BREAKS.test(raw)) return bad(`${label} : une seule ligne attendue`);
  const clean = sanitize(raw, false).replace(FORMAT_CHARS, '').trim();
  if (clean === '') return bad(`${label} : texte non vide attendu`);
  if (Array.from(clean).length > max) return bad(`${label} : ${max} caractères au plus`);
  return good(clean);
}
/** Texte libre (bilan) : retours à la ligne permis, contrôles retirés. */
function blockOf(raw: unknown, max: number, label: string): Checked<string> {
  if (typeof raw !== 'string') return bad(`${label} : texte attendu`);
  const clean = sanitize(raw, true).replace(FORMAT_CHARS, '').trim();
  if (clean === '') return bad(`${label} : texte non vide attendu`);
  if (Array.from(clean).length > max) return bad(`${label} : ${max} caractères au plus`);
  return good(clean);
}
function numberOf(raw: unknown, label: string, integer: boolean, max: number = MAX_NUMBER): Checked<number> {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return bad(`${label} : nombre fini attendu`);
  if (raw < 0 || raw > max) return bad(`${label} : entre 0 et ${max}`);
  if (integer && !Number.isInteger(raw)) return bad(`${label} : entier attendu`);
  return good(raw);
}
function nullableNumber(raw: unknown, label: string, integer: boolean, max?: number): Checked<number | null> {
  if (raw === null || raw === undefined) return good(null);
  return numberOf(raw, label, integer, max);
}

function versionOf(raw: unknown, label: string): Checked<VersionRef> {
  if (!isRecord(raw)) return bad(`${label} : objet { id, nom, mep } attendu`);
  const id = own(raw, 'id');
  if (typeof id !== 'string' || !VERSION_ID.test(id)) return bad(`${label}.id : 1 à 12 chiffres attendus`);
  const nom = lineOf(own(raw, 'nom'), MAX_VERSION_NAME, `${label}.nom`);
  if (!nom.ok) return nom;
  const mep = own(raw, 'mep');
  if (!isRealDate(mep)) return bad(`${label}.mep : date AAAA-MM-JJ réelle attendue`);
  return good({ id, nom: nom.value, mep });
}

/** Seuil de masquage imposé par l'OS : un effectif de 1 à 4 est rangé à `null`. */
export const MASK_BELOW = 5;
/** Nombre nullable ; un effectif de 1 à 4 devient `null` avec un avertissement (jamais la valeur recopiée). */
function maskedNumber(raw: unknown, label: string, warnings: string[] | undefined): Checked<number | null> {
  const checked = nullableNumber(raw, label, true);
  if (!checked.ok || checked.value === null) return checked;
  if (checked.value >= 1 && checked.value < MASK_BELOW) {
    warnings?.push(`${label} : moins de ${MASK_BELOW}, masqué par l'OS (rangé à null)`);
    return good(null);
  }
  return checked;
}

function gestureOf(raw: unknown, label: string, warnings?: string[]): Checked<Gesture> {
  if (!isRecord(raw)) return bad(`${label} : objet { nom, sessions } attendu`);
  const nom = lineOf(own(raw, 'nom'), MAX_GESTURE_NAME, `${label}.nom`);
  if (!nom.ok) return nom;
  const sessions = maskedNumber(own(raw, 'sessions'), `${label}.sessions`, warnings);
  if (!sessions.ok) return sessions;
  return good({ nom: nom.value, sessions: sessions.value });
}

function qualityOf(raw: unknown, label: string): Checked<Quality | null> {
  if (raw === null || raw === undefined) return good(null);
  if (!isRecord(raw)) return bad(`${label} : objet ou null attendu`);
  const erreurs = numberOf(own(raw, 'erreurs'), `${label}.erreurs`, false, 100);
  if (!erreurs.ok) return erreurs;
  const frustration = numberOf(own(raw, 'frustration'), `${label}.frustration`, false, 100);
  if (!frustration.ok) return frustration;
  const chargement = numberOf(own(raw, 'chargement_p75_ms'), `${label}.chargement_p75_ms`, false);
  if (!chargement.ok) return chargement;
  return good({ erreurs: erreurs.value, frustration: frustration.value, chargement_p75_ms: chargement.value });
}

/** Une semaine : forme et nombres seulement ; le calendrier (lundi, place par rapport à la MEP) est vérifié par l'appelant. */
function weekOf(raw: unknown, label: string, warnings?: string[]): Checked<Week> {
  if (!isRecord(raw)) return bad(`${label} : objet attendu`);
  const debut = own(raw, 'debut');
  if (!isRealDate(debut)) return bad(`${label}.debut : date AAAA-MM-JJ réelle attendue`);
  if (!isMonday(debut)) return bad(`${label}.debut : un lundi est attendu`);
  const sessions = numberOf(own(raw, 'sessions'), `${label}.sessions`, true);
  if (!sessions.ok) return sessions;
  const utilisateurs = maskedNumber(own(raw, 'utilisateurs'), `${label}.utilisateurs`, warnings);
  if (!utilisateurs.ok) return utilisateurs;
  const clients = maskedNumber(own(raw, 'clients'), `${label}.clients`, warnings);
  if (!clients.ok) return clients;
  const part = nullableNumber(own(raw, 'part'), `${label}.part`, false, 100);
  if (!part.ok) return part;
  const rawGestures = own(raw, 'gestes');
  const gestes: Gesture[] = [];
  if (rawGestures !== undefined && rawGestures !== null) {
    if (!Array.isArray(rawGestures)) return bad(`${label}.gestes : tableau attendu`);
    if (rawGestures.length > MAX_WEEK_GESTURES) return bad(`${label}.gestes : ${MAX_WEEK_GESTURES} au plus`);
    for (const [index, item] of rawGestures.entries()) {
      const gesture = gestureOf(item, `${label}.gestes[${index + 1}]`, warnings);
      if (!gesture.ok) return gesture;
      gestes.push(gesture.value);
    }
  }
  const qualite = qualityOf(own(raw, 'qualite'), `${label}.qualite`);
  if (!qualite.ok) return qualite;
  return good({ debut, sessions: sessions.value, utilisateurs: utilisateurs.value, part: part.value, clients: clients.value, gestes, qualite: qualite.value });
}

/** Liste de semaines : au plus `max`, jusqu'à l'ordre croissant sans doublon (la dernière d'un même lundi remplace). */
function weeksOf(raw: unknown, label: string, max: number, warnings?: string[]): Checked<Week[]> {
  if (!Array.isArray(raw)) return bad(`${label} : tableau attendu`);
  if (raw.length > max) return bad(`${label} : ${max} semaines au plus`);
  const byStart = new Map<string, Week>();
  for (const [index, item] of raw.entries()) {
    const week = weekOf(item, `${label}[${index + 1}]`, warnings);
    if (!week.ok) return week;
    byStart.set(week.value.debut, week.value);
  }
  return good([...byStart.values()].sort((a, b) => (a.debut < b.debut ? -1 : a.debut > b.debut ? 1 : 0)));
}

function perimeterOf(raw: unknown): Checked<Perimeter> {
  if (!isRecord(raw)) return bad('perimetre : objet { pages, gestes, source } attendu');
  const rawPages = own(raw, 'pages');
  if (!Array.isArray(rawPages) || rawPages.length < 1 || rawPages.length > MAX_PAGES) return bad(`perimetre.pages : 1 à ${MAX_PAGES} pages attendues`);
  const pages: string[] = [];
  for (const [index, item] of rawPages.entries()) {
    const page = lineOf(item, MAX_PAGE_LENGTH, `perimetre.pages[${index + 1}]`);
    if (!page.ok) return page;
    pages.push(page.value);
  }
  const rawGestures = own(raw, 'gestes');
  const gestes: string[] = [];
  if (rawGestures !== undefined && rawGestures !== null) {
    if (!Array.isArray(rawGestures) || rawGestures.length > MAX_PERIMETER_GESTURES) return bad(`perimetre.gestes : ${MAX_PERIMETER_GESTURES} gestes au plus`);
    for (const [index, item] of rawGestures.entries()) {
      const gesture = lineOf(item, MAX_GESTURE_NAME, `perimetre.gestes[${index + 1}]`);
      if (!gesture.ok) return gesture;
      gestes.push(gesture.value);
    }
  }
  let source: string | null = null;
  const rawSource = own(raw, 'source');
  if (rawSource !== undefined && rawSource !== null) {
    const checked = lineOf(rawSource, MAX_SOURCE, 'perimetre.source');
    if (!checked.ok) return checked;
    source = checked.value;
  }
  return good({ pages, gestes, source });
}

function otherDeliveriesOf(raw: unknown): Checked<OtherDelivery[]> {
  if (!Array.isArray(raw)) return bad('autres_livraisons : tableau attendu');
  if (raw.length > MAX_OTHER_DELIVERIES) return bad(`autres_livraisons : ${MAX_OTHER_DELIVERIES} au plus`);
  const out: OtherDelivery[] = [];
  for (const [index, item] of raw.entries()) {
    if (!isRecord(item)) return bad(`autres_livraisons[${index + 1}] : objet { nom, mep } attendu`);
    const nom = lineOf(own(item, 'nom'), MAX_VERSION_NAME, `autres_livraisons[${index + 1}].nom`);
    if (!nom.ok) return nom;
    const mep = own(item, 'mep');
    if (!isRealDate(mep)) return bad(`autres_livraisons[${index + 1}].mep : date AAAA-MM-JJ réelle attendue`);
    out.push({ nom: nom.value, mep });
  }
  return good(out);
}

/** Calendrier d'une liste de semaines : lundis de `allowed` seulement, closes à `now`. Raison ou null. */
function calendarProblem(weeks: readonly Week[], allowed: readonly string[], now: Date, label: string, mep: string): string | null {
  const mepWeek = mondayOf(mep);
  for (const week of weeks) {
    if (week.debut === mepWeek) return `${label} : la semaine qui contient la MEP est exclue`;
    if (!allowed.includes(week.debut)) return `${label} : une semaine ne figure pas dans la fenêtre attendue (8 lundis avant la MEP, 12 après)`;
    if (!isWeekClosed(week.debut, now)) return `${label} : une semaine n'est pas encore close`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Entrée du bloc `releves`.

export interface ReleveEntry {
  subject: string;
  version: VersionRef;
  perimetre: Perimeter | null;
  reference: Week[] | null;
  semaines: Week[];
  autresLivraisons: OtherDelivery[] | null;
  resume: string | null;
  bilan: { verdict: Verdict; texte: string } | null;
  attente: string | null;
}
export type EntryResult = { ok: true; entry: ReleveEntry; warnings: string[] } | { ok: false; reason: string };

const KNOWN_ENTRY_FIELDS = ['sujet', 'version', 'perimetre', 'reference', 'semaines', 'autres_livraisons', 'resume', 'bilan', 'attente'];

/**
 * Valide une entrée brute du bloc `releves` (une livraison d'un sujet) contre le suivi déjà rangé (`existing`, null s'il
 * n'y en a pas). Pure, sans exception. Le sujet n'est vérifié que dans sa forme : existence, statut et portée relèvent de
 * `recordReleves`. `now` : l'instant du relevé (semaines closes, heure de Paris).
 */
export function validateReleveEntry(raw: unknown, options: { now: Date; existing?: Livraison | null }): EntryResult {
  try {
    const { now } = options;
    const existing = options.existing ?? null;
    if (!isRecord(raw)) return { ok: false, reason: 'un objet est attendu' };
    const warnings: string[] = [];
    for (const key of Object.keys(raw)) {
      if (!KNOWN_ENTRY_FIELDS.includes(key)) warnings.push(`champ « ${cut(sanitize(key, false), 40)} » ignoré`);
    }
    const subject = own(raw, 'sujet');
    if (typeof subject !== 'string' || !SUBJECT_ID_PATTERN.test(subject) || isReservedName(subject)) return { ok: false, reason: 'sujet absent ou hors motif' };
    const version = versionOf(own(raw, 'version'), 'version');
    if (!version.ok) return { ok: false, reason: version.reason };

    if (existing !== null) {
      if (existing.bilan !== null) return { ok: false, reason: 'suivi déjà clos : plus aucun relevé accepté' };
      // La date de MEP d'un suivi ouvert est figée avec la référence ; en attente, rien n'est encore figé.
      if (existing.perimetre !== null && existing.version.mep !== version.value.mep) return { ok: false, reason: 'date de MEP différente de celle du suivi ouvert' };
    }
    const mep = version.value.mep;
    const opened = existing !== null && existing.perimetre !== null;

    let perimetre: Perimeter | null = null;
    let reference: Week[] | null = null;
    let attente: string | null = null;
    const hasPerimeter = own(raw, 'perimetre') !== undefined && own(raw, 'perimetre') !== null;
    const hasReference = own(raw, 'reference') !== undefined && own(raw, 'reference') !== null;
    const hasWaiting = own(raw, 'attente') !== undefined && own(raw, 'attente') !== null;
    if (opened) {
      if (hasPerimeter || hasReference) warnings.push('périmètre et référence ignorés : le premier relevé les a figés');
      if (hasWaiting) warnings.push('attente ignorée : le suivi est déjà ouvert');
    } else if (hasPerimeter || hasReference) {
      if (!hasPerimeter || !hasReference) return { ok: false, reason: 'périmètre et référence vont ensemble pour ouvrir un suivi' };
      const checkedPerimeter = perimeterOf(own(raw, 'perimetre'));
      if (!checkedPerimeter.ok) return { ok: false, reason: checkedPerimeter.reason };
      const checkedReference = weeksOf(own(raw, 'reference'), 'reference', REFERENCE_WEEKS, warnings);
      if (!checkedReference.ok) return { ok: false, reason: checkedReference.reason };
      const expected = referenceMondays(mep);
      if (checkedReference.value.length !== REFERENCE_WEEKS || checkedReference.value.some((week, index) => week.debut !== expected[index])) {
        const problem = calendarProblem(checkedReference.value, expected, now, 'reference', mep);
        return { ok: false, reason: problem ?? `reference : exactement les ${REFERENCE_WEEKS} lundis qui précèdent la semaine de la MEP attendus` };
      }
      const closed = calendarProblem(checkedReference.value, expected, now, 'reference', mep);
      if (closed !== null) return { ok: false, reason: closed };
      perimetre = checkedPerimeter.value;
      reference = checkedReference.value;
      if (hasWaiting) warnings.push('attente ignorée : périmètre et référence sont fournis');
    } else if (hasWaiting) {
      const checked = lineOf(own(raw, 'attente'), MAX_WAITING, 'attente');
      if (!checked.ok) return { ok: false, reason: checked.reason };
      attente = checked.value;
    } else {
      return { ok: false, reason: 'périmètre et référence obligatoires pour ouvrir un suivi (ou attente quand la spec n\'a pas d\'écran)' };
    }

    // Semaines suivies : seulement quand le suivi est ouvert (déjà, ou par cette entrée).
    let semaines: Week[] = [];
    const rawWeeks = own(raw, 'semaines');
    if (rawWeeks !== undefined && rawWeeks !== null) {
      const checked = weeksOf(rawWeeks, 'semaines', FOLLOWED_WEEKS, warnings);
      if (!checked.ok) return { ok: false, reason: checked.reason };
      if (checked.value.length > 0 && perimetre === null && !opened) {
        warnings.push('semaines ignorées : le suivi n\'est pas ouvert');
      } else {
        const problem = calendarProblem(checked.value, followedMondays(mep), now, 'semaines', mep);
        if (problem !== null) return { ok: false, reason: problem };
        semaines = checked.value;
      }
    }

    let autresLivraisons: OtherDelivery[] | null = null;
    const rawOthers = own(raw, 'autres_livraisons');
    if (rawOthers !== undefined && rawOthers !== null) {
      const checked = otherDeliveriesOf(rawOthers);
      if (!checked.ok) return { ok: false, reason: checked.reason };
      autresLivraisons = checked.value;
    }

    let resume: string | null = null;
    const rawSummary = own(raw, 'resume');
    if (rawSummary !== undefined && rawSummary !== null) {
      const checked = lineOf(rawSummary, MAX_SUMMARY, 'resume');
      if (checked.ok) resume = checked.value;
      else warnings.push(`${checked.reason} (ignoré)`);
    }

    let bilan: { verdict: Verdict; texte: string } | null = null;
    const rawVerdict = own(raw, 'bilan');
    if (rawVerdict !== undefined && rawVerdict !== null) {
      if (!isRecord(rawVerdict)) return { ok: false, reason: 'bilan : objet { verdict, texte } attendu' };
      const verdict = own(rawVerdict, 'verdict');
      if (typeof verdict !== 'string' || !(VERDICTS as readonly string[]).includes(verdict)) return { ok: false, reason: `bilan.verdict : ${VERDICTS.join(', ')} attendu` };
      const texte = blockOf(own(rawVerdict, 'texte'), MAX_VERDICT_TEXT, 'bilan.texte');
      if (!texte.ok) return { ok: false, reason: texte.reason };
      const isOpen = opened || perimetre !== null;
      const merged = new Set([...(existing !== null && existing.perimetre !== null ? existing.semaines.map((week) => week.debut) : []), ...semaines.map((week) => week.debut)]);
      const requested = existing !== null && existing.clotureDemandeeLe !== null;
      if (isOpen && (merged.size >= FOLLOWED_WEEKS || requested)) bilan = { verdict: verdict as Verdict, texte: texte.value };
      else warnings.push(`bilan ignoré : ${FOLLOWED_WEEKS} semaines non atteintes et clôture non demandée`);
    }

    return { ok: true, entry: { subject, version: version.value, perimetre, reference, semaines, autresLivraisons, resume, bilan, attente }, warnings };
  } catch {
    return { ok: false, reason: 'entrée illisible' };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Relecture et revalidation d'une livraison rangée.

const isIso = (value: unknown): value is string => typeof value === 'string' && ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));

/** Livraison relue champ par champ (`suivi.json` est modifiable) ; raison de l'écart sinon. `key` : id de version du fichier. */
export function validateLivraison(key: string, raw: unknown, now: Date): Checked<Livraison> {
  try {
    if (!isRecord(raw)) return bad('objet attendu');
    const version = versionOf(own(raw, 'version'), 'version');
    if (!version.ok) return version;
    if (version.value.id !== key) return bad('version.id différent de la clé');
    const ouvertLe = own(raw, 'ouvertLe');
    if (!isIso(ouvertLe)) return bad('ouvertLe : date ISO attendue');
    let perimetre: Perimeter | null = null;
    const rawPerimeter = own(raw, 'perimetre');
    if (rawPerimeter !== null && rawPerimeter !== undefined) {
      const checked = perimeterOf(rawPerimeter);
      if (!checked.ok) return checked;
      perimetre = checked.value;
    }
    const reference = weeksOf(own(raw, 'reference') ?? [], 'reference', REFERENCE_WEEKS);
    if (!reference.ok) return reference;
    const semaines = weeksOf(own(raw, 'semaines') ?? [], 'semaines', FOLLOWED_WEEKS);
    if (!semaines.ok) return semaines;
    const mep = version.value.mep;
    if (perimetre !== null) {
      const expected = referenceMondays(mep);
      if (reference.value.length !== REFERENCE_WEEKS || reference.value.some((week, index) => week.debut !== expected[index])) return bad('reference : les 8 lundis avant la MEP attendus');
      const problem = calendarProblem(reference.value, expected, now, 'reference', mep) ?? calendarProblem(semaines.value, followedMondays(mep), now, 'semaines', mep);
      if (problem !== null) return bad(problem);
    } else if (reference.value.length > 0 || semaines.value.length > 0) return bad('une livraison en attente ne porte ni référence ni semaine');

    const others = otherDeliveriesOf(own(raw, 'autresLivraisons') ?? []);
    if (!others.ok) return others;
    let resume: string | null = null;
    const rawSummary = own(raw, 'resume');
    if (rawSummary !== null && rawSummary !== undefined) {
      const checked = lineOf(rawSummary, MAX_SUMMARY, 'resume');
      if (!checked.ok) return checked;
      resume = checked.value;
    }
    const latest = own(raw, 'dernierReleve') ?? own(raw, 'dernierRelevé');
    if (latest !== null && latest !== undefined && !isIso(latest)) return bad('dernierReleve : date ISO attendue');
    const rawRuns = own(raw, 'runs') ?? [];
    if (!Array.isArray(rawRuns) || rawRuns.length > MAX_RUNS_PER_DELIVERY) return bad(`runs : ${MAX_RUNS_PER_DELIVERY} identifiants au plus`);
    const runs: string[] = [];
    for (const run of rawRuns) {
      if (typeof run !== 'string' || !isRunIdShape(run)) return bad('runs : identifiant de run invalide');
      if (!runs.includes(run)) runs.push(run);
    }

    let attente: Livraison['attente'] = null;
    const rawWaiting = own(raw, 'attente');
    if (rawWaiting !== null && rawWaiting !== undefined) {
      if (!isRecord(rawWaiting)) return bad('attente : objet { texte, runId } attendu');
      const texte = lineOf(own(rawWaiting, 'texte'), MAX_WAITING, 'attente.texte');
      if (!texte.ok) return texte;
      const runId = own(rawWaiting, 'runId');
      if (typeof runId !== 'string' || !isRunIdShape(runId)) return bad('attente.runId : identifiant de run invalide');
      attente = { texte: texte.value, runId };
    }
    if (perimetre === null && attente === null) return bad('ni périmètre ni attente');

    let clotureDemandeeLe: string | null = null;
    const rawClose = own(raw, 'clotureDemandeeLe');
    if (rawClose !== null && rawClose !== undefined) {
      if (!isIso(rawClose)) return bad('clotureDemandeeLe : date ISO attendue');
      clotureDemandeeLe = rawClose;
    }

    let bilan: Livraison['bilan'] = null;
    const rawBilan = own(raw, 'bilan');
    if (rawBilan !== null && rawBilan !== undefined) {
      if (!isRecord(rawBilan)) return bad('bilan : objet attendu');
      const verdict = own(rawBilan, 'verdict');
      if (typeof verdict !== 'string' || !(VERDICTS as readonly string[]).includes(verdict)) return bad('bilan.verdict invalide');
      const texte = blockOf(own(rawBilan, 'texte'), MAX_VERDICT_TEXT, 'bilan.texte');
      if (!texte.ok) return texte;
      const le = own(rawBilan, 'le');
      if (!isIso(le)) return bad('bilan.le : date ISO attendue');
      const runId = own(rawBilan, 'runId');
      if (typeof runId !== 'string' || !isRunIdShape(runId)) return bad('bilan.runId : identifiant de run invalide');
      if (perimetre === null) return bad('un bilan exige un suivi ouvert');
      bilan = { verdict: verdict as Verdict, texte: texte.value, le, runId };
    }
    return good({
      version: version.value, ouvertLe, perimetre, reference: reference.value, semaines: semaines.value, autresLivraisons: others.value,
      resume, dernierReleve: (latest as string | null | undefined) ?? null, runs, attente, clotureDemandeeLe, bilan,
    });
  } catch {
    return bad('entrée illisible');
  }
}

/** Pure : valide un texte de suivi.json. Fichier inutilisable : `ok: false` ; livraison fautive : écartée seule, avertissement. */
export function parseFollowup(text: string, now: Date = new Date()): FollowupRead {
  if (Buffer.byteLength(text, 'utf8') > MAX_FOLLOWUP_BYTES) return { ok: false, error: `fichier trop grand (plus de ${MAX_FOLLOWUP_BYTES / 1024} Ko)` };
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: false, error: 'JSON illisible' };
  }
  if (!isRecord(data)) return { ok: false, error: 'la racine doit être un objet' };
  if (data.schemaVersion !== 1) return { ok: false, error: 'schemaVersion 1 attendue' };
  if (!isRecord(data.livraisons)) return { ok: false, error: 'livraisons : objet attendu' };
  const keys = Object.keys(data.livraisons);
  const livraisons: Record<string, Livraison> = {};
  const warnings: string[] = [];
  for (const key of keys) {
    if (Object.keys(livraisons).length >= MAX_FOLLOWUP_LIVRAISONS) {
      warnings.push(`${keys.length} livraisons : seules les ${MAX_FOLLOWUP_LIVRAISONS} premières sont gardées`);
      break;
    }
    if (!VERSION_ID.test(key)) { warnings.push('livraison écartée : identifiant de version invalide'); continue; }
    const checked = validateLivraison(key, data.livraisons[key], now);
    if (checked.ok) livraisons[key] = checked.value;
    else warnings.push(`livraison ${key} écartée : ${checked.reason}`);
  }
  return { ok: true, livraisons, warnings: warnings.slice(0, 20) };
}

const errorCode = (error: unknown) => (error as NodeJS.ErrnoException).code ?? 'erreur de lecture';

/** Fichier absent : aucun suivi. Jamais d'exception, jamais un chemin absolu dans un message, aucun lien suivi. */
export function readFollowup(subjectId: string, dir: string = subjectsDir(), now: Date = new Date()): FollowupRead {
  const none: FollowupRead = { ok: true, livraisons: {}, warnings: [] };
  if (typeof subjectId !== 'string' || !SUBJECT_ID_PATTERN.test(subjectId) || isReservedName(subjectId)) return { ok: false, error: 'id de sujet invalide' };
  const unreadable = (error: string): FollowupRead => ({ ok: false, error });
  const folder = path.join(dir, subjectId);
  try {
    let stats;
    try {
      stats = lstatSync(folder);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'ENOENT' || code === 'ENOTDIR') return none;
      return unreadable(`dossier illisible (${code})`);
    }
    if (stats.isSymbolicLink()) return unreadable('lien refusé : le dossier du sujet est un lien symbolique ou une jonction');
    if (!stats.isDirectory()) return none;
    if (path.basename(realpathSync.native(folder)) !== subjectId) return none;
    const file = path.join(folder, FOLLOWUP_FILE);
    try {
      stats = lstatSync(file);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'ENOENT' || code === 'ENOTDIR') return none;
      return unreadable(`${FOLLOWUP_FILE} illisible (${code})`);
    }
    if (stats.isSymbolicLink()) return unreadable(`lien refusé : ${FOLLOWUP_FILE} est un lien symbolique`);
    if (!stats.isFile()) return unreadable(`${FOLLOWUP_FILE} n'est pas un fichier`);
    if (stats.size > MAX_FOLLOWUP_BYTES) return unreadable(`fichier trop grand (plus de ${MAX_FOLLOWUP_BYTES / 1024} Ko)`);
    const bytes = readFileSync(file);
    if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) {
      return unreadable('fichier en UTF-16, à réenregistrer en UTF-8');
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return unreadable('encodage non UTF-8, à réenregistrer en UTF-8');
    }
    return parseFollowup(text, now);
  } catch (error) {
    return unreadable(`lecture impossible (${errorCode(error)})`);
  }
}

/** Texte écrit : livraisons triées par id, deux espaces, saut de ligne final. */
export function serializeFollowup(livraisons: Record<string, Livraison>): string {
  const sorted: Record<string, Livraison> = {};
  for (const key of Object.keys(livraisons).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) sorted[key] = livraisons[key];
  return JSON.stringify({ schemaVersion: 1, livraisons: sorted }, null, 2) + '\n';
}

// ---------------------------------------------------------------------------------------------------------------------
// Écriture.

/** Fusionne une entrée validée dans le suivi rangé (ou crée la livraison). Pure ; `existing` n'est pas modifié. */
export function applyEntry(existing: Livraison | null, entry: ReleveEntry, context: { runId: string; now: Date }): Livraison {
  const nowIso = context.now.toISOString();
  const opened = existing !== null && existing.perimetre !== null;
  const base: Livraison = existing !== null
    ? { ...existing, runs: [...existing.runs] }
    : { version: entry.version, ouvertLe: nowIso, perimetre: null, reference: [], semaines: [], autresLivraisons: [], resume: null, dernierReleve: null, runs: [], attente: null, clotureDemandeeLe: null, bilan: null };
  if (!opened) base.version = entry.version;
  if (entry.perimetre !== null && entry.reference !== null) {
    base.perimetre = entry.perimetre;
    base.reference = entry.reference;
    base.attente = null;
    base.ouvertLe = nowIso;
  } else if (entry.attente !== null && base.perimetre === null) {
    base.attente = { texte: entry.attente, runId: context.runId };
  }
  if (base.perimetre !== null && entry.semaines.length > 0) {
    const byStart = new Map(base.semaines.map((week) => [week.debut, week] as const));
    for (const week of entry.semaines) byStart.set(week.debut, week);
    base.semaines = [...byStart.values()].sort((a, b) => (a.debut < b.debut ? -1 : a.debut > b.debut ? 1 : 0));
    base.dernierReleve = nowIso;
  }
  if (entry.autresLivraisons !== null) base.autresLivraisons = entry.autresLivraisons;
  if (entry.resume !== null) base.resume = entry.resume;
  if (!base.runs.includes(context.runId)) base.runs = [...base.runs, context.runId].slice(-MAX_RUNS_PER_DELIVERY);
  if (entry.bilan !== null && base.perimetre !== null) base.bilan = { verdict: entry.bilan.verdict, texte: entry.bilan.texte, le: nowIso, runId: context.runId };
  return base;
}

export interface FollowupSummary { sujet: string; version: string; semaines: number; ouvert: boolean; bilan: boolean; attente: boolean }
export interface RecordResult {
  recorded: number;
  discarded: number;
  /** Bilans rangés par ce relevé. */
  bilans: number;
  warnings: string[];
  suivis: FollowupSummary[];
}
export interface RecordOptions {
  runId: string;
  now?: Date;
  /** Sujet du run (`meta.subjectId`) : seul ce sujet est accepté ; `null` : tout sujet actif. */
  scope: string | null;
  dir?: string;
  lockWaitMs?: number;
}

/**
 * Range les entrées du bloc `releves` (objets bruts, non fiables) dans les `suivi.json` des sujets. Chaque entrée est
 * validée seule : sujet lisible, actif et dans la portée, forme, calendrier, état du suivi ; une entrée fautive est écartée
 * avec une raison. Un `suivi.json` illisible n'est jamais écrasé : ses entrées sont écartées. Ne lève pas, sauf si le
 * verrou ne vient pas (alors tout est écarté avec la raison).
 */
export async function recordReleves(entries: readonly unknown[], options: RecordOptions): Promise<RecordResult> {
  const dir = options.dir ?? subjectsDir();
  const now = options.now ?? new Date();
  const result: RecordResult = { recorded: 0, discarded: 0, bilans: 0, warnings: [], suivis: [] };
  const discard = (index: number, reason: string) => {
    result.discarded++;
    result.warnings.push(`Relevé ${index + 1} écarté : ${reason}.`);
  };
  if (entries.length === 0) return result;
  if (!isRunIdShape(options.runId)) {
    entries.forEach((_, index) => discard(index, 'identifiant de run invalide'));
    return result;
  }
  let lock;
  try {
    lock = await acquireQueueLock({ name: 'subjects', lockDir: dir, waitMs: options.lockWaitMs ?? FOLLOWUP_LOCK_WAIT_MS });
  } catch (error) {
    if (error instanceof LockTimeoutError) {
      entries.forEach((_, index) => discard(index, 'verrou des sujets indisponible'));
      return result;
    }
    throw error;
  }
  try {
    const states = new Map<string, { livraisons: Record<string, Livraison>; changed: boolean } | { error: string }>();
    const touched = new Map<string, FollowupSummary>();
    // Entrées rangées par sujet : une écriture qui échoue ne retire que celles de son sujet.
    const counts = new Map<string, { recorded: number; bilans: number }>();
    for (const [index, raw] of entries.entries()) {
      const subject = isRecord(raw) ? own(raw, 'sujet') : undefined;
      if (typeof subject !== 'string' || !SUBJECT_ID_PATTERN.test(subject) || isReservedName(subject)) { discard(index, 'sujet absent ou hors motif'); continue; }
      if (options.scope !== null && subject !== options.scope) { discard(index, 'sujet hors de la portée du run'); continue; }
      let state = states.get(subject);
      if (state === undefined) {
        const read = readSubject(subject, dir);
        if (read === null) state = { error: 'sujet introuvable' };
        else if (!read.ok) state = { error: 'sujet illisible' };
        else if (read.subject.status !== 'actif') state = { error: 'sujet clos' };
        else {
          const current = readFollowup(subject, dir, now);
          if (!current.ok) state = { error: `${FOLLOWUP_FILE} illisible (${current.error}), à corriger ou supprimer à la main` };
          else if (current.warnings.length > 0) {
            // Une livraison écartée à la relecture serait perdue à la réécriture : même refus qu'un fichier illisible.
            for (const warning of current.warnings) result.warnings.push(`${FOLLOWUP_FILE} : ${warning}.`);
            state = { error: `${FOLLOWUP_FILE} contient une livraison écartée à la relecture (fautive ou au-delà de ${MAX_FOLLOWUP_LIVRAISONS}) : réparer le fichier à la main` };
          } else state = { livraisons: current.livraisons, changed: false };
        }
        states.set(subject, state);
      }
      if ('error' in state) { discard(index, state.error); continue; }
      const id = isRecord(raw) && isRecord(own(raw, 'version')) ? own(own(raw, 'version') as Record<string, unknown>, 'id') : undefined;
      const existing = typeof id === 'string' && Object.hasOwn(state.livraisons, id) ? state.livraisons[id] : null;
      const checked = validateReleveEntry(raw, { now, existing });
      if (!checked.ok) { discard(index, checked.reason); continue; }
      const { entry } = checked;
      if (existing === null && Object.keys(state.livraisons).length >= MAX_FOLLOWUP_LIVRAISONS) { discard(index, `${MAX_FOLLOWUP_LIVRAISONS} livraisons au plus par sujet`); continue; }
      const next = applyEntry(existing, entry, { runId: options.runId, now });
      const candidate = { ...state.livraisons, [entry.version.id]: next };
      if (Buffer.byteLength(serializeFollowup(candidate), 'utf8') > MAX_FOLLOWUP_BYTES) { discard(index, `${FOLLOWUP_FILE} dépasserait ${MAX_FOLLOWUP_BYTES / 1024} Ko`); continue; }
      state.livraisons = candidate;
      state.changed = true;
      result.recorded++;
      const count = counts.get(subject) ?? { recorded: 0, bilans: 0 };
      count.recorded++;
      if (next.bilan !== null) count.bilans++;
      counts.set(subject, count);
      for (const warning of checked.warnings) result.warnings.push(`Relevé ${index + 1} : ${warning}.`);
      if (next.bilan !== null) result.bilans++;
      touched.set(`${subject}\n${entry.version.id}`, {
        sujet: subject, version: entry.version.id, semaines: next.semaines.length,
        ouvert: stateOf(next) === 'ouvert', bilan: next.bilan !== null, attente: stateOf(next) === 'attente',
      });
    }
    for (const [subject, state] of states) {
      if ('error' in state || !state.changed) continue;
      try {
        writeTextAtomic(path.join(dir, subject, FOLLOWUP_FILE), serializeFollowup(state.livraisons));
      } catch (error) {
        // Écriture impossible : les entrées de ce sujet n'ont pas été rangées.
        for (const [key, summary] of touched) if (summary.sujet === subject) touched.delete(key);
        const lost = counts.get(subject) ?? { recorded: 0, bilans: 0 };
        result.warnings.push(`Écriture de ${FOLLOWUP_FILE} impossible pour un sujet (${errorCode(error)}).`);
        result.discarded += lost.recorded;
        result.recorded -= lost.recorded;
        result.bilans -= lost.bilans;
      }
    }
    result.suivis = [...touched.values()];
    return result;
  } finally {
    lock.release();
  }
}

export type CloseResult = { ok: true; at: string } | { ok: false; code: 1 | 2; message: string };
const CLOSE_REFUSAL = 'Clôture impossible : ';

/** Pose `clotureDemandeeLe` sur un suivi existant et non clos (CLI `sujet suivi clore`). Rien n'est écrit au premier refus. */
export async function requestClose(subjectId: string, versionId: string, now: Date = new Date(), options: { dir?: string; lockWaitMs?: number } = {}): Promise<CloseResult> {
  const dir = options.dir ?? subjectsDir();
  const refuse = (message: string): CloseResult => ({ ok: false, code: 2, message: `${CLOSE_REFUSAL}${message}` });
  if (typeof subjectId !== 'string' || !SUBJECT_ID_PATTERN.test(subjectId) || isReservedName(subjectId)) return refuse('id de sujet invalide');
  if (typeof versionId !== 'string' || !VERSION_ID.test(versionId)) return refuse('id de version invalide (1 à 12 chiffres attendus)');
  const read = readSubject(subjectId, dir);
  if (read === null) return refuse(`sujet introuvable : ${subjectId}`);
  if (!read.ok) return refuse(`sujet illisible : ${subjectId} (${read.error})`);
  if (read.subject.status !== 'actif') return refuse(`le sujet ${subjectId} est clos`);
  let lock;
  try {
    lock = await acquireQueueLock({ name: 'subjects', lockDir: dir, waitMs: options.lockWaitMs ?? FOLLOWUP_LOCK_WAIT_MS });
  } catch (error) {
    if (error instanceof LockTimeoutError) return { ok: false, code: 1, message: `${CLOSE_REFUSAL}${error.message}` };
    throw error;
  }
  try {
    const current = readFollowup(subjectId, dir, now);
    if (!current.ok) return refuse(`${FOLLOWUP_FILE} inutilisable (${current.error}), à corriger ou supprimer à la main`);
    if (current.warnings.length > 0) {
      return refuse(`${FOLLOWUP_FILE} contient une livraison écartée à la relecture (${current.warnings.join(' ; ')}) : réparer le fichier à la main, sans quoi l'écriture la perdrait`);
    }
    const livraison = Object.hasOwn(current.livraisons, versionId) ? current.livraisons[versionId] : undefined;
    if (livraison === undefined) return refuse(`aucun suivi pour la version ${versionId} du sujet ${subjectId}`);
    if (livraison.bilan !== null) return refuse(`le suivi de la version ${versionId} est déjà clos`);
    if (livraison.perimetre === null) return refuse(`le suivi de la version ${versionId} est en attente de ses pages à suivre : rien à clore`);
    const at = now.toISOString();
    const next = { ...current.livraisons, [versionId]: { ...livraison, clotureDemandeeLe: at } };
    try {
      writeTextAtomic(path.join(dir, subjectId, FOLLOWUP_FILE), serializeFollowup(next));
    } catch (error) {
      return { ok: false, code: 1, message: `${CLOSE_REFUSAL}écriture impossible (${errorCode(error)})` };
    }
    return { ok: true, at };
  } finally {
    lock.release();
  }
}
