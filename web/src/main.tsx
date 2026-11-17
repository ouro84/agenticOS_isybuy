import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './tokens.css';
import './styles.css';
import './screens.css';
import './live.css';
import './triggers.css';
import './launch.css';
import './palette.css';
import './chain.css';
import './registry.css';
import './proposals.css';

const root = document.getElementById('root');
if (!root) throw new Error('élément #root introuvable');

createRoot(root).render(
  <StrictMode>
    {/* « user » : prefers-reduced-motion retire les déplacements et les échelles, l'opacité reste. */}
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>,
);
