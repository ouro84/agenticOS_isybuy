// Données dérivées de l'accueil (« Le QG d'iZy », DESIGN.md, Layout > Accueil) : horloge, réglages de persona,
// familles d'outils, passages planifiés et recharge, pannes récentes. Rien n'est inventé : tout vient de l'API
// (`/api/runs`, `/api/inbox`, `/api/actions`, `/api/persona`) ; ce module ne fait que trier et mettre en forme.
import { useEffect, useState } from 'react';
import type { ActionSummary, RunStatus, RunSummary } from './api.ts';
import { subscribe } from './events.ts';
import { emptyPersona, loadPersona } from './izy/persona.ts';
import type { PersonaPayload } from './izy/persona.ts';

const NBSP = ' ';
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** Places d'exécution du serveur (`DEFAULT_MAX_RUNS` de `src/runs/queue.ts`) : l'API ne les expose pas encore. */
export const MAX_RUNS = 3;

/** Statuts d'une panne au sens de l'accueil : panne, échec, délai dépassé. */
export const FAILING: readonly RunStatus[] = ['PANNE', 'ECHEC', 'TIMEOUT'];
export const isFailing = (status: RunStatus): boolean => FAILING.includes(status);

/** Horloge de l'affichage : le texte vieillit sans recharger les données. */
export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** persona.yaml (`/api/persona`), relu sur l'événement de bus `persona` ; vide tant qu'il n'a pas répondu. */
export function usePersona(): PersonaPayload {
  const [persona, setPersona] = useState<PersonaPayload>(emptyPersona);
  useEffect(() => {
    let controller = new AbortController();
    const load = (): void => {
      controller.abort();
      controller = new AbortController();
      loadPersona(fetch, controller.signal)
        .then(setPersona)
        .catch(() => undefined);
    };
    load();
    const unsubscribe = subscribe((event) => {
      if (event.type === 'persona') load();
    });
    return () => {
      unsubscribe();
      controller.abort();
    };
  }, []);
  return persona;
}

/** « AAAA-MM-JJ » en heure locale. */
export function localDayKey(time: number): string {
  const date = new Date(time);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Minuit local du jour de `time`. */
export function localMidnight(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** « 12:45 », heure locale sur 24 h. */
export function hm(time: number): string {
  const date = new Date(time);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Pas possibles des graduations de la frise « Aujourd'hui », du plus fin au plus large. */
const TICK_STEPS_MS = [1_800_000, 3_600_000, 7_200_000, 10_800_000, 14_400_000, 21_600_000];
/** Au-delà, les heures se chevauchent sur une carte « En cours » de 400 px. */
const MAX_TICKS = 11;

/**
 * Graduations de la frise entre `start` et `end` : le pas le plus fin (demi-heure, heure, 2, 3, 4 ou 6 heures) qui en
 * donne au plus 11, chacune alignée sur un multiple du pas depuis `midnight` (heures paires pour un pas de deux heures).
 */
export function timelineTicks(start: number, end: number, midnight: number): number[] {
  const at = (step: number): number[] => {
    const ticks: number[] = [];
    for (let t = midnight + Math.ceil((start - midnight) / step) * step; t <= end; t += step) ticks.push(t);
    return ticks;
  };
  for (const step of TICK_STEPS_MS) {
    const ticks = at(step);
    if (ticks.length <= MAX_TICKS) return ticks;
  }
  return at(TICK_STEPS_MS[TICK_STEPS_MS.length - 1]);
}

const shortDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'numeric' });

/** « aujourd'hui », « demain », sinon « lun. 24/11 ». */
export function dayLabel(time: number, now: number): string {
  const days = Math.round((localMidnight(time) - localMidnight(now)) / DAY_MS);
  if (days === 0) return 'aujourd’hui';
  if (days === 1) return 'demain';
  if (days === -1) return 'hier';
  return shortDay.format(new Date(time));
}

/** « 16/11 » */
export function dayMonth(time: number): string {
  const date = new Date(time);
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** Délai relatif d'un passage : « dans 20 min », « dans 1 h 28 », « dans 3 j », « en retard ». */
export function relIn(time: number, now: number): string {
  const ms = time - now;
  if (ms < 0) return 'passé';
  const minutes = Math.round(ms / MINUTE_MS);
  if (minutes < 60) return `dans${NBSP}${minutes}${NBSP}min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `dans${NBSP}${hours}${NBSP}h${NBSP}${String(minutes % 60).padStart(2, '0')}`;
  return `dans${NBSP}${Math.round(ms / DAY_MS)}${NBSP}j`;
}

/** Chrono d'un run : « 04:12 », « 1:02:09 ». */
export function chrono(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}

/** Âge d'une étape : « il y a 5 s », « il y a 2 min 05 ». */
export function agoShort(time: number, now: number): string {
  const s = Math.max(0, Math.round((now - time) / 1000));
  if (s < 60) return `il y a${NBSP}${s}${NBSP}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `il y a${NBSP}${m}${NBSP}min${NBSP}${String(s % 60).padStart(2, '0')}`;
  return `il y a${NBSP}${Math.floor(m / 60)}${NBSP}h${NBSP}${String(m % 60).padStart(2, '0')}`;
}

/** Instant d'arrivée d'un CR : sa fin, à défaut sa création. */
export const arrival = (run: RunSummary): number => Date.parse(run.endedAt ?? run.createdAt);

/** Instant de départ d'un run : son démarrage, à défaut sa création. */
export const startOf = (run: RunSummary): number => Date.parse(run.startedAt ?? run.createdAt);

/** Jours entiers d'attente d'un CR. */
export const waitingDays = (run: RunSummary, now: number): number => Math.floor((now - arrival(run)) / DAY_MS);

// ---------------------------------------------------------------------------------------------------------------
// Familles d'outils (Dernière action) : même découpage que la maquette.

export type ToolFamily = 'jira' | 'equip' | 'cmd' | 'read' | 'explo' | 'write' | 'agent' | 'web' | 'other';

export function toolFamily(name: string): { key: ToolFamily; label: string } {
  if (/^mcp__.*atlassian|jira/i.test(name)) return { key: 'jira', label: 'Lecture Jira' };
  if (name === 'ToolSearch' || name === 'Skill') return { key: 'equip', label: 'Équipement' };
  if (name === 'Bash' || name === 'PowerShell') return { key: 'cmd', label: 'Commande' };
  if (name === 'Read') return { key: 'read', label: 'Lecture' };
  if (name === 'Glob' || name === 'Grep') return { key: 'explo', label: 'Exploration' };
  if (name === 'Write' || name === 'Edit' || name === 'NotebookEdit') return { key: 'write', label: 'Écriture' };
  if (name === 'Agent' || name === 'Task') return { key: 'agent', label: 'Sous-agent' };
  if (name === 'WebFetch' || name === 'WebSearch') return { key: 'web', label: 'Recherche web' };
  return { key: 'other', label: 'Outil' };
}

/** Nom d'outil lisible : `mcp__serveur__outil` → `outil`. */
export function shortTool(name: string): string {
  const parts = name.split('__');
  return parts.length >= 3 ? parts.slice(2).join('__') : name;
}

// ---------------------------------------------------------------------------------------------------------------
// Passages planifiés (À venir)

export interface Passage {
  action: ActionSummary;
  /** Prochain passage (ms). */
  at: number;
  /** Dernier résultat connu. */
  last: { status: RunStatus; at: number } | null;
  /** Passage manqué du Planificateur. */
  missed: { at: number; code: string } | null;
  /** Recharge de 0 à 1 entre le dernier déclenchement et le prochain ; null si rien n'est mesuré. */
  recharge: number | null;
  /** Déclencheur cloud : ni Planificateur ni recharge mesurée. */
  cloud: boolean;
}

const DOW: Record<string, number> = { dim: 0, lun: 1, mar: 2, mer: 3, jeu: 4, ven: 5, sam: 6 };

/**
 * Prochain passage d'un horaire cloud écrit dans le manifeste (« lun, mer, ven 6h52 (cloud, heure de Paris) »),
 * en heure locale du poste ; null si l'horaire ne se lit pas.
 */
export function nextFromSchedule(schedule: string, now: number): number | null {
  const match = /^([a-zé ,]+?)\s+(\d{1,2})h(\d{2})/i.exec(schedule.trim());
  if (!match) return null;
  const days = match[1]
    .split(',')
    .map((day) => DOW[day.trim().toLowerCase().slice(0, 3)])
    .filter((day): day is number => day !== undefined);
  if (days.length === 0) return null;
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  for (let i = 0; i < 8; i++) {
    const base = new Date(localMidnight(now) + i * DAY_MS + 12 * HOUR_MS);
    if (!days.includes(base.getDay())) continue;
    const at = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, minute).getTime();
    if (at > now) return at;
  }
  return null;
}

/** Passages à venir, du plus proche au plus lointain : tâches du Planificateur, puis horaires cloud lisibles. */
export function passages(actions: readonly ActionSummary[], now: number): Passage[] {
  const out: Passage[] = [];
  for (const action of actions) {
    const planned = action.planned;
    if (planned) {
      const at = planned.nextRunAt ? Date.parse(planned.nextRunAt) : Number.NaN;
      if (Number.isNaN(at)) continue;
      const lastTrigger = planned.lastTaskRunAt ? Date.parse(planned.lastTaskRunAt) : Number.NaN;
      const recharge = Number.isNaN(lastTrigger) || at <= lastTrigger ? null : Math.max(0, Math.min(1, (now - lastTrigger) / (at - lastTrigger)));
      out.push({
        action,
        at,
        last: planned.lastRun ? { status: planned.lastRun.status, at: Date.parse(planned.lastRun.at) } : null,
        missed: planned.missed ? { at: Date.parse(planned.missed.at), code: planned.missed.code } : null,
        recharge,
        cloud: false,
      });
    } else if (action.schedule) {
      const at = nextFromSchedule(action.schedule, now);
      if (at === null) continue;
      const read = action.stateRun?.lastFinal ?? action.stateRun;
      out.push({
        action,
        at,
        last: read && read.status !== 'EN_COURS' ? { status: read.status, at: Date.parse(read.createdAt) } : null,
        missed: null,
        recharge: null,
        cloud: true,
      });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
