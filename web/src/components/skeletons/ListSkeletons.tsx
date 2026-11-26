// Gabarits de squelette des écrans de liste (#78, lot 3) : Actions, Historique, Sujets et la palette Ctrl+K.
// Chaque gabarit pose les primitives de Skeleton.tsx dans les vraies classes de mise en page de l'écran (mêmes grilles,
// mêmes hauteurs : rien ne saute à l'arrivée des données). Structures reprises des maquettes validées (D137, D171 à D173).
// La liste des classes reprises est dans web/src/skeletons/listTemplates.ts, comparée aux feuilles de style par test.

import type { ReactNode } from 'react';
import { SkeletonBlock, SkeletonLine, SkeletonPill } from '../Skeleton.tsx';

/**
 * Texte qui passe à la ligne comme le vrai (colonne étroite) : `chars` caractères transparents en mots de longueurs
 * variées, une barre par ligne (box-decoration-break: clone). Local : la primitive SkeletonWrap de Skeleton.tsx
 * remplit d'espaces, qui se replient ; mots de `x` ici.
 */
function Words({ chars }: { chars: number }) {
  const sizes = [5, 3, 7, 4, 6, 2, 8];
  let text = '';
  for (let i = 0; text.length < chars; i += 1) text += `${text ? ' ' : ''}${'x'.repeat(sizes[i % sizes.length] ?? 4)}`;
  return (
    <span className="skeleton skeleton-line--wrap" aria-hidden="true">
      {text.slice(0, chars)}
    </span>
  );
}

const Chevron = ({ className }: { className: string }) => (
  <svg className={className} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
    <path d="m7.5 5 5 5-5 5" />
  </svg>
);

/* ------------------------------------------------------------------------------------------------------------ */
/* Actions                                                                                                      */
/* ------------------------------------------------------------------------------------------------------------ */

/** Sous-titre « 9 actions, 3 fournisseurs, 3 planifiées ». */
export function ActionsSubtitleSkeleton() {
  return (
    <p className="history-head__sub" aria-hidden="true">
      <SkeletonLine width="28ch" inline />
    </p>
  );
}

/** Barre de filtres : champ inerte, puces de fournisseur, bascule « Planifiées », compte. */
export function ActionsBarSkeleton() {
  return (
    <div className="afbar" aria-hidden="true">
      <div className="afbar__search">
        <span className="input afbar__input skeleton askel-field">&nbsp;</span>
      </div>
      <div className="afbar__chips">
        <SkeletonBlock className="askel-seg" />
        <SkeletonBlock className="askel-toggle" />
      </div>
      <p className="afbar__count">
        <b className="num">
          <SkeletonLine width="9ch" inline />
        </b>
      </p>
    </div>
  );
}

/** Bandeau « Carte des passages » replié. */
export function ActionsMapSkeleton() {
  return (
    <section className="foldband" data-open="false" aria-hidden="true">
      <div className="foldband__bar">
        <Chevron className="icon foldband__chev" />
        <span className="foldband__title">Carte des passages</span>
        <span className="foldband__spark foldband__spark--lanes">
          {[0, 1, 2].map((i) => (
            <SkeletonBlock key={i} width="10px" height="18px" />
          ))}
        </span>
        <span className="foldband__sum">
          <SkeletonLine width="min(34ch, 100%)" />
        </span>
        <span className="foldband__act">Ouvrir</span>
      </div>
    </section>
  );
}

function ActionRowSkeleton({ title, desc }: { title: number; desc: string }) {
  return (
    <li>
      <span className="crow arow">
        <span className="crow__slot">
          <SkeletonBlock width="32px" height="32px" cut="var(--cut-slot)" />
        </span>
        <span className="crow__name">
          <span className="arow__title">
            <Words chars={title} />
          </span>
          <span className="arow__desc">
            <SkeletonLine width="92%" />
            <SkeletonLine width={desc} />
          </span>
          <span className="arow__sub">
            <SkeletonLine width="9ch" inline />{' '}
            <span className="mono">
              <SkeletonLine width="6ch" inline />
            </span>
          </span>
        </span>
        <SkeletonBlock className="arow__prov" width="72px" height="22px" />
        <span className="arow__last">
          <b className="arow__st">
            <SkeletonLine width="5ch" />
          </b>
          <span className="arow__date">
            <SkeletonLine width="9ch" />
          </span>
        </span>
        <span className="arow__next">
          <span className="quiet">
            <SkeletonLine width="11ch" />
          </span>
        </span>
      </span>
    </li>
  );
}

/** Panneau de commandes : « À regarder » (2 lignes), « Planifiées » (3 cartes), un parcours (2 étapes, 1 jalon), « À la demande » (3 lignes). */
export function ActionsSkeleton() {
  return (
    <>
      <section className="look" data-open="true">
        <div className="look__heading">
          <div className="look__head">
            <span className="look__title">
              <Chevron className="icon look__chev" />À regarder
            </span>
            <span className="look__meta">
              <Words chars={9} />, dernier passage hors OK ou manqué depuis moins de 14 jours
            </span>
          </div>
        </div>
        <ul className="look__list">
          {(['18ch', '22ch'] as const).map((w, i) => (
            <li key={w} className="look__item">
              <span className="look__main">
                <SkeletonBlock width="28px" height="28px" cut="var(--cut-slot)" />
                <span className="look__text">
                  <b>
                    <SkeletonLine width={w} />
                  </b>
                  <span className="look__why">
                    <Words chars={i ? 42 : 17} />
                  </span>
                </span>
              </span>
              {i === 0 ? <SkeletonBlock className="look__btn askel-btn" width="112px" cut="var(--cut-btn)" /> : null}
            </li>
          ))}
        </ul>
      </section>
      <section className="bay bay--sched">
        <div className="bay__head">
          <h3 className="bay__title">Planifiées</h3>
          <span className="bay__meta">
            <Words chars={9} /> · la plus proche en tête
          </span>
        </div>
        <ol className="sched">
          {(['16ch', '11ch', '18ch'] as const).map((w) => (
            <li key={w}>
              <span className="sched__card">
                <span className="sched__cd">
                  <SkeletonLine width="5ch" />
                </span>
                <span className="sched__when">
                  <SkeletonBlock width="14px" height="14px" />
                  <SkeletonLine width="13ch" />
                </span>
                <span className="sched__name">
                  <SkeletonLine width={w} />
                </span>
                <span className="sched__last">
                  <SkeletonBlock width="24px" height="24px" cut="var(--cut-slot)" />
                  <span className="arow__last">
                    <b className="arow__st">
                      <SkeletonLine width="4ch" />
                    </b>
                    <span className="arow__date">
                      <SkeletonLine width="8ch" />
                    </span>
                  </span>
                </span>
              </span>
            </li>
          ))}
        </ol>
      </section>
      <div className="arows__head" aria-hidden="true">
        <span />
        <span>Action</span>
        <span>Fournisseur</span>
        <span>Dernier passage</span>
        <span>Prochain passage</span>
      </div>
      <section className="bay">
        <div className="bay__head">
          <h3 className="bay__title">
            <Words chars={22} />
          </h3>
          <span className="bay__meta">
            <Words chars={32} />
          </span>
        </div>
        <ol className="stages">
          {[0, 1].map((i) => (
            <li key={i} className="stage">
              <span className="stage__head">
                <span className="stage__mark" aria-hidden="true" />
                <span className="stage__label">
                  <Words chars={21} />
                </span>
              </span>
              <ul className="crows stage__rows">
                <ActionRowSkeleton title={16} desc="60%" />
              </ul>
            </li>
          ))}
          <li className="stage stage--mile">
            <span className="stage__head">
              <span className="stage__mark" aria-hidden="true" />
              <span className="stage__label">
                <Words chars={16} />
              </span>
              <span className="stage__why">
                <Words chars={39} />
              </span>
            </span>
          </li>
        </ol>
      </section>
      <section className="bay">
        <div className="bay__head">
          <h3 className="bay__title">À la demande</h3>
          <span className="bay__meta">
            <Words chars={9} />
          </span>
        </div>
        <ul className="crows">
          <ActionRowSkeleton title={18} desc="55%" />
          <ActionRowSkeleton title={16} desc="70%" />
          <ActionRowSkeleton title={17} desc="48%" />
        </ul>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Historique                                                                                                   */
/* ------------------------------------------------------------------------------------------------------------ */

const HISTORY_ROWS: Array<{ label: number; cause: number; pill: string; param: boolean; subject: number | null; bar: number }> = [
  { label: 18, cause: 30, pill: '6rem', param: true, subject: 70, bar: 0 },
  { label: 13, cause: 22, pill: '4.5rem', param: false, subject: 82, bar: 30 },
  { label: 19, cause: 46, pill: '6rem', param: false, subject: null, bar: 12 },
  { label: 22, cause: 34, pill: '4.5rem', param: true, subject: null, bar: 55 },
];

function HistoryDaySkeleton() {
  return (
    <section className="history-day">
      <header className="history-day__head">
        <h2 className="history-day__title">
          <SkeletonLine width="7ch" />
        </h2>
        <span className="history-day__count num">
          <SkeletonLine width="5ch" />
        </span>
        <span className="history-dist">
          <SkeletonBlock height="8px" />
        </span>
      </header>
      <ul className="history-list">
        {HISTORY_ROWS.map((row, i) => (
          <li key={i} className="history-item">
            <div className="history-row hrow">
              <span className="history-row__status">
                <SkeletonPill width={row.pill} />
              </span>
              <span className="history-row__main">
                <span className="hrow__line1">
                  <SkeletonLine width={`${row.label}ch`} />
                  {row.param ? <SkeletonBlock width="5.5rem" height="22px" /> : null}
                </span>
                <span className="history-row__cause">
                  <SkeletonLine width={`${row.cause}%`} />
                </span>
              </span>
              <span className="history-row__subject">{row.subject !== null ? <SkeletonBlock width={`${row.subject}%`} height="22px" /> : null}</span>
              <span className="history-row__date num">
                <SkeletonLine width="5ch" />
              </span>
              <span className="history-row__duration num">
                <SkeletonBlock height="6px" width={`${row.bar}%`} />
                <span>
                  <SkeletonLine width="7ch" className="hskel-end" />
                </span>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Relevé, ligne de compte (avec la bascule « Regrouper » réelle, passée en `viewSwitch`, inerte) et liste de deux jours de quatre lignes. */
export function HistorySkeleton({ viewSwitch }: { viewSwitch: ReactNode }) {
  return (
    <>
      <section className="foldband" data-open="false" aria-hidden="true">
        <span className="foldband__bar" role="presentation">
          <Chevron className="icon foldband__chev" />
          <span className="foldband__title">Relevé</span>
          <span className="foldband__spark">
            <SkeletonBlock height="100%" />
          </span>
          <span className="foldband__sum">
            <SkeletonLine width="58%" />
          </span>
          <span className="foldband__act">Ouvrir</span>
        </span>
      </section>
      <div className="history-count hcount">
        <p className="history-count__total" aria-hidden="true">
          <b className="num">
            <SkeletonLine width="1.4ch" inline />
          </b>{' '}
          <SkeletonLine width="11ch" inline /> <SkeletonLine width="27ch" inline /> <SkeletonLine width="8ch" inline />
        </p>
        <div aria-hidden="true" {...{ inert: true }}>
          {viewSwitch}
        </div>
      </div>
      <div className="history-table" aria-hidden="true">
        <div className="history-table__head">
          <span>Statut</span>
          <span>Action, paramètre et cause</span>
          <span>Sujet</span>
          <span className="history-col--date">Début</span>
          <span className="history-col--duration">Durée</span>
        </div>
        <HistoryDaySkeleton />
        <HistoryDaySkeleton />
      </div>
    </>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Sujets                                                                                                       */
/* ------------------------------------------------------------------------------------------------------------ */

const SUBJECT_ROWS: Array<{ title: string; sub: string; step: string; extra: string[] }> = [
  { title: '46%', sub: '62%', step: '80%', extra: ['90%', '50%'] },
  { title: '28%', sub: '70%', step: '90%', extra: ['70%', '50%'] },
  { title: '52%', sub: '58%', step: '76%', extra: ['90%', '50%'] },
  { title: '44%', sub: '66%', step: '70%', extra: ['90%', '50%', '70%'] },
  { title: '38%', sub: '60%', step: '84%', extra: ['90%', '50%'] },
];

/** Liste des sujets : outils inertes, compte, panneau « Actifs » de cinq lignes, « Clos ». La to-do Notion n'en fait pas partie (lot 4). */
export function SubjectsSkeleton() {
  return (
    <div aria-hidden="true" {...{ inert: true }}>
      <div className="subj-tools">
        <div className="history-search">
          <svg className="icon history-search__icon" viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="8.5" cy="8.5" r="5.5" />
            <path d="m13 13 4 4" />
          </svg>
          <input className="input history-search__input" type="search" placeholder="Titre, identifiant ou clé Jira" tabIndex={-1} readOnly />
        </div>
        <button type="button" className="btn subj-filterbtn" tabIndex={-1}>
          Filtres
        </button>
      </div>
      <div className="history-count subj-count">
        <p className="history-count__total">
          <b className="num">
            <SkeletonLine width="1.2ch" inline />
          </b>{' '}
          sujets affichés
        </p>
      </div>
      <section className="panel" data-tick="accent">
        <header className="zone-head">
          <h2 className="zone-head__title">Actifs</h2>
          <span className="zone-head__count">
            <b className="num">
              <SkeletonLine width="1.1ch" />
            </b>
            <span className="zone-head__unit">les plus récents d’abord</span>
          </span>
        </header>
        <ul className="subj-rows">
          {SUBJECT_ROWS.map((row, i) => (
            <li key={i}>
              <div className="subj-row subj-row--x">
                <SkeletonBlock width="40px" height="40px" cut="var(--cut-slot)" />
                <span className="subj-row__main">
                  <span className="subj-row__title">
                    <SkeletonLine width={row.title} />
                    <SkeletonLine width="60%" className="skeleton-nw" />
                  </span>
                  <span className="subj-row__sub subj-skel__sub">
                    <SkeletonLine width={row.sub} />
                    {row.extra.map((w) => (
                      <SkeletonLine key={w} width={w} className="skeleton-nw" />
                    ))}
                  </span>
                </span>
                <span className="subj-row__step">
                  <span className="subj-row__step-k">Étape courante</span>
                  <SkeletonBlock className="sgl" width="22px" height="22px" />
                  <span className="subj-row__step-l">
                    <SkeletonLine width={row.step} />
                  </span>
                  <small>
                    <SkeletonLine width="7ch" />
                  </small>
                </span>
                <span className="subj-row__last">
                  <SkeletonPill width="var(--plate-height)" />
                  <SkeletonLine width="10ch" inline />
                </span>
                <span className="subj-row__runs">
                  <b className="num">
                    <SkeletonLine width="1.6ch" />
                  </b>
                  <span>runs</span>
                </span>
              </div>
            </li>
          ))}
        </ul>
        <details className="meta subj-closed">
          <summary className="meta__summary">
            Clos{' '}
            <span className="meta__count num">
              <SkeletonLine width="1ch" inline />
            </span>
          </summary>
        </details>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Palette Ctrl+K (D142)                                                                                        */
/* ------------------------------------------------------------------------------------------------------------ */

export interface PaletteSkeletonGroupProps {
  label: string;
  /** `action` : case de 32 px et étiquette ; `run` : pastille de statut et heure. */
  kind: 'action' | 'run';
  /** Largeurs en % de la ligne de titre et de la seconde ligne, une paire par ligne. */
  rows: Array<[number, number]>;
  /** Largeur de l'étiquette de droite d'une ligne `action`. */
  tag?: string;
}

/** Groupe de la palette en attente : titre vrai, compte en barre, lignes de résultats en squelette. */
export function PaletteSkeletonGroup({ label, kind, rows, tag = '6rem' }: PaletteSkeletonGroupProps) {
  return (
    <div className="palette__group" aria-hidden="true">
      <div cmdk-group-heading="">
        <span className="palette__heading">
          {label}
          <span className="palette__count num">
            <SkeletonLine width="1ch" inline />
          </span>
        </span>
      </div>
      <div>
        {rows.map(([title, meta], i) => (
          <div key={i} className="palette__item" cmdk-item="">
            {kind === 'action' ? (
              <SkeletonBlock width="var(--space-6)" height="var(--space-6)" cut="6px" />
            ) : (
              <span className="palette__badge">
                <SkeletonPill width="5rem" />
              </span>
            )}
            <span className="palette__main">
              <span className="palette__label">
                <SkeletonLine width={`${title}%`} />
              </span>
              <span className="palette__meta">
                <SkeletonLine width={`${meta}%`} />
              </span>
            </span>
            {kind === 'action' ? (
              <SkeletonPill width={tag} />
            ) : (
              <span className="palette__aside">
                <SkeletonLine width="11ch" />
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export const PALETTE_SKELETON_ROWS = {
  actions: [[34, 72], [42, 80], [38, 64], [48, 76]] as Array<[number, number]>,
  subjects: [[30, 40], [44, 52], [40, 50]] as Array<[number, number]>,
  runs: [[36, 60], [44, 64], [52, 62], [42, 70], [34, 50]] as Array<[number, number]>,
};
