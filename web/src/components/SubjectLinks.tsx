// Pastilles de lien d'un sujet (#131, ADR-0059) : Jira, Notion, « sans Notion », « Suivi · écart ». Les mêmes dans la liste
// Sujets et dans l'en-tête de la fiche. Jira vient de `jiraBrowseUrl` (configuration, ADR-0026 : sans elle la clé reste du
// texte), Notion de la ligne `notion` du sujet ; les deux s'ouvrent dans un nouvel onglet.
import type { ReactNode } from 'react';
import { TREND_PATHS, deltaText, STATE_LABELS, toneOfPct, trendGlyph } from '../followupModel.ts';
import type { FollowupBadge } from '../followupModel.ts';
import { subjectFollowupPath } from '../routes.ts';
import { jiraHref } from '../subjectModel.ts';
import { Link } from './Link.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { DocIcon, ExternalIcon, TicketIcon } from './SubjectIcons.tsx';

const NEW_TAB = ' (nouvel onglet)';

/** Flèche sortante et mention lue par le lecteur d'écran. */
function Ext() {
  return (
    <>
      <ExternalIcon className="icon subj-pill__ext" />
      <span className="visually-hidden">{NEW_TAB}</span>
    </>
  );
}

interface JiraProps {
  base: string | null | undefined;
  issueKey: string;
  /** Clé portée par plusieurs sujets : sablier et infobulle. */
  shared?: boolean;
  /** Première de plusieurs clés. */
  primary?: boolean;
  large?: boolean;
}

/** Clé Jira : lien vers le ticket quand la configuration donne l'adresse, plaque de texte sinon. */
export function JiraPill({ base, issueKey, shared = false, primary = false, large = false }: JiraProps) {
  const href = jiraHref(base, issueKey);
  const body: ReactNode = (
    <>
      {shared ? <StatusGlyph status="TIMEOUT" /> : <TicketIcon />}
      <span className="mono">{issueKey}</span>
      {primary ? <small>principale</small> : null}
      {shared ? <span className="visually-hidden"> (portée par plusieurs sujets)</span> : null}
    </>
  );
  const className = `subj-pill${large ? ' subj-pill--lg' : ''}`;
  const title = shared ? 'Clé portée par plusieurs sujets' : undefined;
  return href ? (
    <a className={className} data-kind="jira" data-warn={shared ? '' : undefined} href={href} target="_blank" rel="noopener noreferrer" title={title}>
      {body}
      <Ext />
    </a>
  ) : (
    <span className={className} data-kind="jira" data-static="" data-warn={shared ? '' : undefined} title={title}>
      {body}
    </span>
  );
}

/** Page Notion du sujet ; `status` : statut lu dans la to-do (fiche seulement), `title` : l'infobulle. */
export function NotionPill({ url, status, title, large = false }: { url: string; status?: string; title?: string; large?: boolean }) {
  const safe = /^https?:\/\//i.test(url);
  const body = (
    <>
      <DocIcon />
      Notion
      {status ? (
        <small>
          <span className="visually-hidden">, statut : </span>
          {status}
        </small>
      ) : null}
    </>
  );
  const className = `subj-pill${large ? ' subj-pill--lg' : ''}`;
  return safe ? (
    <a className={className} data-kind="notion" href={url} target="_blank" rel="noopener noreferrer" title={title} data-notion-chip>
      {body}
      <Ext />
    </a>
  ) : (
    <span className={className} data-kind="notion" data-static="" title={title}>
      {body}
    </span>
  );
}

/** Infobulle de « sans Notion » (l'ancien « local, sans Notion » écrit en clair). */
export const LOCAL_TITLE = 'Sujet local : pas encore dans Notion';

/** Sujet sans page Notion : pastille pointillée, l'explication en infobulle et pour le lecteur d'écran. */
export function LocalPill({ children, large = false }: { children?: ReactNode; large?: boolean }) {
  return (
    <span className={`subj-pill${large ? ' subj-pill--lg' : ''}`} data-kind="local" title={LOCAL_TITLE}>
      sans Notion
      <span className="visually-hidden"> : sujet local, pas encore dans Notion</span>
      {children}
    </span>
  );
}

/** « −39 % » ou, sans écart, l'état du suivi (« en attente », « clos »). */
export const followupPillValue = (badge: Pick<FollowupBadge, 'etat' | 'dernierVsRefPct'>): string =>
  badge.dernierVsRefPct === null ? STATE_LABELS[badge.etat] : deltaText(badge.dernierVsRefPct);

/**
 * « Suivi · −39 % » : la livraison en tête du suivi post-livraison, vers l'écran de suivi. Teinte de l'écart (une baisse
 * prend l'ocre, jamais le rouge, D376) doublée d'une flèche : le sens se lit sans la couleur. `long` : « sur la dernière semaine ».
 */
export function FollowupPill({ subjectId, badge, long = false, large = false }: { subjectId: string; badge: FollowupBadge; long?: boolean; large?: boolean }) {
  const tone = toneOfPct(badge.dernierVsRefPct);
  const glyph = trendGlyph(tone);
  const value = followupPillValue(badge);
  return (
    <Link to={subjectFollowupPath(subjectId, badge.versionId)} className={`subj-pill${large ? ' subj-pill--lg' : ''}`} data-kind="suivi" data-trend={tone}>
      {glyph ? (
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d={TREND_PATHS[glyph]} />
        </svg>
      ) : null}
      <span>
        Suivi · <em>{value}</em>
        {long && badge.dernierVsRefPct !== null ? ' sur la dernière semaine' : ''}
        <span className="visually-hidden">
          {' '}
          : suivi post-livraison de {badge.nom}
          {badge.dernierVsRefPct !== null ? ', sessions de la dernière semaine contre la référence' : ''}
        </span>
      </span>
    </Link>
  );
}
