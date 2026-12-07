// Analyse des questions d'un compte rendu (issue #29, contrat agent -> OS, voir prompts/_statut.md).
// Deux entrées : le bloc ```questions (contrat) et, à défaut, le motif `> **Q1.**` des rapports AgentPO existants.
// Le texte analysé est une donnée NON FIABLE : même discipline que `proposals.ts` (pur, sans exception, balayage ligne
// à ligne, motifs ancrés et bornés, invisibles retirés et signalés, un seul bloc accepté, bloc en colonne 0).
// Les clés JSON de l'agent sont en français ; l'interface `Question` est en anglais.

import { createHash } from 'node:crypto';
import { cut, isRecord, own, sanitize, scanFencedBlocks, stripFencedBlocks } from './proposals.ts';
import { stripBom } from '../util/guards.ts';

export const MAX_QUESTIONS = 20;
export const MAX_QUESTIONS_BLOCK_BYTES = 64 * 1024;
export const QUESTION_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
/** Ids refusés pour une question : clés qui touchent le prototype d'un objet. */
export const RESERVED_QUESTION_IDS: readonly string[] = ['__proto__', 'constructor', 'prototype'];

const MAX_TEXT = 1000;
const MAX_LABEL = 300;
const MAX_REASON = 2000;
const MAX_MISSING_SOURCE = 500;
const MAX_SOURCE = 500;
const MAX_THEME = 60;
/** `ref` (ADR-0025, précision de l'ADR-0031) : à quoi la question se rapporte (ticket, US, périmètre). */
const MAX_REF = 120;
const MAX_OPTIONS = 8;

export type QuestionType = 'unique' | 'multiple' | 'libre';
export interface QuestionOption { id: string; label: string }
export interface Question {
  /** Rang à partir de 1, attribué par l'analyse. */
  n: number;
  id: string;
  text: string;
  type: QuestionType;
  /** Vide pour `libre`. */
  options: QuestionOption[];
  /** Ids d'options ; [] si aucune. */
  recommended: string[];
  reason: string | null;
  missingSource: string | null;
  /** Chemin brut, non résolu. */
  source: string | null;
  theme: string | null;
  /** À quoi la question se rapporte (une ligne, 120 caractères au plus) ; null si absent. Hors empreinte tant qu'il est null. */
  ref: string | null;
  blocking: boolean;
  origin: 'block' | 'markdown';
  /** Raison d'invalidité (français court), `null` si la question est exploitable. */
  issue: string | null;
}
export interface ParsedQuestions {
  questions: Question[] | null;
  error: string | null;
  /** `true` quand le compte rendu ne porte ni bloc ni motif de question (absence, pas une erreur d'analyse). */
  absent?: true;
  /** Anomalies sans gravité (ex. `ref` ignoré) : la question reste exploitable. */
  warnings?: string[];
}

const TYPES: readonly string[] = ['unique', 'multiple', 'libre'];

/** Chaîne bornée et nettoyée ; chaque anomalie s'ajoute à `issues`. `null` si absente ou vide. */
function textField(raw: unknown, name: string, max: number, multiline: boolean, issues: string[]): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    issues.push(`${name} : chaîne attendue`);
    return null;
  }
  let value = sanitize(raw, multiline);
  if (value !== raw) issues.push(`${name} : caractères invisibles ou de contrôle retirés`);
  if (value.length > max) {
    issues.push(`${name} : ${max} caractères au plus`);
    value = cut(value, max);
  }
  return value.trim() === '' ? null : value;
}

/**
 * `ref` facultatif (ajouté par #30) : un `ref` fautif (non textuel, invisibles, trop long) est IGNORÉ (null) avec un
 * avertissement, jamais une issue : une question qu'un agent émettait déjà avant #30 reste exploitable.
 */
function refField(raw: unknown, warnings: string[]): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    warnings.push('ref : chaîne attendue, ignoré');
    return null;
  }
  if (sanitize(raw, false) !== raw) {
    warnings.push('ref : caractères invisibles ou de contrôle, ignoré');
    return null;
  }
  if (raw.length > MAX_REF) {
    warnings.push(`ref : ${MAX_REF} caractères au plus, ignoré`);
    return null;
  }
  return raw.trim() === '' ? null : raw;
}

function parseItem(raw: unknown, n: number, origin: 'block' | 'markdown', warnings: string[] = []): Question {
  const item: Question = {
    n, id: '', text: '', type: 'libre', options: [], recommended: [], reason: null, missingSource: null,
    source: null, theme: null, ref: null, blocking: false, origin, issue: null,
  };
  if (!isRecord(raw)) {
    item.issue = 'question illisible : un objet est attendu';
    return item;
  }
  const issues: string[] = [];

  const rawId = own(raw, 'id');
  if (typeof rawId !== 'string') issues.push('id : chaîne attendue');
  else if (!QUESTION_ID_PATTERN.test(rawId)) issues.push('id : lettres, chiffres, - ou _, 40 caractères au plus');
  else if (RESERVED_QUESTION_IDS.includes(rawId)) issues.push('id : nom réservé');
  else item.id = rawId;

  const rawText = own(raw, 'question');
  if (typeof rawText !== 'string') {
    issues.push('question : chaîne attendue');
  } else {
    const text = textField(rawText, 'question', MAX_TEXT, true, issues);
    if (text === null) issues.push('question : vide');
    else item.text = text;
  }

  const rawType = own(raw, 'type');
  if (typeof rawType !== 'string' || !TYPES.includes(rawType)) issues.push('type : unique, multiple ou libre attendu');
  else item.type = rawType as QuestionType;

  const rawOptions = own(raw, 'options');
  if (rawOptions !== undefined && rawOptions !== null && !Array.isArray(rawOptions)) {
    issues.push('options : tableau attendu');
  } else if (Array.isArray(rawOptions)) {
    const seen = new Set<string>();
    for (const rawOption of rawOptions.slice(0, MAX_OPTIONS)) {
      if (!isRecord(rawOption)) {
        issues.push('options : objet {id, libelle} attendu');
        continue;
      }
      const optionId = own(rawOption, 'id');
      const label = textField(own(rawOption, 'libelle'), 'libelle', MAX_LABEL, false, issues);
      if (typeof optionId !== 'string' || !QUESTION_ID_PATTERN.test(optionId)) {
        issues.push('options : id invalide');
      } else if (seen.has(optionId)) {
        issues.push(`options : id « ${optionId} » en double`);
      } else if (label === null) {
        issues.push('options : libelle manquant');
      } else {
        seen.add(optionId);
        item.options.push({ id: optionId, label });
      }
    }
    if (rawOptions.length > MAX_OPTIONS) issues.push(`options : ${MAX_OPTIONS} au plus`);
  }
  if (item.type === 'libre') {
    if (item.options.length > 0 || (Array.isArray(rawOptions) && rawOptions.length > 0)) issues.push('options : aucune attendue pour une question libre');
  } else if (item.options.length === 0) {
    issues.push(`options : 1 à ${MAX_OPTIONS} attendues`);
  }

  const rawRec = own(raw, 'recommandation');
  if (rawRec !== undefined && rawRec !== null) {
    if (!Array.isArray(rawRec) || rawRec.some((value) => typeof value !== 'string')) {
      issues.push('recommandation : tableau d’ids d’options attendu');
    } else {
      const ids = new Set(item.options.map((option) => option.id));
      const unknown = rawRec.filter((value) => !ids.has(value as string));
      if (unknown.length > 0) issues.push('recommandation : id absent des options');
      else if (item.type !== 'multiple' && rawRec.length > 1) issues.push('recommandation : une seule option pour ce type');
      else if (item.type === 'libre' && rawRec.length > 0) issues.push('recommandation : aucune attendue pour une question libre');
      else item.recommended = [...new Set(rawRec as string[])];
    }
  }

  item.reason = textField(own(raw, 'raison'), 'raison', MAX_REASON, true, issues);
  item.missingSource = textField(own(raw, 'source_manquante'), 'source_manquante', MAX_MISSING_SOURCE, true, issues);
  item.source = textField(own(raw, 'source'), 'source', MAX_SOURCE, false, issues);
  item.theme = textField(own(raw, 'theme'), 'theme', MAX_THEME, false, issues);
  item.ref = refField(own(raw, 'ref'), warnings);

  const rawBlocking = own(raw, 'bloquante');
  if (rawBlocking === undefined || rawBlocking === null) item.blocking = false;
  else if (typeof rawBlocking !== 'boolean') issues.push('bloquante : booléen attendu');
  else item.blocking = rawBlocking;

  item.issue = issues.length > 0 ? issues[0] : null;
  return item;
}

/** Ids en double : la seconde occurrence (et les suivantes) porte une issue, la première reste exploitable. */
function flagDuplicates(items: Question[]): Question[] {
  const seen = new Set<string>();
  for (const item of items) {
    if (item.id === '') continue;
    if (seen.has(item.id)) item.issue ??= `id « ${item.id} » en double`;
    else seen.add(item.id);
  }
  return items;
}

function tooMany(count: number): string {
  return `${count} questions : ${MAX_QUESTIONS} au plus.`;
}

/** Extrait et valide le bloc `questions` d'un compte rendu (bloc seul, sans repli). Ne lève jamais. */
export function parseQuestionsBlock(report: string): ParsedQuestions {
  try {
    if (typeof report !== 'string') return { questions: null, error: 'Compte rendu illisible.' };
    const { blocks, lines } = scanFencedBlocks(report, 'questions');
    if (blocks.length === 0) return { questions: null, error: 'Aucun bloc ```questions en colonne 0 dans le compte rendu.', absent: true };
    if (blocks.length > 1) {
      return { questions: null, error: `${blocks.length} blocs \`\`\`questions trouvés : un seul est accepté, aucune question n'est lue.` };
    }
    const block = blocks[0];
    if (block.close < 0) return { questions: null, error: 'Le bloc ```questions n\'est pas fermé.' };

    let content = lines
      .slice(block.open + 1, block.close)
      .map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l))
      .join('\n');
    if (Buffer.byteLength(content, 'utf8') > MAX_QUESTIONS_BLOCK_BYTES) {
      return { questions: null, error: `Le bloc questions dépasse ${MAX_QUESTIONS_BLOCK_BYTES / 1024} Ko.` };
    }
    content = stripBom(content);

    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch {
      return { questions: null, error: 'Le bloc questions n\'est pas un JSON valide.' };
    }
    if (isRecord(data) && Object.hasOwn(data, 'questions')) data = data.questions;
    if (!Array.isArray(data)) return { questions: null, error: 'Le bloc questions doit être un tableau JSON.' };
    if (data.length === 0) return { questions: null, error: 'Le bloc questions est vide.' };
    if (data.length > MAX_QUESTIONS) return { questions: null, error: tooMany(data.length) };
    const warnings: string[] = [];
    const questions = flagDuplicates(data.map((raw, i) => parseItem(raw, i + 1, 'block', warnings)));
    return { questions, error: null, ...(warnings.length > 0 && { warnings }) };
  } catch {
    return { questions: null, error: 'Analyse du bloc questions impossible.' };
  }
}

// --- repli : motif `> **Q1.** …` des rapports AgentPO -------------------------------------------------------------

// Lignes rognées et bornées avant tout motif ; plus de quantificateurs adjacents qui se recouvrent devant `$`.
const MAX_MD_LINE = 2000;
const QUESTION_HEAD = /^>[ \t]?\*\*Q(\d{1,3})?\.\*\*(.*)$/;
const QUOTED = /^>[ \t]?(.*)$/;
const QUESTION_LABEL = /^(Options|Recommandation|Source manquante)[ \t]*:(.*)$/i;
const MD_OPTION = /^([A-Z])\.(.+)$/;
const MD_RECOMMENDATION = /^([A-Z])(?:[.,](.*))?$/;

interface MdDraft { number: string | undefined; text: string; options: string | null; recommendation: string | null; missing: string | null }

function mdOptions(value: string | null): QuestionOption[] {
  if (value === null) return [];
  const options: QuestionOption[] = [];
  for (const part of value.split(';')) {
    const m = MD_OPTION.exec(part.trim());
    if (!m) return []; // « Options : la réponse appartient à… » : pas de choix, question libre
    const label = m[2].trim();
    if (label === '') return [];
    options.push({ id: m[1], label });
  }
  return options;
}

/** Extrait les questions du motif `> **Q1.**` (ou `> **Q.**`), sans bloc. Ne lève jamais. */
export function parseQuestionsMarkdown(report: string): ParsedQuestions {
  try {
    if (typeof report !== 'string') return { questions: null, error: 'Compte rendu illisible.' };
    const drafts: MdDraft[] = [];
    let current: MdDraft | null = null;
    let inCode = false;
    let labelSeen = false;
    for (const rawLine of report.split('\n')) {
      const line = rawLine.slice(0, MAX_MD_LINE).trim();
      if (line.startsWith('```')) {
        inCode = !inCode;
        current = null;
        continue;
      }
      if (inCode) continue;
      const head = QUESTION_HEAD.exec(line);
      if (head) {
        current = { number: head[1], text: head[2].trim(), options: null, recommendation: null, missing: null };
        drafts.push(current);
        labelSeen = false;
        continue;
      }
      const quoted = QUOTED.exec(line);
      if (!quoted || current === null) {
        current = null;
        continue;
      }
      const content = quoted[1].trim();
      if (content === '') continue;
      const label = QUESTION_LABEL.exec(content);
      if (label) {
        labelSeen = true;
        const key = label[1].toLowerCase();
        if (key === 'options') current.options = label[2].trim();
        else if (key === 'recommandation') current.recommendation = label[2].trim();
        else current.missing = label[2].trim();
      } else if (!labelSeen) {
        current.text = `${current.text} ${content}`.trim();
      }
    }
    if (drafts.length === 0) return { questions: null, error: 'Aucune question au motif > **Q.** dans le compte rendu.', absent: true };
    if (drafts.length > MAX_QUESTIONS) return { questions: null, error: tooMany(drafts.length) };

    const items = drafts.map((draft, index) => {
      const options = mdOptions(draft.options);
      let recommendation: string[] = [];
      let reason: string | null = draft.recommendation === '' ? null : draft.recommendation;
      if (draft.recommendation !== null) {
        const m = MD_RECOMMENDATION.exec(draft.recommendation);
        if (m) {
          if (options.some((option) => option.id === m[1])) recommendation = [m[1]];
          reason = m[2] === undefined || m[2].trim() === '' ? null : m[2].trim();
        }
      }
      return parseItem({
        id: `q${draft.number ?? index + 1}`,
        question: draft.text,
        type: options.length > 0 ? 'unique' : 'libre',
        options: options.map((option) => ({ id: option.id, libelle: option.label })),
        recommandation: recommendation,
        raison: reason,
        source_manquante: draft.missing === '' ? null : draft.missing,
      }, index + 1, 'markdown');
    });
    return { questions: flagDuplicates(items), error: null };
  } catch {
    return { questions: null, error: 'Analyse du motif des questions impossible.' };
  }
}

/** Le bloc `questions` s'il est présent (même invalide : le motif est alors ignoré), sinon le motif `> **Q.**`. */
export function extractQuestions(report: string): ParsedQuestions {
  try {
    if (typeof report !== 'string') return { questions: null, error: 'Compte rendu illisible.' };
    if (scanFencedBlocks(report, 'questions').blocks.length > 0) return parseQuestionsBlock(report);
    return parseQuestionsMarkdown(report);
  } catch {
    return { questions: null, error: 'Analyse des questions impossible.' };
  }
}

// --- liste relue d'un meta.json ----------------------------------------------------------------------------------

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

/**
 * Liste de questions d'un meta.json relue champ par champ : 1 à 20 objets, `n` = rang à partir de 1, types stricts.
 * `null` si la forme est mauvaise. Le meta.json est synchronisé par OneDrive, donc modifiable.
 */
export function readQuestions(raw: unknown): Question[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_QUESTIONS) return null;
  const items: Question[] = [];
  for (const [index, item] of raw.entries()) {
    if (!isRecord(item) || item.n !== index + 1 || typeof item.id !== 'string' || typeof item.text !== 'string'
      || typeof item.type !== 'string' || !TYPES.includes(item.type)
      || !Array.isArray(item.options) || item.options.length > MAX_OPTIONS
      || !Array.isArray(item.recommended) || item.recommended.some((value) => typeof value !== 'string')
      || !isStringOrNull(item.reason) || !isStringOrNull(item.missingSource) || !isStringOrNull(item.source)
      || !isStringOrNull(item.theme) || typeof item.blocking !== 'boolean'
      || (item.origin !== 'block' && item.origin !== 'markdown') || !isStringOrNull(item.issue)) return null;
    const options: QuestionOption[] = [];
    for (const option of item.options) {
      if (!isRecord(option) || typeof option.id !== 'string' || typeof option.label !== 'string') return null;
      options.push({ id: option.id, label: option.label });
    }
    // Mêmes contrôles que l'analyse (une seule copie : parseItem). Une question que l'analyse refuserait mais qui
    // se dit exploitable (`issue: null`) est une liste falsifiée : on la rejette en bloc, comme `readProposals`.
    // `ref` absent d'un meta.json antérieur à #30 : null.
    // Un `ref` vide, fait d'espaces ou fautif vaut null (comme l'analyse, `refField`) : l'empreinte d'une question sans
    // `ref` ne bouge pas.
    const ref = refField(Object.hasOwn(item, 'ref') ? item.ref : null, []);
    if (item.issue === null) {
      const again = parseItem({
        id: item.id, question: item.text, type: item.type,
        options: options.map((option) => ({ id: option.id, libelle: option.label })),
        recommandation: item.recommended, raison: item.reason, source_manquante: item.missingSource,
        source: item.source, theme: item.theme, ref, bloquante: item.blocking,
      }, item.n, item.origin);
      if (again.issue !== null) return null;
    }
    items.push({
      n: item.n, id: item.id, text: item.text, type: item.type as QuestionType, options,
      recommended: [...(item.recommended as string[])], reason: item.reason, missingSource: item.missingSource,
      source: item.source, theme: item.theme, ref, blocking: item.blocking, origin: item.origin, issue: item.issue,
    });
  }
  const seen = new Set<string>();
  for (const item of items) {
    if (item.issue !== null) continue;
    if (seen.has(item.id)) return null;
    seen.add(item.id);
  }
  return items;
}

/**
 * Empreinte d'une liste de questions : sha256 hexadécimal (64 caractères minuscules) de la forme canonique, un
 * tableau par item et dans l'ordre, sérialisé par JSON.stringify (sans ambiguïté entre champs). Lie les réponses à ce
 * qui était affiché.
 */
export function questionsFingerprint(items: readonly Question[]): string {
  // `ref` n'entre dans la forme canonique que s'il est non nul : une question sans `ref` garde l'empreinte d'avant #30
  // (les brouillons de reponses.json existants restent valides).
  const canonical = items.map((item) => {
    const base = [
      item.n, item.id, item.text, item.type, item.options.map((option) => [option.id, option.label]), item.recommended,
      item.reason, item.missingSource, item.source, item.theme, item.blocking, item.origin, item.issue,
    ];
    return item.ref === null || item.ref === undefined ? base : [...base, item.ref];
  });
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

/**
 * Questions telles qu'écrites dans meta.json : la clé `ref` n'y figure que si elle est non nulle, pour qu'un run sans
 * `ref` garde un meta.json identique à l'octet à celui d'avant #30 (non-régression M5).
 */
export function storedQuestions(items: readonly Question[] | null): Question[] | null {
  if (items === null) return null;
  // Typé `Question[]` (le lecteur, `readQuestions`, traite l'absence de `ref` comme null).
  return items.map(({ ref, ...rest }) => (ref === null || ref === undefined ? rest : { ...rest, ref })) as unknown as Question[];
}

/** Rend le rapport sans les blocs `questions` fermés (affichage du compte rendu), le reste intact. */
export function stripQuestionsBlock(report: string): string {
  return stripFencedBlocks(report, 'questions');
}
