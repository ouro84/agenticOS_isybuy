// Modèle d'affichage des pièces jointes d'un sujet (#76, ADR-0044) : tailles, refus côté client, phrases d'erreur d'un
// dépôt, phrases d'une ligne. Pur : le serveur décide de ce qui est permis, le web ne fait que le mettre en phrase.
import type { DocumentAccess, SubjectDocuments } from './api.ts';
import { HTML_NO_OPEN_NOTE, refusalText } from './documentModel.ts';

const MIB = 1024 * 1024;
const SP = ' ';

type DocumentsAttachments = SubjectDocuments['attachments'];

/** « 1,2 Mo », « 40 Ko », « 500 o » : mêmes règles que le bloc de contexte des agents (`src/subjects/attachments.ts`). */
export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  // Les Ko arrondis qui atteignent 1024 passent en Mo : 1 048 064 octets s'écrit « 1 Mo », jamais « 1024 Ko ».
  if (bytes >= MIB || Math.round(bytes / 1024) >= 1024) return `${(bytes / MIB).toFixed(1).replace('.', ',').replace(/,0$/, '')}${SP}Mo`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)}${SP}Ko`;
  return `${Math.round(bytes)}${SP}o`;
}

/** Réglages de dépôt quand un serveur ancien n'envoie pas `documents.attachments` : plafond habituel, rien d'écrivable. */
export const DEFAULT_ATTACHMENTS: DocumentsAttachments = { maxBytes: 25 * MIB, writable: false, folderExists: false };

/** Réglages reçus, ou le défaut si le champ manque ou est incomplet (jamais de plantage d'écran). */
export function attachmentsOrDefault(value: Partial<DocumentsAttachments> | null | undefined): DocumentsAttachments {
  if (!value || typeof value !== 'object') return { ...DEFAULT_ATTACHMENTS };
  return {
    maxBytes: typeof value.maxBytes === 'number' && Number.isFinite(value.maxBytes) && value.maxBytes > 0 ? value.maxBytes : DEFAULT_ATTACHMENTS.maxBytes,
    writable: value.writable === true,
    folderExists: value.folderExists === true,
  };
}

/** Plafonds du formulaire de lien (le serveur et le CLI jugent aussi). */
export const LINK_TITLE_MAX = 120;
export const LINK_URL_MAX = 2000;

/** Phrase d'un ajout de lien refusé : jamais le texte prévu pour un dépôt de fichier (taille, nom de fichier). */
export function linkErrorText(status: number, body: UploadErrorBody | null): string {
  switch (status) {
    case 400:
      return 'Le titre ou l’adresse du lien est illisible ou trop long.';
    case 413:
      return 'Le lien est trop long.';
    case 429:
      return 'Trop d’ajouts en cours : réessaie dans un instant.';
    default:
      return uploadErrorText(status, body, DEFAULT_ATTACHMENTS.maxBytes);
  }
}

/** « 25 Mo » : le plafond annoncé par le serveur (`attachments.maxBytes`). */
export const maxSizeText = (maxBytes: number): string => formatAttachmentSize(maxBytes);

/** Refus avant envoi : un fichier plus gros que le plafond n'est jamais envoyé. Null : le serveur jugera le reste (type, doublon). */
export function clientRefusal(file: { name: string; size: number }, maxBytes: number): string | null {
  return file.size > maxBytes ? `${file.name} dépasse ${maxSizeText(maxBytes)}.` : null;
}

/** Corps d'erreur lu d'une réponse du serveur (`error`, `code`, `reason`) ; jamais affiché tel quel hors du 422. */
export interface UploadErrorBody {
  error?: string;
  code?: string;
  reason?: string;
}

const REFUSED_PREFIX = 'Ajout impossible : ';

/**
 * Phrase d'un dépôt ou d'un ajout de lien refusé. Le 422 garde la raison du CLI (c'est elle qui dit « exécutable »,
 * « doublon », « sujet clos »), sans son préfixe que l'écran écrit déjà. Tout autre statut donne une phrase du web : un
 * texte reçu pourrait citer un chemin.
 */
export function uploadErrorText(status: number, body: UploadErrorBody | null, maxBytes: number): string {
  switch (status) {
    case 0:
      return 'Le serveur iZy OS ne répond pas.';
    case 400:
      return 'Le nom ou le contenu du fichier est illisible ou incomplet.';
    case 404:
      return 'Ce sujet est introuvable.';
    case 411:
      return 'La taille du fichier est inconnue : le navigateur doit la déclarer.';
    case 413:
      return `Le fichier dépasse ${maxSizeText(maxBytes)}.`;
    case 422: {
      const message = typeof body?.error === 'string' ? body.error.trim() : '';
      if (message === '') return 'Le fichier a été refusé.';
      return message.startsWith(REFUSED_PREFIX) ? message.slice(REFUSED_PREFIX.length) : message;
    }
    case 429:
      return 'Trop de dépôts en cours : réessaie dans un instant.';
    case 503:
      return 'Ajout indisponible : l’écriture dans le dossier du sujet n’a pas pu se faire.';
    default:
      return 'Le dépôt a échoué.';
  }
}

/** Avancement d'un envoi, en pourcentage entier de 0 à 100. */
export function uploadPercent(loaded: number, total: number): number {
  if (!(total > 0) || !(loaded > 0)) return 0;
  return Math.min(100, Math.round((loaded / total) * 100));
}

/** Problème de saisie d'un lien avant envoi (le CLI revalide) ; null si l'adresse peut partir. */
export function linkFormProblem(url: string): string | null {
  const text = url.trim();
  if (text === '') return 'Adresse attendue.';
  if (text.length > LINK_URL_MAX) return `L’adresse dépasse ${LINK_URL_MAX} caractères.`;
  if (!/^https?:\/\/\S+$/i.test(text)) return 'L’adresse doit commencer par http:// ou https://.';
  return null;
}

/** Unité du compteur du groupe : « élément » ou « éléments » (le nombre est écrit à côté, en gras). */
export const attachmentsCountText = (n: number): string => (n > 1 ? 'éléments' : 'élément');

const addedFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });

/** « ajouté le 28 nov. » (date de modification du fichier dans `pj/`). */
export function addedText(addedAt: string | null): string {
  if (addedAt === null) return 'ajouté à une date inconnue';
  const date = new Date(addedAt);
  if (Number.isNaN(date.getTime())) return 'ajouté à une date inconnue';
  return `ajouté le ${addedFormat.format(date)}`;
}

/**
 * Phrase sous une pièce dont les gestes sont restreints ; null quand tout est permis. Un type hors liste blanche reste
 * listé et lisible des agents (le dossier est la vérité) : la phrase le dit.
 */
export function pjAccessNote(access: DocumentAccess): string | null {
  if (access.reason === 'extension') return 'Ce type ne s’ouvre pas depuis iZy OS. Le fichier est bien dans le dossier et visible des actions.';
  if (access.reason !== null) return `${refusalText(access.reason)}. Il n’est plus dans le dossier ou n’y est plus lisible.`;
  if (!access.open) return `${HTML_NO_OPEN_NOTE}.`;
  return null;
}

/** Un dossier déposé : le serveur ne reçoit que des fichiers, un par un ou plusieurs à la fois. */
export const directoryRefusal = (name: string): string => `${name} est un dossier : dépose des fichiers.`;

/** Phrase d'un échec de « Afficher le dossier » (404 : `pj/` n'existe qu'après la première pièce). */
export function pjFolderErrorText(status: number): string {
  switch (status) {
    case 0:
      return 'Le serveur iZy OS ne répond pas.';
    case 404:
      return 'Le dossier des pièces jointes n’existe pas encore : il est créé au premier fichier déposé.';
    case 503:
      return 'Ouverture indisponible sur ce poste.';
    default:
      return 'Le dossier n’a pas pu être affiché.';
  }
}

/** Une phrase finit par un point : la raison d'un refus du CLI n'en porte pas toujours. */
export const endSentence = (text: string): string => (/[.!?…]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
