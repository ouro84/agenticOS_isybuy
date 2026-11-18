import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { fetchRun, launchRun } from '../api.ts';
import type { ActionSummary } from '../api.ts';
import { runnerLabel } from '../format.ts';
import { useActions } from '../hooks.ts';
import { describeLaunchError, failureRunLabel, matchesPattern } from '../launch.ts';
import { actionsPath, homePath, navigate, requestTitleFocus, runPath, screenTitleRef } from '../routes.ts';
import { humanize } from '../text.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { BackIcon, PlayIcon, Spinner } from './Icons.tsx';
import { Link } from './Link.tsx';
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
      ? 'Chemin absolu, ou relatif au dossier d’AgenticOS.'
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
    <div className="fieldrow" data-invalid={error !== null} data-retired={retired}>
      <div className="fieldrow__head">
        <label className="fieldrow__label" htmlFor={inputId}>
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
        <textarea className="input input--area" rows={6} {...shared} />
      ) : (
        <input className={param.type === 'path' ? 'input input--mono' : 'input'} type="text" {...shared} />
      )}
      {help ? (
        <p className="fieldrow__help" id={helpId}>
          {help}
        </p>
      ) : null}
      {param.pattern ? (
        <p className="fieldrow__help" id={patternId}>
          Motif attendu : <code className="fieldrow__pattern">{param.pattern}</code>
        </p>
      ) : null}
      {error ? (
        <p className="fieldrow__error" id={errorId}>
          <StatusGlyph status="PANNE" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface FormProps {
  action: ActionSummary;
  /** L'action a disparu du registre : la saisie reste, Lancer est désactivé (03-04). */
  removed?: boolean;
}

/**
 * Formulaire d'une action : valeurs initiales = défauts du manifeste ; un champ facultatif vidé n'est pas envoyé.
 * Le registre est relu à chaud (ADR-0013) : un paramètre ajouté arrive avec son défaut, un champ retiré garde sa valeur
 * à l'écran, barré, sans être ni validé ni envoyé.
 */
function LaunchForm({ action, removed = false }: FormProps) {
  const { params } = action;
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

  return (
    <form className="launchform" ref={formRef} noValidate onSubmit={(event) => void submit(event)} onKeyDown={onKeyDown} aria-busy={busy}>
      {shownParams.length === 0 ? (
        <p className="launchform__none">Cette action n’a aucun paramètre : il n’y a rien à remplir.</p>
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

      {failure ? (
        <div className="formalert" role="alert" tabIndex={-1} ref={alertRef} data-status={failure.status === 409 ? 'running' : 'error'}>
          <strong className="formalert__title">
            <StatusGlyph status={failure.status === 409 ? 'EN_COURS' : 'PANNE'} still />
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
        <button type="submit" className="btn-primary" disabled={busy || removed}>
          {busy ? <Spinner /> : <PlayIcon />}
          {busy ? 'Lancement…' : 'Lancer'}
        </button>
        <Link to={actionsPath()} className="btn btn--quiet">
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

/** `/actions/:id` : en-tête de l'action, puis le formulaire généré depuis ses paramètres. */
export function ActionFormView({ id }: { id: string }) {
  const { data, error, loading } = useActions();
  const current = data?.items.find((item) => item.id === id) ?? null;
  // Dernière version vue de l'action : le formulaire reste monté (saisie gardée) si elle disparaît du registre.
  const [lastSeen, setLastSeen] = useState<ActionSummary | null>(null);
  useEffect(() => {
    if (current) setLastSeen(current);
  }, [current]);
  const action = current ?? (lastSeen?.id === id ? lastSeen : null);
  const removed = data !== null && current === null && action !== null;
  const unknown = data !== null && action === null;
  const registryBroken = (data?.registryErrors?.length ?? 0) > 0;
  const titleId = useId();

  return (
    <main className="page page--form">
      <p className="backlink">
        <Link to={actionsPath()} className="backlink__link">
          <BackIcon />
          Actions
        </Link>
      </p>

      {error && !data ? (
        <ErrorBanner title="Le serveur AgenticOS ne répond pas." detail="Nouvelle tentative toutes les 10 s. Vérifier que « agenticos serve » tourne." />
      ) : null}
      {loading && !data ? (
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

      {action && action.runner === 'cloud-trigger' ? (
        <>
          <header className="hero">
            <h1 className="hero__title" ref={screenTitleRef} tabIndex={-1}>
              {action.label}
            </h1>
            <p className="hero__action mono">{action.id}</p>
          </header>
          <div className="empty">
            <p className="empty__title">Cette action se lit, elle ne se lance pas.</p>
            <p className="empty__text">
              Son déclencheur cloud a sa carte sur la <Link to={homePath()}>boîte</Link>.
            </p>
          </div>
        </>
      ) : null}

      {action && action.runner !== 'cloud-trigger' ? (
        <>
          <header className="hero">
            <div className="hero__top">
              <span className="chip">{action.provider}</span>
              <span className="chip">{runnerLabel(action.runner)}</span>
              {action.skill ? (
                <span className="chip chip--skill">
                  Skill : <span className="mono">{action.skill}</span>
                </span>
              ) : null}
              {action.agent ? (
                <span className="chip chip--skill" title="Fiche d'agent du fournisseur : elle plafonne les outils et fixe le modèle">
                  Agent : <span className="mono">{action.agent}</span>
                </span>
              ) : null}
            </div>
            <h1 className="hero__title" id={titleId} ref={screenTitleRef} tabIndex={-1}>
              {action.label}
            </h1>
            <p className="hero__action mono">{action.id}</p>
          </header>
          {removed ? (
            <div className="formremoved" role="status">
              <strong className="formremoved__title">
                <StatusGlyph status="PANNE" />
                {registryBroken ? 'Action retirée du registre, ou son manifeste est en erreur.' : 'Action retirée du registre.'}
              </strong>
              <span className="formremoved__text">
                La saisie reste en place ; le lancement reprend dès que l’action revient.
                {registryBroken ? (
                  <>
                    {' '}
                    <Link to={actionsPath()}>Voir les erreurs du registre</Link>
                  </>
                ) : null}
              </span>
            </div>
          ) : null}
          <section className="formcard" aria-labelledby={titleId}>
            <LaunchForm action={action} removed={removed} key={action.id} />
          </section>
        </>
      ) : null}
    </main>
  );
}
