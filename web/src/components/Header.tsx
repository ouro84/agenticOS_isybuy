import { useInbox } from '../inbox.tsx';
import { Izy } from '../izy/Izy.tsx';
import { actionsPath, historyPath, homePath, useRoute } from '../routes.ts';
import { PaletteButton } from './CommandPalette.tsx';
import { Link } from './Link.tsx';

/**
 * Bandeau laque (DESIGN.md) : iZy et la marque, les onglets Boîte (avec son compteur laiton) / Actions / Historique,
 * et le bouton de la palette Ctrl+K. Le compteur suit la même source que l'écran de la boîte.
 * iZy (lot G) est un bouton à part, devant le nom : sa mine suit l'état du système, il parle dans une bulle et
 * ouvre son menu au clic ; « AgenticOS » reste le lien vers la boîte.
 */
export function Header() {
  const route = useRoute();
  const { state } = useInbox();
  const unread = state.data?.total ?? 0;
  const inInbox = route.name === 'home';
  const inActions = route.name === 'actions' || route.name === 'action';
  const inHistory = route.name === 'history';

  return (
    <header className="topbar">
      <div className="topbar__inner">
        <div className="brand">
          <Izy />
          <Link to={homePath()} className="brand__name">
            AgenticOS
          </Link>
        </div>
        <div className="topbar__tools">
          <nav className="nav" aria-label="Navigation principale">
            <Link to={homePath()} className="nav__link" current={inInbox}>
              Boîte
              {unread > 0 ? (
                <span className="nav__count num" aria-label={`${unread} non lu${unread > 1 ? 's' : ''}`}>
                  {unread}
                </span>
              ) : null}
            </Link>
            <Link to={actionsPath()} className="nav__link" current={inActions}>
              Actions
            </Link>
            <Link to={historyPath()} className="nav__link" current={inHistory}>
              Historique
            </Link>
          </nav>
          <PaletteButton />
        </div>
      </div>
    </header>
  );
}
