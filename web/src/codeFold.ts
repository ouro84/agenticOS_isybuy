// Bloc de code replié d'un compte rendu (#131) : au-delà de six lignes, un bloc de code clôturé se replie d'office derrière
// « Bloc de code, 14 lignes (json) » ; le corps du CR reste lisible d'un coup d'œil. Module sans JSX pour que `node --test`
// le charge (comme `copierBlock.ts`). Un bloc `copier` ne se replie jamais : c'est la réponse prête à coller.
import { createElement } from 'react';
import type { ComponentProps, ReactElement } from 'react';
import { CopierAwarePre, copierText } from './copierBlock.ts';

/** Au-delà de ce nombre de lignes, le bloc se replie. */
export const CODE_FOLD_LINES = 6;

interface HastNode {
  type?: string;
  tagName?: string;
  value?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
}

/** Texte d'un nœud hast, enfants compris. */
function textOf(node: HastNode): string {
  if (node.type === 'text') return node.value ?? '';
  return (node.children ?? []).map(textOf).join('');
}

/**
 * Lignes et langage d'un `pre` de react-markdown (un `code` enfant) ; null si ce n'est pas un bloc de code. Le saut de
 * ligne final que le parseur ajoute ne compte pas.
 */
export function codeBlockInfo(node: unknown): { lines: number; language: string | null } | null {
  const pre = node as HastNode | null | undefined;
  if (!pre || pre.tagName !== 'pre' || !Array.isArray(pre.children)) return null;
  const code = pre.children.find((child) => child.type === 'element' && child.tagName === 'code');
  if (!code) return null;
  const text = textOf(code).replace(/\n$/, '');
  const classes = code.properties?.className;
  const language = Array.isArray(classes) ? (classes.map(String).find((name) => name.startsWith('language-'))?.slice(9) ?? null) : null;
  return { lines: text === '' ? 0 : text.split('\n').length, language: language === '' ? null : language };
}

/** « Bloc de code, 14 lignes (json) » */
export function codeFoldLabel(info: { lines: number; language: string | null }): string {
  return `Bloc de code, ${info.lines} lignes${info.language ? ` (${info.language})` : ''}`;
}

/** Composant `pre` du CR d'un run : un long bloc de code se replie, tout autre `pre` passe par `CopierAwarePre`. */
export function FoldingPre(props: ComponentProps<'pre'> & { node?: unknown }): ReactElement {
  const info = copierText(props.node) === null ? codeBlockInfo(props.node) : null;
  if (!info || info.lines <= CODE_FOLD_LINES) return createElement(CopierAwarePre, props);
  return createElement(
    'details',
    { className: 'code-fold' },
    createElement('summary', { className: 'code-fold__summary' }, codeFoldLabel(info)),
    createElement(CopierAwarePre, props),
  );
}
