// Les feuilles communes passent avant App : les feuilles importées par les écrans (home.css, run.css, actions.css,
// history.css…) arrivent après elles dans la cascade et l'emportent à spécificité égale, en dev comme au build.
import './fonts.css';
import './tokens.css';
import './styles.css';
import './inbox.css';
import './live.css';
import './triggers.css';
import './launch.css';
import './palette.css';
import './chain.css';
import './registry.css';
import './proposals.css';
import './skeleton.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { applyTheme } from './theme.ts';

// Thème choisi (ou celui du système) posé sur <html> avant le premier rendu.
applyTheme();

const root = document.getElementById('root');
if (!root) throw new Error('élément #root introuvable');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
