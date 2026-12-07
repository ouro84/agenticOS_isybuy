/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Barre haute et bandeau des problèmes serveur (ADR-0058, #131) : le bandeau parle en langage de PO, ne s'ouvre que sur
// ce qui bloque un geste et jamais sur l'Accueil ; l'onglet Runs dit en entier ce que disent ses pastilles.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { HealthError } from '../web/src/api.ts';
import { bannerErrors, issueView, showsIssueBanner, splitIssues } from '../web/src/health.ts';
import { runsTabLabel } from '../web/src/topbarModel.ts';

const at = '2026-12-07T10:13:00.000Z';
const err = (id: string, over: Partial<HealthError> = {}): HealthError => ({ id, message: `message brut de ${id}`, at, ...over });

describe('issueView : une phrase de PO par erreur', () => {
  it('connecteur coupé : bloque, nommé, sans nom d’outil ni chemin', () => {
    const view = issueView(err('connecteur:outlook', { message: 'Connecteur Outlook coupé : mcp__claude_ai_Microsoft_365__outlook_email_search introuvable', fix: 'Reconnecter…', level: 'error' }));
    assert.equal(view.blocking, true);
    assert.equal(view.headline, 'Outlook est déconnecté.');
    assert.equal(view.effect, 'Les actions qui passent par Outlook ne peuvent pas tourner.');
    assert.ok(!/mcp__|[A-Z]:\\|\//.test(view.headline + view.effect));
  });
  it('connecteur inconnu : nom capitalisé tiré de l’id', () => {
    assert.equal(issueView(err('connecteur:slack')).headline, 'Slack est déconnecté.');
  });
  it('serveur injoignable, claude introuvable, login perdu, lancement raté : bloquent', () => {
    const down = bannerErrors([], at)[0];
    for (const error of [down, err('claude'), err('login'), err('launch:x'), err('answers:x')]) {
      assert.equal(issueView(error).blocking, true, error.id);
    }
  });
  it('démarrage lent, planificateur, persona, sonde ancienne, orphelin, index : à surveiller', () => {
    const ids = ['claude-lent', 'planificateur', 'persona:x', 'connecteurs:ancienne', 'connecteurs:sonde', 'orphelin:x', 'marks:x', 'search:x', 'events:x', 'cloud-routine:x', 'config:x', 'autonomie', 'autre'];
    for (const id of ids) assert.equal(issueView(err(id)).blocking, false, id);
  });
  it('un avertissement ne bloque jamais, même sur un id qui bloque en erreur', () => {
    assert.equal(issueView(err('login', { level: 'warning' })).blocking, false);
    assert.equal(issueView(err('connecteur:jira', { level: 'warning' })).blocking, false);
  });
  it('chaque phrase finit par un point et ne reprend pas le message brut', () => {
    for (const id of ['serveur', 'sante', 'claude', 'login', 'claude-lent', 'connecteur:notion', 'connecteurs:jamais', 'launch:x', 'orphelin:x', 'autre']) {
      const view = issueView(err(id));
      assert.match(view.headline, /\.$/, id);
      assert.match(view.effect, /\.$/, id);
      assert.ok(!view.headline.includes('message brut'), id);
    }
  });
});

describe('splitIssues et showsIssueBanner', () => {
  const errors = [err('claude-lent', { level: 'warning' }), err('planificateur'), err('connecteur:outlook')];
  it('sépare ce qui bloque des points à surveiller, dans l’ordre du serveur', () => {
    const split = splitIssues(errors);
    assert.deepEqual(split.blocking.map((v) => v.error.id), ['connecteur:outlook']);
    assert.deepEqual(split.watch.map((v) => v.error.id), ['claude-lent', 'planificateur']);
  });
  it('bandeau : seulement si un problème bloque, et jamais sur l’Accueil', () => {
    assert.equal(showsIssueBanner(splitIssues(errors), false), true);
    assert.equal(showsIssueBanner(splitIssues(errors), true), false);
    assert.equal(showsIssueBanner(splitIssues(errors.slice(0, 2)), false), false, 'points à surveiller seuls : pas de bandeau');
    assert.equal(showsIssueBanner(splitIssues([]), false), false);
  });
});

describe('ServerIssues : replié par défaut, détail technique déplié seulement', () => {
  const tsx = readFileSync(join(import.meta.dirname, '..', 'web', 'src', 'components', 'ServerIssues.tsx'), 'utf8');
  it('un <details> sans attribut open, résumé par la phrase de PO', () => {
    assert.match(tsx, /<details className="regerr health__panel">/);
    assert.match(tsx, /<summary className="health__line">/);
    assert.match(tsx, /first\.headline/);
    assert.match(tsx, /Comment réparer/);
  });
  it('le message brut (healthMessage) ne sort que dans le détail technique', () => {
    const summary = tsx.slice(tsx.indexOf('<summary'), tsx.indexOf('</summary>'));
    assert.ok(!summary.includes('healthMessage'));
    assert.match(tsx, /Détail technique/);
  });
  it('les écrans ne se taisent sur une panne réseau que si le bandeau est affiché (pas sur l’Accueil)', () => {
    assert.match(tsx, /setServerUnreachable\(down && !onHome\)/);
  });
});

describe('runsTabLabel : nom accessible de l’onglet Runs', () => {
  it('dit les deux pastilles en entier, au singulier comme au pluriel', () => {
    assert.equal(runsTabLabel({ running: 1, toDecide: 3 }), 'Runs, 1 run en cours, 3 à décider');
    assert.equal(runsTabLabel({ running: 2, toDecide: 0 }), 'Runs, 2 runs en cours');
    assert.equal(runsTabLabel({ running: 0, toDecide: 1 }), 'Runs, 1 à décider');
  });
  it('sans rien en cours ni à décider : null (le texte « Runs » suffit)', () => {
    assert.equal(runsTabLabel({ running: 0, toDecide: 0 }), null);
  });
});
