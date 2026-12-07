import { providerLabel } from '../provider.ts';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { ApiError, fetchRun, fetchSubject, launchRun } from '../api.ts';
import type { ActionSummary, RunSummary, SubjectItem, SubjectPrefill } from '../api.ts';
import { activityOf, isLaunchable, lastResultOf, launchChecks, launchWarnings, MAX_SLOTS } from '../actionsModel.ts';
import type { LaunchCheck, LastResult } from '../actionsModel.ts';
import { formatDate, formatWhen, plural } from '../format.ts';
import { useAutonomy, useLinkState, useQualityReport, useSubjects } from '../hooks.ts';
import { describeLaunchError, failureRunLabel, matchesPattern } from '../launch.ts';
import { modelLabel, modelOptions } from '../modelLabel.ts';
import type { ModelChoice } from '../modelLabel.ts';
import { actionsPath, navigate, requestTitleFocus, runPath, screenTitleRef, subjectPath } from '../routes.ts';
import { isWaiting } from '../skeletonGate.ts';
import { activeSubjects, applyProposal, groupByJourney, proposalFor, sameProposal } from '../subjectModel.ts';
import { humanize } from '../text.ts';
import { BoltIcon, CrossIcon } from './ActionsIcons.tsx';
import { ActionsScreen } from './ActionsView.tsx';
import type { ActionsContext } from './ActionsView.tsx';
import { ErrorBanner } from './ErrorBanner.tsx';
import { ActionQualityBlock } from './ActionQualityBlock.tsx';
import { AutonomyBlock } from './AutonomyBlock.tsx';
import { PlanningBlock } from './PlanningBlock.tsx';
import { RoutineCloudBlock } from './CloudBits.tsx';
import { ActionWhatText } from './ActionTip.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { FormSkeleton } from './skeletons/DetailSkeletons.tsx';
import { QualityBlockSkeleton } from './skeletons/QualitySkeletons.tsx';
import { Spinner } from './Icons.tsx';
import { Link } from './Link.tsx';
import { StatusBadge } from './StatusBadge.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { FolderIcon, UndoIcon } from './SubjectIcons.tsx';
import { LaunchPieces } from './LaunchPieces.tsx';
import { piecesPayload } from '../launchPiecesModel.ts';
import '../subjects.css';

type Param = ActionSummary['params'][number];

/** Forme d'un id de run AgenticOS (même règle que le serveur) : un nom de dossier seul. */
const RUN_ID = /^(?!\.)[^\\/:\u0000-\u001f\u007f]{1,200}$/;

/** Forme d'un id de sujet (même règle que le serveur, SUBJECT_ID_PATTERN). */
const SUBJECT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

interface FieldProps {
  param: Param;
  value: string;
  error: string | null;
  disabled: boolean;
  /** Paramètre retiré du manifeste depuis l'ouverture : valeur gardée à l'écran, ni validée ni envoyée. */
  retired?: boolean;
  /** Valeur que le sujet choisi propose pour ce paramètre (D16) ; absent sans sujet ou sans valeur pour lui. */
  fromSubject?: { value: string; step: string | null };
  onChange: (value: string) => void;
}

/** Un champ généré depuis un paramètre du manifeste : string → ligne, text → zone, path → ligne avec aide. */
function ParamField({ param, value, error, disabled, retired = false, fromSubject, onChange }: FieldProps) {
  const uid = useId();
  const inputId = `${uid}-input`;
  const helpId = `${uid}-help`;
  const patternId = `${uid}-pattern`;
  const errorId = `${uid}-error`;
  const subjectId = `${uid}-subject`;
  const edited = fromSubject !== undefined && value !== fromSubject.value;

  const help =
    param.type === 'path'
      ? 'Chemin absolu, ou relatif au dossier d’iZy OS.'
      : !param.required && param.default !== undefined
        ? 'Laissé vide, la valeur par défaut s’applique.'
        : !param.required
          ? 'Laissé vide, le paramètre n’est pas transmis.'
          : null;

  const describedBy = [help ? helpId : null, fromSubject ? subjectId : null, param.pattern ? patternId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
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
          {fromSubject ? (
            <span className="fieldrow__tag" data-kind={edited ? 'edited' : 'subject'}>
              {edited ? (
                'modifié'
              ) : (
                <>
                  <FolderIcon />
                  du sujet
                </>
              )}
            </span>
          ) : null}
          <span className="fieldrow__tag" data-kind={param.required ? 'required' : 'optional'}>
            {param.required ? 'obligatoire' : 'facultatif'}
          </span>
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
      {fromSubject ? (
        <p className="field__hint" id={subjectId}>
          {edited
            ? 'Valeur modifiée : c’est elle qui partira. Le sujet n’est pas modifié.'
            : `Valeur proposée par ${fromSubject.step === null ? 'la clé Jira' : `l’étape « ${fromSubject.step} »`} du sujet : modifiable, et contrôlée comme une saisie.`}
        </p>
      ) : null}
      {edited ? (
        <button type="button" className="btn btn--sm btn--ghost subj-restore" disabled={disabled} onClick={() => onChange(fromSubject.value)}>
          <UndoIcon />
          Reprendre la valeur du sujet
        </button>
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

/** Un avertissement « Avant de lancer » : pictogramme (TIMEOUT ou croix) et phrase ; l'état est dit aussi en mots. */
function WarnLine({ check }: { check: LaunchCheck }) {
  return (
    <li className="prevol__item" data-state={check.state}>
      {check.state === 'warn' ? <StatusGlyph status="TIMEOUT" /> : <CrossIcon />}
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
        <span className="visually-hidden">{check.state === 'warn' ? ' : à savoir' : ' : à reprendre'}</span>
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

interface SubjectFieldProps {
  items: SubjectItem[];
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
  chosen: SubjectItem | null;
  proposed: SubjectPrefill | null;
  stepLabel: string | null;
  actionId: string;
}

/**
 * Champ « Sujet » (facultatif, ADR-0029) : sujets actifs groupés par parcours, titre seul. Le sujet choisi propose les
 * valeurs de l'étape de son parcours qui porte cette action ; sinon le run est rattaché sans rien préremplir.
 */
function SubjectField({ items, value, disabled, onChange, chosen, proposed, stepLabel, actionId }: SubjectFieldProps) {
  const uid = useId();
  const count = proposed ? Object.keys(proposed.params).length : 0;
  const declaredCount = proposed?.declared?.length ?? 0;
  const journey = chosen ? (chosen.journey?.label ?? chosen.journeyId) : '';
  return (
    <section className="ordre__section" aria-label="Sujet">
      <div className="field fieldrow subj-pick">
        <div className="fieldrow__head">
          <label className="field__label fieldrow__label" htmlFor={`${uid}-select`}>
            Sujet
          </label>
          <span className="fieldrow__tags">
            <span className="fieldrow__tag" data-kind="optional">
              facultatif
            </span>
          </span>
        </div>
        <select
          className="input"
          id={`${uid}-select`}
          value={value}
          disabled={disabled}
          aria-describedby={`${uid}-hint ${uid}-note`}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Aucun sujet</option>
          {groupByJourney(items).map((group) => (
            <optgroup key={group.journeyId} label={`Parcours ${group.label}`}>
              {group.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <p className="field__hint" id={`${uid}-hint`}>
          Le run et son CR rejoignent ce sujet. Seuls les sujets actifs sont proposés.
        </p>
        <div id={`${uid}-note`} aria-live="polite">
          {chosen && proposed && count > 0 ? (
            <p className="subj-pick__note">
              <FolderIcon />
              <span>
                {proposed.stepId === null
                  ? `Prérempli depuis la clé Jira du sujet : ${plural(count, 'paramètre', 'paramètres')}.`
                  : `Prérempli depuis l’étape « ${stepLabel ?? proposed.stepId} » du parcours ${journey} : ${plural(count - declaredCount, 'paramètre', 'paramètres')}${declaredCount > 0 ? `, plus ${declaredCount} depuis la clé Jira du sujet` : ''}.`}{' '}
                <Link to={subjectPath(chosen.id)}>Ouvrir le sujet</Link>
              </span>
            </p>
          ) : chosen && proposed && proposed.stepId !== null ? (
            <p className="subj-pick__note" data-tone="quiet">
              <FolderIcon />
              <span>
                L’étape « {stepLabel ?? proposed.stepId} » du parcours {journey} ne propose aucune valeur pour <span className="mono">{actionId}</span> (clé Jira absente du sujet ?).
                Le run sera rattaché au sujet. <Link to={subjectPath(chosen.id)}>Ouvrir le sujet</Link>
              </span>
            </p>
          ) : chosen ? (
            <p className="subj-pick__note" data-tone="quiet">
              <FolderIcon />
              <span>
                Cette action n’est pas une étape du parcours {journey} : rien n’est prérempli. Le run sera tout de même rattaché au sujet.{' '}
                <Link to={subjectPath(chosen.id)}>Ouvrir le sujet</Link>
              </span>
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/**
 * Formulaire d'une action : valeurs initiales = défauts du manifeste ; un champ facultatif vidé n'est pas envoyé.
 * Le registre est relu à chaud (ADR-0013) : un paramètre ajouté arrive avec son défaut, un champ retiré garde sa valeur
 * à l'écran, barré, sans être ni validé ni envoyé. « Avant de lancer » relit la saisie à chaque frappe ; il informe, le
 * serveur tranche.
 */
function LaunchForm({ action, removed = false, running, activeCount, last, now }: FormProps) {
  const { params } = action;
  const paramsTitleId = useId();
  // Bloc qualité (#42) : secondaire. Un squelette tient sa place le temps de la première lecture ; une erreur de lecture le
  // tait (l'écran Qualité la dit). Les relectures suivantes gardent la mesure affichée.
  const qualityPoll = useQualityReport(30);
  const quality = qualityPoll.data;
  const qualityLink = useLinkState();
  // Autonomie (#44) : même discrétion que la qualité ; une erreur de lecture tait le bloc.
  const autonomyPoll = useAutonomy();
  const beforeTitleId = useId();
  const noteId = useId();
  // Modèle (#81, ADR-0042) : null = défaut de l'action, rien n'est envoyé ; un choix vaut pour ce run, ses suites et Rejouer.
  const modelTitleId = useId();
  const modelHintId = useId();
  const modelChoices = modelOptions(action.modelDefault);
  const [model, setModel] = useState<ModelChoice | null>(null);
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
  // Sujet (ADR-0029, D16) : champ facultatif ; le sujet choisi propose les valeurs de l'étape de son parcours.
  const subjects = useSubjects();
  const activeItems = useMemo(() => activeSubjects(subjects.data?.items ?? []), [subjects.data]);
  const [subjectId, setSubjectId] = useState('');
  /** Sujet choisi, s'il est encore actif : seul son identifiant part avec le lancement. */
  const chosen = activeItems.find((item) => item.id === subjectId) ?? null;
  /** Valeurs proposées par le sujet choisi (noms déclarés par l'action seulement) ; null sans sujet ou hors parcours. */
  const [proposed, setProposed] = useState<SubjectPrefill | null>(null);
  /** Étiquette de l'étape proposée, lue sur la page du sujet (l'identifiant en attendant). */
  const [stepLabel, setStepLabel] = useState<string | null>(null);
  /** Sujet demandé par l'adresse (`?sujet=`) ou par le run rejoué (`?from=`), à choisir dès que la liste est lue. */
  const [wanted, setWanted] = useState<string | null>(() => {
    const asked = new URLSearchParams(location.search).get('sujet');
    return asked && SUBJECT_ID.test(asked) ? asked : null;
  });
  /** Un sujet a déjà été choisi (adresse, run rejoué ou menu) : le sujet d'un run rejoué qui arrive plus tard n'écrase rien. */
  const picked = useRef(wanted !== null);
  /** Sujet choisi devenu clos ou disparu (titre, sinon identifiant) : dit dans une note, le champ est vidé. */
  const [gone, setGone] = useState<string | null>(null);
  /** Pièces du sujet cochées (#133, ADR-0045) : vidées à chaque changement de sujet ; le formulaire est recréé par action. */
  const [pieces, setPieces] = useState<string[]>([]);
  /** Sélection du run rejoué (`?from=`), reprise par le bloc des pièces pour le sujet d'origine. */
  const [pieceOrigin, setPieceOrigin] = useState<{ subjectId: string; pieces: string[] } | null>(null);
  /** Incrémenté quand le serveur refuse une pièce (supprimée depuis l'affichage) : le bloc relit les pièces et décoche les disparues. */
  const [piecesRefresh, setPiecesRefresh] = useState(0);
  const withPieces = action.subjectContext === true && chosen !== null;
  /** Paramètres dont la valeur vient du run rejoué (`?from=`) : le sujet ne les remplace pas, sauf choix explicite. */
  const locked = useRef(new Set<string>());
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
        if (source.actionId !== action.id) return;
        const meta = source.meta as { params?: Record<string, unknown> } | null;
        const previous = meta?.params ?? {};
        setValues((current) => {
          const next = { ...current };
          for (const param of params) {
            const value = previous[param.name];
            if (typeof value === 'string') {
              next[param.name] = value;
              locked.current.add(param.name);
            }
          }
          return next;
        });
        // Le sujet explicite du run rejoué est présélectionné (sans écraser ce que `?sujet=` a demandé).
        if (source.subject?.kind === 'explicite' && !source.subject.missing) {
          const id = source.subject.id;
          if (!picked.current) setWanted((current) => current ?? id);
          if (action.subjectContext === true && Array.isArray(source.subjectPieces) && source.subjectPieces.length > 0) {
            setPieceOrigin({ subjectId: id, pieces: source.subjectPieces.filter((entry): entry is string => typeof entry === 'string') });
          }
        }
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

  /** Valeurs par défaut du manifeste, par nom de paramètre. */
  const defaultValues = (): Record<string, string> => Object.fromEntries(params.map((param) => [param.name, param.default ?? '']));
  const declaredNames = (): string[] => params.map((param) => param.name);

  /**
   * Choisit un sujet (ou aucun) : ce que l'ancien sujet avait proposé et que personne n'a touché revient au défaut, puis les
   * valeurs de l'étape du nouveau remplacent celles des paramètres déclarés. `user` : choix explicite dans le menu, il
   * l'emporte aussi sur les valeurs d'un run rejoué.
   */
  const selectSubject = (id: string, user: boolean): void => {
    if (user) {
      locked.current.clear();
      setGone(null);
    }
    picked.current = true;
    // Changer de sujet vide la sélection des pièces (sauf le choix automatique du sujet du run rejoué, qui la reprend ensuite).
    if (id !== subjectId) setPieces([]);
    const item = id === '' ? undefined : activeItems.find((candidate) => candidate.id === id);
    const next = item ? proposalFor(item, action.id, declaredNames()) : null;
    setSubjectId(item ? item.id : '');
    setProposed(next);
    setStepLabel(null);
    setValues((previous) => applyProposal(previous, proposed?.params ?? {}, next?.params ?? {}, defaultValues(), locked.current, true));
    if (next) setErrors((previous) => Object.fromEntries(Object.entries(previous).filter(([name]) => !(name in next.params))));
  };

  // Sujet demandé (adresse ou run rejoué) : choisi une fois, dès que la liste des sujets est là ; clos ou disparu, une note le dit.
  useEffect(() => {
    if (wanted === null || subjects.data === null) return;
    setWanted(null);
    picked.current = true;
    if (activeItems.some((item) => item.id === wanted)) selectSubject(wanted, false);
    else setGone(subjects.data.items.find((item) => item.id === wanted)?.title ?? wanted);
  }, [wanted, subjects.data]);

  // Le sujet choisi n'est plus parmi les actifs (clos à la main, fichier retiré) : le champ est vidé, la note le dit, et
  // rien n'en est envoyé. Les valeurs qu'il avait proposées et que personne n'a touchées reviennent au défaut.
  useEffect(() => {
    if (subjectId === '' || subjects.data === null || activeItems.some((item) => item.id === subjectId)) return;
    const label = subjects.data.items.find((item) => item.id === subjectId)?.title ?? subjectId;
    selectSubject('', false);
    setGone(label);
  }, [activeItems]);

  // Sujet modifié à la main (titre, clé Jira) pendant que le formulaire est ouvert : les valeurs proposées sont recalculées,
  // sans jamais remplacer une valeur que l'utilisateur a changée.
  useEffect(() => {
    const item = subjectId === '' ? undefined : activeItems.find((candidate) => candidate.id === subjectId);
    if (!item) return;
    const next = proposalFor(item, action.id, declaredNames());
    if (sameProposal(proposed, next)) return;
    setProposed(next);
    if (next?.stepId !== proposed?.stepId) setStepLabel(null);
    setValues((previous) => applyProposal(previous, proposed?.params ?? {}, next?.params ?? {}, defaultValues(), locked.current, false));
  }, [activeItems]);

  // Étiquette de l'étape proposée : une lecture de la page du sujet, sans bruit si elle échoue.
  const proposedStep = proposed?.stepId ?? null;
  useEffect(() => {
    if (subjectId === '' || proposedStep === null) return undefined;
    const controller = new AbortController();
    fetchSubject(subjectId, controller.signal)
      .then((detail) => {
        const found = detail.timeline?.steps.find((step) => step.id === proposedStep);
        if (found && !controller.signal.aborted) setStepLabel(found.label);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [subjectId, proposedStep]);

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
      const { id } = await launchRun(action.id, body, chosen?.id, undefined, model ?? undefined, withPieces ? piecesPayload(pieces) : undefined);
      if (!mounted.current) return;
      requestTitleFocus();
      navigate(runPath(id));
    } catch (err) {
      sending.current = false;
      if (!mounted.current) return;
      setBusy(false);
      if (err instanceof ApiError && err.code === 'pieces') setPiecesRefresh((count) => count + 1);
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

  const checks = launchChecks({ params, values, running, activeCount, planned: action.planned, last, now });
  const warnings = launchWarnings(checks);
  const unavailable = busy || removed;
  const modelText = launchModelText(action, model);
  const agents = `${plural(Math.min(activeCount, MAX_SLOTS), 'agent', 'agents')} sur ${MAX_SLOTS} au travail`;
  const note = removed
    ? 'Lancer est indisponible : l’action a quitté le registre.'
    : busy
      ? 'Lancement en cours…'
      : [modelText, agents].filter(Boolean).join(' · ');
  // Ce que contient « Options », dit dans sa ligne repliée : on sait ce qu'on y trouvera sans l'ouvrir.
  const withAutonomy = autonomyPoll.data !== null && action.runner === 'claude' && !removed;
  const withPlanning = !removed && (action.cloud !== undefined || (action.planning !== null && action.planning !== undefined && action.runner !== 'cloud-trigger'));
  const optionsList = [
    modelChoices.length > 0 ? 'modèle' : null,
    withAutonomy ? 'autonomie' : null,
    withPlanning ? (action.cloud ? 'routine cloud' : 'planification') : null,
    'qualité',
    'identifiant',
  ].filter(Boolean);

  return (
    <form className="launchform" ref={formRef} noValidate onSubmit={(event) => void submit(event)} onKeyDown={onKeyDown} aria-busy={busy}>
      <section className="ordre__section" aria-labelledby={paramsTitleId}>
        <h4 className="visually-hidden" id={paramsTitleId}>
          Paramètres
        </h4>
        {shownParams.length === 0 ? (
          <p className="launchform__none">Aucun paramètre à remplir.</p>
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
                fromSubject={proposed && Object.hasOwn(proposed.params, param.name) ? { value: proposed.params[param.name]!, step: proposed.declared?.includes(param.name) ? null : (stepLabel ?? proposed.stepId) } : undefined}
                onChange={(value) => change(param.name, value)}
              />
            ))}
          </div>
        )}
      </section>

      {gone !== null ? (
        <div className="field subj-pick">
          <p className="subj-pick__note" data-tone="quiet" role="status">
            <FolderIcon />
            <span>Le sujet « {gone} » n’est plus actif : le run ne sera rattaché à aucun sujet.</span>
          </p>
        </div>
      ) : null}
      {activeItems.length > 0 ? (
        <SubjectField
          items={activeItems}
          value={subjectId}
          disabled={busy || removed}
          onChange={(id) => selectSubject(id, true)}
          chosen={chosen}
          proposed={proposed}
          stepLabel={stepLabel}
          actionId={action.id}
        />
      ) : null}
      {withPieces && chosen ? <LaunchPieces subjectId={chosen.id} selected={pieces} onChange={setPieces} disabled={busy || removed} origin={pieceOrigin} refreshKey={piecesRefresh} /> : null}

      {/* Avant de lancer (ancien pré-vol) : seuls les avertissements restent ; tout vert, la section disparaît. */}
      {warnings.length > 0 ? (
        <section className="ordre__section" aria-labelledby={beforeTitleId}>
          <h4 className="ordre__sub" id={beforeTitleId}>
            Avant de lancer
          </h4>
          <ul className="prevol">
            {warnings.map((check) => (
              <WarnLine key={check.key} check={check} />
            ))}
          </ul>
        </section>
      ) : null}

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

      {/* Lancer toujours plein (#131) : contouré, il se lisait comme désactivé. Les avertissements informent, le serveur tranche. */}
      <div className="launchform__bar">
        <div className="launchform__go">
          <button
            type="submit"
            className="btn btn--big btn--primary launchform__launch"
            aria-disabled={unavailable ? true : undefined}
            aria-describedby={noteId}
            aria-keyshortcuts="Control+Enter"
          >
            {busy ? <Spinner /> : <BoltIcon />}
            {busy ? 'Lancement…' : 'Lancer'}
          </button>
          <p className="btn-reason launchform__note" id={noteId} aria-live="polite">
            {note}
          </p>
        </div>
        {params.length > 0 ? (
          <span className="launchform__hint">
            <kbd className="kbd">Ctrl</kbd>
            <kbd className="kbd">Entrée</kbd> lance depuis un champ
          </span>
        ) : null}
      </div>

      {/* Options, repliées : le défaut suffit pour lancer. Modèle, autonomie, planification, qualité, puis la plomberie. */}
      <details className="launchopts">
        <summary className="launchopts__sum">
          <svg className="icon launchopts__chev" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <path d="m7.5 5 5 5-5 5" />
          </svg>
          Options
          <small className="launchopts__list">{optionsList.join(', ')}</small>
        </summary>
        <div className="launchopts__body">
          {modelChoices.length > 0 ? (
            <section className="ordre__section" aria-labelledby={modelTitleId}>
              <h4 className="ordre__sub" id={modelTitleId}>
                Modèle
              </h4>
              <div className="seg launchform__model" role="group" aria-labelledby={modelTitleId} aria-describedby={modelHintId}>
                {modelChoices.map((option) => (
                  <button
                    key={option.value ?? 'defaut'}
                    type="button"
                    className="seg__item"
                    aria-pressed={model === option.value}
                    disabled={busy || removed}
                    onClick={() => setModel(option.value)}
                  >
                    {option.label}
                    {option.note ? <span className="launchform__model-note">{option.note}</span> : null}
                  </button>
                ))}
              </div>
              <p className="launchform__none" id={modelHintId}>
                Le choix vaut pour ce run, ses suites et Rejouer. Les runs planifiés gardent le défaut.
              </p>
            </section>
          ) : null}
          {withAutonomy && autonomyPoll.data ? (
            <AutonomyBlock actionId={action.id} label={action.label} state={autonomyPoll.data} onChanged={autonomyPoll.reload} />
          ) : null}
          {/* Action `cloud: true` d'un déport actif (ADR-0056) : la routine claude.ai planifie, pas le Planificateur. Une tâche
              locale restée en place se montre quand même, pour pouvoir la retirer. */}
          {action.cloud && !removed ? (
            <>
              <RoutineCloudBlock actionId={action.id} cloud={action.cloud} localTask={action.planning?.task?.enabled === true} />
              {action.planning?.task ? <PlanningBlock actionId={action.id} planning={action.planning} /> : null}
            </>
          ) : withPlanning && action.planning ? (
            <PlanningBlock actionId={action.id} planning={action.planning} />
          ) : null}
          <SkeletonZone waiting={isWaiting(qualityPoll.loading, quality, qualityPoll.error, qualityLink)} label="de la qualité" skeleton={<QualityBlockSkeleton />}>
            {quality ? <ActionQualityBlock actionId={action.id} report={quality} /> : null}
          </SkeletonZone>
          <dl className="launchopts__kv">
            <dt>Identifiant</dt>
            <dd className="mono">{action.id}</dd>
            <dt>Fournisseur</dt>
            <dd>{providerLabel(action.provider)}</dd>
            {action.agent ? (
              <>
                <dt>Fiche d’agent</dt>
                <dd className="mono" title="Fiche d’agent du fournisseur : elle plafonne les outils et fixe le modèle">
                  {action.agent}
                </dd>
              </>
            ) : null}
          </dl>
        </div>
      </details>
    </form>
  );
}

/** « modèle Opus », « modèle de la fiche d’agent » : ce qui tournera, choix du lancement ou défaut de l'action ; null hors action claude. */
function launchModelText(action: ActionSummary, model: ModelChoice | null): string | null {
  if (model !== null) return `modèle ${modelLabel(model)}`;
  const fallback = action.modelDefault;
  if (!fallback) return null;
  if (fallback.kind === 'named') return `modèle ${modelLabel(fallback.name)}`;
  return fallback.kind === 'agent' ? 'modèle de la fiche d’agent' : 'modèle de Claude Code';
}

/**
 * Exécutant en clair (#131) : « Skill : product-spec » pour une action qui appelle un skill, le nom qui sert aussi en
 * session Claude hors d'iZy OS ; sinon « Consigne » ou « Script », selon le runner.
 */
function Runner({ action }: { action: ActionSummary }) {
  if (action.skill) {
    return (
      <span className="ordre__runner">
        Skill : <code className="ordre__code">{action.skill}</code>
      </span>
    );
  }
  return <span className="ordre__runner">{action.runner === 'script' ? 'Script' : action.runner === 'cloud-trigger' ? 'Déclencheur cloud' : 'Consigne'}</span>;
}

/** Ligne sous « Ce que fait cette action » : l'exécutant, puis le dernier résultat en lien vers son CR. */
function Fiche({ action, last, now }: { action: ActionSummary; last: LastResult | null; now: number }) {
  return (
    <p className="ordre__facts">
      <Runner action={action} />
      <span className="ordre__lastline">
        Dernier résultat{' '}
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
      </span>
    </p>
  );
}

/**
 * Lancement (DESIGN.md ; épuré par #131) : plaque, titre, ce que fait l'action (première phrase, « Plus »), exécutant et
 * dernier résultat, puis paramètres, sujet, « Avant de lancer », Lancer et les options repliées. La dernière version vue de
 * l'action reste affichée si elle quitte le registre (saisie gardée, Lancer indisponible).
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
  const link = useLinkState();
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
      </div>

      <SkeletonZone waiting={isWaiting(loading, data, error, link)} label="de l’action" skeleton={<FormSkeleton />}>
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
          <h3 className="ordre__title" ref={setTitle} tabIndex={-1}>
            {action.label}
          </h3>
          {/* Description ou texte du fournisseur (ADR-0034, ADR-0040) : texte brut, jamais interprété ; « Plus » déplie le reste. */}
          <ActionWhatText action={action} journeys={data?.journeys ?? []} />
        </header>
      ) : null}

      {action && action.runner === 'cloud-trigger' ? (
        <div className="empty ordre__cloud">
          <p className="empty__title">Cette action se lit, elle ne se lance pas.</p>
          <p className="empty__text">Son déclencheur cloud a sa carte dans le bloc Planifiées de la liste.</p>
        </div>
      ) : null}

      {action && action.runner !== 'cloud-trigger' && action.questionsOnly === true ? (
        <div className="empty ordre__cloud">
          <p className="empty__title">Cette action reçoit des questions, elle ne se lance pas d’ici.</p>
          <p className="empty__text">Elle part par « Envoyer à… », depuis le compte rendu d’un run qui a posé des questions.</p>
        </div>
      ) : null}

      {action && isLaunchable(action) ? (
        <>
          <Fiche action={action} last={last} now={now} />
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
      </SkeletonZone>
    </section>
  );
}

/** `/actions/:id` : l'écran Lancer, action choisie dans le panneau Lancement. */
export function ActionFormView({ id }: { id: string }) {
  return <ActionsScreen selectedId={id} renderOrder={(ctx) => <LaunchOrder id={id} ctx={ctx} />} />;
}
