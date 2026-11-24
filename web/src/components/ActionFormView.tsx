import { providerLabel } from '../provider.ts';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { fetchRun, launchRun } from '../api.ts';
import type { ActionSummary, PlannedView, RunSummary } from '../api.ts';
import { activityOf, lastResultOf, preflight, preflightReady } from '../actionsModel.ts';
import type { LastResult, PreflightCheck } from '../actionsModel.ts';
import { formatDate, formatWhen, runnerLabel } from '../format.ts';
import { describeLaunchError, failureRunLabel, matchesPattern } from '../launch.ts';
import { actionsPath, homePath, navigate, requestTitleFocus, runPath, screenTitleRef } from '../routes.ts';
import { humanize } from '../text.ts';
import { BoltIcon, CrossIcon, RunnerIcon } from './ActionsIcons.tsx';
import { ActionsScreen, NextPassage } from './ActionsView.tsx';
import type { ActionsContext } from './ActionsView.tsx';
import { ErrorBanner } from './ErrorBanner.tsx';
import { Slot } from './Hud.tsx';
import { Spinner } from './Icons.tsx';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

type Param = ActionSummary['params'][number];

/** Forme d'un id de run AgenticOS (même règle que le serveur) : un nom de dossier seul. */
const RUN_ID = /^(?!\.)[^\\/:\u0000-\u001f\u007f]{1,200}$/;

const TYPE_LABELS: Record<string, string> = { string: 'texte court', text: 'texte long', path: 'chemin' };

interface FieldProps {
  param: Param;
  value: string;
  error: string | null;
  disabled: boolean;
  /** Paramètre retiré du manifeste depuis l'ouverture : valeur gardée à l'écran, ni validée ni envoyée. */
  retired?: boolean;
  onChange: (value: string) => void;
}

/** Un champ généré depuis un paramètre du manifeste : string → ligne, text → zone, path → ligne avec aide. */
function ParamField({ param, value, error, disabled, retired = false, onChange }: FieldProps) {
  const uid = useId();
  const inputId = `${uid}-input`;
  const helpId = `${uid}-help`;
  const patternId = `${uid}-pattern`;
  const errorId = `${uid}-error`;

  const help =
    param.type === 'path'
      ? 'Chemin absolu, ou relatif au dossier d’iZy OS.'
      : !param.required && param.default !== undefined
        ? 'Laissé vide, la valeur par défaut s’applique.'
        : !param.required
          ? 'Laissé vide, le paramètre n’est pas transmis.'
          : null;

  const describedBy = [help ? helpId : null, param.pattern ? patternId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  const shared = {
    id: inputId,
    name: param.name,
    value,
    disabled,
    'aria-required': param.required ? (true as const) : undefined,
    'aria-invalid': error ? (true as const) : undefined,
    'aria-describedby': describedBy,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
    spellCheck: false,
    autoComplete: 'off',
  };

  return (
    <div className="field fieldrow" data-invalid={error !== null} data-retired={retired}>
      <div className="fieldrow__head">
        <label className="field__label fieldrow__label" htmlFor={inputId}>
          {humanize(param.name)}
        </label>
        <span className="fieldrow__tags">
          {retired ? <span className="fieldrow__tag" data-kind="retired">retiré du manifeste</span> : null}
          <span className="fieldrow__tag" data-kind={param.required ? 'required' : 'optional'}>
            {param.required ? 'obligatoire' : 'facultatif'}
          </span>
          <span className="fieldrow__tag fieldrow__tag--type">{TYPE_LABELS[param.type] ?? param.type}</span>
        </span>
      </div>
      {param.type === 'text' ? (
        <textarea className="input input--area" rows={5} {...shared} />
      ) : (
        <input className={param.type === 'path' ? 'input input--mono' : 'input'} type="text" {...shared} />
      )}
      {help ? (
        <p className="field__hint" id={helpId}>
          {help}
        </p>
      ) : null}
      {param.pattern ? (
        <p className="field__hint" id={patternId}>
          Motif attendu : <code className="fieldrow__pattern">{param.pattern}</code>
        </p>
      ) : null}
      {error ? (
        <p className="field__error" id={errorId}>
          <StatusGlyph status="PANNE" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Une vérification du pré-vol : pictogramme (OK, TIMEOUT ou croix) et phrase ; l'état est dit aussi en mots. */
function CheckLine({ check }: { check: PreflightCheck }) {
  return (
    <li className="prevol__item" data-state={check.state}>
      {check.state === 'ok' ? <StatusGlyph status="OK" /> : check.state === 'warn' ? <StatusGlyph status="TIMEOUT" /> : <CrossIcon />}
      <span>
        {check.text}
        {check.runId ? (
          <>
            {' '}
            <Link to={runPath(check.runId)} className="prevol__link">
              Voir le run
            </Link>
          </>
        ) : null}
        <span className="visually-hidden">{check.state === 'ok' ? ' : vert' : ' : à reprendre'}</span>
      </span>
    </li>
  );
}

interface FormProps {
  action: ActionSummary;
  /** L'action a disparu du registre : la saisie reste, Lancer est indisponible (03-04). */
  removed?: boolean;
  /** Run EN_COURS de cette action (doublon). */
  running: RunSummary | null;
  activeCount: number;
  last: LastResult | null;
  now: number;
}

/**
 * Formulaire d'une action : valeurs initiales = défauts du manifeste ; un champ facultatif vidé n'est pas envoyé.
 * Le registre est relu à chaud (ADR-0013) : un paramètre ajouté arrive avec son défaut, un champ retiré garde sa valeur
 * à l'écran, barré, sans être ni validé ni envoyé. Le pré-vol relit la saisie à chaque frappe ; il informe, le
 * serveur tranche.
 */
function LaunchForm({ action, removed = false, running, activeCount, last, now }: FormProps) {
  const { params } = action;
  const paramsTitleId = useId();
  const prevolTitleId = useId();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(params.map((param) => [param.name, param.default ?? ''])),
  );
  /** Paramètres courants, puis ceux retirés depuis l'ouverture du formulaire. */
  const [shownParams, setShownParams] = useState<Param[]>(params);
  useEffect(() => {
    setShownParams((previous) => [...params, ...previous.filter((old) => !params.some((param) => param.name === old.name))]);
    setValues((previous) => {
      const missing = params.filter((param) => !Object.hasOwn(previous, param.name));
      return missing.length === 0 ? previous : { ...previous, ...Object.fromEntries(missing.map((param) => [param.name, param.default ?? ''])) };
    });
  }, [params]);
  const isRetired = (name: string): boolean => !params.some((param) => param.name === name);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<ReturnType<typeof describeLaunchError> | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  /** Faux une fois le formulaire démonté : Arnaud a quitté l'écran pendant l'attente, la réponse ne le déplace pas. */
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // `?from=<runId>` (Rejouer refusé sur ses paramètres) : valeurs du run, pour les paramètres encore déclarés
  // seulement. Un id hors motif ou introuvable laisse le formulaire tel quel, sans erreur.
  useEffect(() => {
    const from = new URLSearchParams(location.search).get('from');
    if (!from || !RUN_ID.test(from) || from.includes('..')) return;
    const controller = new AbortController();
    fetchRun(from, controller.signal)
      .then((source) => {
        if (source.legacy || source.actionId !== action.id) return;
        const meta = source.meta as { params?: Record<string, unknown> } | null;
        const previous = meta?.params ?? {};
        setValues((current) => {
          const next = { ...current };
          for (const param of params) {
            const value = previous[param.name];
            if (typeof value === 'string') next[param.name] = value;
          }
          return next;
        });
      })
      .catch(() => {
        // Run introuvable ou serveur muet : formulaire vide, sans bruit.
      });
    return () => controller.abort();
  }, [action.id]);

  // L'erreur du serveur prend le focus : lecteur d'écran et clavier tombent dessus sans chercher.
  useEffect(() => {
    if (failure) alertRef.current?.focus();
  }, [failure]);

  const change = (name: string, value: string): void => {
    setValues((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: '' }));
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (sending.current || removed) return;

    // Refus avant l'envoi : champ obligatoire vide, ou valeur hors du motif du paramètre (un facultatif vide n'est
    // pas envoyé, donc pas contrôlé). Le serveur refait les mêmes contrôles et fait foi.
    const refused: Record<string, string> = {};
    for (const param of params) {
      const value = values[param.name] ?? '';
      if (value.trim() === '') {
        if (param.required) refused[param.name] = 'Ce champ est obligatoire.';
      } else if (param.pattern && !matchesPattern(param.pattern, value)) {
        refused[param.name] = 'La valeur ne respecte pas le motif attendu.';
      }
    }
    if (Object.keys(refused).length > 0) {
      setErrors(refused);
      setFailure(null);
      const first = params.find((param) => refused[param.name]);
      if (first) formRef.current?.querySelector<HTMLElement>(`[name="${CSS.escape(first.name)}"]`)?.focus();
      return;
    }

    const body: Record<string, string> = {};
    for (const param of params) {
      const value = values[param.name] ?? '';
      if (!param.required && value.trim() === '') continue;
      body[param.name] = value;
    }

    sending.current = true;
    setBusy(true);
    setFailure(null);
    setErrors({});
    try {
      const { id } = await launchRun(action.id, body);
      if (!mounted.current) return;
      requestTitleFocus();
      navigate(runPath(id));
    } catch (err) {
      sending.current = false;
      if (!mounted.current) return;
      setBusy(false);
      setFailure(describeLaunchError(err));
    }
  };

  // Ctrl+Entrée (ou Cmd+Entrée) lance depuis n'importe quel champ, y compris la zone de texte.
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>): void => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!event.repeat) formRef.current?.requestSubmit();
    }
  };

  const checks = preflight({ params, values, running, activeCount, planned: action.planned, last, now });
  const ready = preflightReady(checks);
  const toFix = checks.filter((check) => check.state !== 'ok').length;
  const unavailable = busy || removed;
  const note = removed
    ? 'Lancer est indisponible : l’action a quitté le registre.'
    : busy
      ? 'Lancement en cours…'
      : ready
        ? 'pré-vol vert'
        : `pré-vol : ${toFix} point${toFix > 1 ? 's' : ''} à reprendre`;

  return (
    <form className="launchform" ref={formRef} noValidate onSubmit={(event) => void submit(event)} onKeyDown={onKeyDown} aria-busy={busy}>
      <section className="ordre__section" aria-labelledby={paramsTitleId}>
        <h4 className="ordre__sub" id={paramsTitleId}>
          Paramètres
        </h4>
        {shownParams.length === 0 ? (
          <p className="launchform__none">
            Cette action n’a aucun paramètre : il n’y a rien à remplir. Elle se lance aussi depuis la palette, touches{' '}
            <span className="nowrap">
              <kbd className="kbd">Ctrl</kbd> <kbd className="kbd">K</kbd>
            </span>
            .
          </p>
        ) : (
          <div className="launchform__fields">
            {shownParams.map((param) => (
              <ParamField
                key={param.name}
                param={param}
                value={values[param.name] ?? ''}
                error={isRetired(param.name) ? null : errors[param.name] || null}
                disabled={busy || isRetired(param.name)}
                retired={isRetired(param.name)}
                onChange={(value) => change(param.name, value)}
              />
            ))}
          </div>
        )}
      </section>

      <section className="ordre__section" aria-labelledby={prevolTitleId}>
        <h4 className="ordre__sub" id={prevolTitleId}>
          Pré-vol
        </h4>
        <ul className="prevol">
          {checks.map((check) => (
            <CheckLine key={check.key} check={check} />
          ))}
        </ul>
      </section>

      {failure ? (
        <div className="formalert" role="alert" tabIndex={-1} ref={alertRef} data-status={failure.status === 409 ? 'running' : 'error'}>
          <strong className="formalert__title">
            <StatusGlyph status={failure.status === 409 ? 'EN_COURS' : 'PANNE'} />
            {failure.title}
          </strong>
          <span className="formalert__text">{failure.message}</span>
          {failure.runId ? (
            <Link to={runPath(failure.runId)} className="formalert__link">
              {failureRunLabel(failure)}
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="launchform__bar">
        <div className="launchform__go">
          <button
            type="submit"
            className={['btn', 'btn--big', 'launchform__launch', ready && !unavailable ? 'btn--primary is-charged' : null].filter(Boolean).join(' ')}
            aria-disabled={unavailable ? true : undefined}
            aria-describedby={`${prevolTitleId}-note`}
          >
            {busy ? <Spinner /> : <BoltIcon />}
            {busy ? 'Lancement…' : ready && !removed ? 'Prêt : lancer' : 'Lancer'}
          </button>
          <p className="btn-reason launchform__note" id={`${prevolTitleId}-note`} aria-live="polite">
            {note}
          </p>
        </div>
        <Link to={actionsPath()} className="btn btn--ghost">
          Annuler
        </Link>
        {params.length > 0 ? (
          <span className="launchform__hint">
            <kbd className="kbd">Ctrl</kbd>
            <kbd className="kbd">Entrée</kbd> lance depuis un champ
          </span>
        ) : null}
      </div>
    </form>
  );
}

/** « Claude · skill product-spec », « Script · script du fournisseur »… */
function crew(action: ActionSummary) {
  const runner = runnerLabel(action.runner);
  if (action.agent) {
    return (
      <>
        {runner} · agent <span className="mono" title="Fiche d'agent du fournisseur : elle plafonne les outils et fixe le modèle">{action.agent}</span>
      </>
    );
  }
  if (action.skill) {
    return (
      <>
        {runner} · skill <span className="mono">{action.skill}</span>
      </>
    );
  }
  return `${runner} · ${action.runner === 'script' ? 'script du fournisseur' : action.runner === 'cloud-trigger' ? 'déclenchement cloud' : 'consigne du fournisseur'}`;
}

/** Fiche de l'action : exécutant, dernier résultat (lien vers le CR), et pour une action planifiée son passage. */
function Fiche({ action, last, planned, now }: { action: ActionSummary; last: LastResult | null; planned: PlannedView | null | undefined; now: number }) {
  return (
    <>
      <dl className="ordre__fiche">
        <div>
          <dt>Exécutant</dt>
          <dd>{crew(action)}</dd>
        </div>
        <div>
          <dt>Dernier résultat</dt>
          <dd>
            {last ? (
              <Link to={runPath(last.id)} className="ordre__last">
                <StatusBadge status={last.status} />
                <time className="num" dateTime={last.at} title={formatDate(last.at)}>
                  {formatWhen(last.at, now)}
                </time>
                <span className="visually-hidden"> : ouvrir le CR</span>
              </Link>
            ) : (
              <span className="quiet">aucun run connu</span>
            )}
          </dd>
        </div>
        {planned ? (
          <>
            <div>
              <dt>Prochain passage</dt>
              <dd>
                <NextPassage planned={planned} now={now} />
              </dd>
            </div>
            <div>
              <dt>Tâche planifiée</dt>
              <dd className="mono ordre__task" title="Tâche du Planificateur de tâches Windows">
                {planned.task}
              </dd>
            </div>
          </>
        ) : null}
      </dl>
      {planned?.missed ? (
        <p className="ordre__missed">
          <StatusGlyph status="TIMEOUT" />
          <span>
            Passage manqué {formatWhen(planned.missed.at, now)}, code <span className="mono">{planned.missed.code}</span> : aucun run n’a suivi.
          </span>
        </p>
      ) : null}
    </>
  );
}

/**
 * Lancement (DESIGN.md) : plaque d'en-tête, case du runner et titre, fiche, paramètres, pré-vol, bouton.
 * La dernière version vue de l'action reste affichée si elle quitte le registre (saisie gardée, Lancer indisponible).
 */
function LaunchOrder({ id, ctx }: { id: string; ctx: ActionsContext }) {
  const { data, error, loading, activity, activeCount, now } = ctx;
  const current = data?.items.find((item) => item.id === id) ?? null;
  const [lastSeen, setLastSeen] = useState<ActionSummary | null>(null);
  useEffect(() => {
    if (current) setLastSeen(current);
  }, [current]);
  const action = current ?? (lastSeen?.id === id ? lastSeen : null);
  const removed = data !== null && current === null && action !== null;
  const unknown = data !== null && action === null;
  const registryBroken = (data?.registryErrors?.length ?? 0) > 0;
  const plateId = useId();
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  // Arrivée par une ligne du panneau : le lien cliqué a disparu avec l'écran précédent, le focus est retombé sur la
  // page. Il va au titre de l'action, d'où la saisie commence.
  const hasTitle = action !== null;
  useEffect(() => {
    if (!hasTitle) return;
    const active = document.activeElement;
    if (active === null || active === document.body) titleRef.current?.focus({ preventScroll: true });
  }, [hasTitle]);
  const setTitle = (element: HTMLHeadingElement | null): void => {
    titleRef.current = element;
    screenTitleRef(element);
  };

  const activityNow = activityOf(activity, id);
  const last = action ? lastResultOf(action, activityNow) : null;

  return (
    <section className="panel panel--raised ordre page--form" data-tick="accent" aria-labelledby={plateId}>
      <div className="ordre__plate">
        <h2 className="ordre__plate-title" id={plateId}>
          Lancement
        </h2>
        {action ? <span className="ordre__provider">{providerLabel(action.provider)}</span> : null}
      </div>

      {loading && !data && !error ? (
        <p className="state" role="status">
          Chargement de l’action…
        </p>
      ) : null}

      {unknown ? (
        <>
          <ErrorBanner title="Action introuvable." detail={id} />
          <p className="state">
            <Link to={actionsPath()}>Voir les actions</Link>
          </p>
        </>
      ) : null}

      {action ? (
        <header className="ordre__head">
          <Slot size={52}>
            <RunnerIcon runner={action.runner} />
          </Slot>
          <div className="ordre__id">
            <h3 className="ordre__title" ref={setTitle} tabIndex={-1}>
              {action.label}
            </h3>
            <p className="ordre__slug mono">{action.id}</p>
          </div>
        </header>
      ) : null}

      {action && action.runner === 'cloud-trigger' ? (
        <div className="empty ordre__cloud">
          <p className="empty__title">Cette action se lit, elle ne se lance pas.</p>
          <p className="empty__text">
            Son déclencheur cloud a sa carte sur la <Link to={homePath()}>boîte</Link>.
          </p>
        </div>
      ) : null}

      {action && action.runner !== 'cloud-trigger' ? (
        <>
          <Fiche action={action} last={last} planned={action.planned} now={now} />
          {removed ? (
            <div className="formremoved" role="status">
              <strong className="formremoved__title">
                <StatusGlyph status="PANNE" />
                {registryBroken ? 'Action retirée du registre, ou son manifeste est en erreur.' : 'Action retirée du registre.'}
              </strong>
              <span className="formremoved__text">
                La saisie reste en place ; le lancement reprend dès que l’action revient.
                {registryBroken ? ' Les erreurs du registre sont en tête de l’écran.' : null}
              </span>
            </div>
          ) : null}
          <LaunchForm
            action={action}
            removed={removed}
            key={action.id}
            running={activityNow.running}
            activeCount={activeCount}
            last={last}
            now={now}
          />
        </>
      ) : null}
    </section>
  );
}

/** `/actions/:id` : l'écran Actions, action choisie dans le panneau Lancement. */
export function ActionFormView({ id }: { id: string }) {
  return <ActionsScreen selectedId={id} renderOrder={(ctx) => <LaunchOrder id={id} ctx={ctx} />} />;
}
