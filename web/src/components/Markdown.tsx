import type { ComponentProps } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const isExternal = (href: string | undefined): boolean => !!href && /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(href);

type AnchorProps = ComponentProps<'a'> & { node?: unknown };
type TableProps = ComponentProps<'table'> & { node?: unknown };

function Anchor({ node: _node, href, children, ...rest }: AnchorProps) {
  if (isExternal(href)) {
    return (
      <a {...rest} href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }
  return (
    <a {...rest} href={href}>
      {children}
    </a>
  );
}

function Table({ node: _node, children, ...rest }: TableProps) {
  return (
    <div className="md-table">
      <table {...rest}>{children}</table>
    </div>
  );
}

/**
 * Rendu du CR. `skipHtml` : le HTML brut n'est jamais interprété. Pas de `rehype-raw`,
 * pas de `urlTransform` : le défaut de react-markdown neutralise `javascript:`.
 */
export function Markdown({ source }: { source: string }) {
  return (
    <div className="prose">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{ a: Anchor, table: Table }}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
