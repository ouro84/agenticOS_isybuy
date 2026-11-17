import { useEffect, useId, useState } from 'react';
import type { ActionSummary, PlannedView } from '../api.ts';
import { formatDate, formatWhen, runnerLabel } from '../format.ts';
import { useActions } from '../hooks.ts';
import { actionPath, homePath, runPath, screenTitleRef } from '../routes.ts';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { ErrorBanner } from './ErrorBanner.tsx';
import { PlayIcon } from './Icons.tsx';
import { Link } from './Link.tsx';
import { RegistryErrors, UndeclaredPrompts } from './RegistryIssues.tsx';

/** Regroupe par fournisseur en gardant l'ordre du registre. */
function byProvider(actions: ActionSummary[]): { provider: string; items: ActionSummary[] }[] {
  const groups: { provider: string; items: ActionSummary[] }[] = [];
  for (const action of actions) {
    const group = groups.find((g) => g.provider === action.provider);
    if (group) group.items.push(action);
    else groups.push({ provider: action.provider, items: [action] });
  }
  return groups;
}

/** « Sans paramètre » ou la liste des paramètres, ceux qu'il faut remplir en premier plan. */
function Params({ action }: { action: ActionSummary }) {
  if (action.params.length === 0) {
    return <p className="action__none">Sans paramètre. Lancement direct possible depuis la palette, touches <span className="action__keys"><kbd className="kbd">Ctrl</kbd> <kbd className="kbd">K</kbd></span>.</p>;
  }
  return (
    <ul className="action__params" aria-label="Paramètres">
      {action.params.map((param) => (
        <li className="paramtag mono" data-required={param.required} key={param.name}>
          {param.name}
          {param.required ? <span className="visually-hidden"> (obligatoire)</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Heure courante relue chaque minute : « dans 12 min » reste juste sans requête. */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Prochain passage : la date, ou l'état du Planificateur quand il n'y en a pas. */
function NextRun({ planned, now }: { planned: PlannedView; now: number }) {
  if (planned.state === 'Disabled') return <span className="planned__quiet">tâche désactivée</span>;
  if (planned.state === 'Running') return <span>en cours</span>;
  if (!planned.nextRunAt) return <span className="planned__quiet">aucun passage prévu</span>;
  return (
    <time className="num" dateTime={planned.nextRunAt} title={formatDate(planned.nextRunAt)}>
      {formatWhen(planned.nextRunAt, now)}
    </time>
  );
}

/**
 * Action planifiée (R24) : prochain passage lu dans le Planificateur, et statut du dernier run de l'action (journal
 * hérité compris), lien vers son CR. Un lancement raté (code non nul sans run) s'ajoute dessous.
 */
function Planned({ planned }: { planned: PlannedView }) {
  const now = useMinuteClock();
  const { lastRun, missed } = planned;
  return (
    <div className="planned">
      <dl className="planned__facts">
        <div className="planned__cell">
          <dt className="planned__label">Prochain passage</dt>
          <dd className="planned__value">
            <NextRun planned={planned} now={now} />
          </dd>
        </div>
        <div className="planned__cell">
          <dt className="planned__label">Dernier résultat</dt>
          <dd className="planned__value">
            {lastRun ? (
              <Link to={runPath(lastRun.id)} className="planned__run">
                <StatusBadge status={lastRun.status} />
                <time className="num" dateTime={lastRun.at} title={formatDate(lastRun.at)}>
                  {formatWhen(lastRun.at, now)}
                </time>
                <span className="visually-hidden"> : ouvrir le CR</span>
              </Link>
            ) : (
              <span className="planned__quiet">aucun run connu</span>
            )}
          </dd>
        </div>
      </dl>
      {missed ? (
        <p className="planned__missed">
          <StatusGlyph status="ECHEC" />
          <span>
            Lancement raté {formatWhen(missed.at, now)}, code <span className="mono">{missed.code}</span> : aucun run n’a suivi.
          </span>
        </p>
      ) : null}
      <p className="planned__task mono" title="Tâche du Planificateur de tâches Windows">
        {planned.task}
      </p>
    </div>
  );
}

function ActionCard({ action }: { action: ActionSummary }) {
  const titleId = useId();
  return (
    <li className="action" aria-labelledby={titleId} data-planned={action.planned ? '' : undefined}>
      <div className="action__head">
        <div className="action__id">
          <h3 className="action__title" id={titleId}>
            {action.label}
          </h3>
          <p className="action__slug mono">{action.id}</p>
        </div>
        <span className="chip action__runner">{runnerLabel(action.runner)}</span>
      </div>
      {action.planned ? <Planned planned={action.planned} /> : null}
      <Params action={action} />
      <Link to={actionPath(action.id)} className="btn-primary action__go">
        <PlayIcon />
        Lancer
        <span className="visually-hidden"> {action.label}</span>
      </Link>
    </li>
  );
}

/** Un fournisseur et ses actions ; l'id du titre vient de `useId` : le nom du fournisseur peut contenir des espaces. */
function ProviderSection({ provider, items }: { provider: string; items: ActionSummary[] }) {
  const titleId = useId();
  return (
    <section className="actions" aria-labelledby={titleId}>
      <h2 className="actions__title" id={titleId}>
        {provider}
        <span className="actions__count num">{items.length}</span>
      </h2>
      <ul className="actions__list">
        {items.map((action) => (
          <ActionCard key={action.id} action={action} />
        ))}
      </ul>
    </section>
  );
}

/** `/actions` : les actions du registre qui se lancent, par fournisseur. Les déclencheurs cloud gardent leur carte sur la boîte. */
export function ActionsView() {
  const { data, error, loading } = useActions();
  const launchable = (data?.items ?? []).filter((action) => action.runner !== 'cloud-trigger');
  const triggers = (data?.items ?? []).length - launchable.length;
  const groups = byProvider(launchable);

  return (
    <main className="page">
      <div className="pagehead">
        <h1 className="pagehead__title" ref={screenTitleRef} tabIndex={-1}>
          Actions
        </h1>
        {launchable.length > 0 ? (
          <p className="pagehead__count">
            <span className="pagehead__number num">{launchable.length}</span> à lancer
          </p>
        ) : null}
      </div>

      {error ? (
        <ErrorBanner
          title="Le serveur AgenticOS ne répond pas."
          detail="Nouvelle tentative toutes les 10 s. Vérifier que « agenticos serve » tourne."
        />
      ) : null}

      {loading && !data ? (
        <p className="state" role="status">
          Chargement des actions…
        </p>
      ) : null}

      {data ? <RegistryErrors data={data} /> : null}

      {data && launchable.length === 0 ? (
        <div className="empty">
          <p className="empty__title">Aucune action à lancer.</p>
          <p className="empty__text">
            {(data.registryErrors?.length ?? 0) > 0
              ? 'Le registre est en erreur : les fichiers ci-dessus sont à corriger.'
              : <>Le registre <code>actions.yaml</code> ne déclare aucune action script ou Claude.</>}
          </p>
        </div>
      ) : null}

      {groups.map(({ provider, items }) => (
        <ProviderSection key={provider} provider={provider} items={items} />
      ))}

      {data ? <UndeclaredPrompts data={data} /> : null}

      {triggers > 0 ? (
        <p className="actions__note">
          Les déclencheurs cloud ({triggers}) se lisent, ils ne se lancent pas d'ici : leurs cartes sont sur la{' '}
          <Link to={homePath()}>boîte</Link>.
        </p>
      ) : null}
    </main>
  );
}
