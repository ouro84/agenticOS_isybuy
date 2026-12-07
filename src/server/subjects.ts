// Index des sujets du serveur (ADR-0029) : lecture du dossier des sujets à la demande, sans état qu'on ne puisse
// reconstruire (ADR-0003). La signature `stat` est recalculée à chaque appel ; la liste n'est relue que si elle change.
// Le rattachement d'un run à un sujet (explicite ou déduit) est une fonction pure du `meta` et de l'instantané.

import { SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import type { RunMeta } from '../runs/store.ts';
import { notionPageId } from '../runs/todo.ts';
import { readStepMarks } from '../subjects/marks.ts';
import type { StepMarksRead } from '../subjects/marks.ts';
import { listSubjects, subjectsDir, subjectsSignature } from '../subjects/store.ts';
import type { Subject, SubjectListing } from '../subjects/store.ts';

export interface SubjectSnapshot {
  signature: string;
  listing: SubjectListing;
  byId: Map<string, Subject>;
  invalidById: Map<string, string>;
  /** Clé Jira → ids des sujets (actifs et clos) qui la portent. */
  jiraIndex: Map<string, string[]>;
  /** Dossier des sujets lu : le serveur y relit etapes.json après le CLI de marquage, hors du cache. */
  dir: string;
  /** Marques d'étape d'un sujet (etapes.json, ADR-0032), lues à la demande et gardées avec l'instantané, qui change avec la signature. */
  marksOf(id: string): StepMarksRead;
}

export interface SubjectIndexOptions {
  dir?: string;
  signature?: (dir: string) => string;
  list?: (dir: string) => SubjectListing;
}

const EMPTY_LISTING: SubjectListing = { subjects: [], invalid: [], issues: [] };

function snapshotOf(signature: string, listing: SubjectListing, dir: string): SubjectSnapshot {
  const marks = new Map<string, StepMarksRead>();
  const byId = new Map<string, Subject>();
  const jiraIndex = new Map<string, string[]>();
  for (const subject of listing.subjects) {
    byId.set(subject.id, subject);
    for (const key of subject.jira) {
      const ids = jiraIndex.get(key);
      if (ids) ids.push(subject.id);
      else jiraIndex.set(key, [subject.id]);
    }
  }
  return {
    signature,
    listing,
    byId,
    invalidById: new Map(listing.invalid.map((entry) => [entry.id, entry.error])),
    jiraIndex,
    dir,
    marksOf: (id) => {
      let read = marks.get(id);
      if (read === undefined) {
        read = readStepMarks(id, dir);
        marks.set(id, read);
      }
      return read;
    },
  };
}

export class SubjectIndex {
  private readonly options: SubjectIndexOptions;
  private memo: SubjectSnapshot | null = null;
  private memoKey = '';

  constructor(options: SubjectIndexOptions = {}) {
    this.options = options;
  }

  /** Recalcule la signature à chaque appel ; relit la liste seulement si elle a changé. Jamais d'exception. */
  current(): SubjectSnapshot {
    try {
      const dir = this.options.dir ?? subjectsDir();
      const signature = (this.options.signature ?? subjectsSignature)(dir);
      const key = `${dir}\n${signature}`;
      if (this.memo && this.memoKey === key) return this.memo;
      const listing = (this.options.list ?? listSubjects)(dir);
      this.memo = snapshotOf(signature, listing, dir);
      this.memoKey = key;
      return this.memo;
    } catch {
      // Le dossier des sujets ne fait jamais tomber l'API : dernier instantané, sinon rien.
      return this.memo ?? snapshotOf('', { ...EMPTY_LISTING, issues: ['dossier des sujets illisible'] }, '');
    }
  }
}

/** Sujet désigné par un id reçu, ou la réponse de son refus : 404 hors motif ou absent, 422 illisible (message du listing). */
export type SubjectLookup = { ok: true; subject: Subject } | { ok: false; status: 404 | 422; body: { error: string } };

/** Seule recherche d'un sujet par id reçu (#195) : motif, puis sujet illisible, puis sujet présent, dans cet ordre. */
export function lookupSubject(snapshot: SubjectSnapshot, id: string): SubjectLookup {
  if (!SUBJECT_ID_PATTERN.test(id)) return { ok: false, status: 404, body: { error: 'sujet introuvable' } };
  const invalid = snapshot.invalidById.get(id);
  if (invalid !== undefined) return { ok: false, status: 422, body: { error: `sujet illisible : ${invalid}` } };
  const subject = snapshot.byId.get(id);
  if (!subject) return { ok: false, status: 404, body: { error: 'sujet introuvable' } };
  return { ok: true, subject };
}

export type SubjectAttachment =
  | { kind: 'explicite'; id: string; title: string | null; missing: boolean; unreadable?: true }
  | { kind: 'deduit'; id: string; title: string; key: string }
  | { kind: 'ambigu'; keys: string[]; candidates: { id: string; title: string }[] };

/**
 * Rattachement d'un run : `subjectId` présent → explicite (`missing` si le sujet est absent ou illisible) ; sinon
 * déduction par égalité exacte (casse comprise) d'une valeur de paramètre avec une clé Jira : un seul sujet →
 * déduit, plusieurs → ambigu, aucun → null. Une valeur qui contient une clé (`IDT-1,IDT-2`) ne déduit rien.
 */
export function attachmentOf(meta: Pick<RunMeta, 'params' | 'subjectId'>, snapshot: SubjectSnapshot): SubjectAttachment | null {
  const explicit = meta.subjectId;
  if (typeof explicit === 'string' && explicit !== '') {
    const subject = snapshot.byId.get(explicit);
    if (subject === undefined && snapshot.invalidById.has(explicit)) return { kind: 'explicite', id: explicit, title: null, missing: true, unreadable: true };
    return { kind: 'explicite', id: explicit, title: subject?.title ?? null, missing: subject === undefined };
  }
  const params: unknown = meta.params;
  if (typeof params !== 'object' || params === null || Array.isArray(params)) return null;
  const keys: string[] = [];
  const ids = new Set<string>();
  for (const value of Object.values(params)) {
    if (typeof value !== 'string') continue;
    const owners = snapshot.jiraIndex.get(value);
    if (!owners) continue;
    if (!keys.includes(value)) keys.push(value);
    for (const id of owners) ids.add(id);
  }
  if (ids.size === 0) return null;
  if (ids.size === 1) {
    const [id] = ids;
    const subject = snapshot.byId.get(id!)!;
    return { kind: 'deduit', id: subject.id, title: subject.title, key: keys[0]! };
  }
  return {
    kind: 'ambigu',
    keys,
    candidates: [...ids].sort().map((id) => ({ id, title: snapshot.byId.get(id)!.title })),
  };
}

/**
 * Sujet lisible dont le champ `notion` désigne la même page que `url` (ADR-0030) : même identifiant de page Notion
 * (`notionPageId`), sinon URL égale telle quelle. Les sujets illisibles ne comptent pas. Pure.
 */
export function findByNotion(snapshot: SubjectSnapshot, url: string): Subject | null {
  return notionLookup(snapshot)(url);
}

/**
 * Même recherche, avec les tables (URL exacte, identifiant de page) construites une seule fois pour l'instantané : à
 * prendre pour une vue qui interroge plusieurs URL. Le premier sujet de la liste qui correspond l'emporte.
 */
export function notionLookup(snapshot: SubjectSnapshot): (url: string) => Subject | null {
  const byUrl = new Map<string, { subject: Subject; rank: number }>();
  const byPage = new Map<string, { subject: Subject; rank: number }>();
  snapshot.listing.subjects.forEach((subject, rank) => {
    if (subject.notion === null) return;
    if (!byUrl.has(subject.notion)) byUrl.set(subject.notion, { subject, rank });
    const page = notionPageId(subject.notion);
    if (page !== null && !byPage.has(page)) byPage.set(page, { subject, rank });
  });
  return (url) => {
    const exact = byUrl.get(url);
    const page = notionPageId(url);
    const same = page === null ? undefined : byPage.get(page);
    if (exact && same) return (exact.rank <= same.rank ? exact : same).subject;
    return (exact ?? same)?.subject ?? null;
  };
}
