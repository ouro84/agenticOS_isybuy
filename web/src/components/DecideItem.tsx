// Un élément de la file « À décider » (#41, ADR-0038) : sa ligne (case, pastille, titre, sujet, âge) et son corps
// (panneau de questions, propositions, révision, recette). Le corps est le même composant à deux endroits : sous la
// ligne sous 820 px, dans le volet de droite au-dessus. L'écran n'en monte jamais qu'un.

import { lazy, Suspense, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError, openOutput } from '../api.ts';
import type { RunDetail } from '../api.ts';
import { acceptRevision, refuseRun, setBrouillon, setRecette } from '../decideApi.ts';
import type { DecideItem } from '../decideApi.ts';
import { decidedInfo, echeanceLabel, echeanceShort, kindChip, lateLabel, launchedMark, localDayOf } from '../decideView.ts';
import type { DecidedInfo } from '../decideView.ts';
import { formatAgo, formatDate } from '../format.ts';
import { triggerKey, triggerSource } from '../historyRow.ts';
import { useLinkState, useRun } from '../hooks.ts';
import { rowsOfItems } from '../piecesModel.ts';
import { readReport } from '../runLive.ts';
import { outputsShownInDecide } from '../runOutputsModel.ts';
import { isWaiting } from '../skeletonGate.ts';
import { runPath, subjectPath } from '../routes.ts';
import { AutoGlyph, CalGlyph } from './AutonomyBits.tsx';
import { Link } from './Link.tsx';
import { RunOutputs } from './OutputRow.tsx';
import { PiecesPanel } from './PiecesPanel.tsx';
import { Proposals } from './Proposals.tsx';
import { QuestionsPanel } from './QuestionsPanel.tsx';
import { SkeletonLine, SkeletonZone } from './Skeleton.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { FolderIcon } from './SubjectIcons.tsx';
import { RunResume } from '../izy/SaidText.tsx';

// Le rendu Markdown du CR pèse environ 130 Ko : morceau à part, comme sur la page d'un run.
const Markdown = lazy(() => import('./Markdown.tsx').then((module) => ({ default: module.Markdown })));

export type OnDecided = (item: DecideItem, info: DecidedInfo) => void;

const reasonOf = (err: unknown): string =>
  err instanceof ApiError ? (err.reason ?? err.message) : err instanceof Error ? err.message : String(err);

const Chevron = () => (
  <svg className="icon drow__chev" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
    <path d="m5 7.5 5 5 5-5" />
  </svg>
);

/**
 * Paramètre principal du run (ADR-0034 §1), en puce : le titre de la ligne et du volet est le nom de l'action, en clair
 * (#131 : l'ancien libellé en police mono quitte la ligne). Texte brut, revalidé par le serveur ; null sans paramètre.
 */
function paramChip(item: DecideItem): { name: string; value: string } | null {
  const preview = item.run.paramPreview;
  const value = preview?.value.trim();
  return preview && value ? { name: preview.name, value } : null;
}

/** Puce de sujet : clé en mono, titre court. Lien dans le volet, simple repère dans une ligne (déjà un bouton). */
export function SubjectChip({ item, link = false }: { item: DecideItem; link?: boolean }) {
  if (!item.subject) return null;
  const inner = (
    <>
      <FolderIcon />
      <b>{item.subject.id}</b>
      {item.subject.title ? <span>{item.subject.title}</span> : null}
    </>
  );
  return link ? (
    <Link to={subjectPath(item.subject.id)} className="dsubj">
      {inner}
    </Link>
  ) : (
    <span className="dsubj">{inner}</span>
  );
}

interface RowProps {
  item: DecideItem;
  checked: boolean;
  onCheck: (checked: boolean) => void;
  /** Ouvert : déplié sur place (liste unique) ou affiché dans le volet de droite. */
  open: boolean;
  onToggle: () => void;
  /** Id de la région que la ligne ouvre (`aria-controls`). */
  controls: string | undefined;
  late: number | null;
  now: number;
}

/** Contenu de la ligne : la case, puis le bouton qui ouvre l'élément. Posé dans le `li` du groupe. */
export function DecideRow({ item, checked, onCheck, open, onToggle, controls, late, now }: RowProps) {
  const param = paramChip(item);
  const name = param ? `${item.run.label} · ${param.value}` : item.run.label;
  const chip = kindChip(item);
  const mark = launchedMark(item);
  const due = echeanceLabel(item.echeance, localDayOf(new Date(now)));
  return (
    <div className="drow">
      <label className="dbox__wrap">
        <input type="checkbox" className="dbox" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Sélectionner : ${name}`} />
      </label>
      <button type="button" className="drow__head" aria-expanded={open} aria-controls={controls} data-run={item.run.id} onClick={onToggle}>
        <StatusBadge status={item.run.status} />
        <span className="drow__main">
          <span className="drow__label">{item.run.label}</span>
          <RunResume resume={item.run.resume} />
          <span className="drow__meta">
            {due ? (
              <span className="dech" data-when={due.when === 'tomorrow' || due.when === 'future' ? undefined : due.when}>
                {/* Nom lu par un texte masqué : un aria-label sur un span générique est ignoré par NVDA et JAWS. */}
                <span className="visually-hidden">{due.name}</span>
                <span aria-hidden="true">
                  <CalGlyph />
                  {due.text}
                  {due.when === 'past' ? (
                    <>
                      {' · '}
                      <span className="dech__past">passée</span>
                    </>
                  ) : null}
                </span>
              </span>
            ) : null}
            {mark ? (
              <span className="dkind dkind--auto" title={`Lancé par ${mark}`}>
                <AutoGlyph />
                {mark}
              </span>
            ) : null}
            <SubjectChip item={item} />
            {chip ? <span className="dkind" data-tone="A_VALIDER">{chip}</span> : null}
            {param ? (
              <span className="dkind dkind--param" title={param.name}>
                <span className="visually-hidden">{param.name} : </span>
                {param.value}
              </span>
            ) : null}
          </span>
        </span>
        <span className="drow__age">
          {late !== null ? (
            <span className="drow__late">
              <StatusGlyph status="TIMEOUT" />
              {lateLabel(late)}
            </span>
          ) : (
            formatAgo(item.waitingSince, now)
          )}
        </span>
        <Chevron />
      </button>
    </div>
  );
}

/** En-tête du volet de droite : statut, sujet, retard, aide J et K, lien vers le run, titre. */
export function DecidePaneHead({ item, late, titleId }: { item: DecideItem; late: number | null; titleId: string }) {
  const param = paramChip(item);
  return (
    <header className="pane__head">
      <div className="pane__top">
        <StatusBadge status={item.run.status} />
        <SubjectChip item={item} link />
        {param ? (
          <span className="dkind dkind--param" title={param.name}>
            <span className="visually-hidden">{param.name} : </span>
            {param.value}
          </span>
        ) : null}
        {late !== null ? (
          <span className="drow__late">
            <StatusGlyph status="TIMEOUT" />
            {lateLabel(late)}
          </span>
        ) : null}
        <span className="pane__nav">
          <span>
            <kbd className="kbd">J</kbd>
            <kbd className="kbd">K</kbd> élément suivant ou précédent
          </span>
          <Link to={runPath(item.run.id)}>Ouvrir le run</Link>
        </span>
      </div>
      <h2 className="pane__title" id={titleId}>
        {item.run.label}
      </h2>
    </header>
  );
}

/** Contexte d'un brouillon : qui l'a lancé et quand, clé d'événement en clair (elle ne va jamais à l'agent). */
function LaunchedBy({ run, echeance }: { run: RunDetail; echeance: string | null }) {
  const source = run.automatic === 'declencheur' ? triggerSource(run.automaticSource) : null;
  const due = echeanceShort(echeance);
  const forDay = due ? (
    <>
      , pour le <b>{due}</b>
    </>
  ) : null;
  if (run.automatic !== 'declencheur') return <span>Brouillon à relire{forDay}</span>;
  const key = triggerKey(run.automaticKey);
  return (
    <span>
      Lancé par <b>{source ?? 'un déclencheur'}</b> le {formatDate(run.createdAt)}
      {forDay}
      {key ? (
        <>
          {' '}
          · <span className="mono">{key}</span>
        </>
      ) : null}
      .
    </span>
  );
}

function ReportExcerpt({ run }: { run: RunDetail }) {
  if (!run.report) return <p className="dnote">Le compte rendu n’a pas pu être lu : ouvrir le run.</p>;
  const source = readReport(run.report.body).body;
  return (
    <div className="dsummary" tabIndex={0} role="region" aria-label="Compte rendu">
      <Suspense fallback={<p style={{ whiteSpace: 'pre-wrap' }}>{source}</p>}>
        <Markdown source={source} />
      </Suspense>
    </div>
  );
}

interface ActionsProps {
  item: DecideItem;
  onDecided: OnDecided;
}

/** Révision : « Classer » et « Valider la révision ». Recette : « Classer » et « Recette faite ». Brouillon : « Classer » et « Relu ». Rien n'est écrit hors d'iZy OS. */
function GestureBar({ item, onDecided }: ActionsProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const revision = item.kind === 'revision';
  const blocked = revision && item.validatable !== true;

  const go = async (call: () => Promise<unknown>, info: DecidedInfo): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await call();
      onDecided(item, info);
    } catch (err) {
      setError(reasonOf(err));
      setBusy(false);
    }
  };

  const brouillon = item.kind === 'brouillon';
  const classify = (): Promise<void> =>
    revision
      ? go(() => refuseRun(item.decideOn), decidedInfo('revision-classified'))
      : brouillon
        ? go(() => setBrouillon(item.decideOn, 'classe'), decidedInfo('brouillon-classified'))
        : go(() => setRecette(item.decideOn, 'classed'), decidedInfo('recette-classified'));
  const confirm = (): Promise<void> =>
    revision
      ? go(() => acceptRevision(item.decideOn), decidedInfo('revision-validated'))
      : brouillon
        ? go(() => setBrouillon(item.decideOn, 'relu'), decidedInfo('brouillon-read'))
        : go(() => setRecette(item.decideOn, 'done'), decidedInfo('recette-done'));
  const ask = revision ? 'Valider la révision ?' : brouillon ? 'Brouillon relu ?' : 'Recette faite ?';
  const okLabel = revision ? 'Valider la révision' : brouillon ? 'Relu' : 'Recette faite';

  return (
    <>
      {blocked ? <p className="dnote"><StatusGlyph status="PARTIEL" /><span>Cette révision ne peut pas être validée en l’état : la classer, ou ouvrir le run.</span></p> : null}
      {error ? <p className="dnote" role="alert"><StatusGlyph status="PANNE" /><span>{error}</span></p> : null}
      <div className="pbar">
        <p className="pbar__count">{ask}</p>
        <div className="pbar__actions">
          <button type="button" className="btn" onClick={() => void classify()} disabled={busy}>
            Classer
          </button>
          <button type="button" className="btn btn--primary" onClick={() => void confirm()} disabled={busy || blocked}>
            {okLabel}
          </button>
        </div>
      </div>
    </>
  );
}

/** Fichier produit à ouvrir pour une recette : le premier lisible (ADR-0033). */
const firstReadable = (run: RunDetail): number | null => run.outputs.find((o) => o.state === 'ok')?.n ?? null;

function FicheButton({ run }: { run: RunDetail }) {
  const [error, setError] = useState<string | null>(null);
  const n = firstReadable(run);
  if (n === null) return <span className="dctx">Aucun fichier produit à ouvrir.</span>;
  return (
    <>
      <button
        type="button"
        className="btn btn--sm"
        onClick={() => {
          setError(null);
          openOutput(run.id, n).catch((err: unknown) => setError(reasonOf(err)));
        }}
      >
        Ouvrir la fiche
      </button>
      {error ? <span className="decide__late" role="alert">{error}</span> : null}
    </>
  );
}

function BodySkeleton() {
  return (
    <div aria-hidden="true">
      <SkeletonLine width="80%" />
      <SkeletonLine width="60%" />
      <SkeletonLine width="70%" />
    </div>
  );
}

interface BodyProps {
  item: DecideItem;
  onDecided: OnDecided;
  /** Relire la file après un geste qui n'a pas tout tranché (pièces refusées, restées à trancher). */
  onProgress?: () => void;
}

/** Corps d'un élément : relit le détail du run affiché et rend le composant du type. */
export function DecideBody({ item, onDecided, onProgress }: BodyProps) {
  const { data: run, error, loading, reload } = useRun(item.run.id);
  const link = useLinkState();
  const waiting = isWaiting(loading, run, error, link);
  let body: ReactNode;
  if (!run) {
    body = error ? (
      <p className="dnote" role="alert">
        <StatusGlyph status="PANNE" />
        <span>
          Le détail n’a pas pu être lu : {error.message} <Link to={runPath(item.run.id)}>Ouvrir le run</Link>
        </span>
      </p>
    ) : null;
  } else if (item.kind === 'question') {
    body = (
      <QuestionsPanel
        run={run}
        reload={reload}
        onSent={() => onDecided(item, decidedInfo('questions-sent'))}
        onClassified={() => onDecided(item, decidedInfo('questions-classified'))}
      />
    );
  } else if (item.kind === 'proposition') {
    body = (
      <Proposals
        run={run}
        reload={reload}
        onDecided={(kind) => onDecided(item, decidedInfo(kind === 'authorized' ? 'authorized' : 'refused'))}
      />
    );
  } else if (item.kind === 'pieces') {
    // Collecte du contexte (#77) : le bloc de la page du run, regroupé par sujet, sans panneau autour.
    body = run.pieces ? (
      <>
        <p className="dctx">
          <span>Pièces proposées par la collecte</span>
          <Link to={runPath(item.run.id)}>Ouvrir le run</Link>
        </p>
        <PiecesPanel
          key={run.id}
          runId={run.id}
          fingerprint={run.pieces.fingerprint}
          rows={rowsOfItems(run.pieces.items)}
          grouped
          onChanged={() => {
            reload();
            onProgress?.();
          }}
          onSettled={({ text }) => onDecided(item, { ...decidedInfo('pieces-decided'), verb: `Pièces tranchées : ${text}` })}
        />
      </>
    ) : (
      <p className="dnote" role="alert">
        <StatusGlyph status="PARTIEL" />
        <span>
          Ce run n’a plus de pièces à montrer. <Link to={runPath(item.run.id)}>Ouvrir le run</Link>
        </span>
      </p>
    );
  } else {
    body = (
      <>
        <p className="dctx">
          {item.kind === 'brouillon' ? <LaunchedBy run={run} echeance={item.echeance ?? null} /> : <span>{item.kind === 'revision' ? 'Révision à relire' : 'Fiche de recette prête'}</span>}
          <Link to={runPath(item.run.id)}>Ouvrir le run</Link>
          {item.kind === 'recette' ? <FicheButton run={run} /> : null}
        </p>
        <ReportExcerpt run={run} />
        {outputsShownInDecide(item.kind, run) ? <RunOutputs run={run} /> : null}
        <GestureBar item={item} onDecided={onDecided} />
      </>
    );
  }
  return (
    <SkeletonZone waiting={waiting} label="du détail" skeleton={<BodySkeleton />} innerClassName="dbody__inner">
      {body}
    </SkeletonZone>
  );
}
