// Panneau « Déclenchements » d'un run de sonde (#46, ADR-0052, écran 4 de la maquette) : ce que le worker a fait de chaque
// événement du bloc `evenements`. La clé ne s'affiche qu'ici, en clair ; elle ne va jamais à l'agent déclenché.

import type { Declenchement } from '../api.ts';
import { cleanReason, ISSUE_GLYPH, ISSUE_LABEL, runLink, runsById, summaryParts } from '../declencheModel.ts';
import type { RunLink } from '../declencheModel.ts';
import { useRunsOnSettle } from '../hooks.ts';
import type { RunFilters } from '../api.ts';
import { plural } from '../format.ts';
import { runPath } from '../routes.ts';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import '../declenche.css';

/**
 * Les runs récents donnent la pastille et l'action des runs lancés ; au-delà, l'id reste. Relus seulement quand un run
 * finit (`useRunsOnSettle`) et seulement si une ligne porte un `runId` : jamais à chaque événement de progression.
 */
const RECENT_RUNS: RunFilters = { limit: 500 };

function RunCell({ link }: { link: RunLink | null }) {
  if (!link) return <>—</>;
  return (
    <Link to={runPath(link.id)} className="tg-run">
      {link.status ? <StatusBadge status={link.status} compact /> : null}
      <span className={link.status ? undefined : 'mono'}>{link.label}</span>
    </Link>
  );
}

export function Declenchements({ items }: { items: readonly Declenchement[] }) {
  const runs = useRunsOnSettle(RECENT_RUNS, items.some((entry) => entry.runId !== undefined)).data;
  const index = runsById(runs?.items);
  const parts = summaryParts(items);
  return (
    <section className="panel" data-tick="accent" aria-labelledby="tg-title">
      <header className="zone-head">
        <h2 className="zone-head__title" id="tg-title">
          Déclenchements
        </h2>
        <span className="zone-head__count">
          <b className="num">{items.length}</b>
          <span className="zone-head__unit">{items.length > 1 ? 'événements vus' : 'événement vu'}</span>
        </span>
      </header>
      <div className="tg">
        <p className="tg__sum">
          {parts.map((part, i) => (
            <span key={part.issue}>
              {i > 0 ? ', ' : ''}
              {part.strong ? <b>{part.text}</b> : part.text}
            </span>
          ))}
          {parts.length > 0 ? '.' : null}
        </p>
        <table className="tg-table">
          <colgroup>
            <col className="c-ev" />
            <col />
            <col className="c-iss" />
            <col className="c-run" />
          </colgroup>
          <caption className="visually-hidden">{plural(items.length, 'départ', 'départs')} de la sonde, un par événement</caption>
          <thead>
            <tr>
              <th scope="col">Événement</th>
              <th scope="col">Clé</th>
              <th scope="col">Issue</th>
              <th scope="col">Run</th>
            </tr>
          </thead>
          <tbody>
            {items.map((entry, i) => {
              const why = cleanReason(entry.raison);
              const link = runLink(entry, index);
              return (
                <tr key={`${entry.evenement}:${entry.ref}:${i}`}>
                  <td>{entry.evenement}</td>
                  <td className="mono">
                    {entry.cle ?? '—'}
                  </td>
                  <td>
                    <span className="tg-iss" data-issue={entry.issue}>
                      <StatusGlyph status={ISSUE_GLYPH[entry.issue]} />
                      {ISSUE_LABEL[entry.issue]}
                    </span>
                  </td>
                  <td>
                    <RunCell link={link} />
                    {why ? <span className="tg-why">{why}</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
