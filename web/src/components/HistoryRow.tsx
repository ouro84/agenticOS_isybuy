import { providerLabel } from '../provider.ts';
import type { CSSProperties, ReactNode } from 'react';
import { isUnread } from '../filters.ts';
import { causeEchoesStatus, formatDate, formatDuration } from '../format.ts';
import { autoChip, modelChip, paramText, subjectChip } from '../historyRow.ts';
import { runPath, subjectPath } from '../routes.ts';
import { proposalsChip } from '../text.ts';
import type { RunsSubjectRef, RunSummary } from '../api.ts';
import { AutoGlyph } from './AutonomyBits.tsx';
import { CloudGlyph } from './CloudBits.tsx';
import { cloudChipTitle } from '../cloudModel.ts';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { RunResume } from '../izy/SaidText.tsx';

interface Props {
  /** Résumé d'un run ; `paramPreview` et `subjectId` sont facultatifs (un ancien serveur ne les envoie pas). */
  run: RunSummary;
  /** Durée du run le plus long de la liste affichée : la barre de durée s'y rapporte. */
  longest: number;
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
 * Une ligne du tableau de l'Historique (DESIGN.md, « Tuiles de statut et filtres » ; ADR-0034 §4, D83) : statut ·
 * libellé de l'action, paramètre principal (`paramText`), losange « non lu » · fournisseur, puces et cause · heure de
 * début · durée avec sa barre en biais. Pas de mot « lu ». Modèle et coût (#81, ADR-0042, choix d'Arnaud du 30 novembre
 * 2026, revient sur D83) : une puce discrète parmi les autres, le détail par modèle reste dans la fiche. Le statut se lit sans
 * la couleur (pictogramme et libellé de la pastille). Le paramètre vient d'un `meta.json` relu : nœud texte React,
 * jamais Markdown ni lien.
 *
 * Toute la ligne mène au run par un lien étiré (le lien de la première ligne, dont `::after` couvre la ligne) : la puce
 * du sujet est un second lien, voisin et non imbriqué, posé au-dessus. Le sujet (titre, sinon id brut) vient du `meta.json`
 * ou de l'index des sujets : nœud texte, « déduit » dit en texte masqué et en `title`.
 */
export function HistoryRow({ run, longest, orphanSuite = false, fresh = false, subjects = [], children }: Props) {
  const unread = isUnread(run);
  const live = run.status === 'EN_COURS';
  const start = run.startedAt ?? run.createdAt;
  const startDate = new Date(start);
  const cause = run.cause && !causeEchoesStatus(run.cause, run.status) ? run.cause : null;
  const share = !live && run.durationMs !== null && longest > 0 ? Math.max(0.02, Math.min(1, run.durationMs / longest)) : 0;
  const param = run.paramPreview ? { preview: run.paramPreview, ...paramText(run.paramPreview) } : null;
  const subject = subjectChip(run, subjects);
  const model = modelChip(run);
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
    model ? (
      <span key="model" className="history-tag history-tag--model num" title={model.title}>
        {model.text}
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
            <span className="history-row__label">{run.label}</span>
            {param ? (
              <span className="hrow__param" data-quoted={param.text !== param.preview.value ? 'true' : undefined} title={param.preview.name}>
                <span className="visually-hidden">{param.preview.name} : </span>
                <span className="hrow__ptext">{param.text}</span>
                {param.more ? <span className="hrow__more">{param.more}</span> : null}
              </span>
            ) : null}
          </Link>
          <RunResume resume={run.resume} />
          <span className="history-row__cause">
            <span className="hrow__prov">{providerLabel(run.provider)}</span>
            {chips}
            {cause ? <span className="history-row__cause-text">{cause}</span> : null}
          </span>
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
        <span className="history-row__duration num">
          <span className="history-dbar" aria-hidden="true">
            <i style={{ '--share': share } as CSSProperties} />
          </span>
          <span>{live ? 'en cours' : formatDuration(run.durationMs)}</span>
        </span>
      </div>
      {children}
    </li>
  );
}
