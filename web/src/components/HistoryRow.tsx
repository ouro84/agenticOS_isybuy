import type { ReactNode } from 'react';
import { isUnread } from '../filters.ts';
import { causeEchoesStatus, formatDate, formatDuration } from '../format.ts';
import { autoChip, paramText, subjectChip, techTitle } from '../historyRow.ts';
import { runPath, subjectPath } from '../routes.ts';
import { proposalsChip } from '../text.ts';
import type { RunsSubjectRef, RunSummary } from '../api.ts';
import { AutoGlyph } from './AutonomyBits.tsx';
import { CloudGlyph } from './CloudBits.tsx';
import { cloudChipTitle } from '../cloudModel.ts';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { RunResume } from '../izy/SaidText.tsx';
import { autoReadTitle } from '../autoRead.ts';

interface Props {
  /** Résumé d'un run ; `paramPreview` et `subjectId` sont facultatifs (un ancien serveur ne les envoie pas). */
  run: RunSummary;
  /** Suite d'un run absent de la liste affichée : mention « suite » (ADR-0012). */
  orphanSuite?: boolean;
  /** Run arrivé sous les yeux : la ligne joue « frais » une fois. */
  fresh?: boolean;
  /** Sujets de `RunsResponse.subjects` : donnent son titre à la puce ; sans eux (ancien serveur), la puce porte l'id brut. */
  subjects?: readonly RunsSubjectRef[];
  /** Sous la ligne, dans le même élément de liste : bascule et suites regroupées sous leur racine. */
  children?: ReactNode;
}

const hour = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/**
 * Une ligne de la liste des runs (DESIGN.md, « Tuiles de statut et filtres » ; ADR-0034 §4, D83 ; épurée par #131) :
 * statut · libellé de l'action, paramètre principal (`paramText`), losange « non lu », résumé · puces et cause · sujet ·
 * heure de début · durée. Pas de mot « lu ». Fournisseur, modèle et coût (#81, ADR-0042) quittent la ligne (#131) : ils
 * restent dans l'infobulle de la durée et dans la fiche du run ; la barre de durée a disparu. Le statut se lit sans la
 * couleur (pictogramme et libellé de la pastille). Le paramètre vient d'un `meta.json` relu : nœud texte React, jamais
 * Markdown ni lien.
 *
 * Toute la ligne mène au run par un lien étiré (le lien de la première ligne, dont `::after` couvre la ligne) : la puce
 * du sujet est un second lien, voisin et non imbriqué, posé au-dessus. Le sujet (titre, sinon id brut) vient du `meta.json`
 * ou de l'index des sujets : nœud texte, « déduit » dit en texte masqué et en `title`.
 */
export function HistoryRow({ run, orphanSuite = false, fresh = false, subjects = [], children }: Props) {
  const unread = isUnread(run);
  const live = run.status === 'EN_COURS';
  const start = run.startedAt ?? run.createdAt;
  const startDate = new Date(start);
  const cause = run.cause && !causeEchoesStatus(run.cause, run.status) ? run.cause : null;
  const param = run.paramPreview ? { preview: run.paramPreview, ...paramText(run.paramPreview) } : null;
  const subject = subjectChip(run, subjects);
  const auto = autoChip(run);
  const chips = [
    orphanSuite ? <span key="suite" className="history-tag history-tag--accent">suite</span> : null,
    run.replayOf ? <span key="replay" className="history-tag">relance</span> : null,
    run.proposalsCount ? (
      <span key="proposals" className="history-tag history-tag--accent" data-decision={run.decision?.outcome}>
        {proposalsChip(run.proposalsCount, run.decision?.outcome ?? null)}
      </span>
    ) : null,
    run.cloud ? (
      <span key="cloud" className="history-tag history-tag--cloud" title={cloudChipTitle(run.cloud)}>
        <CloudGlyph />
        Cloud
      </span>
    ) : null,
    auto ? (
      <span key="auto" className="history-tag history-tag--auto" title={auto.title}>
        <AutoGlyph />
        {auto.text}
      </span>
    ) : null,
  ].filter(Boolean);

  return (
    <li className="history-item" data-unread={unread ? 'true' : undefined}>
      <div className={['history-row', 'hrow', fresh ? 'is-fresh' : null].filter(Boolean).join(' ')} data-status={run.status}>
        <span className="history-row__status">
          <StatusBadge status={run.status} queued={run.queued} />
        </span>
        <span className="history-row__main">
          <Link to={runPath(run.id)} className="hrow__line1 history-row__link">
            {unread ? (
              <>
                <span className="lamp hrow__lamp" aria-hidden="true" />
                <span className="visually-hidden">Non lu : </span>
              </>
            ) : null}
            {run.autoRead ? <span className="visually-hidden">Lu d’office : </span> : null}
            <span className="history-row__label" title={run.autoRead ? autoReadTitle(run.autoRead) : undefined}>{run.label}</span>
            {param ? (
              <span className="hrow__param" data-quoted={param.text !== param.preview.value ? 'true' : undefined} title={param.preview.name}>
                <span className="visually-hidden">{param.preview.name} : </span>
                <span className="hrow__ptext">{param.text}</span>
                {param.more ? <span className="hrow__more">{param.more}</span> : null}
              </span>
            ) : null}
          </Link>
          <RunResume resume={run.resume} />
          {chips.length > 0 || cause ? (
            <span className="history-row__cause">
              {chips}
              {cause ? <span className="history-row__cause-text">{cause}</span> : null}
            </span>
          ) : null}
        </span>
        <span className="history-row__subject">
          {subject ? (
            <Link
              to={subjectPath(subject.id)}
              className="hrow__subject"
              data-inferred={subject.inferred ? 'true' : undefined}
              title={subject.inferred ? `${subject.label} (sujet déduit de la clé Jira du run)` : subject.label}
            >
              <span className="hrow__stext">{subject.label}</span>
              {subject.inferred ? <span className="visually-hidden"> (déduit)</span> : null}
              <span className="visually-hidden"> : ouvrir le sujet</span>
            </Link>
          ) : null}
        </span>
        <time className="history-row__date num" dateTime={start} title={formatDate(start)}>
          {Number.isNaN(startDate.getTime()) ? '—' : hour.format(startDate)}
        </time>
        <span className="history-row__duration num" title={techTitle(run)}>
          {live ? 'en cours' : formatDuration(run.durationMs)}
        </span>
      </div>
      {children}
    </li>
  );
}
