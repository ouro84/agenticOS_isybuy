// Documents d'un sujet (ADR-0033) : liens de `sujet.yaml` et fichiers produits par les runs rattachés, rangés par étape
// de la frise. Fonction pure : ni fichier ni horloge ; le serveur passe les entrées préparées depuis son index et le
// registre, et une sonde d'accès (en test, une fonction factice). Rien n'est copié, rien n'est écrit.

import path from 'node:path';
import type { RunStatus } from '../runs/status.ts';
import { MAX_ATTACHMENT_BYTES } from './attachments.ts';
import type { SubjectDocument } from './store.ts';

export const MAX_DOCUMENT_RUNS = 200;
export const MAX_SUBJECT_DOCUMENTS = 300;
export const MAX_OUTPUT_PATH = 1000;
export const MAX_DOCUMENT_NAME = 200;

export type DocumentSource = 'lien' | 'run' | 'pj';
export type DocumentRefusal = 'unknown' | 'action-absente' | 'absent' | 'not-file' | 'outside' | 'extension';

export interface DocumentAccess {
  preview: boolean;
  open: boolean;
  reveal: boolean;
  reason: DocumentRefusal | null;
}

export interface DocumentVersion {
  runId: string;
  n: number;
  actionId: string;
  status: RunStatus;
  createdAt: string;
  stepId: string | null;
}

export interface LinkDocument { source: 'lien'; id: string; name: string; url: string }

export interface RunDocument {
  source: 'run';
  id: string;
  name: string;
  extension: string;
  folder: string | null;
  stepId: string | null;
  head: DocumentVersion;
  older: DocumentVersion[];
  access: DocumentAccess;
}

/** Fichier déposé dans `pj/` (ADR-0044) : adressé par son nom, validé contre le listing du dossier, jamais par un chemin. */
export interface PjDocument {
  source: 'pj';
  id: string;
  name: string;
  size: number;
  addedAt: string | null;
  extension: string;
  access: DocumentAccess;
}

export type SubjectDocumentEntry = LinkDocument | RunDocument | PjDocument;

export interface DocumentGroup {
  key: string;
  kind: 'pj' | 'etape' | 'hors-parcours';
  stepId: string | null;
  label: string;
  documents: SubjectDocumentEntry[];
}

export interface SubjectDocuments {
  groups: DocumentGroup[];
  total: number;
  runsScanned: number;
  runsTotal: number;
  partial: boolean;
  truncated: boolean;
  undeclared: { stepId: string; label: string; actionId: string }[];
  warnings: string[];
  /** Pièces jointes (ADR-0044) : plafond d'un dépôt, sujet actif (dépôt permis), dossier `pj/` présent. */
  attachments: { maxBytes: number; writable: boolean; folderExists: boolean };
}

export interface DocumentStep {
  id: string;
  label: string;
  /** Action résolue (`TimelineStep.action?.id`), null pour un jalon. */
  actionId: string | null;
  /** L'action du registre a au moins un glob `outputs`, relatif au cwd ou en tête d'une valeur de poste (racine déclarée). */
  declaresOutputs: boolean;
}

export interface DocumentRun {
  id: string;
  actionId: string;
  status: RunStatus;
  createdAt: string;
  /** `meta.outputs` tel que relu : donnée modifiable, revalidée ici. */
  outputs: readonly unknown[] | null;
}

export interface DocumentProbeResult { access: DocumentAccess; folder: string | null }

/** Lecture de `pj/` préparée par le serveur (`listAttachments`) et sonde d'accès d'un fichier par son nom. */
export interface PjInput {
  files: readonly { name: string; size: number; addedAt: string | null; extension: string }[];
  /** Entrées de pj/ non listées (sous-dossier, lien, `.part`, nom invalide). */
  ignored: number;
  /** Parmi `ignored` : noms avec contrôle ou caractère de format (invisible), signalés à part. */
  invisible?: number;
  /** Plus de 200 fichiers : la liste est coupée. */
  truncated: boolean;
  folderExists: boolean;
  /** Sujet actif : le dépôt est permis. */
  writable: boolean;
  probe: (name: string) => DocumentAccess;
}

export interface DocumentsInput {
  links: readonly SubjectDocument[];
  steps: readonly DocumentStep[];
  runs: readonly DocumentRun[];
  probe: (head: { runId: string; actionId: string; n: number; file: string }) => DocumentProbeResult;
  /** Absent : aucune pièce jointe (calcul des seuls liens et fichiers produits). */
  pj?: PjInput;
}

/** Date en millisecondes ; une date illisible vaut -Infinity (la plus ancienne), jamais NaN. */
const timeOf = (value: string): number => {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
};

/** Plus récent d'abord ; l'égalité (y compris deux dates illisibles) est laissée à l'ordre d'entrée (tri stable). */
const newestFirst = (a: string, b: string): number => {
  const ta = timeOf(a);
  const tb = timeOf(b);
  return ta === tb ? 0 : ta > tb ? -1 : 1;
};

// Caractères de contrôle (C0, DEL, C1) : un chemin qui en porte est refusé.
const CONTROL = /\p{Cc}/u;
// Nom affiché : contrôles, caractères de format (marques de direction : U+202E renverse « fdp.exe ») et séparateurs de ligne remplacés.
const UNSAFE_IN_NAME = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/**
 * Forme retenue pour une entrée de `meta.outputs`, partagée avec la route d'ouverture (`resolveRunOutput`) : un texte non
 * vide de 1 000 caractères au plus, sans caractère de contrôle, absolu au sens Windows ET commençant par une lettre de
 * lecteur suivie d'un séparateur. `path.win32.isAbsolute` accepte `\foo`, `/foo` et UNC : sans la lettre de lecteur, ces
 * entrées passeraient pour des documents alors que la route les refuse (`unknown`). `C:foo`, `\foo`, `/foo`, UNC et
 * appareil sont donc ignorés, avant tout accès disque.
 */
export function isOutputPathShape(entry: unknown): entry is string {
  return typeof entry === 'string' && entry.length > 0 && entry.length <= MAX_OUTPUT_PATH
    && path.win32.isAbsolute(entry) && /^[A-Za-z]:[\\/]/.test(entry) && !CONTROL.test(entry);
}

const keyOf = (file: string): string => path.win32.normalize(file).toLowerCase();

const DENIED_ACCESS: DocumentAccess = { preview: false, open: false, reveal: false, reason: 'unknown' };
const DENIED: DocumentProbeResult = { access: DENIED_ACCESS, folder: null };

/** Sonde d'une pièce jointe, protégée comme celle des fichiers produits. */
function pjAccess(probe: PjInput['probe'], name: string): DocumentAccess {
  try {
    return probe(name);
  } catch {
    return DENIED_ACCESS;
  }
}

/** Sonde protégée : elle ne lève jamais côté serveur ; si elle le faisait, le fichier reste une ligne grisée. */
function probeSafely(probe: DocumentsInput['probe'], head: Parameters<DocumentsInput['probe']>[0]): DocumentProbeResult {
  try {
    return probe(head);
  } catch {
    return DENIED;
  }
}

interface Candidate { run: DocumentRun; n: number; file: string }

/** Calcule la liste groupée des documents d'un sujet. Pure. */
export function subjectDocuments(input: DocumentsInput): SubjectDocuments {
  // Étape d'un run : la première de la frise dont l'action résolue est celle du run (D63, ADR-0032).
  const stepOfAction = new Map<string, string>();
  for (const step of input.steps) {
    if (step.actionId !== null && !stepOfAction.has(step.actionId)) stepOfAction.set(step.actionId, step.id);
  }
  const stepIdOf = (actionId: string): string | null => stepOfAction.get(actionId) ?? null;

  // Runs lus : les 200 plus récents (même tri que `timelineOf`, l'ordre d'entrée départage une égalité).
  const sorted = [...input.runs].sort((a, b) => newestFirst(a.createdAt, b.createdAt));
  const scanned = sorted.slice(0, MAX_DOCUMENT_RUNS);

  // Chemins relus, versions : par clé de fichier, la première rencontre (run le plus récent) est la tête.
  const versions = new Map<string, Candidate[]>();
  let ignored = 0;
  for (const run of scanned) {
    if (!Array.isArray(run.outputs)) continue;
    const seen = new Set<string>();
    run.outputs.forEach((entry: unknown, n: number) => {
      if (!isOutputPathShape(entry)) {
        ignored++;
        return;
      }
      const key = keyOf(entry);
      if (seen.has(key)) return;
      seen.add(key);
      const list = versions.get(key);
      if (list === undefined) versions.set(key, [{ run, n, file: entry }]);
      else list.push({ run, n, file: entry });
    });
  }

  const versionOf = ({ run, n }: Candidate): DocumentVersion =>
    ({ runId: run.id, n, actionId: run.actionId, status: run.status, createdAt: run.createdAt, stepId: stepIdOf(run.actionId) });

  // Plafond : les têtes les plus récentes (ordre de découverte : run récent d'abord, position croissante).
  const allHeads = [...versions.values()];
  const kept = allHeads.slice(0, MAX_SUBJECT_DOCUMENTS);
  const runDocuments: RunDocument[] = kept.map((list) => {
    const [head, ...older] = list;
    const base = path.win32.basename(head.file);
    const cleaned = base.replace(UNSAFE_IN_NAME, '?');
    const probed = probeSafely(input.probe, { runId: head.run.id, actionId: head.run.actionId, n: head.n, file: head.file });
    return {
      source: 'run',
      id: `run:${head.run.id}:${head.n}`,
      name: [...(cleaned === '' ? '?' : cleaned)].slice(0, MAX_DOCUMENT_NAME).join(''),
      extension: path.win32.extname(cleaned).toLowerCase(),
      folder: probed.folder,
      stepId: stepIdOf(head.run.actionId),
      head: versionOf(head),
      older: older.map(versionOf),
      access: probed.access,
    };
  });

  // Dans un groupe : tête la plus récente d'abord, puis nom.
  const byRecencyThenName = (a: RunDocument, b: RunDocument): number =>
    newestFirst(a.head.createdAt, b.head.createdAt) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

  const groups: DocumentGroup[] = [];
  // Groupe `pj` (ADR-0044), en tête : les liens de `sujet.yaml` d'abord, les fichiers de `pj/` ensuite (plus récent d'abord).
  const pj = input.pj;
  const pjFiles = (pj?.files ?? []).map((file): PjDocument => ({
    source: 'pj', id: `pj:${file.name}`, name: file.name, size: file.size, addedAt: file.addedAt, extension: file.extension,
    access: pj === undefined ? DENIED_ACCESS : pjAccess(pj.probe, file.name),
  }));
  if (input.links.length > 0 || pjFiles.length > 0) {
    groups.push({
      key: 'pj', kind: 'pj', stepId: null, label: 'Pièces jointes',
      documents: [
        ...input.links.map((link, position): LinkDocument => ({
          source: 'lien', id: `lien:${position}`, name: link.title !== null && link.title.trim() !== '' ? link.title : link.url, url: link.url,
        })),
        ...pjFiles,
      ],
    });
  }
  for (const step of input.steps) {
    const documents = runDocuments.filter((doc) => doc.stepId === step.id).sort(byRecencyThenName);
    // Une action portée par deux étapes n'a de documents que sur la première : `stepId` vient de `stepOfAction`.
    if (documents.length > 0) groups.push({ key: `etape:${step.id}`, kind: 'etape', stepId: step.id, label: step.label, documents });
  }
  const outside = runDocuments.filter((doc) => doc.stepId === null).sort(byRecencyThenName);
  if (outside.length > 0) groups.push({ key: 'hors-parcours', kind: 'hors-parcours', stepId: null, label: 'Hors parcours', documents: outside });

  const warnings: string[] = [];
  if (ignored > 0) warnings.push(ignored === 1 ? '1 chemin de fichier produit ignoré' : `${ignored} chemins de fichiers produits ignorés`);
  const invisible = Math.min(pj?.invisible ?? 0, pj?.ignored ?? 0);
  const otherIgnored = (pj?.ignored ?? 0) - invisible;
  if (otherIgnored > 0) warnings.push(otherIgnored === 1 ? '1 entrée de pj ignorée' : `${otherIgnored} entrées de pj ignorées`);
  if (invisible > 0) warnings.push(invisible === 1 ? '1 fichier de pj ignoré : nom avec caractère invisible' : `${invisible} fichiers de pj ignorés : nom avec caractère invisible`);
  if (pj?.truncated === true) warnings.push(`pièces jointes : seuls les ${pjFiles.length} fichiers les plus récents sont listés`);

  return {
    groups,
    total: input.links.length + pjFiles.length + runDocuments.length,
    runsScanned: scanned.length,
    runsTotal: input.runs.length,
    partial: input.runs.length > MAX_DOCUMENT_RUNS,
    truncated: allHeads.length > MAX_SUBJECT_DOCUMENTS,
    undeclared: input.steps
      .filter((step) => step.actionId !== null && !step.declaresOutputs)
      .map((step) => ({ stepId: step.id, label: step.label, actionId: step.actionId as string })),
    warnings,
    attachments: { maxBytes: MAX_ATTACHMENT_BYTES, writable: pj?.writable ?? false, folderExists: pj?.folderExists ?? false },
  };
}
