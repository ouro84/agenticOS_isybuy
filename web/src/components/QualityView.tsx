// Écran « Qualité » (#42, ADR-0039) : jauges du jour et de la semaine, puis le tableau par action. Un appel GET /api/quality
// par période du tableau ; la période refait l'appel et garde l'ancienne vue le temps de la réponse. Route `/qualite` (routes.ts),
// `/qualite?action=<id>` ouvre le tableau avec cette action dépliée (palette, bloc de la fiche).

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api.ts';
import { useScreenError } from '../healthState.ts';
import { useAutonomy, useDelayedSkeleton, useLinkState } from '../hooks.ts';
import { plural } from '../format.ts';
import { fetchQuality } from '../qualityApi.ts';
import type { QualityDays, QualityReport } from '../qualityApi.ts';
import { actionsPath, screenTitleRef } from '../routes.ts';
import { isWaiting } from '../skeletonGate.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { Link } from './Link.tsx';
import { ArrowIcon } from './QualityIcons.tsx';
import { QualityGauges } from './QualityGauges.tsx';
import { QualityTable, periodWords } from './QualityTable.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { QualityHeadSubSkeleton, QualitySkeleton } from './skeletons/QualitySkeletons.tsx';
import '../quality.css';

/** Relecture tant que l'onglet est visible : l'écran reste ouvert toute la journée. */
const REFRESH_MS = 60_000;

function useQuality(days: QualityDays) {
  const [data, setData] = useState<QualityReport | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  const load = useCallback(
    (signal: AbortSignal) => {
      const mine = ++seq.current;
      setLoading(true);
      fetchQuality(days, signal)
        .then((report) => {
          if (mine !== seq.current) return;
          setData(report);
          setError(null);
        })
        .catch((err: unknown) => {
          if (signal.aborted || mine !== seq.current) return;
          setError(err instanceof Error ? err : new ApiError(0, String(err)));
        })
        .finally(() => {
          if (mine === seq.current) setLoading(false);
        });
    },
    [days],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load(controller.signal);
    }, REFRESH_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [load]);

  return { data, error, loading };
}

export function QualityView({ openAction = null }: { openAction?: string | null }) {
  const autonomy = useAutonomy();
  const [days, setDays] = useState<QualityDays>(30);
  const { data, error, loading } = useQuality(days);
  const screenError = useScreenError(error, 'La qualité n’a pas pu être lue.');
  const waiting = isWaiting(loading, data, error, useLinkState());
  const skeletonVisible = useDelayedSkeleton(waiting);

  return (
    <main className="page qual-page">
      <div className="pagehead qhead">
        <h1 className="pagehead__title" ref={screenTitleRef} tabIndex={-1}>
          Qualité
        </h1>
        {data ? (
          <p className="qhead__sub">
            {plural(data.actions.length, 'action', 'actions')}, {plural(data.measuredDecisions, 'décision mesurée', 'décisions mesurées')} {periodWords(data.days)}
          </p>
        ) : skeletonVisible ? (
          <QualityHeadSubSkeleton />
        ) : null}
        <Link to={actionsPath()} className="btn btn--sm btn--ghost qhead__back">
          <ArrowIcon />
          Actions
        </Link>
      </div>

      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}

      <SkeletonZone waiting={waiting} label="de la qualité" skeleton={<QualitySkeleton days={days} />} innerClassName="qual-stack">
        {data ? (
          <>
            <QualityGauges report={data} />
            <QualityTable report={data} onDays={setDays} openAction={openAction} requestedDays={days} loading={loading} autonomy={autonomy.data} onAutonomyChanged={autonomy.reload} />
          </>
        ) : null}
      </SkeletonZone>
    </main>
  );
}
