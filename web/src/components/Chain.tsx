import type { ChainRef, RunDetail } from '../api.ts';
import { formatDate } from '../format.ts';
import { runPath } from '../routes.ts';
import { LineageIcon, ReplayIcon } from './Icons.tsx';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';

/** Run lié dans une phrase : libellé en lien, date, statut. */
function RefInline({ item }: { item: ChainRef }) {
  return (
    <>
      <Link to={runPath(item.id)} className="lineage__link">
        {item.label}
      </Link>
      <span className="lineage__date num">{formatDate(item.createdAt)}</span>
      <StatusBadge status={item.status} />
    </>
  );
}

/**
 * D'où vient ce run (ADR-0012) : « Suite de … » pour une suite, « Relance de … » pour une relance. Un parent ou un
 * original disparu s'annonce sans lien mort.
 */
export function Lineage({ run }: { run: RunDetail }) {
  const isSuite = Boolean(run.parentRunId);
  const isReplay = Boolean(run.replayOf);
  if (!isSuite && !isReplay) return null;
  return (
    <div className="lineage">
      {isSuite ? (
        <p className="lineage__row">
          <LineageIcon className="icon lineage__icon" />
          <span className="lineage__kind">Suite de</span>
          {run.parent ? <RefInline item={run.parent} /> : <span className="lineage__missing">run d’origine introuvable</span>}
        </p>
      ) : null}
      {isReplay ? (
        <p className="lineage__row">
          <ReplayIcon className="icon lineage__icon" />
          <span className="lineage__kind">Relance de</span>
          {run.replayOfRef ? <RefInline item={run.replayOfRef} /> : <span className="lineage__missing">run d’origine introuvable</span>}
        </p>
      ) : null}
    </div>
  );
}

/** Suites ou relances d'un run : une ligne par run lié (case du statut, libellé, date), la plus ancienne d'abord. */
export function ChainList({ id, title, items }: { id: string; title: string; items: ChainRef[] | undefined }) {
  if (!items || items.length === 0) return null;
  return (
    <section className="panel chain" aria-labelledby={id}>
      <header className="zone-head">
        <h2 id={id} className="zone-head__title">
          {title}
        </h2>
        <span className="zone-head__count">
          <b className="num">{items.length}</b>
        </span>
      </header>
      <ol className="chainlist">
        {items.map((item) => (
          <li key={item.id}>
            <Link to={runPath(item.id)} className="chainlist__link">
              <StatusBadge status={item.status} />
              <span className="chainlist__label">{item.label}</span>
              <time className="chainlist__date num" dateTime={item.createdAt}>
                {formatDate(item.createdAt)}
              </time>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
