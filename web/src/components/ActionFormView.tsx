import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { fetchRun, launchRun } from '../api.ts';
import type { ActionSummary } from '../api.ts';
import { runnerLabel } from '../format.ts';
import { useActions } from '../hooks.ts';
import { describeLaunchError, failureRunLabel } from '../launch.ts';
import { actionsPath, homePath, navigate, requestTitleFocus, runPath, screenTitleRef } from '../routes.ts';
import { humanize } from '../text.ts';
import { ErrorBanner } from './ErrorBanner.tsx';
import { BackIcon, PlayIcon, Spinner } from './Icons.tsx';
import { Link } from './Link.tsx';

type Param = ActionSummary['params'][number];

/** Forme d'un id de run AgenticOS (même règle que le serveur) : un nom de dossier seul. */
const RUN_ID = /^(?!\.)[^\\/:\u0000-\u001f\u007f]{1,200}$/;

const TYPE_LABELS: Record<string, string> = { string: 'texte court', text: 'texte long', path: 'chemin' };

interface FieldProps {
  param: Param;
  value: string;
  error: string | null;
  disabled: boolean;
  onChange: (value: string) => void;
}

/** Un champ généré depuis un paramètre du manifeste : string → ligne, text → zone, path → ligne avec aide. */
function ParamField({ param, value, error, disabled, onChange }: FieldProps) {
  const uid = useId();
  const inputId = `${uid}-input`;
  const helpId = `${uid}-help`;
  const errorId = `${uid}-error`;

  const help =
    param.type === 'path'
      ? 'Chemin absolu, ou relatif au dossier d’AgenticOS.'
      : !param.required && param.default !== undefined
        ? 'Laissé vide, la valeur par défaut s’applique.'
        : !param.required
          ? 'Laissé vide, le paramètre n’est pas transmis.'
          : null;

  const describedBy = [help ? helpId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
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
    <div className="fieldrow" data-invalid={error !== null}>
      <div className="fieldrow__head">
        <label className="fieldrow__label" htmlFor={inputId}>
          {humanize(param.name)}
        </label>
        <span className="fieldrow__tags">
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
      {error ? (
        <p className="fieldrow__error" id={errorId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface FormProps {
  action: ActionSummary;
}

/** Formulaire d'une action : valeurs initiales = défauts du manifeste ; un champ facultatif vidé n'est pas envoyé. */
function LaunchForm({ action }: FormProps) {
  const { params } = action;
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(params.map((param) => [param.name, param.default ?? ''])),
  );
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
    if (sending.current) return;

    const missing: Record<string, string> = {};
    for (const param of params) {
      if (param.required && (values[param.name] ?? '').trim() === '') missing[param.name] = 'Ce champ est obligatoire.';
    }
    if (Object.keys(missing).length > 0) {
      setErrors(missing);
      setFailure(null);
      const first = params.find((param) => missing[param.name]);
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
      {params.length === 0 ? (
        <p className="launchform__none">Cette action n’a aucun paramètre : il n’y a rien à remplir.</p>
      ) : (
        <div className="launchform__fields">
          {params.map((param) => (
            <ParamField
              key={param.name}
              param={param}
              value={values[param.name] ?? ''}
              error={errors[param.name] || null}
              disabled={busy}
              onChange={(value) => change(param.name, value)}
            />
          ))}
        </div>
      )}

      {failure ? (
        <div className="formalert" role="alert" tabIndex={-1} ref={alertRef} data-status={failure.status === 409 ? 'running' : 'error'}>
          <strong className="formalert__title">{failure.title}</strong>
          <span className="formalert__text">{failure.message}</span>
          {failure.runId ? (
            <Link to={runPath(failure.runId)} className="formalert__link">
              {failureRunLabel(failure)}
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="launchform__bar">
        <button type="submit" className="btn-primary" disabled={busy}>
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
  const action = data?.items.find((item) => item.id === id) ?? null;
  const unknown = data !== null && action === null;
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
        <ErrorBanner title="Le serveur AgenticOS ne répond pas." detail="Nouvelle tentative toutes les 10 s. Vérifie que « agenticos serve » tourne." />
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
            </div>
            <h1 className="hero__title" id={titleId} ref={screenTitleRef} tabIndex={-1}>
              {action.label}
            </h1>
            <p className="hero__action mono">{action.id}</p>
          </header>
          <section className="formcard" aria-labelledby={titleId}>
            <LaunchForm action={action} key={action.id} />
          </section>
        </>
      ) : null}
    </main>
  );
}
