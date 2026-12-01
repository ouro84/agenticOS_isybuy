// Modèle pur du choix des pièces jointes au lancement (#133, ADR-0045) : options tirées du groupe « Pièces jointes » du
// sujet, sélection ordonnée comme les options, pré-cochage de Rejouer. Le serveur revalide chaque entrée et fait foi.
import type { SubjectDocuments } from './api.ts';
import { formatAttachmentSize } from './attachmentModel.ts';

export interface PieceOption {
  /** Entrée envoyée au serveur : `lien:<url>` ou `pj:<nom du fichier>`. */
  key: string;
  kind: 'lien' | 'pj';
  name: string;
  /** URL d'un lien ; null pour un fichier. */
  url: string | null;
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
    if (entry.source === 'lien') links.push({ key: `lien:${entry.url}`, kind: 'lien', name: entry.name, url: entry.url, size: null, sizeText: null });
    else if (entry.source === 'pj') files.push({ key: entry.id, kind: 'pj', name: entry.name, url: null, size: entry.size, sizeText: formatAttachmentSize(entry.size) });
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

/** Nombre de pièces à partir duquel le champ de filtre apparaît. */
export const FILTER_MIN = 8;
export const showsFilter = (total: number): boolean => total >= FILTER_MIN;

/** Minuscules sans accents, pour comparer une recherche à un nom ou une URL. */
const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const matches = (option: PieceOption, query: string): boolean => {
  const wanted = fold(query.trim());
  return wanted === '' || fold(option.name).includes(wanted) || (option.url !== null && fold(option.url).includes(wanted));
};

/** Pièces visibles : celles que le filtre retient (nom ou URL), plus les pièces cochées, toujours montrées. Ordre des options. */
export function filterOptions(options: PieceOption[], query: string, selected: readonly string[]): PieceOption[] {
  const chosen = new Set(selected);
  return options.filter((option) => chosen.has(option.key) || matches(option, query));
}

/** « Tout cocher » : ajoute les pièces que le filtre retient à la sélection, sans rien décocher. */
export function checkVisible(selected: string[], options: PieceOption[], query: string): string[] {
  const next = new Set(selected);
  for (const option of options) if (matches(option, query)) next.add(option.key);
  return ordered(next, options);
}

/** Résumé du bloc replié : nombre de cochées sur le total, puis 2 noms au plus et « + N ». */
export function summaryText(selected: readonly string[], options: PieceOption[]): string {
  const chosen = new Set(selected);
  const names = options.filter((option) => chosen.has(option.key)).map((option) => option.name);
  if (names.length === 0) return `Aucune cochée sur ${options.length}`;
  const rest = names.length - 2;
  return `${names.length} ${names.length > 1 ? 'cochées' : 'cochée'} sur ${options.length} : ${names.slice(0, 2).join(', ')}${rest > 0 ? ` + ${rest}` : ''}`;
}

/** Bloc déplié d'office seulement quand Rejouer apporte une sélection d'origine. */
export const expandedByDefault = (originPieces: readonly string[] | null | undefined): boolean => (originPieces?.length ?? 0) > 0;

/** Après un refus du serveur sur une pièce : la sélection sans les pièces qui n'existent plus, et leur nombre. */
export function removeGone(selected: string[], options: PieceOption[]): { kept: string[]; removed: number } {
  const present = new Set(options.map((option) => option.key));
  const kept = ordered(new Set(selected.filter((key) => present.has(key))), options);
  return { kept, removed: new Set(selected).size - kept.length };
}

export const goneText = (count: number): string =>
  count > 1 ? `${count} pièces cochées n’existaient plus : elles ont été décochées.` : '1 pièce cochée n’existait plus : elle a été décochée.';

/** Lancement direct depuis la page du sujet : s'il y a des pièces à proposer, le geste ouvre le formulaire de lancement. */
export const opensLaunchForm = (actionDeclaresContext: boolean, documents: SubjectDocuments | undefined | null): boolean =>
  actionDeclaresContext && pieceOptions(documents).length > 0;
