import { MotionConfig } from 'motion/react';
import { useEffect, useLayoutEffect } from 'react';
import { ActionFormView } from './components/ActionFormView.tsx';
import { ActionsView } from './components/ActionsView.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import { CreateSubject } from './components/CreateSubject.tsx';
import { DecideView } from './components/DecideView.tsx';
import { ErrorBanner } from './components/ErrorBanner.tsx';
import { Header } from './components/Header.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { TodayView } from './components/TodayView.tsx';
import { Link } from './components/Link.tsx';
import { QualityView } from './components/QualityView.tsx';
import { RunDetailView } from './components/RunDetailView.tsx';
import { ServerIssues } from './components/ServerIssues.tsx';
import { FollowupScreen } from './components/FollowupScreen.tsx';
import { SubjectView } from './components/SubjectView.tsx';
import { SubjectsView } from './components/SubjectsView.tsx';
import { Toasts } from './finish/Toasts.tsx';
import { installSoundUnlock } from './finish/sound.ts';
import { useActions } from './hooks.ts';
import { DecideProvider } from './decide.tsx';
import { InboxProvider } from './inbox.tsx';
import { setCreateSubjectOpen, useCreateSubjectOpen } from './palette.ts';
import { homePath, navigate, replaceRoute, requestTitleFocus, subjectPath, useRoute } from './routes.ts';

function Screen() {
  const route = useRoute();
  switch (route.name) {
    case 'home':
      return <TodayView />;
    case 'redirect':
      return <Redirect to={route.to} />;
    case 'decide':
      return <DecideView />;
    case 'quality':
      return <QualityView key={route.action ?? ''} openAction={route.action} />;
    case 'runs':
      return <HistoryView />;
    case 'run':
      return <RunDetailView key={route.id} id={route.id} />;
    case 'actions':
      return <ActionsView />;
    case 'action':
      return <ActionFormView key={route.id} id={route.id} />;
    case 'subjects':
      return <SubjectsView />;
    case 'subject':
      return <SubjectView key={route.id} id={route.id} />;
    case 'subject-followup':
      return <FollowupScreen key={route.id} id={route.id} version={route.version} />;
    default:
      return (
        <main className="page">
          <ErrorBanner title="Page introuvable." />
          <p className="state">
            <Link to={homePath()}>Retour à l’accueil</Link>
          </p>
        </main>
      );
  }
}

/**
 * Ancienne adresse (`/dashboard`, `/historique`, ADR-0058) : l'URL est remplacée avant la peinture, sans entrée
 * d'historique en plus ; le retour arrière ne repasse donc jamais par elle.
 */
function Redirect({ to }: { to: string }) {
  useLayoutEffect(() => replaceRoute(to), [to]);
  return null;
}

/**
 * Dialogue « Nouveau sujet » (#38), monté une fois : le bouton de `/sujets` et la palette l'ouvrent par le magasin de palette.ts.
 * Le sujet créé s'ouvre, et le focus passe au titre de sa page.
 */
function CreateSubjectHost() {
  const open = useCreateSubjectOpen();
  const { data, reload } = useActions();
  return (
    <CreateSubject
      open={open}
      onOpenChange={setCreateSubjectOpen}
      journeys={data ? (data.journeys ?? []) : null}
      onJourneysStale={reload}
      onCreated={(id) => {
        requestTitleFocus();
        navigate(subjectPath(id));
      }}
    />
  );
}

export function App() {
  // Le contexte audio naît au premier geste dans l'onglet (politique d'autoplay).
  useEffect(() => installSoundUnlock(), []);
  // Le rendu Markdown du CR est un morceau à part (RunDetailView) : on le précharge dès que le navigateur souffle,
  // pour qu'il soit en cache avant la première ouverture d'un CR.
  useEffect(() => {
    const preload = (): void => void import('./components/Markdown.tsx');
    if (typeof requestIdleCallback === 'function') {
      const handle = requestIdleCallback(preload, { timeout: 5000 });
      return () => cancelIdleCallback(handle);
    }
    const timer = setTimeout(preload, 2000);
    return () => clearTimeout(timer);
  }, []);
  return (
    // « user » : sous prefers-reduced-motion, Motion retire déplacements et échelles (glisser, tamponner) ; l'opacité reste.
    <MotionConfig reducedMotion="user">
      <InboxProvider>
        <DecideProvider>
          <Header />
          <ServerIssues />
          <Screen />
          <CommandPalette />
          <CreateSubjectHost />
          <Toasts />
        </DecideProvider>
      </InboxProvider>
    </MotionConfig>
  );
}
