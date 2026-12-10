/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Tour guidé (#226, D520, D524, D525, D529) : neuf arrêts dans l'ordre, sans Qualité ; chaque cible existe dans le code
// du front ; chaque carte porte une phrase d'iZy et une ligne de geste ; vouvoiement.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { TOUR_STEPS, tourTarget } from '../web/src/tour/steps.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(path));
    else if (entry.name.endsWith('.tsx')) out.push(readFileSync(path, 'utf8'));
  }
  return out;
}

describe('TOUR_STEPS', () => {
  it('fait neuf arrêts, dans l’ordre de D520, sans Qualité', () => {
    assert.deepEqual(
      TOUR_STEPS.map((step) => step.id),
      ['bienvenue', 'onglets', 'bloque', 'relire', 'agenda', 'lancer', 'runs', 'sujets', 'commandes'],
    );
    assert.ok(!TOUR_STEPS.some((step) => /qualit/i.test(step.title) || step.path.startsWith('/qualite')));
  });

  it('va sur l’écran de chaque arrêt : Accueil, puis Lancer, Runs, Sujets, et retour à l’Accueil', () => {
    assert.deepEqual(
      TOUR_STEPS.map((step) => step.path),
      ['/', '/', '/', '/', '/', '/actions', '/runs', '/sujets', '/'],
    );
  });

  it('la bienvenue n’a pas de cible ; tout autre arrêt vise un `data-tour` présent dans le front', () => {
    const code = sources(WEB).join('\n');
    for (const step of TOUR_STEPS) {
      if (step.id === 'bienvenue') {
        assert.equal(step.target, null);
        continue;
      }
      assert.ok(step.target, step.id);
      assert.ok(code.includes(`data-tour="${step.target}"`), `data-tour="${step.target}" introuvable dans web/src`);
      assert.equal(tourTarget(step), `[data-tour="${step.target}"]`);
    }
  });

  it('chaque carte a un titre, une phrase d’iZy, un geste et, si la cible peut manquer, ce qui apparaîtra là', () => {
    for (const step of TOUR_STEPS) {
      for (const field of ['title', 'izy', 'geste'] as const) {
        assert.ok(step[field].trim().length > 0, `${step.id}.${field}`);
        // Espace simple avant « ; : ! ? » ou autour des guillemets : la ligne casserait là ; insécable attendue.
        assert.doesNotMatch(step[field], / [;:!?»]|« /, `${step.id}.${field} : espace simple là où une insécable est attendue`);
      }
      if (step.target) assert.ok(step.absent && step.absent.trim().length > 0, `${step.id}.absent`);
    }
  });

  it('iZy vouvoie et reste sobre : pas de tutoiement', () => {
    for (const step of TOUR_STEPS) {
      for (const text of [step.izy, step.geste, step.absent ?? '']) {
        assert.doesNotMatch(text, /\b(tu|te|ton|ta|tes|toi)\b/i, `${step.id} : « ${text} »`);
      }
    }
  });
});
