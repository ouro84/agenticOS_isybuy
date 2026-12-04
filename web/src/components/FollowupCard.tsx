// Encart « Suivi post-livraison » de la fiche d'un sujet (#159, ADR-0057, R207) et bloc « Suivi post-livraison » de la page
// d'un run de relevé (R209). Les chiffres viennent du serveur (`followup` de GET /api/subjects/:id, `releves` de GET /api/runs/:id).

import { cardCountUnit, cardPhrase, cardStateText, deltaText, dayLabel, fmtNum, hasReleves, relevesLineState, relevesSummary, toneOfPct } from '../followupModel.ts';
import type { FollowupCard, FollowupCardRow, RunReleves } from '../followupModel.ts';
import { runPath, subjectFollowupPath } from '../routes.ts';
import { Spark } from './FollowupCharts.tsx';
import { Panel, ZoneHeader } from './Hud.tsx';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import '../followup.css';

function CardRow({ subjectId, row }: { subjectId: string; row: FollowupCardRow }) {
  const waiting = row.etat === 'attente';
  const tone = toneOfPct(row.dernierVsRefPct);
  return (
    <li className="fucard__row">
      <div>
        <div className="fucard__ver">
          {row.nom} <span className="fucard__meta">· MEP le {dayLabel(row.mep)} · {cardStateText(row)}</span>
        </div>
        <p className="fucard__phrase">{cardPhrase(row)}</p>
      </div>
      {waiting ? (
        <div className="fucard__num">
          <StatusBadge status="A_REPONDRE" />
        </div>
      ) : (
        <div className="fucard__num">
          <span className="fucard__big">
            <b className="num">{fmtNum(row.dernierSessions)}</b>
            <span data-trend={tone}>
              {deltaText(row.dernierVsRefPct)}
              {tone === 'good' ? <span className="visually-hidden"> (plus haut que la référence)</span> : tone === 'bad' ? <span className="visually-hidden"> (plus bas que la référence)</span> : null}
            </span>
          </span>
          <small>sessions la dernière semaine, contre la référence</small>
          <Spark values={row.sparkline} width={190} height={30} />
        </div>
      )}
      {waiting && row.attenteRunId ? (
        <Link to={runPath(row.attenteRunId)} className="btn btn--sm btn--primary">
          Répondre
        </Link>
      ) : (
        <Link to={subjectFollowupPath(subjectId, row.versionId)} className="btn btn--sm">
          Voir le suivi
          <span className="visually-hidden"> de {row.nom}</span>
        </Link>
      )}
    </li>
  );
}

/** Panneau sous le bandeau du sujet : une ligne par livraison, la plus récente en tête. Rien sans suivi. */
export function FollowupCardPanel({ subjectId, card }: { subjectId: string; card: FollowupCard | null | undefined }) {
  if (!card || card.livraisons.length === 0) return null;
  return (
    <Panel tick="accent" className="fucard" aria-labelledby="fucard-title">
      <ZoneHeader title="Suivi post-livraison" id="fucard-title" count={card.livraisons.length} unit={cardCountUnit(card.livraisons.length)} />
      <ul className="fucard__list">
        {card.livraisons.map((row) => (
          <CardRow key={row.versionId} subjectId={subjectId} row={row} />
        ))}
      </ul>
    </Panel>
  );
}

/** Sous le compte rendu d'un run de relevé : ce qui est entré (suivis, semaines, bilans) et ce qui a été écarté. */
export function RunReleves({ releves }: { releves: RunReleves | null | undefined }) {
  if (!hasReleves(releves)) return null;
  const rejected = releves.ecartes > 0;
  return (
    <Panel tick="accent" aria-labelledby="runrel-title">
      <ZoneHeader title="Suivi post-livraison" id="runrel-title" />
      <p className="runrel__sum">{relevesSummary(releves)}.</p>
      {releves.suivis.length > 0 ? (
        <ul className="runrel__list">
          {releves.suivis.map((suivi) => (
            <li key={`${suivi.sujet}/${suivi.version}`}>
              <Link to={subjectFollowupPath(suivi.sujet, suivi.version)}>
                <span className="mono">{suivi.sujet}</span> · version {suivi.version}
              </Link>
              <span className="runrel__state">{relevesLineState(suivi)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {releves.avertissements.length > 0 ? (
        <div className="formalert" data-status="warn" role="status">
          <strong className="formalert__title">
            <StatusGlyph status="TIMEOUT" />
            {rejected ? (releves.ecartes > 1 ? `${releves.ecartes} entrées écartées` : '1 entrée écartée') : 'Avertissements'}
          </strong>
          <ul>
            {releves.avertissements.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </Panel>
  );
}
