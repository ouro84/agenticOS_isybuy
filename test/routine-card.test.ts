// Cartes de routines sans bande d'accent (#101, D179) : un losange de 8 px et un mot à droite du compte à rebours.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { routineMarker, runningNow } from '../web/src/routineMarker.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');
const css = bare(readFileSync(join(WEB, 'actions.css'), 'utf8'));
const tsx = readFileSync(join(WEB, 'components', 'RoutineCard.tsx'), 'utf8');

/** Corps de la première règle dont le sélecteur est exactement `sel`. */
function rule(sel: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() === sel) return m[2];
  }
  return '';
}

describe('routineMarker', () => {
  it('rien quand la carte n’est ni la prochaine ni en cours', () => {
    assert.equal(routineMarker({ soon: false, running: false }), null);
  });
  it('« Prochain » en sarcelle', () => {
    assert.deepEqual(routineMarker({ soon: true, running: false }), { word: 'Prochain', tone: 'teal' });
  });
  it('« En cours » en bleu', () => {
    assert.deepEqual(routineMarker({ soon: false, running: true }), { word: 'En cours', tone: 'running' });
  });
  it('en cours l’emporte sur prochain : un seul mot', () => {
    assert.deepEqual(routineMarker({ soon: true, running: true }), { word: 'En cours', tone: 'running' });
  });
});

describe('cartes de routines : CSS (D179)', () => {
  it('plus de bande de 3 px sur [data-soon] ni [data-live=\'running\']', () => {
    assert.equal(rule(".sched__card[data-soon]"), '');
    assert.equal(rule(".sched__card[data-live='running']"), '');
    assert.doesNotMatch(css, /\.sched__card[^{}]*\{[^{}]*inset 0 3px/);
    assert.doesNotMatch(css, /\.sched__card[^{}]*(::before|border-left)/);
  });
  it('le voyant est un losange de 8 px', () => {
    const b = rule('.sched__flag::before');
    assert.match(b, /width:\s*var\(--lamp-size\)/);
    assert.match(b, /height:\s*var\(--lamp-size\)/);
    assert.match(b, /clip-path:\s*polygon\(50% 0, 100% 50%, 50% 100%, 0 50%\)/);
  });
  it('« En cours » lit --color-status-en-cours', () => {
    assert.match(rule('.sched__flag--running'), /--color-status-en-cours/);
  });
  it('le voyant reste à droite même seul dans la tête (carte en cours, sans compte à rebours)', () => {
    assert.match(rule('.sched__flag'), /margin-left:\s*auto/);
  });
  it('« Prochain » est sarcelle', () => {
    assert.match(rule('.sched__flag--teal'), /--color-accent-strong/);
  });
});

describe('RoutineCard', () => {
  it('rend le voyant par routineMarker', () => {
    assert.match(tsx, /routineMarker\(/);
    assert.match(tsx, /sched__flag/);
  });
});

describe('runningNow (revue finale #101, point 2)', () => {
  it('une tâche du Planificateur en cours sans run AgenticOS compte comme en cours', () => {
    assert.equal(runningNow(false, 'Running'), true);
  });
  it('un run en cours compte, quel que soit l’état planifié', () => {
    assert.equal(runningNow(true, 'Ready'), true);
    assert.equal(runningNow(true, undefined), true);
  });
  it('ni run ni tâche en cours : faux', () => {
    assert.equal(runningNow(false, 'Ready'), false);
    assert.equal(runningNow(false, undefined), false);
  });
  it('la carte passe cette valeur au voyant et à la tête', () => {
    assert.match(tsx, /runningNow\(/);
    assert.doesNotMatch(tsx, /routineMarker\(\{ soon, running: live !== null \}\)/);
  });
});
