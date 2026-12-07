import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { ApiError, authorizeRun, cancelRefusal, refuseRun } from '../api.ts';
import type { ChainRef, Proposal, RunDetail } from '../api.ts';
import { formatDate } from '../format.ts';
import { afterDecision } from '../decisionFollowUp.ts';
import { parsePreview } from '../proposalDiff.ts';
import { proposalTitle } from '../runDetailModel.ts';
import type { DiffLine } from '../proposalDiff.ts';
import { navigate, requestTitleFocus, runPath } from '../routes.ts';
import { numbersLabel, plural } from '../text.ts';
import { Spinner } from './Icons.tsx';
import { Link } from './Link.tsx';
import { RefusalReasons } from './RefusalReasons.tsx';
import type { RefusalDraft } from '../refusalModel.ts';
import { StatusBadge } from './StatusBadge.tsx';

/** Précision facultative : 8 Ko UTF-8 au plus, comme la route (ADR-0015). */
const MAX_NOTE_BYTES = 8 * 1024;
/** Le compteur n'apparaît qu'à l'approche de la limite. */
const NOTE_COUNTER_FROM = 6 * 1024;
/** Confirmation en deux temps de « Tout refuser » : même délai que l'arrêt (`--stop-confirm`). */
const CONFIRM_MS = 4000;

/** Outils à accorder pour une sélection : ceux des propositions retenues, dédoublonnés, dans l'ordre du compte rendu. */
export function grantedTools(items: Proposal[], chosen: ReadonlySet<number>): string[] {
  const tools: string[] = [];
  for (const item of items) {
    if (item.grantable && chosen.has(item.n) && !tools.includes(item.tool)) tools.push(item.tool);
  }
  return tools;
}

interface Failure {
  message: string;
  /** Suite déjà lancée (doublon) : lien vers elle. */
  runId: string | null;
}

function sentence(text: string): string {
  return text.replace(/[.\s]+$/u, '');
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** Refus 409 « les propositions ont changé depuis leur affichage » (empreinte différente). */
function isStale(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && (/chang|stale|fingerprint|empreinte/iu.test(err.code ?? '') || /chang/iu.test(err.reason ?? ''));
}

function describe(err: unknown): Failure {
  if (isStale(err)) return { message: 'Les propositions ont changé depuis leur affichage. Les relire avant de recocher.', runId: null };
  if (!(err instanceof ApiError)) return { message: err instanceof Error ? err.message : String(err), runId: null };
  if (err.status === 409 && err.runId) return { message: 'Une suite autorisée de ce run existe déjà.', runId: err.runId };
  if (err.status === 409 && err.reason) return { message: `Autoriser impossible : ${sentence(err.reason)}.`, runId: null };
  if (err.status === 413) return { message: 'Précision trop longue : 8 Ko au plus.', runId: null };
  if (err.status === 429) return { message: `Trop de runs en cours : ${sentence(err.message)}. Réessayer dans un instant.`, runId: null };
  if (err.status === 503) return { message: `Lancement indisponible : ${sentence(err.message)}. Réessayer dans un instant.`, runId: null };
  return { message: err.message, runId: null };
}

/** Une ligne repérée de l'aperçu : toujours du texte, jamais du HTML ni du Markdown (ADR-0015). */
function DiffRow({ line }: { line: DiffLine }) {
  switch (line.kind) {
    case 'change':
      return (
        <li className="proposals__diffline" data-kind="change">
          <span className="proposals__field">{line.field}</span>
          <span className="proposals__sep" aria-hidden="true">
            {' : '}
          </span>
          <span className="visually-hidden">Avant : </span>
          <del className="proposals__before">{line.before === '' ? '(vide)' : line.before}</del>
          <span className="proposals__arrow" aria-hidden="true">
            {' → '}
          </span>
          <span className="visually-hidden">Après : </span>
          <ins className="proposals__after">{line.after === '' ? '(vide)' : line.after}</ins>
        </li>
      );
    case 'add':
    case 'remove':
      return (
        <li className="proposals__diffline" data-kind={line.kind}>
          <span className="proposals__mark" aria-hidden="true">
            {line.kind === 'add' ? '+' : '−'}
          </span>
          <span className="visually-hidden">{line.kind === 'add' ? 'Ajout : ' : 'Retrait : '}</span>
          <span className={line.kind === 'add' ? 'proposals__after' : 'proposals__before'}>{line.text}</span>
        </li>
      );
    case 'raw':
      return (
        <li className="proposals__diffline proposals__diffline--raw mono" data-kind="raw">
          {line.text}
        </li>
      );
  }
}

/**
 * Aperçu d'une proposition (D209) : lu en diff par `parsePreview` (avant barré en rouge, après en vert, `+` et `−`, lignes sans
 * forme en mono), replié à 8 lignes, « Tout afficher » seulement s'il y a quelque chose à déplier. « Texte brut de l'agent »
 * rend le texte d'origine, tel quel, avec la cible quand elle n'a pas servi de titre (un identifiant `collection://…`) et
 * l'outil accordé (nom MCP complet) : repliés, ils restent vérifiables (#131).
 */
function Preview({ text, truncated, target, tool }: { text: string; truncated: boolean; target: string | null; tool: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [rawOpen, setRawOpen] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const id = useId();
  const rawId = `${id}-raw`;
  const parsed = useMemo(() => parsePreview(text), [text]);
  const total = parsed.lines.length + parsed.hidden;

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || expanded) return;
    const measure = (): void => setOverflowing(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [parsed, expanded]);

  return (
    <div className="proposals__preview">
      {text === '' ? (
        <p className="proposals__nopreview">Aucun aperçu fourni par l’agent.</p>
      ) : (
        <>
          {parsed.recognized > 0 ? (
            <p className="proposals__recognized">
              <span className="num">{parsed.recognized}</span> {parsed.recognized > 1 ? 'lignes repérées' : 'ligne repérée'} sur{' '}
              <span className="num">{total}</span>
            </p>
          ) : null}
          <ul ref={ref} id={id} className="proposals__diff" aria-label="Aperçu de la proposition" data-expanded={expanded}>
            {parsed.lines.map((line, index) => (
              <DiffRow key={index} line={line} />
            ))}
          </ul>
          {parsed.hidden > 0 ? (
            <p className="proposals__truncated">
              … <span className="num">{parsed.hidden}</span> {parsed.hidden > 1 ? 'lignes' : 'ligne'} de plus : voir le texte brut.
            </p>
          ) : null}
        </>
      )}
      {truncated ? <p className="proposals__truncated">Aperçu tronqué par l’analyse du compte rendu.</p> : null}
      <div className="proposals__previewtools">
        {overflowing || expanded ? (
          <button type="button" className="proposals__more" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Replier' : 'Tout afficher'}
          </button>
        ) : null}
        <button type="button" className="proposals__more" aria-expanded={rawOpen} aria-controls={rawId} onClick={() => setRawOpen(!rawOpen)}>
          Texte brut de l’agent
        </button>
      </div>
      {rawOpen ? (
        <div id={rawId} className="proposals__raw">
          <dl className="proposals__rawfacts">
            {target !== null ? (
              <div>
                <dt>Cible</dt>
                <dd className="mono">{target === '' ? '(cible absente)' : target}</dd>
              </div>
            ) : null}
            <div>
              <dt>Outil accordé</dt>
              <dd className="proposals__tool mono">{tool === '' ? '(outil absent)' : tool}</dd>
            </div>
          </dl>
          {text !== '' ? <pre className="proposals__previewtext">{text}</pre> : null}
        </div>
      ) : null}
    </div>
  );
}

interface CardProps {
  item: Proposal;
  /** null : lecture seule, aucune case. */
  checked: boolean | null;
  disabled: boolean;
  onToggle: (n: number) => void;
}

function Card({ item, checked, disabled, onToggle }: CardProps) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const blocked = item.blockedReason ?? item.issue;
  const selectable = checked !== null && item.grantable;
  // Titre lisible (#131) : la cible quand elle se lit, sinon le début de l'aperçu ; l'identifiant et l'outil passent sous
  // « Texte brut de l'agent ».
  const title = proposalTitle(item);
  const head = (
    <>
      <span className="proposals__num num">n° {item.n}</span>
      <span className="proposals__head">
        <span className="proposals__target" id={titleId}>
          {title}
        </span>
      </span>
      {item.attempted ? <span className="proposals__pill proposals__pill--attempt">tentée et refusée pendant le run</span> : null}
    </>
  );

  return (
    <li className="proposals__card" data-checked={selectable && checked === true} data-blocked={!item.grantable}>
      {selectable ? (
        <label className="proposals__label">
          <input
            type="checkbox"
            className="proposals__check"
            checked={checked === true}
            disabled={disabled}
            aria-labelledby={titleId}
            onChange={() => onToggle(item.n)}
          />
          <span className="proposals__body">{head}</span>
        </label>
      ) : (
        <div className="proposals__label proposals__label--static">
          <span className="proposals__nocheck" aria-hidden="true" />
          <span className="proposals__body">{head}</span>
        </div>
      )}
      <div className="proposals__under">
        {!item.grantable && blocked ? <p className="proposals__blocked">Pas de case : {lowerFirst(sentence(blocked))}.</p> : null}
        <Preview text={item.preview} truncated={item.previewTruncated} target={title === item.target.trim() ? null : item.target} tool={item.tool} />
      </div>
    </li>
  );
}

function ChainLink({ suite, runId }: { suite: ChainRef | undefined; runId: string }) {
  return (
    <span className="proposals__suite">
      {suite ? <StatusBadge status={suite.status} /> : null}
      <Link to={runPath(runId)} className="proposals__link">
        Voir la suite
      </Link>
    </span>
  );
}

function ToolList({ tools }: { tools: string[] }) {
  if (tools.length === 0) return <span className="proposals__none">aucun outil</span>;
  return (
    <ul className="proposals__tools">
      {tools.map((tool) => (
        <li key={tool}>
          <code className="proposals__tool mono">{tool}</code>
        </li>
      ))}
    </ul>
  );
}

/** Bloc d'une suite autorisée : ce qui a été accordé, puis les appels réellement faits avec ces outils. */
function Authorization({ run }: { run: RunDetail }) {
  const auth = run.authorization;
  if (!auth) return null;
  const calls = run.grantedCalls ?? [];
  const live = run.status === 'EN_COURS';
  return (
    <section className="panel proposals" data-tick="accent" aria-labelledby="authorization-title">
      <header className="zone-head">
        <h2 id="authorization-title" className="zone-head__title">
          Autorisation
        </h2>
      </header>
      <div className="proposals__panel" data-tone="authorized">
        <p className="proposals__line">
          Autorisée le <span className="num">{formatDate(auth.at)}</span>
          {run.parent ? (
            <>
              {' '}
              sur{' '}
              <Link to={runPath(run.parent.id)} className="proposals__link">
                le run d’origine
              </Link>
            </>
          ) : null}
          .
        </p>
        <dl className="proposals__facts">
          <div>
            <dt>Retenues</dt>
            <dd>{numbersLabel(auth.allowed)}</dd>
          </div>
          <div>
            <dt>Refusées</dt>
            <dd>{numbersLabel(auth.refused)}</dd>
          </div>
          <div className="proposals__facts--wide">
            <dt>Outils accordés</dt>
            <dd>
              <ToolList tools={auth.tools} />
            </dd>
          </div>
        </dl>
        <h3 className="proposals__subtitle">Appels faits avec ces outils</h3>
        {calls.length === 0 ? (
          <p className="proposals__none">{live ? 'Aucun appel pour l’instant.' : 'Aucun appel avec les outils accordés.'}</p>
        ) : (
          <ol className="proposals__calls">
            {calls.map((call, index) => (
              <li key={index}>
                <code className="proposals__tool mono">{call.tool}</code>
                {call.target ? <span className="proposals__calltarget">{call.target}</span> : null}
              </li>
            ))}
          </ol>
        )}
        <p className="proposals__hint">L’accord portait sur l’outil, pas sur la cible : vérifier que chaque appel visait bien ce qui était proposé.</p>
      </div>
    </section>
  );
}

type Phase = 'idle' | 'confirm' | 'sending';

/** Propositions d'un run A_VALIDER (ADR-0015) : cocher, « Autoriser et continuer », ou « Tout refuser ». */
export interface ProposalsProps {
  run: RunDetail;
  reload: () => void;
  /** Appelé après une décision réussie (autorisation lancée, refus enregistré) : la file « À décider » passe à la suite. */
  onDecided?: (kind: 'authorized' | 'refused') => void;
  /** Rendu au premier clic sur « Tout refuser » (motifs de refus, #42) ; vide, il n'ajoute rien et aucun champ de plus n'est envoyé. */
  refusalSlot?: ReactNode;
}

export function Proposals({ run, reload, onDecided, refusalSlot }: ProposalsProps) {
  const uid = useId();
  const proposals = run.proposals ?? null;
  const decision = run.decision ?? null;
  const authorizable = run.authorizable ?? null;
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'authorize' | 'refuse' | 'cancel' | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  // Le créneau de refus reste ouvert après le premier clic, même quand la confirmation retombe.
  const [refusing, setRefusing] = useState(false);
  // Motif et précision du refus (D196) : posés dans RefusalReasons, envoyés seulement s'ils existent.
  const [reason, setReason] = useState<RefusalDraft>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const [announce, setAnnounce] = useState('');
  const mounted = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const refuseButton = useRef<HTMLButtonElement>(null);
  const acted = useRef(false);
  const fingerprint = proposals?.fingerprint ?? null;
  const shownFingerprint = useRef(fingerprint);

  // Les propositions affichées ont changé pendant que l'écran était ouvert : cases remises à zéro, l'utilisateur relit.
  useEffect(() => {
    if (shownFingerprint.current === fingerprint) return;
    const hadList = shownFingerprint.current !== null;
    shownFingerprint.current = fingerprint;
    setChosen(new Set());
    setRefusing(false);
    setReason({});
    if (hadList && fingerprint !== null) {
      setFailure({ message: 'Les propositions ont changé pendant l’affichage : les cases ont été décochées. Les relire avant de recocher.', runId: null });
    }
  }, [fingerprint]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (failure) alertRef.current?.focus();
  }, [failure]);

  useEffect(() => {
    if (phase !== 'confirm') return;
    const timer = window.setTimeout(() => setPhase('idle'), CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Après un refus ou son annulation, la barre ou le panneau que le clavier occupait a disparu : le focus va au titre.
  const decisionKey = decision ? decision.outcome : 'none';
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    heading.current?.focus();
  }, [decisionKey]);

  if (!proposals) return <Authorization run={run} />;

  const suite: ChainRef | undefined =
    decision?.outcome === 'authorized' ? run.children?.find((child) => child.id === decision.runId) : undefined;
  // Suite autorisée finie en état technique : le serveur rouvre l'autorisation (`authorizable.ok`), avec avertissement.
  const reopened = decision?.outcome === 'authorized' && authorizable?.ok === true;
  const decided = decision !== null && !reopened;
  const interactive = !decided && authorizable?.ok === true && proposals.error === null;
  const items = proposals.items;
  const effective = items.filter((item) => item.grantable && chosen.has(item.n));
  const tools = grantedTools(items, chosen);
  const grantableCount = items.filter((item) => item.grantable).length;
  const noteBytes = new TextEncoder().encode(note).length;
  const noteTooLong = noteBytes > MAX_NOTE_BYTES;
  const working = busy !== null;

  const toggle = (n: number): void => {
    setFailure(null);
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });
  };
  const setAll = (all: boolean): void => {
    setFailure(null);
    setChosen(all ? new Set(items.filter((item) => item.grantable).map((item) => item.n)) : new Set());
  };

  const authorize = async (): Promise<void> => {
    if (working || effective.length === 0 || noteTooLong) return;
    setBusy('authorize');
    setFailure(null);
    try {
      const { id } = await authorizeRun(run.id, effective.map((item) => item.n), proposals.fingerprint, note);
      if (!mounted.current) return;
      onDecided?.('authorized');
      if (afterDecision(onDecided !== undefined, 'navigate') === 'navigate') {
        requestTitleFocus();
        navigate(runPath(id));
      }
    } catch (err) {
      if (!mounted.current) return;
      setBusy(null);
      setFailure(describe(err));
      // Précondition ou doublon : l'état du run a changé côté serveur, on le relit (les cases restent).
      if (isStale(err)) setChosen(new Set());
      if (err instanceof ApiError && err.status === 409) reload();
    }
  };

  const refuse = async (): Promise<void> => {
    if (working) return;
    setPhase('sending');
    setBusy('refuse');
    setFailure(null);
    try {
      await refuseRun(run.id, undefined, reason);
      if (!mounted.current) return;
      acted.current = true;
      setRefusing(false);
      setReason({});
      setAnnounce('Propositions refusées. Le refus peut être annulé.');
      onDecided?.('refused');
      if (afterDecision(onDecided !== undefined, 'reload') === 'reload') reload();
    } catch (err) {
      if (!mounted.current) return;
      const next = describe(err);
      setFailure({ ...next, message: next.message.replace(/^Autoriser impossible/u, 'Refus impossible') });
      if (err instanceof ApiError && err.status === 409) reload();
    } finally {
      if (mounted.current) {
        setBusy(null);
        setPhase('idle');
      }
    }
  };

  const cancel = async (): Promise<void> => {
    if (working) return;
    setBusy('cancel');
    setFailure(null);
    try {
      await cancelRefusal(run.id);
      if (!mounted.current) return;
      acted.current = true;
      setAnnounce('Refus annulé : les propositions sont de nouveau à décider.');
      reload();
    } catch (err) {
      if (!mounted.current) return;
      setFailure(describe(err));
      if (err instanceof ApiError && err.status === 409) reload();
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (interactive && !event.repeat) void authorize();
    }
  };

  const noteId = `${uid}-note`;
  const noteHintId = `${uid}-notehint`;
  const grantedId = `${uid}-granted`;
  const scopeId = `${uid}-scope`;

  return (
    <>
      <Authorization run={run} />
      <section className="panel proposals" data-tick="A_VALIDER" aria-labelledby="proposals-title" onKeyDown={onKeyDown}>
        <div className="proposals__titlebar">
          <h2 id="proposals-title" className="zone-head__title" ref={heading} tabIndex={-1}>
            {/* Décision prise : « à valider » ne dit plus vrai ; la trace de la décision est juste au-dessus. */}
            {decided ? 'Propositions' : 'Propositions à valider'}
            <span className="proposals__titlecount num">{items.length}</span>
          </h2>
          {interactive && grantableCount > 0 ? (
            <div className="proposals__bulk">
              <button type="button" className="proposals__textbtn" disabled={working} onClick={() => setAll(true)}>
                Tout cocher
              </button>
              <button type="button" className="proposals__textbtn" disabled={working || chosen.size === 0} onClick={() => setAll(false)}>
                Tout décocher
              </button>
            </div>
          ) : null}
        </div>

        <div className="visually-hidden" role="status" aria-live="polite">
          {announce}
        </div>

        {proposals.error ? (
          <p className="proposals__panel" data-tone="warn" role="alert">
            Le bloc des propositions de ce compte rendu est illisible : {lowerFirst(sentence(proposals.error))}. Le
            compte rendu reste lisible plus bas{run.continuable?.ok ? ', et « Continuer » reste disponible pour donner une consigne à la main' : ''}.
          </p>
        ) : null}

        {decision?.outcome === 'refused' ? (
          <div className="proposals__panel" data-tone="refused">
            <p className="proposals__line">
              Refusé le <span className="num">{formatDate(decision.at)}</span>. Aucun droit n’a été accordé.
            </p>
            <button type="button" className="btn" aria-disabled={working ? 'true' : undefined} onClick={() => void cancel()}>
              {busy === 'cancel' ? <Spinner /> : null}
              Annuler le refus
            </button>
          </div>
        ) : null}

        {decision?.outcome === 'authorized' ? (
          <div className="proposals__panel" data-tone={reopened ? 'warn' : 'authorized'}>
            <p className="proposals__line">
              Autorisé le <span className="num">{formatDate(decision.at)}</span> : retenues {numbersLabel(decision.allowed)}, refusées{' '}
              {numbersLabel(decision.refused)}.
            </p>
            <dl className="proposals__facts">
              <div className="proposals__facts--wide">
                <dt>Outils accordés</dt>
                <dd>
                  <ToolList tools={decision.tools} />
                </dd>
              </div>
            </dl>
            <ChainLink suite={suite} runId={decision.runId} />
            {reopened ? (
              <p className="proposals__warn">
                La suite précédente a pu écrire en partie : relis son compte rendu avant d’autoriser de nouveau. Les cases ci-dessous
                relancent une nouvelle suite.
              </p>
            ) : null}
          </div>
        ) : null}

        {!interactive && !decided && !proposals.error && authorizable && !authorizable.ok ? (
          <p className="proposals__panel" data-tone="warn">
            Lecture seule : {sentence(authorizable.reason)}.
          </p>
        ) : null}

        {items.length > 0 ? (
          <ul className="proposals__list" aria-label="Propositions de l’agent">
            {items.map((item) => (
              <Card key={item.n} item={item} checked={interactive ? chosen.has(item.n) : null} disabled={working} onToggle={toggle} />
            ))}
          </ul>
        ) : null}

        {interactive ? (
          // Ce qui s'accorde (outils exacts, portée de l'accord, précision) reste dans le flux, juste au-dessus de la
          // rangée collée : il ne recouvre jamais une carte, et il est sous les yeux quand on arrive au bouton.
          <div className="proposals__grant">
            <div className="proposals__granted" id={grantedId}>
              <span className="proposals__grantedlabel">
                {tools.length === 0 ? 'Aucun outil accordé' : `${plural(tools.length, 'outil accordé', 'outils accordés')} à la suite`}
              </span>
              {tools.length > 0 ? <ToolList tools={tools} /> : null}
            </div>
            <p className="proposals__hint" id={scopeId}>
              L’accord porte sur l’outil, pas sur la cible ; les appels de la suite seront listés.
            </p>

            <details className="proposals__note">
              <summary>Ajouter une précision (facultatif)</summary>
              <label className="proposals__notelabel" htmlFor={noteId}>
                Précision pour l’agent
              </label>
              <textarea
                id={noteId}
                className="input input--area"
                rows={3}
                value={note}
                disabled={working}
                aria-invalid={noteTooLong ? true : undefined}
                aria-describedby={noteHintId}
                spellCheck
                onChange={(event) => setNote(event.target.value)}
              />
              <p className="proposals__hint" id={noteHintId} data-invalid={noteTooLong}>
                {noteTooLong
                  ? `Précision trop longue : 8 Ko au plus (${Math.ceil(noteBytes / 1024)} Ko).`
                  : noteBytes >= NOTE_COUNTER_FROM
                    ? `${(noteBytes / 1024).toFixed(1)} Ko sur 8 Ko.`
                    : 'Une consigne en plus de celle qu’iZy OS génère. 8 Ko au plus.'}
              </p>
            </details>
          </div>
        ) : null}

        {interactive && refusing ? (
          <div className="proposals__refusal">{refusalSlot ?? <RefusalReasons value={reason} onChange={setReason} disabled={working} />}</div>
        ) : null}

        {interactive ? (
          // Rangée collée : le résumé et les deux boutons, rien d'autre.
          <div className="proposals__bar" aria-busy={busy === 'authorize'}>
            <p className="proposals__count" aria-live="polite">
              <span className="num">{effective.length}</span> sur <span className="num">{items.length}</span> retenue
              {effective.length > 1 ? 's' : ''}
            </p>

            <div className="proposals__actions">
              <button
                type="button"
                className="btn btn--danger proposals__refuse"
                ref={refuseButton}
                data-phase={phase}
                data-armed={phase === 'confirm' ? '' : undefined}
                aria-disabled={working ? 'true' : undefined}
                onClick={(event) => {
                  if (event.detail > 1 || working) return;
                  if (phase === 'idle') {
                    setPhase('confirm');
                    setRefusing(true);
                  }
                  else if (phase === 'confirm') void refuse();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && phase === 'confirm') {
                    event.stopPropagation();
                    setPhase('idle');
                  } else if (event.repeat && (event.key === 'Enter' || event.key === ' ')) {
                    event.preventDefault();
                  }
                }}
              >
                {busy === 'refuse' ? <Spinner /> : null}
                {phase === 'confirm' ? 'Confirmer le refus' : busy === 'refuse' ? 'Refus…' : 'Tout refuser'}
              </button>
              <span className="visually-hidden" role="status">
                {phase === 'confirm' ? 'Appuyer encore pour tout refuser, ou Échap pour annuler.' : ''}
              </span>
              <button
                type="button"
                className="btn btn--primary proposals__go"
                aria-disabled={working || effective.length === 0 || noteTooLong ? 'true' : undefined}
                aria-describedby={`${grantedId} ${scopeId}`}
                onClick={() => void authorize()}
              >
                {busy === 'authorize' ? <Spinner /> : null}
                {busy === 'authorize' ? 'Envoi…' : 'Autoriser et continuer'}
                {busy === 'authorize' ? null : <kbd className="proposals__kbd">Ctrl+Entrée</kbd>}
              </button>
            </div>
          </div>
        ) : null}

        <div className="proposals__alert" role="alert" tabIndex={-1} ref={alertRef}>
          {failure ? (
            <>
              <span>{failure.message}</span>
              {failure.runId ? (
                <Link to={runPath(failure.runId)} className="proposals__alertlink">
                  Voir le run en cours
                </Link>
              ) : null}
            </>
          ) : null}
        </div>
      </section>
    </>
  );
}
