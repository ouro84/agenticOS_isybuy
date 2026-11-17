import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { CSSProperties } from 'react';
import type { RunStatus } from '../api.ts';
import { GlyphShape } from '../components/StatusGlyph.tsx';

/** Les six mines d'iZy (plan M4, section 1). La première condition vraie l'emporte ; ce composant ne décide pas. */
export type IzyExpression = 'neutre' | 'concentre' | 'a_valider' | 'content' | 'panne' | 'hors_ligne';

/** Mine en clair, pour `aria-label="iZy : …"` (posé par le composant animé du lot G). */
export const IZY_EXPRESSION_LABELS: Record<IzyExpression, string> = {
  neutre: 'tout est calme',
  concentre: 'un run est en cours',
  a_valider: 'un compte rendu attend votre décision',
  content: 'tout est lu',
  panne: 'un run vient d’échouer',
  hors_ligne: 'connexion au serveur perdue',
};

export interface IzyActivity {
  /** Runs EN_COURS démarrés : un arc de 100° chacun, trois au plus. */
  active: number;
  /** Runs en file : un arc en pointillés de 40° chacun, dans les places restantes. */
  queued: number;
}

export interface IzyFaceProps {
  expression: IzyExpression;
  /** Taille CSS du carré : `var(--izy-size)` par défaut (bandeau), `var(--izy-size-hero)` à l'inbox zero. */
  size?: string;
  activity?: IzyActivity;
  /** Pastille de statut en haut à droite (losange A_VALIDER, triangle PANNE, croix ECHEC). */
  mark?: RunStatus;
  /** `shell` : posé sur le bandeau sombre (anneau en `--color-on-shell` pour garder 3:1). */
  tone?: 'shell' | 'surface';
  /** Libellé accessible ; sans lui, le dessin est décoratif (`aria-hidden`). */
  label?: string;
  className?: string;
}

// Repère : viewBox 64×64. Yeux centrés en x = 25 et 39, au milieu de la visière (y = 30,5).
const EYE_Y = 30.5;
const EYES = [25, 39] as const;
const RING = { cx: 32, cy: 33, r: 29 } as const;
const SLOT = 120;
const ACTIVE_ARC = 100;
const QUEUED_ARC = 40;
/** `--ease-out` de tokens.css, pour Motion. */
const EASE_OUT = [0.16, 1, 0.3, 1] as const;

function polar(angle: number): [number, number] {
  const rad = ((angle - 90) * Math.PI) / 180;
  return [RING.cx + RING.r * Math.cos(rad), RING.cy + RING.r * Math.sin(rad)];
}

/** Arc du cercle d'activité, de `from` à `to` degrés (0 = en haut, sens horaire). */
function arc(from: number, to: number): string {
  const [x1, y1] = polar(from);
  const [x2, y2] = polar(to);
  const large = to - from > 180 ? 1 : 0;
  return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${RING.r} ${RING.r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

function Eyes({ expression }: { expression: IzyExpression }) {
  switch (expression) {
    case 'content':
      return (
        <>
          {EYES.map((cx, i) => (
            <path
              key={cx}
              className={`izy__eye izy__eye--${i === 0 ? 'left' : 'right'} izy__eye--arc`}
              d={`M${cx - 3.6} ${EYE_Y + 2}Q${cx} ${EYE_Y - 4.5} ${cx + 3.6} ${EYE_Y + 2}`}
            />
          ))}
        </>
      );
    case 'panne':
      return (
        <>
          {EYES.map((cx, i) => (
            <rect
              key={cx}
              className={`izy__eye izy__eye--${i === 0 ? 'left' : 'right'}`}
              x={cx - 4}
              y={EYE_Y - 1.5}
              width="8"
              height="3"
              rx="1.5"
              // Rotation en propriété CSS (et non en attribut `transform`) : elle se transitionne avec les autres
              // géométries quand la mine change (izy.css).
              style={{ rotate: `${i === 0 ? 12 : -12}deg`, transformBox: 'fill-box', transformOrigin: 'center' }}
            />
          ))}
        </>
      );
    case 'hors_ligne':
      return (
        <>
          {EYES.map((cx, i) => (
            <rect key={cx} className={`izy__eye izy__eye--${i === 0 ? 'left' : 'right'}`} x={cx - 3.5} y={EYE_Y - 1} width="7" height="2" rx="1" />
          ))}
        </>
      );
    default: {
      const shape =
        expression === 'a_valider'
          ? { w: 6, h: 12, dx: 0 }
          : expression === 'concentre'
            ? { w: 5, h: 7, dx: 3 }
            : { w: 5, h: 10, dx: 0 };
      return (
        <>
          {EYES.map((cx, i) => (
            <rect
              key={cx}
              className={`izy__eye izy__eye--${i === 0 ? 'left' : 'right'}`}
              x={cx + shape.dx - shape.w / 2}
              y={EYE_Y - shape.h / 2}
              width={shape.w}
              height={shape.h}
              rx={shape.w / 2}
            />
          ))}
        </>
      );
    }
  }
}

/**
 * Anneau d'activité. Un arc se trace en « entrer » quand un run démarre (tracé de 0 à 100 % et fondu, 360 ms) et
 * s'efface en « sortir » quand il finit ; rien ne bouge entre deux événements. Mouvement réduit : aucun tracé,
 * l'arc apparaît et disparaît d'un coup.
 */
function Ring({ activity }: { activity: IzyActivity }) {
  const still = useReducedMotion() === true;
  const active = Math.max(0, Math.min(3, Math.floor(activity.active)));
  const queued = Math.max(0, Math.min(3 - active, Math.floor(activity.queued)));
  const gap = (SLOT - ACTIVE_ARC) / 2;
  const enter = still ? { duration: 0 } : { duration: 0.36, ease: EASE_OUT };
  const leave = still ? { duration: 0 } : { duration: 0.12, ease: EASE_OUT };
  return (
    <g className="izy__ring">
      <AnimatePresence initial={false}>
        {Array.from({ length: active }, (_, i) => (
          <motion.path
            key={`a${i}`}
            className="izy__arc"
            d={arc(i * SLOT + gap, i * SLOT + gap + ACTIVE_ARC)}
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1, transition: enter }}
            exit={{ opacity: 0, transition: leave }}
          />
        ))}
        {Array.from({ length: queued }, (_, i) => {
          const centre = (active + i) * SLOT + SLOT / 2;
          return (
            <motion.path
              key={`q${active + i}`}
              className="izy__arc izy__arc--queued"
              d={arc(centre - QUEUED_ARC / 2, centre + QUEUED_ARC / 2)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: enter }}
              exit={{ opacity: 0, transition: leave }}
            />
          );
        })}
      </AnimatePresence>
    </g>
  );
}

/**
 * iZy dessiné : un galet laiton, une visière laque, deux yeux (DESIGN.md et plan M4, section 1).
 * Aucun état : la mine est donnée. Gestes (lot G) : l'anneau trace ou efface un arc par run (Motion, ci-dessus) ;
 * les yeux passent d'une mine à l'autre en 200 ms et le clignement se pose de l'extérieur (`izy/izy.css`, attribut
 * `data-blink` du conteneur `.izy`). Classes stables : `izy__body`, `izy__visor`, `izy__eye--left|right`,
 * `izy__ring`, `izy__arc`, `izy__mark`.
 */
export function IzyFace({
  expression,
  size = 'var(--izy-size)',
  activity,
  mark,
  tone = 'surface',
  label,
  className,
}: IzyFaceProps) {
  const style = { '--izy-face-size': size } as CSSProperties;
  const classes = ['izy-face', className].filter(Boolean).join(' ');
  return (
    <svg
      className={classes}
      style={style}
      viewBox="0 0 64 64"
      data-expression={expression}
      data-tone={tone}
      focusable="false"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <rect className="izy__body" x="10" y="12" width="44" height="42" rx="20" />
      <rect className="izy__visor" x="16" y="22" width="32" height="17" rx="8.5" />
      <Eyes expression={expression} />
      {activity ? <Ring activity={activity} /> : null}
      {mark ? (
        <g className="izy__mark" data-status={mark}>
          <circle className="izy__mark-plate" cx="54" cy="12" r="7" />
          <svg x="50" y="8" width="8" height="8" viewBox="0 0 10 10" overflow="visible">
            <GlyphShape kind={mark} />
          </svg>
        </g>
      ) : null}
    </svg>
  );
}
