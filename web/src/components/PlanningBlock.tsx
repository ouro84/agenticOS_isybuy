// Bloc « Planification » de la fiche d'une action (#75, ADR-0051), sous « Autonomie » et avant « Paramètres » : il règle
// la tâche du Planificateur, pas le run qu'on lance. Quatre modèles de fréquence, aperçu calculé ici, paramètres
// facultatifs à motif, activer / désactiver, suppression à deux clics, reprise d'une tâche héritée. Toute écriture passe
// par le serveur, qui lance `agenticos schedule` puis relit le Planificateur : le bloc n'affiche que ce qu'il rend.
// Maquette validée : docs/design/planifier-75/maquette.html.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { WEEKDAYS, WEEKDAY_NAMES } from '../../../src/schedule/models.ts';
import type { ModelType, Weekday } from '../../../src/schedule/models.ts';
import { formatWhen } from '../format.ts';
import { postSchedule } from '../planningApi.ts';
import type { PlanningView, ScheduleChange } from '../planningApi.ts';
import {
  checkDraft, DATE_PARAM_HINT, DAY_SHORT, describeFrequency, draftFrom, HOUR_CHOICES, isDateParam, keepsEditing, MODEL_LABELS, paramProblem, paramsToSend, previewText,
  servedAction, WEEK_CHOICES,
} from '../planningModel.ts';
import type { Draft } from '../planningModel.ts';
import '../planning.css';

const MODELS: readonly ModelType[] = ['quotidien', 'jours-ouvres', 'hebdomadaire', 'toutes-les-n-heures'];

interface Props {
  actionId: string;
  planning: PlanningView;
  /** Horloge injectable : l'aperçu et « dans N min » en dépendent. */
  now?: number;
}

function StateBadge({ kind, label }: { kind: 'on' | 'off' | 'ro'; label: string }) {
  return (
    <span className="badge planif__state" data-state={kind}>
      <svg className="glyph" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        {kind === 'on' ? (
          <>
            <circle cx="10" cy="10" r="7.5" />
            <path d="M10 5.5V10l3 2" />
          </>
        ) : kind === 'off' ? (
          <>
            <circle cx="10" cy="10" r="7.5" />
            <path d="M8 7v6M12 7v6" />
          </>
        ) : (
          <>
            <rect x="5" y="9" width="10" height="8" />
            <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
          </>
        )}
      </svg>
      {label}
    </span>
  );
}

export function PlanningBlock({ actionId, planning: served, now: nowProp }: Props) {
  const titleId = useId();
  const idBase = useId();
  const [view, setView] = useState<PlanningView>(served);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const task = view.task;
  const [editing, setEditing] = useState(task !== null && task.modifiable && task.enabled);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(task?.frequency ?? null, task?.params ?? {}));

  // Focus rendu au bouton déclencheur quand la confirmation de suppression ou le formulaire se referme, et donné au bouton « Supprimer la
  // tâche » quand la confirmation s'ouvre.
  const [focusTarget, setFocusTarget] = useState<'delete' | 'confirm' | 'modify' | 'plan' | 'form' | null>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const modifyRef = useRef<HTMLButtonElement>(null);
  const planRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focusTarget === null) return;
    const target = { delete: deleteRef, confirm: confirmRef, modify: modifyRef, plan: planRef, form: formRef }[focusTarget].current;
    if (target) {
      target.focus();
      setFocusTarget(null);
    }
  }, [focusTarget, confirmDelete, editing]);

  // Une `planning` servie (relecture toutes les 60 s, événement de run) ne remplace l'état local que si son contenu a changé : la clé est le
  // JSON, pas l'identité de l'objet. Pendant une écriture, ou quand le brouillon diffère déjà du réglage lu, seule la vue affichée se met à
  // jour : le formulaire ouvert, le brouillon et la confirmation de suppression restent.
  const servedKey = useMemo(() => JSON.stringify(served), [served]);
  const latest = useRef({ busy, draft, view, editing });
  latest.current = { busy, draft, view, editing };
  useEffect(() => {
    const local = latest.current;
    const action = servedAction({ busy: local.busy, draft: local.draft, view: local.view });
    setView(served);
    if (action === 'reset') {
      setDraft(draftFrom(served.task?.frequency ?? null, served.task?.params ?? {}));
      setEditing(keepsEditing(local.view, served, local.editing) || (served.task !== null && served.task.modifiable && served.task.enabled));
      setConfirmDelete((open) => open && served.task !== null && served.task.modifiable);
    }
    // `served` n'est lu que quand sa clé change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servedKey]);

  const now = nowProp ?? Date.now();

  const send = async (change: ScheduleChange) => {
    setBusy(true);
    setError(null);
    try {
      const next = await postSchedule(actionId, change);
      setView(next);
      setDraft(draftFrom(next.task?.frequency ?? null, next.task?.params ?? {}));
      setEditing(next.task !== null && next.task.modifiable && next.task.enabled);
      setConfirmDelete(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const shell = (children: ReactNode) => (
    <section className="ordre__section planif" aria-labelledby={titleId}>
      <h4 className="ordre__sub" id={titleId}>
        Planification
      </h4>
      {children}
    </section>
  );

  if (!view.planifiable) return shell(<p className="planif__why">Ne se planifie pas : {view.reason ?? 'raison inconnue'}.</p>);
  if (view.unavailable !== null) return shell(<p className="planif__why">Planification indisponible : {view.unavailable}</p>);

  const errorLine = error ? (
    <p className="planif__error" role="alert">
      {error}
    </p>
  ) : null;
  const othersLine = view.others.length > 0 ? (
    <p className="planif__others">
      Une autre tâche lance aussi cette action ({view.others.map((path) => path).join(', ')}) : elle partirait plusieurs fois.
    </p>
  ) : null;
  const staleLine = view.stale ? (
    <p className="planif__why" role="status">
      Enregistré ; relecture du Planificateur en attente.
    </p>
  ) : null;

  // --- Pas de tâche ---
  if (task === null) {
    return shell(
      <>
        <p className="planif__why">Pas de tâche planifiée. Elle se lance à la main.</p>
        {editing ? (
          <Form
            firstRef={formRef} idBase={idBase} view={view} draft={draft} setDraft={setDraft} busy={busy} now={now} anchor={undefined}
            saveLabel="Créer la tâche"
            onSave={(change) => void send(change)}
            onCancel={() => {
              setEditing(false);
              setFocusTarget('plan');
            }}
          />
        ) : (
          <div>
            <button type="button" className="btn" ref={planRef} disabled={busy} onClick={() => { setEditing(true); setFocusTarget('form'); }}>
              <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <circle cx="12" cy="12" r="8.5" />
                <path d="M12 7.5V12l3 2" />
              </svg>
              Planifier…
            </button>
          </div>
        )}
        {othersLine}
        {staleLine}
        {errorLine}
      </>,
    );
  }

  const next = (
    <dl className="planif__next">
      <dt>Réglage</dt>
      <dd>{task.frequency ? describeFrequency(task.frequency) : task.label}</dd>
      <dt>Prochain passage</dt>
      <dd>{task.enabled && task.nextRunAt ? <b>{formatWhen(task.nextRunAt, now)}</b> : task.enabled ? 'aucun connu' : 'aucun tant qu’elle est désactivée'}</dd>
      {task.lastRunAt ? (
        <>
          <dt>Dernier</dt>
          <dd>{formatWhen(task.lastRunAt, now)}</dd>
        </>
      ) : null}
    </dl>
  );
  const head = (
    <div className="planif__head">
      {task.modifiable ? <StateBadge kind={task.enabled ? 'on' : 'off'} label={task.enabled ? 'Active' : 'Désactivée'} /> : (
        <StateBadge kind="ro" label={task.reason === 'heritee' ? 'À reprendre' : task.reason === 'hors-modeles' ? 'Hors modèles' : task.reason === 'autre-nom' ? 'Gérée hors de la fiche' : 'Lecture seule'} />
      )}
      <span className="planif__task">{task.path}</span>
    </div>
  );

  // --- Lecture seule ---
  if (!task.modifiable) {
    return shell(
      <>
        {head}
        {task.reason === 'hors-modeles' ? <p className="planif__raw">{task.label}</p> : null}
        {next}
        {task.reason === 'heritee' ? (
          <p className="planif__why">Tâche d’avant iZy OS, dans un autre dossier : elle tourne, mais ne se modifie pas d’ici.</p>
        ) : task.reason === 'hors-modeles' ? (
          <p className="planif__why">
            Ce réglage sort des quatre modèles : il se change dans le Planificateur de tâches Windows. Pour le remplacer par un modèle, supprimer la tâche dans le Planificateur de tâches Windows, puis planifier depuis la fiche.
          </p>
        ) : (
          <p className="planif__why">{task.detail ?? 'Cette tâche ne se modifie pas d’ici.'}</p>
        )}
        {task.reprisable ? (
          <>
            <div className="planif__bar" style={{ borderTop: 0, paddingTop: 0 }}>
              <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void send({ op: 'reprendre' })}>
                Reprendre sous {view.scheduleFolder}
              </button>
            </div>
            <p className="planif__why" style={{ fontSize: 13 }}>
              Même réglage, même commande. L’ancienne est désactivée, pas supprimée.
            </p>
          </>
        ) : null}
        {othersLine}
        {staleLine}
        {errorLine}
      </>,
    );
  }

  // --- Suppression : second clic ---
  if (confirmDelete) {
    return shell(
      <>
        <div className="planif__confirm" role="group" aria-labelledby={`${idBase}-confirm`}>
          <p id={`${idBase}-confirm`}>
            Supprimer <code className="planif__task">{task.path}</code> du Planificateur ? L’action reste au registre et se lance toujours à la main. Désactiver suffit pour une pause.
          </p>
          <div>
            <button type="button" className="btn btn--sm btn--danger-solid" ref={confirmRef} disabled={busy} onClick={() => void send({ op: 'delete' })}>
              Supprimer la tâche
            </button>
            <button
              type="button" className="btn btn--sm btn--ghost" disabled={busy}
              onClick={() => {
                setConfirmDelete(false);
                setFocusTarget('delete');
              }}
            >
              Garder
            </button>
          </div>
        </div>
        {errorLine}
      </>,
    );
  }

  const deleteButton = (
    <button
      type="button" className="btn btn--sm btn--ghost planif__danger" ref={deleteRef} disabled={busy}
      onClick={() => {
        setConfirmDelete(true);
        setFocusTarget('confirm');
      }}
    >
      Supprimer la tâche…
    </button>
  );

  // --- Tâche modifiable ---
  return shell(
    <>
      {head}
      {task.commandForeign ? (
        <p className="planif__why">
          La commande de la tâche vise une autre copie du code ou un autre Node ; elle sera réécrite au prochain enregistrement ou à l’activation.
        </p>
      ) : null}
      {editing || task.enabled ? null : next}
      {editing ? (
        <>
          {task.enabled ? next : null}
          <Form
            firstRef={formRef} idBase={idBase} view={view} draft={draft} setDraft={setDraft} busy={busy} now={now} anchor={task.startDate ?? undefined}
            saveLabel="Enregistrer"
            onSave={(change) => void send(change)}
            onCancel={() => {
              setDraft(draftFrom(task.frequency, task.params));
              setEditing(task.enabled);
              setFocusTarget('modify');
            }}
            extra={
              <>
                {task.enabled ? (
                  <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void send({ op: 'disable' })}>
                    Désactiver
                  </button>
                ) : null}
                {deleteButton}
              </>
            }
          />
        </>
      ) : task.enabled ? (
        <>
          {next}
          <div className="planif__bar">
            <button type="button" className="btn btn--ghost" ref={modifyRef} disabled={busy} onClick={() => { setEditing(true); setFocusTarget('form'); }}>
              Modifier…
            </button>
            <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void send({ op: 'disable' })}>
              Désactiver
            </button>
            {deleteButton}
          </div>
        </>
      ) : (
        <div className="planif__bar">
          <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void send({ op: 'enable' })}>
            Activer
          </button>
          <button type="button" className="btn btn--ghost" ref={modifyRef} disabled={busy} onClick={() => { setEditing(true); setFocusTarget('form'); }}>
            Modifier…
          </button>
          {deleteButton}
        </div>
      )}
      {othersLine}
      {staleLine}
      {errorLine}
    </>,
  );
}

interface FormProps {
  /** Posé sur le modèle choisi : reçoit le focus quand le formulaire s'ouvre d'un clic. */
  firstRef?: Ref<HTMLButtonElement>;
  idBase: string;
  view: PlanningView;
  draft: Draft;
  setDraft: (draft: Draft) => void;
  busy: boolean;
  now: number;
  /** Jour d'ancrage de la tâche lue, pour la parité d'un intervalle de plusieurs semaines. */
  anchor: string | undefined;
  saveLabel: string;
  onSave: (change: ScheduleChange) => void;
  onCancel: () => void;
  extra?: ReactNode;
}

function Form({ firstRef, idBase, view, draft, setDraft, busy, now, anchor, saveLabel, onSave, onCancel, extra }: FormProps) {
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const checked = checkDraft(draft);
  const problems = view.choosable.map((param) => [param, paramProblem(param, draft.params[param.name] ?? '')] as const);
  const paramsOk = problems.every(([, problem]) => problem === null);
  const preview = checked.ok ? previewText(checked.frequency, new Date(now), anchor) : null;
  const toggleDay = (day: Weekday) =>
    set({ jours: draft.jours.includes(day) ? draft.jours.filter((d) => d !== day) : WEEKDAYS.filter((d) => d === day || draft.jours.includes(d)) });
  const timeField = (id: string, label: string, value: string, onChange: (v: string) => void) => (
    <div className="field">
      <label className="field__label" htmlFor={`${idBase}-${id}`}>
        {label}
      </label>
      <input className="input num" id={`${idBase}-${id}`} type="time" value={value} disabled={busy} onChange={(event) => onChange(event.target.value)} />
    </div>
  );

  return (
    <>
      <div className="seg planif__models" role="group" aria-label="Fréquence">
        {MODELS.map((model) => (
          <button key={model} ref={draft.model === model ? firstRef : undefined} type="button" className="seg__item" aria-pressed={draft.model === model} disabled={busy} onClick={() => set({ model })}>
            {MODEL_LABELS[model]}
          </button>
        ))}
      </div>

      {draft.model !== 'toutes-les-n-heures' ? (
        <div className="planif__grid">
          {timeField('heure', 'Heure', draft.heure, (heure) => set({ heure }))}
          {draft.model === 'hebdomadaire' ? (
            <div className="field">
              <label className="field__label" htmlFor={`${idBase}-semaines`}>
                Toutes les
              </label>
              <select className="input" id={`${idBase}-semaines`} value={draft.semaines} disabled={busy} onChange={(event) => set({ semaines: Number(event.target.value) })}>
                {WEEK_CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {n} semaine{n > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="planif__grid">
          <div className="field">
            <label className="field__label" htmlFor={`${idBase}-heures`}>
              Toutes les
            </label>
            <select className="input" id={`${idBase}-heures`} value={draft.heures} disabled={busy} onChange={(event) => set({ heures: Number(event.target.value) })}>
              {(HOUR_CHOICES.includes(draft.heures as never) ? HOUR_CHOICES : [...HOUR_CHOICES, draft.heures].sort((a, b) => a - b)).map((n) => (
                <option key={n} value={n}>
                  {n} heure{n > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </div>
          {timeField('debut', 'De', draft.debut, (debut) => set({ debut }))}
          {timeField('fin', 'À', draft.fin, (fin) => set({ fin }))}
          <div className="field">
            <span className="field__label">Jours</span>
            <div className="seg" role="group" aria-label="Jours de la plage">
              <button type="button" className="seg__item" aria-pressed={draft.plage === 'tous'} disabled={busy} onClick={() => set({ plage: 'tous' })}>
                Tous
              </button>
              <button type="button" className="seg__item" aria-pressed={draft.plage === 'ouvres'} disabled={busy} onClick={() => set({ plage: 'ouvres' })}>
                Ouvrés
              </button>
            </div>
          </div>
        </div>
      )}

      {draft.model === 'hebdomadaire' ? (
        <div className="field">
          <span className="field__label">Jours</span>
          <div className="planif__days" role="group" aria-label="Jours de la semaine">
            {WEEKDAYS.map((day) => (
              <button key={day} type="button" className="planif__day" aria-pressed={draft.jours.includes(day)} aria-label={WEEKDAY_NAMES[day]} disabled={busy} onClick={() => toggleDay(day)}>
                {DAY_SHORT[day]}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <p className="planif__preview" aria-live="polite">
        {checked.ok ? (
          preview ? (
            <>
              Avec ce réglage : <b>{preview}</b>
            </>
          ) : (
            'Aucun passage à venir avec ce réglage.'
          )
        ) : (
          <span className="planif__field-error">{checked.reason}</span>
        )}
      </p>

      {view.choosable.length > 0 ? (
        <div className="planif__params">
          {problems.map(([param, problem]) => {
            const id = `${idBase}-p-${param.name}`;
            return (
              <div key={param.name} className="field fieldrow" data-invalid={problem !== null}>
                <div className="fieldrow__head">
                  <label className="field__label fieldrow__label" htmlFor={id}>
                    {param.name.charAt(0).toUpperCase() + param.name.slice(1).replace(/[_-]/g, ' ')}
                  </label>
                  <span className="fieldrow__tags">
                    <span className="fieldrow__tag" data-kind="optional">
                      facultatif
                    </span>
                  </span>
                </div>
                <input
                  className="input"
                  id={id}
                  type="text"
                  value={draft.params[param.name] ?? ''}
                  placeholder={param.default ?? 'vide'}
                  spellCheck={false}
                  autoComplete="off"
                  disabled={busy}
                  aria-invalid={problem !== null ? true : undefined}
                  onChange={(event) => set({ params: { ...draft.params, [param.name]: event.target.value } })}
                />
                <p className="field__hint">
                  Motif attendu : <code className="fieldrow__pattern">{param.pattern}</code>. Écrit dans la tâche
                  {param.default !== null && param.default !== '' ? ` ; défaut ${param.default}` : ' ; vide, il n’est pas transmis'}.
                </p>
                {isDateParam(param) ? <p className="field__hint">{DATE_PARAM_HINT}</p> : null}
                {problem ? <p className="planif__field-error">{problem}</p> : null}
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="planif__bar">
        <button
          type="button"
          className="btn btn--primary"
          disabled={busy || !checked.ok || !paramsOk}
          onClick={() => {
            if (!checked.ok) return;
            const params = paramsToSend(draft, view.choosable);
            onSave({ op: 'set', modele: checked.frequency, ...(Object.keys(params).length > 0 && { params }) });
          }}
        >
          {saveLabel}
        </button>
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={onCancel}>
          Annuler
        </button>
        {extra}
      </div>
    </>
  );
}
