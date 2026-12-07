// Filtre « À décider » de l'écran Runs (#41, ADR-0038 ; place revue par ADR-0059) : la file unique des questions,
// propositions, révisions, recettes, pièces à trier et brouillons qui attendent une décision d'Arnaud. Sa logique et ses
// appels au serveur sont ceux de l'ancien écran Décider ; seule sa place change (HistoryView la monte sous les filtres).
// Variante B de la maquette (D207) : au moins 820 px, la liste compacte à gauche et l'élément ouvert à droite (J et K
// passent de l'un à l'autre, l'élément suivant s'ouvre après une décision) ; en dessous, une liste unique où l'élément se
// déplie sur place. `/runs?view=a-decider&run=<id>` ouvre et fait défiler l'élément (`wanted`, lu par HistoryView).
//
// L'écran ne navigue jamais après une décision : Proposals et QuestionsPanel rendent la main par `onDecided` et `onSent`,
// et c'est ici que la ligne se replie, que la trace s'écrit et que l'élément suivant s'ouvre. Le lot libre (D185, D190)
// passe par decideBatch.ts, dont l'état vit dans DecideProvider.

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, fetchRun } from '../api.ts';
import { cancelRefusal, clearBrouillon, clearRecette } from '../decideApi.ts';
import type { DecideItem } from '../decideApi.ts';
import { planBatch } from '../decideBatch.ts';
import { useDecide } from '../decide.tsx';
import { nextOpen } from '../decideModel.ts';
import type { Gesture } from '../decideModel.ts';
import { findWanted, flatten, groupQueue, headCounts, gestureButtonSelector, itemTitle, lateDays, localDayOf, neighbour, nextAfter, selectedItems, toggleGroup, typingTarget, viewedAfterOpen } from '../decideView.ts';
import { usePersona, useNow } from '../homeData.ts';
import { useScreenError } from '../healthState.ts';
import { useAutonomy, useLinkState } from '../hooks.ts';
import { AutonomyStrip } from './AutonomyBits.tsx';
import { historyPath } from '../routes.ts';
import { isWaiting } from '../skeletonGate.ts';
import { DecideBatchBar } from './DecideBatchBar.tsx';
import type { ConfirmState } from './DecideBatchBar.tsx';
import { DecideBody, DecidePaneHead } from './DecideItem.tsx';
import type { OnDecided } from './DecideItem.tsx';
import { DecideList } from './DecideList.tsx';
import { DecideTrace } from './DecideTrace.tsx';
import type { TraceData } from './DecideTrace.tsx';
import { ErrorBanner } from './ErrorBanner.tsx';
import { Link } from './Link.tsx';
import { SkeletonZone } from './Skeleton.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { DecideSkeleton } from './skeletons/DecideSkeletons.tsx';
import '../decide.css';
import '../questions.css';

const WIDE_QUERY = '(min-width: 820px)';
const NOW_TICK_MS = 30_000;
/** Seuil d'oubli par défaut quand persona.yaml n'a pas encore répondu (celui de l'accueil). */
const DEFAULT_OUBLI_JOURS = 3;

function useWide(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(WIDE_QUERY);
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
    () => false,
  );
}

const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const reasonOf = (err: unknown): string => (err instanceof ApiError ? (err.reason ?? err.message) : err instanceof Error ? err.message : String(err));

/** Touches J et K : jamais pendant une saisie, jamais avec un modificateur. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('[role="textbox"]') !== null) return true;
  return typingTarget({ tag: target.tagName.toLowerCase(), type: target.getAttribute('type'), editable: target.isContentEditable });
}

function scrollToItem(id: string): void {
  const row = document.querySelector(`[data-run="${CSS.escape(id)}"]`);
  row?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
}

interface Props {
  /** Élément visé par `?run=<id>` ; null sans lien profond. */
  wanted: string | null;
  /** Le lien profond est traité (ouvert, ou absent de la file) : `?run=` peut quitter l'adresse. */
  onWantedHandled: () => void;
}

/** Adresse du filtre « Non lus » de Runs : la file vide renvoie vers les CR à relire. */
const UNREAD_PATH = historyPath('?unread=1');

export function DecideView({ wanted, onWantedHandled }: Props) {
  const autonomy = useAutonomy();
  const { state, refresh, batch, startBatch, abortBatch, dismissBatch, markCancelled } = useDecide();
  const { data, error, loading } = state;
  const screenError = useScreenError(error, 'La file à décider n’a pas pu être lue.');
  const waiting = isWaiting(loading, data, error, useLinkState());
  const wide = useWide();
  const now = useNow(NOW_TICK_MS);
  const persona = usePersona();
  const oubliJours = persona.reglages.oubli_jours > 0 ? persona.reglages.oubli_jours : DEFAULT_OUBLI_JOURS;
  const paneTitle = useId();
  const headId = useId();

  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [trace, setTrace] = useState<TraceData | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const traceKey = useRef(0);
  const planToken = useRef(0);
  const seen = useRef<ReadonlySet<string>>(new Set());
  const titleEl = useRef<HTMLElement | null>(null);
  /** Prochain focus à poser : id d'un élément, ou `title` ; honoré dès que la ligne visée existe. */
  const focusNext = useRef<string | 'title' | null>(null);
  const scrollNext = useRef<string | null>(null);
  /** Geste dont le récapitulatif vient de se fermer : son bouton reprend le focus. */
  const gestureFocus = useRef<Gesture | null>(null);

  const today = localDayOf(new Date(now));
  const groups = useMemo(() => groupQueue(data?.items ?? [], hidden, today), [data, hidden, today]);
  const flat = useMemo(() => flatten(groups), [groups]);
  const counts = headCounts(flat, now, oubliJours);

  // Élément ouvert : en deux volets, jamais le volet vide tant que la file a un élément ; en liste unique, seulement ce qu'on a ouvert.
  const present = openId !== null && flat.some((it) => it.run.id === openId);
  const effectiveId = present ? openId : wide ? (flat[0]?.run.id ?? null) : null;
  const openItem = flat.find((it) => it.run.id === effectiveId) ?? null;

  const open = useCallback((id: string | null, scroll = false, source: 'user' | 'auto' = 'user') => {
    setOpenId(id);
    if (scroll && id) scrollNext.current = id;
    if (id) seen.current = viewedAfterOpen(seen.current, id, source);
  }, []);
  useEffect(() => {
    const target = focusNext.current;
    // Cible d'un lot en cours d'envoi : on ne la guette pas jusqu'à la fin du lot, le focus aurait quitté l'endroit où l'utilisateur est allé.
    if (target !== null && target !== 'title' && batch?.phase === 'running' && target in batch.meta) focusNext.current = null;
    else if (target !== null) {
      const el = target === 'title' ? titleEl.current : document.querySelector<HTMLElement>(`[data-run="${CSS.escape(target)}"]`);
      if (el && !el.closest('[inert]')) {
        focusNext.current = null;
        el.focus({ preventScroll: false });
      } else if (target === 'title' && titleEl.current === null) focusNext.current = null;
    }
    const back = gestureFocus.current;
    if (back !== null && confirm === null) {
      gestureFocus.current = null;
      const button = document.querySelector<HTMLButtonElement>(gestureButtonSelector(back));
      if (button && !button.disabled) button.focus();
    }
    const id = scrollNext.current;
    if (id && openId === id) {
      scrollNext.current = null;
      requestAnimationFrame(() => scrollToItem(id));
    }
  });

  // Les décisions déjà prises restent masquées jusqu'à ce que la file relue ne les contienne plus.
  useEffect(() => {
    if (!data) return;
    const ids = new Set(data.items.map((it) => it.run.id));
    setHidden((prev) => {
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [data]);

  // Lien profond `?run=<id>` : ouvre et fait défiler l'élément ; absent de la file, une trace le dit. Une fois traité,
  // `?run=` quitte l'adresse (sinon un rechargement le rejouerait) et `handled` se réarme pour le lien suivant.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!wanted) {
      handled.current = null;
      return;
    }
    if (!data) return;
    if (handled.current === wanted) return;
    handled.current = wanted;
    const target = findWanted(data.items, wanted);
    if (target !== null) {
      open(target, true);
    } else {
      traceKey.current += 1;
      setTrace({ key: traceKey.current, tone: 'absent', verb: 'Ce run n’attend plus de décision', at: Date.now(), followRunId: wanted, followLabel: 'Ouvrir le run' });
    }
    onWantedHandled();
  }, [wanted, data, open, onWantedHandled]);

  const onDecided: OnDecided = (item, info) => {
    const id = item.run.id;
    const next = nextOpen(flat, id);
    setHidden((prev) => new Set(prev).add(id));
    setChecked((prev) => {
      if (!prev.has(id)) return prev;
      const copy = new Set(prev);
      copy.delete(id);
      return copy;
    });
    open(wide ? next : null, wide, 'auto');
    focusNext.current = next ?? 'title';
    traceKey.current += 1;
    const key = traceKey.current;
    setTrace({
      key,
      tone: 'done',
      verb: info.verb,
      label: itemTitle(item).title,
      at: Date.now(),
      ...(info.cancel && { cancel: { decideOn: item.decideOn, runId: id, mode: info.cancel } }),
      followRunId: null,
    });
    refresh();
    if (info.follow) {
      // La suite lancée est la dernière de la chaîne ; sans elle (pas encore écrite), le run lui-même.
      fetchRun(item.decideOn)
        .then((run) => {
          const child = run.children?.at(-1)?.id ?? (info.verb === 'Autorisée' ? item.decideOn : null);
          setTrace((t) => (t && t.key === key ? { ...t, followRunId: child } : t));
        })
        .catch(() => undefined);
    }
  };

  const onCancelTrace = async (): Promise<void> => {
    const cancel = trace?.cancel;
    if (!trace || !cancel) return;
    setCancelling(true);
    try {
      if (cancel.mode === 'recette') await clearRecette(cancel.decideOn);
      else if (cancel.mode === 'brouillon') await clearBrouillon(cancel.decideOn);
      else await cancelRefusal(cancel.decideOn);
      setHidden((prev) => {
        const copy = new Set(prev);
        copy.delete(cancel.runId);
        return copy;
      });
      traceKey.current += 1;
      setTrace({ key: traceKey.current, tone: 'done', verb: 'Geste annulé', label: trace.label, at: Date.now() });
      refresh();
    } catch (err) {
      setTrace({ ...trace, error: reasonOf(err) });
    } finally {
      setCancelling(false);
    }
  };


  // --- sélection et lot ---------------------------------------------------------------------------------------
  const busy = useMemo<ReadonlySet<string>>(() => (batch?.phase === 'running' ? new Set(Object.keys(batch.meta)) : new Set()), [batch]);
  const selected = useMemo(() => selectedItems(flat, checked), [flat, checked]);
  const onCheckItem = (item: DecideItem, value: boolean): void =>
    setChecked((prev) => {
      const copy = new Set(prev);
      if (value) copy.add(item.run.id);
      else copy.delete(item.run.id);
      return copy;
    });
  const onToggleGroup = (items: readonly DecideItem[]): void => setChecked((prev) => toggleGroup(items, prev));

  // Une sélection qui change rend le récapitulatif caduc.
  useEffect(() => setConfirm(null), [checked]);
  useEffect(() => {
    if (!confirm) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        gestureFocus.current = confirm.gesture;
        setConfirm(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [confirm]);

  const onGestureRef = useRef<(gesture: Gesture) => Promise<void>>(async () => undefined);
  // Un élément du récapitulatif a quitté la file : le récapitulatif se recalcule, ou se ferme s'il ne reste rien.
  const flatIds = useMemo(() => new Set(flat.map((it) => it.run.id)), [flat]);
  useEffect(() => {
    if (!confirm?.plan) return;
    if (selected.length === 0) {
      setConfirm(null);
      return;
    }
    if (confirm.plan.steps.some((s) => !flatIds.has(s.item.run.id))) void onGestureRef.current(confirm.gesture);
  }, [flatIds, confirm, selected.length]);

  const onGesture = async (gesture: Gesture): Promise<void> => {
    planToken.current += 1;
    const token = planToken.current;
    setConfirm({ gesture, plan: null, error: null });
    try {
      const plan = await planBatch(selected, gesture, (id) => fetchRun(id), seen.current);
      setConfirm((c) => (token === planToken.current && c ? { ...c, plan } : c));
    } catch (err) {
      setConfirm((c) => (token === planToken.current && c ? { ...c, error: reasonOf(err) } : c));
    }
  };
  onGestureRef.current = onGesture;
  const onConfirm = (): void => {
    if (!confirm?.plan || confirm.plan.steps.length === 0) return;
    const sent = new Set(confirm.plan.steps.map((s) => s.item.run.id));
    const next = nextAfter(flat, sent);
    if (startBatch(confirm.gesture, confirm.plan.steps)) {
      setConfirm(null);
      setChecked(new Set());
      open(wide ? next : null, wide, 'auto');
      focusNext.current = next ?? 'title';
    }
  };
  const onReview = (): void => {
    const first = confirm?.plan?.steps.find((s) => s.item.kind === 'proposition' && !seen.current.has(s.item.run.id));
    setConfirm(null);
    if (first) open(first.item.run.id, true);
  };
  const onCancelLine = async (runId: string): Promise<void> => {
    const meta = batch?.meta[runId];
    if (!meta) return;
    try {
      if (meta.kind === 'recette') await clearRecette(meta.decideOn);
      else if (meta.kind === 'brouillon') await clearBrouillon(meta.decideOn);
      else await cancelRefusal(meta.decideOn);
      markCancelled(runId);
      refresh();
    } catch (err) {
      traceKey.current += 1;
      setTrace({ key: traceKey.current, tone: 'absent', verb: 'Annulation impossible', label: `${meta.label} : ${reasonOf(err)}`, at: Date.now() });
    }
  };

  // --- J et K ---------------------------------------------------------------------------------------------------
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
      const delta = event.key === 'j' || event.key === 'J' ? 1 : event.key === 'k' || event.key === 'K' ? -1 : 0;
      if (delta === 0) return;
      const id = neighbour(flat, effectiveId, delta);
      if (id === null) return;
      event.preventDefault();
      open(id, true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [flat, effectiveId, open]);

  const onToggle = (item: DecideItem): void => {
    const id = item.run.id;
    if (wide) open(id);
    else open(openId === id ? null : id);
  };
  const renderBody = (item: DecideItem) => <DecideBody key={item.run.id} item={item} onDecided={onDecided} onProgress={refresh} />;

  return (
    <section className="page--decide" aria-labelledby={headId}>
      {screenError ? <ErrorBanner title={screenError.title} detail={screenError.detail} /> : null}
      <SkeletonZone waiting={waiting} label="de la file à décider" skeleton={<DecideSkeleton />}>
        <h2
          className="decide__count"
          id={headId}
          ref={(el) => {
            titleEl.current = el;
          }}
          tabIndex={-1}
        >
          <b className="num">{counts.total}</b> à décider
          {counts.late > 0 ? (
            <>
              {' '}
              · <span className="decide__late">{counts.late} en retard</span>
            </>
          ) : null}
        </h2>

        <AutonomyStrip state={autonomy.data} onChanged={autonomy.reload} />

        {trace ? <DecideTrace key={trace.key} trace={trace} cancelling={cancelling} onCancel={() => void onCancelTrace()} onDismiss={() => setTrace(null)} /> : null}

        {flat.length === 0 && data ? (
          <div className="dempty">
            <StatusGlyph status="OK" className="dempty__glyph" />
            <p className="dempty__title">Plus rien n’attend une décision.</p>
            <p className="dempty__text">
              La file est vide : chaque agent a eu sa réponse. <Link to={UNREAD_PATH}>Voir les CR à relire</Link>
            </p>
          </div>
        ) : (
          <div className="decide__grid">
            <div>
              <DecideList
                groups={groups}
                checked={checked}
                onCheckItem={onCheckItem}
                onToggleGroup={onToggleGroup}
                openId={effectiveId}
                wide={wide}
                onToggle={onToggle}
                renderBody={renderBody}
                now={now}
                oubliJours={oubliJours}
                busy={busy}
              />
              <DecideBatchBar
                selected={selected}
                onClear={() => setChecked(new Set())}
                confirm={confirm}
                onGesture={(g) => void onGesture(g)}
                onConfirm={onConfirm}
                onDismissConfirm={() => {
                  if (confirm) gestureFocus.current = confirm.gesture;
                  setConfirm(null);
                }}
                onReview={onReview}
                batch={batch}
                onCloseBatch={dismissBatch}
                onAbortBatch={abortBatch}
                onCancelLine={(id) => void onCancelLine(id)}
                onOpenItem={(id) => open(id, true)}
              />
            </div>
            {wide ? (
              <section
                className="panel panel--raised decide__pane"
                id="decide-pane"
                data-tick={openItem && (openItem.kind === 'question' || openItem.kind === 'proposition') ? 'A_VALIDER' : 'accent'}
                aria-labelledby={openItem ? paneTitle : undefined}
                aria-label={openItem ? undefined : 'Élément ouvert'}
              >
                {/* Le défilement vit dans ce conteneur interne : le fond et le cadre du .panel sont des pseudo-éléments
                    absolus qui défileraient avec le contenu si le panel défilait lui-même. */}
                <div className="decide__scroll">
                  {openItem ? (
                    <>
                      <DecidePaneHead item={openItem} late={lateDays(openItem, now, oubliJours)} titleId={paneTitle} />
                      {renderBody(openItem)}
                    </>
                  ) : (
                    <p className="pane__empty">Choisir un élément dans la liste.</p>
                  )}
                </div>
              </section>
            ) : null}
          </div>
        )}
        <p className="visually-hidden">Raccourcis : J ouvre l’élément suivant, K l’élément précédent.</p>
      </SkeletonZone>
    </section>
  );
}
