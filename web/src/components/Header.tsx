import { useInbox } from '../inbox.tsx';
import { IzyFace } from '../izy/IzyFace.tsx';
import { actionsPath, historyPath, homePath, useRoute } from '../routes.ts';
import { PaletteButton } from './CommandPalette.tsx';
import { Link } from './Link.tsx';

/**
 * Bandeau laque (DESIGN.md) : iZy et la marque, les onglets Boîte (avec son compteur laiton) / Actions / Historique,
 * et le bouton de la palette Ctrl+K. Le compteur suit la même source que l'écran de la boîte.
 * iZy est ici immobile, en mine neutre ; le lot G le remplace par le composant vivant.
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
        <Link to={homePath()} className="brand">
          <IzyFace expression="neutre" tone="shell" className="brand__izy" />
          AgenticOS
        </Link>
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
