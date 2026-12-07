import type { ComponentProps } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CopierAwarePre } from '../copierBlock.ts';
import { FoldingPre } from '../codeFold.ts';
import { documentImageText, documentUrlTransform, isExternalHref } from '../documentMarkdown.ts';

const isExternal = (href: string | undefined): boolean => !!href && /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(href);

type AnchorProps = ComponentProps<'a'> & { node?: unknown };
type TableProps = ComponentProps<'table'> & { node?: unknown };
type ImageProps = ComponentProps<'img'> & { node?: unknown };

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

/** Lien d'un document : externe (http, https) dans un nouvel onglet, tout autre lien en texte (un `./autre.md` ne navigue pas dans l'app). */
function DocumentAnchor({ node: _node, href, children, ...rest }: AnchorProps) {
  if (isExternalHref(href)) {
    return (
      <a {...rest} href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }
  return <span>{children}</span>;
}

/** Image d'un document : jamais chargée (aucune requête vers un hôte tiers ni vers le serveur), son texte alternatif entre crochets. */
function DocumentImage({ node: _node, alt }: ImageProps) {
  return <span className="md-image">{documentImageText(alt)}</span>;
}

function Table({ node: _node, children, ...rest }: TableProps) {
  return (
    <div className="md-table">
      <table {...rest}>{children}</table>
    </div>
  );
}

const REPORT_COMPONENTS = { a: Anchor, pre: CopierAwarePre, table: Table };
const DOCUMENT_COMPONENTS = { a: DocumentAnchor, img: DocumentImage, pre: CopierAwarePre, table: Table };
/** CR de la page d'un run (#131) : un bloc de code de plus de six lignes se replie d'office (`codeFold.ts`). */
const RUN_REPORT_COMPONENTS = { ...REPORT_COMPONENTS, pre: FoldingPre };

/**
 * Un bloc de code d'info-string `copier` s'affiche avec un bouton « Copier » (`copierBlock.ts`, #164), dans les deux variantes.
 *
 * Rendu du CR (`variant` par défaut : `'report'`). `skipHtml` : le HTML brut n'est jamais interprété. Pas de `rehype-raw`,
 * pas de `urlTransform` pour le CR : le défaut de react-markdown neutralise `javascript:`.
 *
 * `'document'` (aperçu d'un fichier produit, ADR-0033) : même base, plus strict. Une image n'est jamais chargée, un lien
 * non externe est rendu en texte, un lien externe s'ouvre dans un nouvel onglet. Le wrapper porte `prose--document` : la
 * feuille de l'aperçu y rend le H1 plus grand que le H2 (la feuille commune les met à la même taille).
 *
 * `foldCode` (CR de la page d'un run, #131) : un bloc de code de plus de six lignes se replie d'office.
 */
export function Markdown({ source, variant = 'report', foldCode = false }: { source: string; variant?: 'report' | 'document'; foldCode?: boolean }) {
  if (variant === 'document') {
    return (
      <div className="prose prose--document">
        <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml urlTransform={documentUrlTransform} components={DOCUMENT_COMPONENTS}>
          {source}
        </ReactMarkdown>
      </div>
    );
  }
  return (
    <div className="prose">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={foldCode ? RUN_REPORT_COMPONENTS : REPORT_COMPONENTS}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
