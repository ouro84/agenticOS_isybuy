// Modèle pur des sujets (ADR-0029) : textes de rattachement, filtrage, préremplissage, lien Jira.
// Aucune dépendance au DOM : testé par node --test.

import type { SubjectAttachment, SubjectItem, SubjectPrefill } from './api.ts';

/**
 * Texte du badge d'un run : toujours écrit, jamais porté par la seule couleur.
 * Explicite : le titre ; déduit : « titre · déduit » ; ambigu : « Sujet ambigu (IDT-9) » ; introuvable : « Sujet introuvable » ; fichier du sujet illisible : « Sujet illisible ».
 */
export function attachmentText(attachment: SubjectAttachment): string {
  switch (attachment.kind) {
    case 'explicite':
      if (attachment.unreadable) return 'Sujet illisible';
      return attachment.missing || attachment.title === null ? 'Sujet introuvable' : attachment.title;
    case 'deduit':
      return `${attachment.title} · déduit`;
    case 'ambigu':
      return `Sujet ambigu (${attachment.keys.join(', ')})`;
  }
}

/** Le badge mène à la page du sujet sauf pour un rattachement ambigu ou un sujet introuvable : id du sujet, ou null. */
export function attachmentTarget(attachment: SubjectAttachment): string | null {
  if (attachment.kind === 'ambigu') return null;
  if (attachment.kind === 'explicite' && attachment.missing) return null;
  return attachment.id;
}

/** Sujets proposés au lancement : les actifs, dans l'ordre reçu. */
export function activeSubjects(items: readonly SubjectItem[]): SubjectItem[] {
  return items.filter((item) => item.status === 'actif');
}

/** Préremplissage de l'étape d'un sujet pour une action, ou null si l'action n'est pas une étape de son parcours. */
export function prefillOf(item: Pick<SubjectItem, 'prefill'>, actionId: string): SubjectPrefill | null {
  return Object.hasOwn(item.prefill, actionId) ? item.prefill[actionId]! : null;
}

/**
 * Lien Jira d'une clé : `base` (configuration `jiraBrowseUrl`) suivi de la clé encodée ; null sans base valide,
 * pour que la clé reste du texte. Seules les adresses http et https sont reconnues.
 */
export function jiraHref(base: string | null | undefined, key: string): string | null {
  if (typeof base !== 'string' || !/^https?:\/\//i.test(base)) return null;
  return `${base}${encodeURIComponent(key)}`;
}
