// Rendu Markdown d'un document (ADR-0033, § Sécurité) : la logique pure de la variante `document` de `Markdown.tsx`.
// Le fichier lu n'est pas fiable : jamais de HTML brut (`skipHtml`, pas de `rehype-raw`), aucune image chargée (pas de requête
// vers un hôte tiers ni vers le serveur), un lien relatif ne navigue pas dans l'application, `javascript:` est neutralisé.
import { defaultUrlTransform } from 'react-markdown';

/**
 * Transformation d'URL de la variante document : celle de react-markdown (`http`, `https`, `irc`, `ircs`, `mailto`, `xmpp`,
 * liens relatifs et ancres passent ; `javascript:`, `data:`, `file:` et le reste deviennent vides).
 */
export function documentUrlTransform(url: string): string {
  return defaultUrlTransform(url);
}

/**
 * Un lien qui sort de l'application : adresse `http://` ou `https://` complète. Tout le reste (relatif, ancre, `mailto:`,
 * adresse sans schéma `//hôte`, autre schéma) est rendu en texte dans un document.
 */
export function isExternalHref(href: string | undefined): boolean {
  return href !== undefined && /^https?:\/\//i.test(href);
}

/** Ce que montre une image à la place de son chargement : son texte alternatif entre crochets, « [image] » sans texte. */
export function documentImageText(alt: string | undefined): string {
  const text = (alt ?? '').trim();
  return text === '' ? '[image]' : `[${text}]`;
}
