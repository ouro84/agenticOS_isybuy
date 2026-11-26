// Gabarits des écrans de détail (#78, ADR-0036, lot 5) : sujet, formulaire de lancement, aperçu, étapes, transcript.
// Chaque gabarit pose les primitives dans les vraies classes de mise en page de l'écran (liste dans
// `skeletons/detailTemplates.ts`, comparée au CSS par un test). Ce qui ne dépend pas de l'API reste écrit tel quel.
// Maquettes validées : C:\dev\maquettes-m7\78\ (sujet, run, apercu, secondaires).

import type { CSSProperties, ReactNode } from 'react';
import { SkeletonBlock, SkeletonLine, SkeletonPill, SkeletonWrap } from '../Skeleton.tsx';
import { Panel } from '../Hud.tsx';
import { Legend } from '../SubjectTimeline.tsx';
import { ChevronLeftIcon } from '../SubjectIcons.tsx';
import { TRANSCRIPT_LINES, transcriptWidth } from '../../skeletons/detailTemplates.ts';

const CUT_BTN = 'var(--cut-btn)';

/** Primitive locale (absente de Skeleton.tsx) : losange de la frise et des groupes, un carré tourné de 45 degrés. */
function SkeletonDiamond({ size, scale }: { size: string; scale: number }) {
  const style = { '--w': size, '--h': size, '--cut': '0px', transform: `rotate(45deg) scale(${scale})` } as CSSProperties;
  return <span className="skeleton skeleton-block" style={style} aria-hidden="true" />;
}

/** En-tête de zone : le titre est fixe, le compteur et l'unité attendent l'API. */
function ZoneHead({ title, unit }: { title: string; unit: string }) {
  return (
    <header className="zone-head">
      <h2 className="zone-head__title">{title}</h2>
      <span className="zone-head__count">
        <b className="num">
          <SkeletonLine width="1.1ch" inline />
        </b>
        <span className="zone-head__unit">
          <SkeletonLine width={unit} inline />
        </span>
      </span>
    </header>
  );
}

/** Une étape du parcours : losange, libellé, état. */
function Station({ label, selected }: { label: string; selected: boolean }) {
  return (
    <div className="tl-st" aria-selected={selected ? 'true' : undefined}>
      <span className="tl-st__mark">
        <SkeletonDiamond size="26px" scale={0.72} />
      </span>
      <span className="tl-st__label">
        <SkeletonLine width={label} inline />
      </span>
      <span className="tl-st__state">
        <SkeletonLine width="5ch" inline />
      </span>
    </div>
  );
}

function DocRow({ name, folder }: { name: string; folder: string }) {
  return (
    <li className="doc">
      <SkeletonBlock width="32px" height="32px" cut="var(--cut-slot)" />
      <span className="doc__main">
        <span className="doc__name mono">
          <SkeletonLine width={name} />
        </span>
        <span className="doc__sub">
          <SkeletonBlock width="34px" height="20px" cut="4px" />
          <SkeletonLine width={folder} inline />
        </span>
      </span>
      <span className="doc__run">
        <SkeletonPill width="var(--plate-height)" />
        <SkeletonLine width="19ch" inline />
      </span>
      <span className="doc__actions">
        <SkeletonBlock width="40px" height="32px" cut={CUT_BTN} />
        <SkeletonBlock width="40px" height="32px" cut={CUT_BTN} />
      </span>
    </li>
  );
}

function DocGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="docs-group">
      <header className="docs-group__head">
        <SkeletonDiamond size="22px" scale={0.75} />
        <h3 className="docs-group__title">
          <SkeletonLine width={title} />
        </h3>
        <span className="docs-group__state">
          <SkeletonLine width="4ch" inline />
        </span>
        <span className="docs-group__count">
          <SkeletonLine width="8ch" inline />
        </span>
      </header>
      <ul className="docs-list">{children}</ul>
    </section>
  );
}

/** Page d'un sujet : bandeau (titre, méta, liens, étape suivante), parcours (frise, détail), documents. */
export function SubjectSkeleton() {
  return (
    <>
      <Panel raised tick="accent" className="subj-band">
        <div>
          <nav>
            <ol className="crumbs">
              <li>
                <a>
                  <ChevronLeftIcon />
                  Sujets
                </a>
              </li>
            </ol>
          </nav>
          <h1 className="subj-head__title">
            <SkeletonWrap chars={26} />
          </h1>
          <p className="subj-head__meta">
            <SkeletonWrap chars={56} />
          </p>
          <ul className="subj-chips">
            <li>
              <SkeletonBlock width="150px" height="32px" cut={CUT_BTN} />
            </li>
            <li>
              <SkeletonBlock width="122px" height="32px" cut={CUT_BTN} />
            </li>
          </ul>
        </div>
        <section className="nx">
          <h2 className="nx__title">
            <SkeletonLine width="13ch" />
          </h2>
          <p className="nx__step">
            <SkeletonBlock width="26px" height="26px" />
            <span className="nx__name">
              <SkeletonLine width="8ch" inline />
            </span>
            <SkeletonPill width="70px" />
          </p>
          <p className="nx__why">
            <SkeletonLine width="92%" />
          </p>
          <div className="nx__acts">
            <SkeletonBlock width="170px" height="40px" cut={CUT_BTN} />
          </div>
          <p className="nx__hint">
            <SkeletonWrap chars={90} />
          </p>
        </section>
      </Panel>

      <Panel tick="accent">
        <ZoneHead title="Parcours" unit="12ch" />
        <Legend />
        <div className="tl">
          <div className="tl__scroll">
            <div className="tl__track">
              <div className="tl__stations">
                {['7ch', '11ch', '9ch', '7ch', '12ch'].map((label, index) => (
                  <Station key={label + index} label={label} selected={index === 3} />
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="tl-fd">
          <div className="tl-fd__head">
            <SkeletonDiamond size="30px" scale={1} />
            <h3 className="tl-fd__label">
              <SkeletonLine width="9ch" />
            </h3>
            <div className="tl-fd__plate">
              <SkeletonPill width="70px" />
            </div>
            <p className="tl-fd__sub">
              <SkeletonWrap chars={46} />
            </p>
          </div>
          <div className="tl-fd__body">
            <p className="tl-none">
              <SkeletonLine width="min(28ch, 100%)" />
            </p>
            <div className="tl-ge">
              <SkeletonBlock width="96px" height="32px" cut={CUT_BTN} />
              <SkeletonBlock width="32px" height="32px" cut={CUT_BTN} />
            </div>
          </div>
          <div className="tl-fd__walk">
            <SkeletonBlock width="128px" height="32px" cut={CUT_BTN} />
            <SkeletonBlock width="150px" height="32px" cut={CUT_BTN} />
          </div>
        </div>
      </Panel>

      <Panel tick="accent" className="docs">
        <ZoneHead title="Documents" unit="11ch" />
        <DocGroup title="12ch">
          <DocRow name="26ch" folder="7ch" />
          <DocRow name="20ch" folder="7ch" />
        </DocGroup>
        <DocGroup title="10ch">
          <DocRow name="24ch" folder="10ch" />
        </DocGroup>
        <p className="docs-foot">
          Les fichiers s’ouvrent là où le run les a écrits, sans copie. Les étapes sans fichier ne sont pas listées : la frise les montre.
        </p>
      </Panel>
    </>
  );
}

/** Corps du panneau de lancement, sous la plaque : en-tête de l'action, fiche, un champ, pré-vol, barre du bouton. */
export function FormSkeleton() {
  return (
    <>
      <header className="ordre__head">
        <SkeletonBlock width="52px" height="52px" cut="var(--cut-slot)" />
        <div className="ordre__id">
          <h3 className="ordre__title">
            <SkeletonWrap chars={21} />
          </h3>
          <p className="ordre__slug mono">
            <SkeletonLine width="18ch" />
          </p>
        </div>
      </header>
      <p className="ordre__desc">
        <SkeletonWrap chars={140} />
      </p>
      <dl className="ordre__fiche">
        <div>
          <dt>Exécutant</dt>
          <dd>
            <SkeletonWrap chars={42} />
          </dd>
        </div>
        <div>
          <dt>Dernier résultat</dt>
          <dd>
            <span className="ordre__last">
              <SkeletonPill width="5.25rem" />
              <SkeletonLine width="17ch" inline />
            </span>
          </dd>
        </div>
      </dl>
      <div className="launchform">
        <section className="ordre__section">
          <h4 className="ordre__sub">Paramètres</h4>
          <div className="launchform__fields">
            <div className="field fieldrow">
              <div className="fieldrow__head">
                <span className="field__label fieldrow__label">
                  <SkeletonLine width="7ch" inline />
                </span>
                <span className="fieldrow__tags">
                  <span className="fieldrow__tag">
                    <SkeletonLine width="8ch" inline />
                  </span>
                  <span className="fieldrow__tag">
                    <SkeletonLine width="6ch" inline />
                  </span>
                </span>
              </div>
              <span className="input">
                <SkeletonLine width="40%" />
              </span>
              <p className="field__hint">
                <SkeletonWrap chars={25} />
              </p>
            </div>
          </div>
        </section>
        <section className="ordre__section">
          <h4 className="ordre__sub">Pré-vol</h4>
          <ul className="prevol">
            {[38, 52, 44].map((chars) => (
              <li className="prevol__item" key={chars}>
                <SkeletonBlock width="18px" height="18px" />
                <span>
                  <SkeletonWrap chars={chars} />
                </span>
              </li>
            ))}
          </ul>
        </section>
        <div className="launchform__bar">
          <div className="launchform__go">
            <SkeletonBlock width="164px" height="var(--control-height-l)" cut={CUT_BTN} />
            <p className="btn-reason launchform__note">
              <SkeletonLine width="11ch" />
            </p>
          </div>
          <SkeletonBlock width="92px" height="var(--control-height)" cut={CUT_BTN} />
          <span className="launchform__hint">
            <SkeletonLine width="28ch" inline />
          </span>
        </div>
      </div>
    </>
  );
}

/** Aperçu d'un fichier texte : un titre, des paragraphes. Le corps coupe à la hauteur visible (documents.css). */
export function PreviewSkeleton() {
  const paragraph = (key: string, chars: number) => (
    <p key={key}>
      <SkeletonWrap chars={chars} />
    </p>
  );
  return (
    <div className="prose prose--document">
      <h1>
        <SkeletonWrap chars={40} />
      </h1>
      {paragraph('a', 150)}
      <h2>
        <SkeletonLine width="11em" />
      </h2>
      {paragraph('b', 110)}
      {paragraph('c', 90)}
      <h2>
        <SkeletonLine width="9em" />
      </h2>
      {paragraph('d', 170)}
      {paragraph('e', 130)}
      <h2>
        <SkeletonLine width="10em" />
      </h2>
      {paragraph('f', 160)}
      {paragraph('g', 120)}
      {paragraph('h', 140)}
    </div>
  );
}

/** Étapes précédentes d'un run : lignes de l'enregistreur (heure, case, outil, argument, pastille). */
export function StepsSkeleton() {
  const rows = [
    ['8ch', '40%'],
    ['9ch', '62%'],
    ['7ch', '34%'],
    ['9ch', '70%'],
    ['8ch', '48%'],
    ['7ch', '58%'],
  ] as const;
  return (
    <div className="run-steps__frame">
      <ol className="run-steps">
        {rows.map(([tool, arg], index) => (
          <li className="run-step" key={index}>
            <span className="run-step__time">
              <SkeletonLine width="6ch" />
            </span>
            <SkeletonBlock width="28px" height="28px" cut="var(--cut-slot)" />
            <span className="run-step__tool">
              <SkeletonLine width={tool} />
            </span>
            <span className="run-step__arg">
              <SkeletonLine width={arg} />
            </span>
            <SkeletonPill width="3.5rem" />
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Transcript : 40 lignes de longueurs variées dans la boîte réelle, plafonnée en hauteur (`transcript--sk` coupe). */
export function TranscriptSkeleton() {
  return (
    <pre className="transcript transcript--sk">
      {Array.from({ length: TRANSCRIPT_LINES }, (_, index) => (
        <SkeletonLine key={index} width={`${transcriptWidth(index)}%`} />
      ))}
    </pre>
  );
}
