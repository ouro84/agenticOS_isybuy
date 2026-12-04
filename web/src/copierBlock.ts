// Bloc « à copier » d'un compte rendu (#164) : un bloc de code clôturé d'info-string `copier` est une réponse prête à coller
// ailleurs (Jira, Outlook, Teams). Il s'affiche en texte lisible, avec un bouton « Copier » qui met dans le presse-papiers
// exactement son contenu. Module sans JSX pour que `node --test` le charge (comme `izy/figureView.ts`) ; `Markdown.tsx`
// l'accroche au composant `pre` de react-markdown. Le texte vient d'un agent : il n'est jamais interprété (ni HTML ni
// Markdown), seulement affiché et copié.
import { createElement, useEffect, useState } from 'react';
import type { ComponentProps, ReactElement } from 'react';

/** Info-string qui désigne un bloc à copier : le contrat de sortie d'un fournisseur (docs/guide-utilisateur.md). */
export const COPIER_LANGUAGE = 'copier';

/** Durée d'affichage du retour « Copié » ou « Copie refusée ». */
const FEEDBACK_MS = 2500;

interface HastNode {
  type?: string;
  tagName?: string;
  value?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
}

/**
 * Texte d'un bloc `copier` lu dans le nœud `pre` que react-markdown fournit (arbre hast), ou null si ce `pre` n'en est pas
 * un : un seul `code` enfant, de classe `language-copier`. Le texte est le contenu du bloc, sans la clôture et sans le saut
 * de ligne final que le parseur ajoute (un seul ; les autres sauts de ligne appartiennent au texte).
 */
export function copierText(node: unknown): string | null {
  const pre = node as HastNode | null | undefined;
  if (!pre || pre.tagName !== 'pre' || !Array.isArray(pre.children)) return null;
  const code = pre.children.find((child) => child.type === 'element' && child.tagName === 'code');
  if (!code) return null;
  const classes = code.properties?.className;
  if (!Array.isArray(classes) || !classes.includes(`language-${COPIER_LANGUAGE}`)) return null;
  const text = (code.children ?? []).map((child) => (child.type === 'text' ? (child.value ?? '') : '')).join('');
  return text.endsWith('\n') ? text.slice(0, -1) : text;
}

export type CopyResult = 'ok' | 'failed';

/** Copie `text` ; `failed` si le presse-papiers est absent ou refuse (permission, contexte non sécurisé). Ne lève jamais. */
export async function copyToClipboard(text: string, clipboard: Pick<Clipboard, 'writeText'> | undefined = globalThis.navigator?.clipboard): Promise<CopyResult> {
  try {
    if (!clipboard) return 'failed';
    await clipboard.writeText(text);
    return 'ok';
  } catch {
    return 'failed';
  }
}

/** Libellé de retour sous le bouton (zone `role="status"`, lue par un lecteur d'écran) ; vide au repos. */
export function copyFeedback(state: 'idle' | CopyResult): string {
  return state === 'ok' ? 'Copié' : state === 'failed' ? 'Copie refusée par le navigateur' : '';
}

/** Bloc de texte lisible (retours à la ligne gardés) et bouton « Copier ». */
export function CopierBlock({ text }: { text: string }): ReactElement {
  const [state, setState] = useState<'idle' | CopyResult>('idle');
  useEffect(() => {
    if (state === 'idle') return undefined;
    const timer = setTimeout(() => setState('idle'), FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [state]);
  return createElement(
    'div',
    { className: 'copier' },
    createElement('pre', { className: 'copier__text', tabIndex: 0, 'aria-label': 'Texte à copier' }, text),
    createElement(
      'div',
      { className: 'copier__bar' },
      createElement(
        'button',
        {
          type: 'button',
          className: 'btn copier__button',
          onClick: () => {
            void copyToClipboard(text).then(setState);
          },
        },
        'Copier',
      ),
      createElement('span', { className: 'copier__status', role: 'status' }, copyFeedback(state)),
    ),
  );
}

/** Composant `pre` de react-markdown : un bloc `copier` devient un `CopierBlock`, tout autre `pre` reste inchangé. */
export function CopierAwarePre({ node, children, ...rest }: ComponentProps<'pre'> & { node?: unknown }): ReactElement {
  const text = copierText(node);
  if (text !== null) return createElement(CopierBlock, { text });
  return createElement('pre', rest, children);
}
