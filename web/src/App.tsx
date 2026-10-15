import { ErrorBanner } from './components/ErrorBanner.tsx';
import { Link } from './components/Link.tsx';
import { RunDetailView } from './components/RunDetailView.tsx';
import { RunList } from './components/RunList.tsx';
import { homePath, useRoute } from './routes.ts';

export function App() {
  const route = useRoute();
  switch (route.name) {
    case 'home':
      return <RunList />;
    case 'run':
      return <RunDetailView key={route.id} id={route.id} />;
    default:
      return (
        <main className="page">
          <ErrorBanner title="Page introuvable." />
          <p className="state">
            <Link to={homePath()}>Retour à l’historique</Link>
          </p>
        </main>
      );
  }
}
