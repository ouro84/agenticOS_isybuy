// Modèle d'affichage du panneau Documents et de l'aperçu (ADR-0033, D113, D116, #131) : regroupement par action, phrases,
// libellés de refus, réindentation d'un JSON. Pur : le serveur calcule la liste, le web ne fait que la mettre en phrase.
import type { Route } from './routes.ts';
import type { DocumentAccess, DocumentGroup, DocumentRefusal, DocumentVersion, OutputState, RunDocument } from './api.ts';

/** Segments d'un dossier relatif (`\` ou `/`), sans segment vide. */
export const folderSegments = (folder: string): string[] => folder.split(/[\\/]+/).filter((segment) => segment !== '');

/**
 * Dossier commun à une liste de fichiers, en segments (#131) : dit une fois en tête du repli. Vide si rien n'est commun,
 * ou si un fichier est hors racine (dossier nul).
 */
export function commonFolder(folders: readonly (string | null)[]): string[] {
  if (folders.length === 0 || folders.some((folder) => folder === null)) return [];
  const lists = folders.map((folder) => folderSegments(folder ?? ''));
  const first = lists[0]!;
  let n = 0;
  while (n < first.length && lists.every((list) => list[n] === first[n])) n += 1;
  return first.slice(0, n);
}

/** Dossier propre à une ligne, sous le dossier commun ; null s'il n'y a rien de plus à dire (ou hors racine). */
export function restFolder(folder: string | null, common: readonly string[]): string | null {
  if (folder === null) return null;
  const rest = folderSegments(folder).slice(common.length);
  return rest.length > 0 ? rest.join('\\') : null;
}

/** Fichiers produits par une action (#131) : un repli par action. */
export interface ActionDocuments {
  actionId: string;
  label: string;
  /** Le plus récent d'abord (date du run de la tête). */
  documents: RunDocument[];
  /** Date du run le plus récent du groupe. */
  latestAt: string;
  /** Dossier commun, en segments (voir `commonFolder`). */
  common: string[];
  /** Run unique qui a écrit tous les fichiers du groupe (tête) : dit une fois en tête ; null s'ils viennent de plusieurs runs. */
  singleRun: DocumentVersion | null;
}

/**
 * Fichiers produits regroupés par action (#131), le groupe le plus récent d'abord. Les groupes du serveur (par étape,
 * « Hors parcours ») se fondent : l'action est celle du run de la tête. Les pièces jointes restent à part (`pj`).
 * `labelOf` donne le nom de l'action (runs du sujet, frise) ; à défaut, son id.
 */
export function documentsByAction(groups: readonly DocumentGroup[], labelOf: (actionId: string) => string | null): ActionDocuments[] {
  const byAction = new Map<string, RunDocument[]>();
  for (const group of groups.map(normalizeGroupKind)) {
    if (group.kind === 'pj') continue;
    for (const entry of group.documents) {
      if (!isRunDocument(entry)) continue;
      const list = byAction.get(entry.head.actionId);
      if (list) list.push(entry);
      else byAction.set(entry.head.actionId, [entry]);
    }
  }
  const result = [...byAction].map(([actionId, docs]): ActionDocuments => {
    const documents = [...docs].sort((a, b) => b.head.createdAt.localeCompare(a.head.createdAt));
    const runs = new Set(documents.map((doc) => doc.head.runId));
    return {
      actionId,
      label: labelOf(actionId) ?? actionId,
      documents,
      latestAt: documents[0]!.head.createdAt,
      common: commonFolder(documents.map((doc) => doc.folder)),
      singleRun: runs.size === 1 ? documents[0]!.head : null,
    };
  });
  return result.sort((a, b) => b.latestAt.localeCompare(a.latestAt) || a.label.localeCompare(b.label, 'fr'));
}

/** « 4 documents », « 1 document ». */
export const documentsCountText = (n: number): string => (n > 1 ? 'documents' : 'document');

/**
 * Pied du panneau (#131) : les actions dont des runs sont rattachés au sujet mais qui n'ont relevé aucun fichier ;
 * chaîne vide s'il n'y en a pas. Remplace la phrase sur les `outputs` non déclarés (vocabulaire de manifeste).
 */
export function silentActionsText(runs: readonly { actionId: string; label: string }[], withFiles: ReadonlySet<string>): string {
  const counts = new Map<string, { label: string; n: number }>();
  for (const run of runs) {
    if (withFiles.has(run.actionId)) continue;
    const entry = counts.get(run.actionId);
    if (entry) entry.n += 1;
    else counts.set(run.actionId, { label: run.label, n: 1 });
  }
  if (counts.size === 0) return '';
  const parts = [...counts.values()].map((entry) => `${entry.label} (${entry.n} ${entry.n > 1 ? 'runs' : 'run'})`);
  return `Aucun fichier relevé pour ${parts.join(', ')}`;
}

/**
 * Serveur ancien, front neuf (fenêtre entre le build et le redémarrage) : un groupe `kind: 'liens'` d'avant #76 se
 * traite comme `pj` (les liens vivent désormais dans les pièces jointes). Tout autre groupe reste tel quel.
 */
export function normalizeGroupKind(group: DocumentGroup): DocumentGroup {
  return (group.kind as string) === 'liens' ? { ...group, kind: 'pj' } : group;
}

/**
 * Unité du compteur du panneau : « 3 fichiers produits, 1 lien et 2 fichiers joints ». `attached` : fichiers déposés dans
 * `pj/` (#76), dits « fichiers joints » pour ne pas les confondre avec les fichiers produits.
 */
export function documentsUnit(files: number, links: number, attached = 0): string {
  if (files + links + attached === 0) return 'fichier ou lien';
  const parts = [
    files > 0 ? `${files} ${files > 1 ? 'fichiers produits' : 'fichier produit'}` : null,
    links > 0 ? `${links} ${links > 1 ? 'liens' : 'lien'}` : null,
    attached > 0 ? `${attached} ${attached > 1 ? 'fichiers joints' : 'fichier joint'}` : null,
  ].filter((part): part is string => part !== null);
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} et ${parts[parts.length - 1]}` : (parts[0] ?? '');
  return text;
}

const isRunDocument = (entry: DocumentGroup['documents'][number]): entry is RunDocument => entry.source === 'run';

/**
 * Clé d'un fichier produit : nom et dossier. L'id d'un document (`run:<runId de la tête>:<n>`) change dès qu'un nouveau run
 * réécrit le fichier ; cette clé, elle, désigne toujours le même fichier. Dossier vide (racine) et nul (hors racine) diffèrent.
 */
export const documentKey = (doc: Pick<RunDocument, 'name' | 'folder'>): string => `${doc.folder === null ? '~' : `d:${doc.folder}`}|${doc.name}`;

/** Aperçu ouvert : l'id de tête au moment du clic, et la clé du fichier. */
export interface PreviewRef {
  id: string;
  key: string;
}

/**
 * Document de l'aperçu ouvert dans la liste reçue : par id de tête, sinon par clé de fichier (un nouveau run a réécrit le
 * fichier, sa tête a changé). Null si le fichier n'est plus listé : l'appelant ferme l'aperçu.
 */
export function findPreviewDocument(groups: readonly DocumentGroup[], ref: PreviewRef | null): RunDocument | null {
  if (ref === null) return null;
  const files = groups.flatMap((group) => group.documents).filter(isRunDocument);
  return files.find((doc) => doc.id === ref.id) ?? files.find((doc) => documentKey(doc) === ref.key) ?? null;
}

/** Ligne de pied quand le serveur n'a lu que les runs les plus récents (`partial`). */
export function partialText(runsScanned: number, runsTotal: number): string {
  return `Documents des ${runsScanned} runs les plus récents sur ${runsTotal}`;
}

/** « 3 versions » : la tête et ses `older` anciennes versions. */
export const versionsText = (olderCount: number): string => `${olderCount + 1} versions`;

/** À montrer sous « n versions » : les anciennes ne s'ouvrent pas, elles renvoient à leur run. */
export const VERSIONS_WARNING = 'Le disque ne garde que la dernière : les versions précédentes ont été écrasées, seul leur run reste lisible.';

/** Tous les motifs de refus d'un fichier produit (`DocumentRefusal`). */
export const DOCUMENT_REFUSALS: readonly DocumentRefusal[] = ['unknown', 'action-absente', 'absent', 'not-file', 'outside', 'extension'];

const REFUSALS: Record<DocumentRefusal, string> = {
  unknown: 'fichier non retrouvé dans ce run',
  'action-absente': 'action retirée du registre',
  absent: 'absent du disque',
  'not-file': 'ce n\'est pas un fichier',
  outside: 'hors des dossiers de l\'action',
  extension: 'type de fichier non pris en charge',
};

/** Pourquoi une ligne est grisée : le libellé écrit à côté du nom, sans jamais citer de chemin. */
export const refusalText = (reason: DocumentRefusal): string => REFUSALS[reason];

const isRefusal = (value: string | null): value is DocumentRefusal => value !== null && (DOCUMENT_REFUSALS as readonly string[]).includes(value);

/**
 * Pourquoi « Ouvrir dans l'application » est désactivé pour un fichier `.html` (décision de sécurité) : un fichier produit par
 * un agent peut charger des ressources distantes. Le serveur envoie alors `open: false` avec `reason: null`, et répond 403
 * `{ error: 'open-blocked', reason: 'html' }` si on force l'appel.
 */
export const OPEN_BLOCKED_TEXT = 'Ouverture désactivée pour ce format : un fichier produit par un agent peut charger des ressources distantes. Utiliser « Afficher dans l’explorateur ».';

/**
 * Phrase d'une erreur d'aperçu, d'ouverture ou de sélection (`ApiError` : `status`, `code`, `reason`). Seuls des codes connus
 * produisent un texte précis ; tout le reste donne une phrase générique, jamais le texte reçu (qui pourrait citer un chemin).
 */
export function outputErrorText(error: { status: number; code: string | null; reason: string | null }): string {
  switch (error.status) {
    case 0:
      return 'Le serveur iZy OS ne répond pas.';
    case 403:
      if (error.reason === 'html') return OPEN_BLOCKED_TEXT;
      return `Fichier refusé : ${isRefusal(error.reason) ? refusalText(error.reason) : 'accès non autorisé'}.`;
    case 404:
      return `Fichier indisponible : ${error.code === 'absent' || error.code === 'action-absente' || error.code === 'unknown' ? refusalText(error.code) : 'introuvable'}.`;
    case 413:
      return 'Fichier trop volumineux pour l\'aperçu (1 Mo au plus) : l\'ouvrir dans l\'application.';
    case 415:
      return error.code === 'not-text'
        ? 'Ce fichier n\'est pas un texte lisible : l\'ouvrir dans l\'application.'
        : 'Pas d\'aperçu pour ce type de fichier : l\'ouvrir dans l\'application.';
    case 503:
      return 'Ouverture indisponible sur ce poste.';
    default:
      return 'Le fichier n\'a pas pu être ouvert.';
  }
}

const INDENT = '  ';

/**
 * Réindente un JSON valide sur deux espaces, sans l'évaluer ni le reconstruire : `JSON.parse` ne sert qu'à valider, le texte
 * est réindenté lexicalement, donc l'ordre des clés, les doublons, les grands nombres (`12345678901234567890`) et les
 * échappements restent ceux du fichier. Un JSON invalide (ou trop imbriqué pour `JSON.parse`) est rendu tel quel.
 */
export function formatJsonPreview(text: string): string {
  try {
    JSON.parse(text);
  } catch {
    return text;
  }
  const out: string[] = [];
  let depth = 0;
  let i = 0;
  const newline = (): void => {
    out.push('\n', INDENT.repeat(depth));
  };
  while (i < text.length) {
    const ch = text.charAt(i);
    if (ch === '"') {
      let end = i + 1;
      while (text.charAt(end) !== '"') end += text.charAt(end) === '\\' ? 2 : 1;
      out.push(text.slice(i, end + 1));
      i = end + 1;
    } else if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
    } else if (ch === '{' || ch === '[') {
      let next = i + 1;
      while (' \t\n\r'.includes(text.charAt(next)) && next < text.length) next += 1;
      if (text.charAt(next) === (ch === '{' ? '}' : ']')) {
        out.push(ch, text.charAt(next));
        i = next + 1;
      } else {
        out.push(ch);
        depth += 1;
        newline();
        i += 1;
      }
    } else if (ch === '}' || ch === ']') {
      depth -= 1;
      newline();
      out.push(ch);
      i += 1;
    } else if (ch === ',') {
      out.push(ch);
      newline();
      i += 1;
    } else if (ch === ':') {
      out.push(': ');
      i += 1;
    } else {
      out.push(ch);
      i += 1;
    }
  }
  return out.join('');
}

// ---------- Ligne de fichier produit, partagée par la page d'un run et le panneau d'un sujet (#98, D164 à D166) ----------

const PREVIEW_EXTENSIONS: ReadonlySet<string> = new Set(['.md', '.txt', '.json']);

const REFUSED_STATES: ReadonlySet<string> = new Set(['absent', 'outside', 'extension', 'action-absente', 'unknown']);

/**
 * Accès d'un fichier produit d'un run, déduit de l'état revalidé par le serveur (`outputs[].state`, aucun chemin).
 * `ok` : aperçu pour `.md .txt .json`, ouverture sauf `.html` (décision de sécurité, D166), explorateur toujours.
 * Tout autre état : rien n'est permis et `reason` reprend l'état. Un état absent ou hors de la liste (ancien serveur,
 * nouveau front : D128) vaut `unknown`, jamais un accès ouvert.
 */
export function accessOfState(state: OutputState, extension: string): DocumentAccess {
  if (state !== 'ok') return { preview: false, open: false, reveal: false, reason: REFUSED_STATES.has(state) ? state : 'unknown' };
  const ext = extension.toLowerCase();
  return { preview: PREVIEW_EXTENSIONS.has(ext), open: ext !== '.html', reveal: true, reason: null };
}

/** Motifs pour lesquels le fichier n'existe plus ou n'est plus retrouvable : nom barré. */
export const isMissingReason = (reason: DocumentRefusal | null): boolean => reason === 'unknown' || reason === 'action-absente' || reason === 'absent' || reason === 'not-file';

/** Mention d'un fichier `.html` disponible, qui n'a pas de bouton Ouvrir (D166). */
export const HTML_NO_OPEN_NOTE = 'pas d’ouverture depuis iZy OS';

const KINDS: Record<string, string> = {
  '.md': 'Markdown',
  '.txt': 'Texte',
  '.json': 'JSON',
  '.yaml': 'YAML',
  '.yml': 'YAML',
  '.csv': 'CSV',
  '.pdf': 'PDF',
  '.png': 'Image PNG',
  '.jpg': 'Image JPEG',
  '.jpeg': 'Image JPEG',
  '.html': 'Page HTML',
  '.docx': 'Document Word',
  '.xlsx': 'Classeur Excel',
  '.pptx': 'Présentation PowerPoint',
  '.log': 'Journal',
  '.svg': 'Image SVG',
};

/** Type d'un fichier en mots, pour la sous-ligne (« Markdown », « Classeur Excel »). */
export function fileKindText(extension: string): string {
  const ext = extension.toLowerCase();
  return KINDS[ext] ?? (ext === '' ? 'Fichier' : `Fichier ${ext}`);
}

const EXPLANATIONS: Record<DocumentRefusal, string> = {
  unknown: 'Ce fichier n’est plus retrouvé dans ce run : iZy OS ne peut ni l’ouvrir ni le montrer dans l’explorateur.',
  'action-absente': 'L’action de ce run n’est plus au registre : iZy OS ne peut plus situer ses dossiers, donc ni ouvrir ni montrer le fichier.',
  absent: 'Le fichier n’est plus là où le run l’a écrit : il a été déplacé ou supprimé depuis.',
  'not-file': 'Ce n’est pas un fichier : iZy OS ne l’ouvre pas.',
  outside: 'Le run l’a écrit hors des dossiers que l’action déclare : iZy OS ne l’ouvre pas et ne le montre pas dans l’explorateur.',
  extension: 'iZy OS n’ouvre pas ce type de fichier (liste blanche d’ouverture).',
};

/** Phrase sous une ligne non disponible : ce qui s'est passé, sans chemin. */
export const refusalExplanation = (reason: DocumentRefusal): string => EXPLANATIONS[reason];

/**
 * « Ouvrir le run du … » de l'aperçu d'un fichier : masqué quand l'aperçu est affiché sur la page de ce même run
 * (le lien mènerait à la page courante). Compare l'id du run du document à la route courante.
 */
export const showsRunLink = (docRunId: string, route: Route): boolean => !(route.name === 'run' && route.id === docRunId);
