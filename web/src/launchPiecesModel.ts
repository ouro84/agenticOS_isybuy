// Modèle pur du choix des pièces jointes au lancement (#133, ADR-0045) : options tirées du groupe « Pièces jointes » du
// sujet, sélection ordonnée comme les options, pré-cochage de Rejouer. Le serveur revalide chaque entrée et fait foi.
import type { SubjectDocuments } from './api.ts';
import { formatAttachmentSize } from './attachmentModel.ts';

export interface PieceOption {
  /** Entrée envoyée au serveur : `lien:<url>` ou `pj:<nom du fichier>`. */
  key: string;
  kind: 'lien' | 'pj';
  name: string;
  /** Octets d'un fichier ; null pour un lien. */
  size: number | null;
  /** « 40 Ko » ; null pour un lien. */
  sizeText: string | null;
}

/** Liens puis fichiers du groupe `pj` ; les documents des étapes (fichiers de runs) ne sont jamais proposés. */
export function pieceOptions(documents: SubjectDocuments | undefined | null): PieceOption[] {
  const group = documents?.groups.find((candidate) => candidate.kind === 'pj');
  if (!group) return [];
  const links: PieceOption[] = [];
  const files: PieceOption[] = [];
  for (const entry of group.documents) {
    if (entry.source === 'lien') links.push({ key: `lien:${entry.url}`, kind: 'lien', name: entry.name, size: null, sizeText: null });
    else if (entry.source === 'pj') files.push({ key: entry.id, kind: 'pj', name: entry.name, size: entry.size, sizeText: formatAttachmentSize(entry.size) });
  }
  return [...links, ...files];
}

/** Sélection dans l'ordre des options ; une clé inconnue est ignorée. */
const ordered = (keys: ReadonlySet<string>, options: PieceOption[]): string[] => options.filter((option) => keys.has(option.key)).map((option) => option.key);

export function toggleSelection(selected: string[], key: string, options: PieceOption[]): string[] {
  const next = new Set(selected);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return ordered(next, options);
}

export const checkAll = (options: PieceOption[]): string[] => options.map((option) => option.key);
export const uncheckAll = (): string[] => [];

/** `pieces` du lancement : absent quand rien n'est coché (le run part comme une action sans contexte). */
export const piecesPayload = (selected: string[]): string[] | undefined => (selected.length > 0 ? selected : undefined);

/** Rejouer : les pièces d'origine encore présentes sont cochées, les autres sont à signaler. */
export function replaySelection(origin: string[], options: PieceOption[]): { checked: string[]; missing: string[] } {
  const present = new Set(options.map((option) => option.key));
  return {
    checked: ordered(new Set(origin.filter((key) => present.has(key))), options),
    missing: origin.filter((key) => !present.has(key)),
  };
}

export function counterText(count: number, total: number): string {
  if (count === 0) return `Aucune pièce cochée sur ${total}.`;
  return `${count} ${count > 1 ? 'pièces cochées' : 'pièce cochée'} sur ${total}.`;
}

export function missingText(missing: string[]): string {
  const lead = missing.length > 1 ? `${missing.length} pièces du run d’origine n’existent plus` : '1 pièce du run d’origine n’existe plus';
  return `${lead} : ${missing.join(', ')}`;
}

export const emptyText = (): string =>
  'Ce sujet n’a aucune pièce jointe. Les liens et les fichiers se déposent depuis la fiche du sujet.';
