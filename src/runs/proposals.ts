// Analyse du bloc `propositions` d'un compte rendu (M3, contrat agent -> OS).
// Le texte analysé est une donnée NON FIABLE : ce module est la première barrière. Pur, sans entrée/sortie, sans
// exception, sans regex à retour arrière (balayage ligne à ligne, motifs ancrés et bornés). Il porte aussi la
// revalidation d'une liste relue d'un meta.json (`readProposals`, `proposalProblem`) et son empreinte
// (`proposalsFingerprint`), partagées par le CLI et la vue du serveur sans dépendance de l'un vers l'autre.

import { createHash } from 'node:crypto';

export const TOOL_NAME_PATTERN = /^mcp__[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+$/;
export const MAX_TOOL_NAME_LENGTH = 200;
export const MAX_PROPOSALS = 20;
export const MAX_BLOCK_BYTES = 32 * 1024;
export const MAX_TARGET_LENGTH = 200;
export const MAX_PREVIEW_LENGTH = 4000;

/** Nom d'outil MCP complet : ni joker, ni parenthèse, ni outil natif, ni option. */
export function isProposableToolName(value: string): boolean {
  return typeof value === 'string' && value.length <= MAX_TOOL_NAME_LENGTH && TOOL_NAME_PATTERN.test(value);
}

export interface Proposal {
  /** Rang à partir de 1, attribué par l'analyse. */
  n: number;
  tool: string;
  target: string;
  preview: string;
  previewTruncated: boolean;
  /** Raison d'invalidité (français court), `null` si la proposition est cochable. */
  issue: string | null;
}

export interface ParsedProposals {
  proposals: Proposal[] | null;
  error: string | null;
}

// Contrôles C0 et C1 (sauf \n et \t, traités à part), séparateurs de ligne, bidi, largeur nulle.
const INVISIBLE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u2028\u2029\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c\u200b-\u200d\u2060\ufeff]/g;
const INVISIBLE_OR_BREAK = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c\u200b-\u200d\u2060\ufeff]/g;

const OPEN_FENCE = /^(`{3,})([^`]*)$/;
const CLOSE_FENCE = /^(`{3,})[ \t]*$/;

export interface Scan {
  /** Blocs du nom demandé ouverts en colonne 0 : indices de ligne d'ouverture et de clôture (-1 si non fermé). */
  blocks: Array<{ open: number; close: number }>;
  lines: string[];
}

/**
 * Balayage ligne à ligne des clôtures d'un compte rendu : repère les blocs ```<name> ouverts en colonne 0 (et
 * seulement eux), en sautant les blocs de code ordinaires. Partagé avec `questions.ts`.
 */
export function scanFencedBlocks(report: string, name: string): Scan {
  const lines = report.split('\n');
  const blocks: Scan['blocks'] = [];
  let other = 0; // longueur de la clôture d'un bloc de code ordinaire en cours (0 : aucun)
  let current: { open: number; close: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (current) {
      if (CLOSE_FENCE.test(line)) {
        current.close = i;
        current = null;
      }
      continue;
    }
    if (other > 0) {
      const m = CLOSE_FENCE.exec(line);
      if (m && m[1].length >= other) other = 0;
      continue;
    }
    const m = OPEN_FENCE.exec(line);
    if (!m) continue;
    if (m[1].length === 3 && m[2].trim() === name) {
      current = { open: i, close: -1 };
      blocks.push(current);
    } else {
      other = m[1].length;
    }
  }
  return { blocks, lines };
}

export function sanitize(value: string, keepNewlines: boolean): string {
  return value.replace(keepNewlines ? INVISIBLE : INVISIBLE_OR_BREAK, '');
}

export function cut(value: string, max: number): string {
  if (value.length <= max) return value;
  const code = value.charCodeAt(max - 1);
  return value.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

export function own(item: object, key: string): unknown {
  return Object.hasOwn(item, key) ? (item as Record<string, unknown>)[key] : undefined;
}

function parseItem(raw: unknown, n: number): Proposal {
  const item: Proposal = { n, tool: '', target: '', preview: '', previewTruncated: false, issue: null };
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    item.issue = 'proposition illisible : un objet est attendu';
    return item;
  }
  const issues: string[] = [];

  const rawTool = own(raw, 'outil');
  if (typeof rawTool !== 'string') {
    issues.push('outil : chaîne attendue');
  } else {
    item.tool = sanitize(rawTool, false);
    if (item.tool !== rawTool) issues.push('outil : caractères invisibles ou de contrôle');
    else if (!isProposableToolName(item.tool)) issues.push('outil : nom MCP complet attendu (mcp__serveur__outil)');
  }

  const rawTarget = own(raw, 'cible');
  if (typeof rawTarget !== 'string') {
    issues.push('cible : chaîne attendue');
  } else {
    item.target = sanitize(rawTarget, false);
    if (/[\n\r\u2028\u2029]/.test(rawTarget)) issues.push('cible : une seule ligne attendue');
    else if (item.target.trim() === '') issues.push('cible : vide');
    else if (item.target.length > MAX_TARGET_LENGTH) {
      issues.push(`cible : ${MAX_TARGET_LENGTH} caractères au plus`);
      item.target = cut(item.target, MAX_TARGET_LENGTH);
    }
  }

  const rawPreview = Object.hasOwn(raw, 'apercu') ? own(raw, 'apercu') : own(raw, 'aperçu');
  if (rawPreview === undefined) {
    // Absent : chaîne vide acceptée.
  } else if (typeof rawPreview !== 'string') {
    issues.push('apercu : chaîne attendue');
  } else {
    const clean = sanitize(rawPreview, true);
    if (clean.length > MAX_PREVIEW_LENGTH) {
      item.preview = cut(clean, MAX_PREVIEW_LENGTH);
      item.previewTruncated = true;
    } else {
      item.preview = clean;
    }
  }

  item.issue = issues.length > 0 ? issues[0] : null;
  return item;
}

/** Extrait et valide le bloc `propositions` d'un compte rendu. Ne lève jamais. */
export function parseProposals(report: string): ParsedProposals {
  try {
    if (typeof report !== 'string') return { proposals: null, error: 'Compte rendu illisible.' };
    const { blocks, lines } = scanFencedBlocks(report, 'propositions');
    if (blocks.length === 0) {
      return { proposals: null, error: 'Aucun bloc ```propositions en colonne 0 dans le compte rendu.' };
    }
    if (blocks.length > 1) {
      return { proposals: null, error: `${blocks.length} blocs \`\`\`propositions trouvés : un seul est accepté, rien n'est autorisable.` };
    }
    const block = blocks[0];
    if (block.close < 0) return { proposals: null, error: 'Le bloc ```propositions n\'est pas fermé.' };

    let content = lines
      .slice(block.open + 1, block.close)
      .map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l))
      .join('\n');
    if (Buffer.byteLength(content, 'utf8') > MAX_BLOCK_BYTES) {
      return { proposals: null, error: `Le bloc propositions dépasse ${MAX_BLOCK_BYTES / 1024} Ko.` };
    }
    if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);

    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch {
      return { proposals: null, error: 'Le bloc propositions n\'est pas un JSON valide.' };
    }
    if (data !== null && typeof data === 'object' && !Array.isArray(data) && Object.hasOwn(data, 'propositions')) {
      data = (data as Record<string, unknown>).propositions;
    }
    if (!Array.isArray(data)) return { proposals: null, error: 'Le bloc propositions doit être un tableau JSON.' };
    if (data.length === 0) return { proposals: null, error: 'Le bloc propositions est vide.' };
    if (data.length > MAX_PROPOSALS) {
      return { proposals: null, error: `${data.length} propositions : ${MAX_PROPOSALS} au plus.` };
    }
    return { proposals: data.map((raw, i) => parseItem(raw, i + 1)), error: null };
  } catch {
    return { proposals: null, error: 'Analyse du bloc propositions impossible.' };
  }
}

// --- liste relue d'un meta.json ----------------------------------------------------------------------------------

// Même ensemble que l'analyse, sans drapeau `g` (un `test` sur une regex globale garde un état entre deux appels).
const PREVIEW_FORBIDDEN = new RegExp(INVISIBLE.source);
const TARGET_FORBIDDEN = new RegExp(INVISIBLE_OR_BREAK.source);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Liste de propositions d'un meta.json relue champ par champ : 1 à 20 objets, `n` = rang à partir de 1, types stricts.
 * `null` si la forme est mauvaise (aucune proposition n'est alors utilisable). Le meta.json est synchronisé par
 * OneDrive, donc modifiable : rien de ce qu'il porte n'est cru sans cette relecture.
 */
export function readProposals(raw: unknown): Proposal[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PROPOSALS) return null;
  const items: Proposal[] = [];
  for (const [index, item] of raw.entries()) {
    if (!isRecord(item) || item.n !== index + 1 || typeof item.tool !== 'string' || typeof item.target !== 'string'
      || typeof item.preview !== 'string' || typeof item.previewTruncated !== 'boolean'
      || !(item.issue === null || typeof item.issue === 'string')) return null;
    items.push({ n: item.n, tool: item.tool, target: item.target, preview: item.preview, previewTruncated: item.previewTruncated, issue: item.issue });
  }
  return items;
}

/**
 * Raison pour laquelle une proposition relue n'est pas autorisable, ou null : son `issue`, sinon les contrôles de
 * l'analyse refaits (nom d'outil MCP complet, cible d'une ligne sans invisible, aperçu borné sans invisible).
 */
export function proposalProblem(item: Proposal): string | null {
  if (item.issue !== null) {
    const issue = item.issue.replace(INVISIBLE_OR_BREAK, ' ');
    return issue.trim() === '' ? 'invalide' : issue.length > 200 ? `${issue.slice(0, 199)}…` : issue;
  }
  if (!isProposableToolName(item.tool)) return 'nom d’outil invalide';
  if (item.target.trim() === '' || item.target.length > MAX_TARGET_LENGTH || TARGET_FORBIDDEN.test(item.target)) return 'cible invalide';
  if (item.preview.length > MAX_PREVIEW_LENGTH || PREVIEW_FORBIDDEN.test(item.preview)) return 'aperçu invalide';
  return null;
}

/** Refus quand les propositions relues ne sont plus celles qu'Arnaud a vues (CLI et refus rapide du serveur). */
export const PROPOSALS_CHANGED = 'les propositions de ce run ont changé depuis leur affichage ; recharger la page et relire';

/** Forme d'une empreinte reçue (`--expect` du CLI, `expect` de POST /authorize) : 64 caractères hexadécimaux minuscules. */
export const FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Empreinte d'une liste de propositions : sha256 hexadécimal (64 caractères minuscules) de la forme canonique, un
 * tableau `[n, tool, target, preview, previewTruncated, issue]` par item, dans l'ordre, sérialisé par JSON.stringify
 * (sans ambiguïté entre champs). Lie le numéro coché à ce qui était affiché : le serveur la sert avec la vue, le CLI
 * la recalcule sur le meta.json relu et refuse sur une différence.
 */
export function proposalsFingerprint(items: readonly Proposal[]): string {
  const canonical = items.map((item) => [item.n, item.tool, item.target, item.preview, item.previewTruncated, item.issue]);
  return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

/** Rend le rapport sans les blocs `<name>` fermés (affichage du compte rendu), le reste intact. Partagé avec `questions.ts`. */
export function stripFencedBlocks(report: string, name: string): string {
  try {
    if (typeof report !== 'string') return '';
    const { blocks, lines } = scanFencedBlocks(report, name);
    const drop = blocks.filter((b) => b.close >= 0);
    if (drop.length === 0) return report;
    const out: string[] = [];
    let b = 0;
    for (let i = 0; i < lines.length; i++) {
      if (b < drop.length && i === drop[b].open) {
        i = drop[b].close;
        b++;
        continue;
      }
      out.push(lines[i]);
    }
    return out.join('\n');
  } catch {
    return report;
  }
}

/** Rend le rapport sans les blocs `propositions` fermés (affichage du compte rendu), le reste intact. */
export function stripProposalsBlock(report: string): string {
  return stripFencedBlocks(report, 'propositions');
}
