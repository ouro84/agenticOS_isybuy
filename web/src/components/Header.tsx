import { useInbox } from '../inbox.tsx';
import { historyPath, homePath, useRoute } from '../routes.ts';
import { Link } from './Link.tsx';

/** Marque + navigation Boîte (avec son compteur) / Historique. Le compteur suit la même source que l'écran de la boîte. */
export function Header() {
  const route = useRoute();
  const { state } = useInbox();
  const unread = state.data?.total ?? 0;
  const inInbox = route.name === 'home';
  const inHistory = route.name === 'history';

  return (
    <header className="topbar">
      <div className="topbar__inner">
        <Link to={homePath()} className="brand">
          <span className="brand__mark" aria-hidden="true" />
          AgenticOS
        </Link>
        <nav className="nav" aria-label="Navigation principale">
          <Link to={homePath()} className="nav__link" current={inInbox}>
            Boîte
            {unread > 0 ? (
              <span className="nav__count num" aria-label={`${unread} non lu${unread > 1 ? 's' : ''}`}>
                {unread}
              </span>
            ) : null}
          </Link>
          <Link to={historyPath()} className="nav__link" current={inHistory}>
            Historique
          </Link>
        </nav>
      </div>
    </header>
  );
}
