// Agenda fourni par une action `fournit: agenda` (#48, ADR-0055) : bloc ```agenda du compte rendu (format défini par
// prompts/_agenda.md) et relecture de `agenda.json`. Donnée NON FIABLE : pur, sans exception, tailles bornées, une
// réunion fautive est écartée seule, un lien refusé est retiré seul. Clés du bloc en français, du fichier en anglais.

import { httpUrlProblem, ID_PATTERN } from '../registry/schema.ts';
import { extractFencedJson, instantOf, isCalendarDate, oneLine } from './feed-block.ts';
import { isRecord, own } from './proposals.ts';

export const AGENDA_FILE = 'agenda.json';
export const MAX_AGENDA_MEETINGS = 60;
export const MAX_AGENDA_DAYS = 3;
export const MAX_AGENDA_BLOCK_BYTES = 128 * 1024;
/** Titre d'une réunion : même borne que le titre d'une ligne de to-do (D336). */
export const MAX_MEETING_TITLE = 120;
/** Une réunion de plus de 24 h n'est pas une réunion du jour : écartée. */
export const MAX_MEETING_MS = 24 * 3_600_000;

export interface Meeting {
  /** Début, ISO UTC. */
  start: string;
  /** Fin, ISO UTC, postérieure au début. */
  end: string;
  title: string;
  /** Lien pour rejoindre : `https`, sans identifiants (D342) ; null sinon. */
  url: string | null;
  /** Id d'action nommé par le fournisseur (D331), au motif des ids ; revérifié contre le registre à la lecture. */
  actionId: string | null;
}
export interface Agenda { days: string[]; truncated: boolean; meetings: Meeting[] }

/** Lien de réunion : `https` seulement, sans identifiants ni caractère de contrôle. */
function meetingUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const url = raw.trim();
  if (httpUrlProblem(url) !== null) return null;
  return url.startsWith('https:') ? url : null;
}

function readMeeting(raw: unknown, keys: { start: string; end: string; title: string; url: string; action: string }): Meeting | null {
  if (!isRecord(raw)) return null;
  const start = instantOf(own(raw, keys.start));
  const end = instantOf(own(raw, keys.end));
  if (start === null || end === null || end <= start || end - start > MAX_MEETING_MS) return null;
  const title = oneLine(own(raw, keys.title), MAX_MEETING_TITLE);
  if (title === null) return null;
  const rawAction = own(raw, keys.action);
  const actionId = typeof rawAction === 'string' && rawAction.length <= 64 && ID_PATTERN.test(rawAction) ? rawAction : null;
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString(), title, url: meetingUrl(own(raw, keys.url)), actionId };
}

function readDays(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_AGENDA_DAYS) return null;
  if (!raw.every(isCalendarDate)) return null;
  const days = [...new Set(raw as string[])].sort();
  return days;
}

function readMeetings(raw: unknown, keys: Parameters<typeof readMeeting>[1]): { meetings: Meeting[] | null; overflow: boolean } {
  if (!Array.isArray(raw)) return { meetings: null, overflow: false };
  const overflow = raw.length > MAX_AGENDA_MEETINGS;
  const seen = new Set<string>();
  const meetings: Meeting[] = [];
  for (const item of overflow ? raw.slice(0, MAX_AGENDA_MEETINGS) : raw) {
    const meeting = readMeeting(item, keys);
    if (meeting === null) continue;
    const key = `${meeting.start}\u0000${meeting.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    meetings.push(meeting);
  }
  meetings.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.end < b.end ? -1 : a.end > b.end ? 1 : 0));
  return { meetings, overflow };
}

const BLOCK_KEYS = { start: 'debut', end: 'fin', title: 'titre', url: 'lien', action: 'action' };
const FILE_KEYS = { start: 'start', end: 'end', title: 'title', url: 'url', action: 'actionId' };

/** Bloc ```agenda du message final. `absent` quand le texte n'en porte aucun. Ne lève jamais. */
export function extractAgenda(text: string): { agenda: Agenda | null; error: string | null; absent?: true } {
  try {
    const found = extractFencedJson(text, 'agenda', MAX_AGENDA_BLOCK_BYTES);
    if (!found.ok) return { agenda: null, error: found.error, ...(found.absent && { absent: true as const }) };
    const days = readDays(own(found.data, 'jours'));
    if (days === null) return { agenda: null, error: `jours : 1 à ${MAX_AGENDA_DAYS} dates AAAA-MM-JJ attendues` };
    const truncated = own(found.data, 'tronque');
    if (truncated !== undefined && truncated !== null && typeof truncated !== 'boolean') return { agenda: null, error: 'tronque : booléen attendu' };
    const raw = own(found.data, 'reunions');
    const read = readMeetings(raw, BLOCK_KEYS);
    if (read.meetings === null) return { agenda: null, error: 'reunions : tableau attendu' };
    if (Array.isArray(raw) && raw.length > 0 && read.meetings.length === 0) return { agenda: null, error: 'Aucune réunion exploitable (début, fin datés avec fuseau et titre attendus).' };
    return { agenda: { days, truncated: truncated === true || read.overflow, meetings: read.meetings }, error: null };
  } catch {
    return { agenda: null, error: 'Analyse du bloc agenda impossible.' };
  }
}

/** Relecture de `agenda.json` (synchronisé, donc non fiable) : mêmes règles que le bloc. Ne lève jamais. */
export function parseAgendaFile(raw: unknown): Agenda | null {
  try {
    if (!isRecord(raw) || own(raw, 'schemaVersion') !== 1) return null;
    const days = readDays(own(raw, 'days'));
    if (days === null) return null;
    const truncated = own(raw, 'truncated');
    if (truncated !== undefined && typeof truncated !== 'boolean') return null;
    const read = readMeetings(own(raw, 'meetings'), FILE_KEYS);
    if (read.meetings === null) return null;
    return { days, truncated: truncated === true || read.overflow, meetings: read.meetings };
  } catch {
    return null;
  }
}

/** Contenu de `agenda.json` pour un agenda analysé. */
export function agendaFileContent(agenda: Agenda): { schemaVersion: 1; days: string[]; truncated: boolean; meetings: Meeting[] } {
  return { schemaVersion: 1, days: agenda.days, truncated: agenda.truncated, meetings: agenda.meetings };
}
