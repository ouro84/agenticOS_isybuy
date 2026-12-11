// Agenda de l'écran « Aujourd'hui » (#48, ADR-0055) : le cache `agenda.json` de l'action `fournit: agenda`, enrichi à la
// lecture du support de chaque réunion (D331, D348) : le dernier run de l'action nommée par la réunion dont l'échéance
// (ADR-0054) vaut le jour de la réunion. Lecture seule : rien n'est écrit, aucune valeur de l'agenda ne passe à une ligne
// de commande (« Préparer » passe par POST /api/runs, qui revalide tout).

import { paramPatternRegExp } from '../registry/schema.ts';
import type { Action, Registry } from '../registry/schema.ts';
import { AGENDA_FILE, MAX_AGENDA_BLOCK_BYTES, parseAgendaFile } from '../runs/agenda.ts';
import type { Agenda, Meeting } from '../runs/agenda.ts';
import { isFinal } from '../runs/status.ts';
import { echeanceOf, echeanceTimeOf, isBrouillonPending, isBrouillonRun, localDay } from './decide.ts';
import { ProvidedFeed } from './feed.ts';
import type { FeedOptions, FeedState } from './feed.ts';
import type { IndexedRun, RunIndex } from './index.ts';
import { brouillonMarkOf } from './marks.ts';
import { isOpenBlockedOutput } from './open.ts';
import { ancestorsOf } from './run-outputs.ts';

/** Pièce qui sert de support : `runId` est celui du run qui la **possède** (le dernier run ou son plus proche ancêtre). */
export interface SupportOutput {
  runId: string;
  n: number;
  name: string;
}

export type Support =
  | { state: 'running'; runId: string; since: string }
  | { state: 'ready'; runId: string; at: string; output: SupportOutput | null; pending: boolean }
  | { state: 'waiting'; runId: string; status: string }
  | { state: 'failed'; runId: string; status: string; at: string };

export interface MeetingPrep {
  actionId: string;
  label: string;
  /** Paramètre d'échéance de l'action (`echeance`), qui reçoit le jour de la réunion, ou son jour + heure. */
  param: string;
  /**
   * Valeur que « Préparer » envoie dans `param` : `AAAA-MM-JJ_HHMM` du début local de la réunion quand le motif du
   * paramètre l'accepte (#250, ADR-0071), sinon le jour `AAAA-MM-JJ`.
   */
  value: string;
  /** L'action se lance avec ce seul paramètre (aucun autre requis sans défaut) : « Préparer » est proposé. */
  launchable: boolean;
  support: Support | null;
}

export interface MeetingView extends Omit<Meeting, 'actionId'> {
  /** Jour local de la réunion, AAAA-MM-JJ. */
  day: string;
  prep: MeetingPrep | null;
}

export type AgendaView =
  | { available: false }
  | (FeedState & {
    available: true;
    truncated: boolean;
    /** Jours lus par la dernière lecture valide ; vide sans cache. */
    days: string[];
    today: string;
    meetings: MeetingView[];
  });

/** Taille maximale lue d'un agenda.json (le bloc plafonne à 128 Ko ; le fichier est plus petit). */
const MAX_AGENDA_FILE_BYTES = 2 * MAX_AGENDA_BLOCK_BYTES;
const READY = new Set(['OK', 'PARTIEL']);
const WAITING = new Set(['A_REPONDRE', 'A_VALIDER']);

export interface AgendaOptions extends Omit<FeedOptions<Agenda>, 'role' | 'file' | 'maxBytes' | 'parse' | 'label' | 'registry' | 'index'> {
  registry: () => { registry: Pick<Registry, 'actions'> };
  index: Pick<RunIndex, 'list'> & Partial<Pick<RunIndex, 'get' | 'ingest' | 'childrenOf' | 'rootOf'>>;
  /** Jour local d'un instant (AAAA-MM-JJ) ; injectable (tests, fuseau). */
  dayOf?: (ms: number) => string;
  /** Heure locale d'un instant (HHMM) ; injectable (tests, fuseau). */
  timeOf?: (ms: number) => string;
}

/** Heure locale du poste, HHMM. */
function localTime(ms: number): string {
  const date = new Date(ms);
  return `${String(date.getHours()).padStart(2, '0')}${String(date.getMinutes()).padStart(2, '0')}`;
}

const DAY_MS = 86_400_000;
const dayNumber = (day: string): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY_MS;
/** Fenêtre d'un jour d'agenda : de la veille à J+7 (dates AAAA-MM-JJ, sans fuseau). */
export function inWindow(day: string, today: string): boolean {
  const delta = dayNumber(day) - dayNumber(today);
  return delta >= -1 && delta <= 7;
}

const createdOf = (entry: IndexedRun): number => {
  const value = Date.parse(entry.meta.createdAt ?? entry.meta.startedAt ?? '');
  return Number.isNaN(value) ? 0 : value;
};

/**
 * Première sortie `.pptx`, sinon la première qui s'ouvre ; null sans sortie ouvrable. Position `n` = rang dans
 * `meta.outputs`. Une sortie `.html` n'est jamais ouverte (`isOpenBlockedOutput`) : elle n'est pas proposée.
 */
export function supportOutput(outputs: unknown): { n: number; name: string } | null {
  if (!Array.isArray(outputs)) return null;
  const names = outputs.slice(0, 50).map((value) => (typeof value === 'string' && !isOpenBlockedOutput(value) ? value : null));
  const pick = names.findIndex((name) => name !== null && name.toLowerCase().endsWith('.pptx'));
  const n = pick >= 0 ? pick : names.findIndex((name) => name !== null);
  if (n < 0) return null;
  const name = names[n]!.split(/[\\/]/).pop() ?? names[n]!;
  return { n, name: name.slice(0, 200) };
}

/** Le motif d'un paramètre accepte la valeur entière ; un motif illisible n'accepte rien (le chargeur l'a déjà refusé). */
function acceptsValue(pattern: string, value: string): boolean {
  try {
    return paramPatternRegExp(pattern).test(value);
  } catch {
    return false;
  }
}

/**
 * Support d'un run : sa propre pièce ouvrable, sinon celle du plus proche ancêtre qui en a une (une suite sans fichier
 * propre pointe vers la pièce de la lignée, #250). Sans `get` dans l'index, seules les pièces propres comptent.
 */
export function supportOutputOf(entry: IndexedRun, index: { get?: (id: string) => IndexedRun | undefined }): SupportOutput | null {
  const own = supportOutput(entry.meta.outputs);
  if (own) return { runId: entry.folder, ...own };
  const get = index.get;
  if (!get) return null;
  // Rappel enveloppé : `get` est une méthode de la classe RunIndex, elle ne se détache pas de son objet.
  for (const ancestor of ancestorsOf({ get: (id) => get.call(index, id) }, entry)) {
    const found = supportOutput(ancestor.meta.outputs);
    if (found) return { runId: ancestor.folder, ...found };
  }
  return null;
}

export class AgendaService {
  private readonly feed: ProvidedFeed<Agenda>;
  private readonly options: AgendaOptions;
  private readonly now: () => number;
  private readonly dayOf: (ms: number) => string;
  private readonly timeOf: (ms: number) => string;

  constructor(options: AgendaOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.dayOf = options.dayOf ?? ((ms) => localDay(new Date(ms)));
    this.timeOf = options.timeOf ?? localTime;
    this.feed = new ProvidedFeed<Agenda>({
      ...options, role: 'agenda', file: AGENDA_FILE, maxBytes: MAX_AGENDA_FILE_BYTES, parse: parseAgendaFile, label: 'agenda',
    });
  }

  refresh = () => this.feed.refresh();
  startupRefresh = () => this.feed.startupRefresh();
  stop = () => this.feed.stop();

  /** Ce que GET /api/agenda rend ; jamais d'exception. */
  view(): AgendaView {
    const current = this.feed.current();
    if (current === null) return { available: false };
    const today = this.dayOf(this.now());
    const agenda = current.data;
    const actions = this.options.registry().registry.actions;
    const runs = agenda !== null && agenda.meetings.some((meeting) => meeting.actionId !== null) ? this.options.index.list() : [];
    const meetings: MeetingView[] = [];
    for (const meeting of agenda?.meetings ?? []) {
      const day = this.dayOf(Date.parse(meeting.start));
      // Une réunion hors des jours lus n'est pas montrée : la lecture ne garantit rien d'autre. Ni hors de la fenêtre
      // de la veille à J+7 : le jour d'une réunion devient l'échéance d'une préparation, il reste proche.
      if (!agenda!.days.includes(day) || !inWindow(day, today)) continue;
      const { actionId, ...rest } = meeting;
      meetings.push({ ...rest, day, prep: actionId === null ? null : this.prepOf(actions, runs, actionId, day, this.timeOf(Date.parse(meeting.start))) });
    }
    return {
      available: true, ...current.state, truncated: agenda?.truncated ?? false, days: agenda?.days ?? [], today, meetings,
    };
  }

  /**
   * Préparation d'une réunion : action du registre courant qui déclare `echeance`, et état de son dernier run pour ce jour
   * (et, quand l'échéance du run porte une heure, pour cette heure : deux réunions le même jour ont chacune leur support).
   */
  private prepOf(actions: readonly Action[], runs: readonly IndexedRun[], actionId: string, day: string, time: string): MeetingPrep | null {
    const action = actions.find((candidate) => candidate.id === actionId);
    if (!action || action.runner === 'cloud-trigger' || typeof action.echeance !== 'string' || action.echeance === '') return null;
    const param = action.echeance;
    const launchable = action.params.every((entry) => entry.name === param || !entry.required || entry.default !== undefined);
    const mine = runs.filter((entry) => {
      if (entry.meta.actionId !== actionId || echeanceOf(action, entry.meta.params) !== day) return false;
      const runTime = echeanceTimeOf(action, entry.meta.params);
      return runTime === null || runTime === time;
    });
    const last = [...mine].sort((a, b) => createdOf(b) - createdOf(a) || (a.folder < b.folder ? 1 : -1))[0];
    const declared = action.params.find((entry) => entry.name === param);
    const value = declared?.pattern !== undefined && acceptsValue(declared.pattern, `${day}_${time}`) ? `${day}_${time}` : day;
    return { actionId, label: action.label, param, value, launchable, support: last ? this.supportOf(last) : null };
  }

  private supportOf(entry: IndexedRun): Support {
    const status = entry.meta.status;
    const at = entry.meta.endedAt ?? entry.meta.startedAt ?? entry.meta.createdAt;
    if (!isFinal(status)) return { state: 'running', runId: entry.folder, since: entry.meta.startedAt ?? entry.meta.createdAt };
    if (READY.has(status)) {
      const children = this.options.index.childrenOf?.(entry.folder) ?? [];
      // Seul un brouillon (`fournit: brouillon`) attend dans « À décider » ; un autre rituel prêt n'y est pas.
      const index = this.options.index;
      const brouillon = isBrouillonRun(entry, { get: (id) => index.get?.(id), ...(index.rootOf && { rootOf: (id: string) => index.rootOf!(id) }) });
      const pending = isBrouillonPending({ status, brouillon, childrenCount: children.length, mark: brouillonMarkOf(entry.marks.brouillon) });
      return { state: 'ready', runId: entry.folder, at, output: supportOutputOf(entry, index), pending };
    }
    if (WAITING.has(status)) return { state: 'waiting', runId: entry.folder, status };
    return { state: 'failed', runId: entry.folder, status, at };
  }
}
