import { useRef } from 'react';
import type { RunFilters } from '../api.ts';
import { useRuns } from '../hooks.ts';
import { useDecide } from '../decide.tsx';
import { SeasonGarland } from '../izy/Garland.tsx';
import { Izy } from '../izy/Izy.tsx';
import { openPalette, shortcutHint } from '../palette.ts';
import { actionsPath, homePath, isActionsTab, isRunsTab, isSubjectsTab, runsPath, subjectsPath, useRoute } from '../routes.ts';
import { useTopbarFit } from '../topbarFit.ts';
import { runsTabLabel } from '../topbarModel.ts';
import { BrandLogo, CommandIcon, GridIcon, HomeIcon, ListIcon } from './Icons.tsx';
import { Link } from './Link.tsx';
import { FolderIcon } from './SubjectIcons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import { UpdateNotice } from './UpdateNotice.tsx';

const RUNNING: RunFilters = { status: ['EN_COURS'] };

/**
 * Barre haute (DESIGN.md, « Barre haute » ; ADR-0059, navigation à quatre onglets) : collante, 64 px, fond de page
 * translucide. De gauche à droite : marque, quatre onglets libellés (Accueil, Lancer, Runs, Sujets), la place réservée
 * `.topbar__slot` (bulle d'iZy), la pastille « Mise à jour » quand une mise à jour attend (#225), puis iZy en miniature (son menu porte le son et le thème) et « Commandes Ctrl K ». La
 * maquette posait iZy tout à droite ; il reste avant « Commandes », car sa bulle en bandeau occupe tout l'espace à sa gauche.
 * `data-route` sur la barre : l'écran courant, pour une règle propre à un écran.
 *
 * L'onglet Runs porte deux pastilles chiffrées : runs en cours (hors file d'attente, `useRuns` EN_COURS) et éléments à
 * décider (file d'ADR-0038, `useDecide`). Il reste allumé sur un run et sur « À décider » (`/runs?view=a-decider`) ; Lancer, sur la fiche
 * d'une action et sur Qualité.
 */
export function Header() {
  const route = useRoute();
  const toDecide = useDecide().state.data?.total ?? 0;
  const running = (useRuns(RUNNING).data?.items ?? []).filter((run) => !run.queued).length;
  const runsLabel = runsTabLabel({ running, toDecide });
  const hint = shortcutHint();
  // Repli au-dessus de 880 px (#158) : la barre mesure son propre débordement (fenêtre étroite, zoom).
  const innerRef = useRef<HTMLDivElement>(null);
  useTopbarFit(innerRef);

  return (
    <header className="topbar" data-route={route.name}>
      <div className="topbar__inner" ref={innerRef}>
        <Link to={homePath()} className="brand" aria-label="iZy OS, accueil">
          <BrandLogo />
          <span className="brand__name">
            iZy <b>OS</b>
          </span>
        </Link>
        <nav className="nav" aria-label="Écrans" data-tour="onglets">
          <Link to={homePath()} className="nav__link" title="Accueil" current={route.name === 'home'}>
            <HomeIcon />
            <span className="nav__text">Accueil</span>
          </Link>
          <Link to={actionsPath()} className="nav__link" title="Lancer" current={isActionsTab(route)}>
            <GridIcon />
            <span className="nav__text">Lancer</span>
          </Link>
          <Link to={runsPath()} className="nav__link" title="Runs" current={isRunsTab(route)} aria-label={runsLabel ?? undefined}>
            <ListIcon />
            <span className="nav__text">Runs</span>
            {running > 0 || toDecide > 0 ? (
              <span className="nav__pills" aria-hidden="true">
                {running > 0 ? (
                  <span className="nav__pill" data-status="EN_COURS">
                    <StatusGlyph status="EN_COURS" />
                    <b className="num">{running}</b>
                  </span>
                ) : null}
                {toDecide > 0 ? (
                  <span className="nav__pill" data-status="A_VALIDER">
                    <StatusGlyph status="A_VALIDER" />
                    <b className="num">{toDecide}</b>
                  </span>
                ) : null}
              </span>
            ) : null}
          </Link>
          <Link to={subjectsPath()} className="nav__link" title="Sujets" current={isSubjectsTab(route)}>
            <FolderIcon />
            <span className="nav__text">Sujets</span>
          </Link>
        </nav>
        <div className="topbar__slot" />
        {/* iZy avant « Commandes » : sa bulle en bandeau s'ouvre à sa gauche, dans la place réservée, sans couvrir le bouton. */}
        <div className="topbar__tools" data-tour="commandes">
          <UpdateNotice />
          <Izy />
          <button type="button" className="btn btn--sm topbar__cmd" onClick={openPalette} aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
            <CommandIcon />
            <span className="topbar__cmd-label">Commandes</span>
            <kbd className="kbd" aria-hidden="true">
              {hint.keys.join(' ')}
            </kbd>
          </button>
        </div>
      </div>
      <SeasonGarland />
    </header>
  );
}
