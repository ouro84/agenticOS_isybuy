// Infobulle d'action (ADR-0040, #120) : Départ, Déroulé, Arrivée. Un seul composant de contenu (`ActionTipContent`),
// rendu à trois endroits : infobulle d'une ligne de l'écran Lancer et d'une étape de la frise d'un sujet (`ActionTip`),
// « Ce que fait cette action » sous le titre de la fiche (`ActionWhatText`, #131). L'infobulle ne contient aucun élément interactif (son
// ancre est un lien ou un onglet) ; tout texte du registre est rendu en nœud texte, jamais interprété.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent, MouseEvent, ReactElement } from 'react';
import { createPortal } from 'react-dom';
import type { ActionsJourney, ActionSummary } from '../api.ts';
import { actionTipLead, actionTipParts, actionWhat, hasActionTip, tipPlacement } from '../actionTip.ts';
import type { ActionTipPart, TipPlacement } from '../actionTip.ts';
import '../actionTip.css';

/** Délai d'ouverture au survol ou au focus, en millisecondes. */
export const TIP_OPEN_DELAY_MS = 400;

// Une seule infobulle ouverte à la fois : celle qui s'ouvre ferme la précédente (survol de A, puis Tab vers B).
let closeOpenTip: (() => void) | null = null;

/**
 * Contenu commun : la description entière en tête quand elle est donnée (infobulle seulement), puis une section par
 * partie, texte du fournisseur en tête, déduit en dessous en plus petit.
 */
export function ActionTipContent({ parts, lead = null }: { parts: readonly ActionTipPart[]; lead?: string | null }) {
  return (
    <div className="atip__parts">
      {lead !== null ? <p className="atip__lead">{lead}</p> : null}
      {parts.map((part) => (
        <section className="atip__part" key={part.key} data-part={part.key}>
          <h4 className="atip__title">{part.title}</h4>
          {part.provided !== null ? <p className="atip__provided">{part.provided}</p> : null}
          {part.derived.length > 0 ? (
            <ul className="atip__derived">
              {part.derived.map((line, index) => (
                <li key={index}>
                  <span>{line.text}</span>
                  {line.codes && line.codes.length > 0 ? (
                    <>
                      {' '}
                      {line.codes.map((code, n) => (
                        <span key={`${code}-${n}`}>
                          {n > 0 ? ', ' : null}
                          <code className="atip__code">{code}</code>
                        </span>
                      ))}
                    </>
                  ) : null}
                  {line.note ? <span className="atip__note"> · {line.note}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
    </div>
  );
}

/** Propriétés à poser sur l'ancre (lien, onglet) : survol, focus, Échap, et le lien de description vers l'infobulle. */
export interface TipAnchorProps {
  onMouseEnter?: (event: MouseEvent<HTMLElement>) => void;
  onMouseLeave?: () => void;
  onMouseDown?: () => void;
  onFocus?: (event: FocusEvent<HTMLElement>) => void;
  onBlur?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  'aria-describedby'?: string;
}

interface TipProps {
  /** Action portée ; null ou undefined : aucune infobulle, ancre rendue sans propriété ajoutée. */
  action: ActionSummary | null | undefined;
  journeys: readonly ActionsJourney[];
  /** Rendu de l'ancre, avec les propriétés à étaler dessus. */
  children: (anchor: TipAnchorProps) => ReactElement;
}

/**
 * Infobulle d'une action, ouverte après 400 ms de survol ou de focus clavier, fermée à la sortie, à la perte du focus, sur
 * Échap ou au défilement. Rendue dans `body` en position fixe, pour échapper au défilement horizontal de la frise, et
 * ramenée dans la fenêtre. Cachée mais présente quand elle est fermée : `aria-describedby` vise toujours un élément.
 */
export function ActionTip({ action, journeys, children }: TipProps) {
  const parts = useMemo(() => (action ? actionTipParts(action, journeys) : []), [action, journeys]);
  const lead = action ? actionTipLead(action) : null;
  const id = useId();
  const tipId = `atip-${id.replace(/[^A-Za-z0-9_-]/g, '')}`;
  const anchorRef = useRef<HTMLElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const timer = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<TipPlacement | null>(null);

  const clearTimer = useCallback((): void => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);
  const hide = useCallback((): void => {
    clearTimer();
    setOpen(false);
    setPlace(null);
    if (closeOpenTip === hide) closeOpenTip = null;
  }, [clearTimer]);
  const schedule = useCallback((): void => {
    clearTimer();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (closeOpenTip !== null && closeOpenTip !== hide) closeOpenTip();
      closeOpenTip = hide;
      setOpen(true);
    }, TIP_OPEN_DELAY_MS);
  }, [clearTimer, hide]);

  useEffect(
    () => () => {
      clearTimer();
      if (closeOpenTip === hide) closeOpenTip = null;
    },
    [clearTimer, hide],
  );

  // Placement après rendu : la taille de l'infobulle se mesure, l'ancre se relit.
  useLayoutEffect(() => {
    if (!open) return;
    const anchor = anchorRef.current;
    const tip = tipRef.current;
    if (!anchor || !tip) return;
    const rect = anchor.getBoundingClientRect();
    setPlace(
      tipPlacement(
        { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        { width: tip.offsetWidth, height: tip.offsetHeight },
        { width: document.documentElement.clientWidth, height: window.innerHeight },
      ),
    );
    // Contenu relu pendant l'ouverture (registre rechargé) : la taille change, le placement se refait.
  }, [open, parts, lead]);

  // Ouverte : Échap (survol sans focus compris) et tout défilement la ferment.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') hide();
    };
    const onScroll = (): void => hide();
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open, hide]);

  if (!hasActionTip(lead, parts)) return children({});

  // L'ancre se lit sur l'événement : pas de ref à fusionner avec celle de l'appelant (onglet de la frise).
  const anchor: TipAnchorProps = {
    onMouseEnter: (event) => {
      anchorRef.current = event.currentTarget;
      schedule();
    },
    onMouseLeave: hide,
    // Un clic ferme, et annule une ouverture en attente : l'infobulle ne revient qu'au prochain survol.
    onMouseDown: hide,
    // Focus au clavier seulement : un clic donne aussi le focus, l'infobulle ne doit pas suivre chaque clic.
    onFocus: (event) => {
      anchorRef.current = event.currentTarget;
      if (event.currentTarget.matches(':focus-visible')) schedule();
    },
    onBlur: hide,
    onKeyDown: (event) => {
      if (event.key !== 'Escape') return;
      // Ouverte : Échap la ferme et s'arrête là. En attente : l'ouverture est annulée, Échap poursuit son chemin.
      if (open) event.stopPropagation();
      hide();
    },
    'aria-describedby': tipId,
  };

  return (
    <>
      {children(anchor)}
      {createPortal(
        <div
          ref={tipRef}
          id={tipId}
          role="tooltip"
          className="atip"
          hidden={!open}
          data-side={place?.side}
          data-placed={place ? '' : undefined}
          style={place ? { left: place.left, top: place.top } : undefined}
        >
          <ActionTipContent parts={parts} lead={lead} />
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * « Ce que fait cette action » sous le titre de la fiche (#131) : la première phrase visible, puis « Plus », qui déplie la
 * suite du texte et les parties Départ, Déroulé, Arrivée ; « Moins » replie. Rien sans contenu.
 */
export function ActionWhatText({ action, journeys }: { action: ActionSummary; journeys: readonly ActionsJourney[] }) {
  const what = useMemo(() => actionWhat(action, journeys), [action, journeys]);
  const [open, setOpen] = useState(false);
  const bodyId = `awhat-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const more = what.rest !== null || what.parts.length > 0;
  if (what.first === null && !more) return null;
  const toggle = more ? (
    <button type="button" className="awhat__more" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
      {open ? 'Moins' : what.first === null ? 'Ce que fait cette action' : 'Plus'}
      {what.first !== null ? <span className="visually-hidden"> sur ce que fait cette action</span> : null}
    </button>
  ) : null;
  return (
    <div className="awhat">
      <p className="awhat__lead">
        {what.first}
        {open && what.rest !== null ? ` ${what.rest}` : null}
        {toggle ? <> {toggle}</> : null}
      </p>
      <div className="awhat__body" id={bodyId} hidden={!open || what.parts.length === 0}>
        {open && what.parts.length > 0 ? <ActionTipContent parts={what.parts} /> : null}
      </div>
    </div>
  );
}
