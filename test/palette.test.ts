/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Palette Ctrl+K de #79 (ADR-0034 §2 et §5) : description des actions et raccourcis « Historique ».

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseFilters, periodOf } from '../web/src/filters.ts';
import { actionDescription, historyShortcuts, matchActions, matchCommands } from '../web/src/palette.ts';
import type { ActionSummary as ActionView } from '../web/src/api.ts';

const action = (id: string, label: string, extra: Partial<ActionView> = {}): ActionView => ({
  id,
  label,
  provider: 'AgentPO',
  runner: 'claude',
  url: null,
  schedule: null,
  stateOf: null,
  params: [],
  stateRun: null,
  ...extra,
});

describe('matchActions (#79, ADR-0034 §5)', () => {
  const list = [
    action('refinement-ticket', 'Refinement d’un ticket', { description: 'Affine un ticket Jira jusqu’au Ready de la DOR.' }),
    action('audit-hygiene', 'Audit d’hygiène', { description: null }),
    action('digest', 'Digest hebdomadaire'),
    action('izy-os-sante', 'Santé du serveur', { provider: 'AgenticOS' }),
  ];

  it('sans texte : tout passe, dans l’ordre', () => {
    assert.deepEqual(matchActions(list, ''), list);
    assert.deepEqual(matchActions(list, '   '), list);
  });

  it('trouve par la description, sans accents ni casse', () => {
    assert.deepEqual(matchActions(list, 'READY').map((a) => a.id), ['refinement-ticket']);
    assert.deepEqual(matchActions(list, 'jusqu au ready').map((a) => a.id), ['refinement-ticket']);
    assert.deepEqual(matchActions(list, 'affine ticket').map((a) => a.id), ['refinement-ticket']);
  });

  it('trouve toujours par le libellé, l’id et le fournisseur, sans accents', () => {
    assert.deepEqual(matchActions(list, 'hygiene').map((a) => a.id), ['audit-hygiene']);
    assert.deepEqual(matchActions(list, 'digest').map((a) => a.id), ['digest']);
    assert.deepEqual(matchActions(list, 'izy os').map((a) => a.id), ['izy-os-sante']);
    assert.deepEqual(matchActions(list, 'agentpo').length, 3);
  });

  it('chaque mot doit se trouver quelque part : libellé et description se combinent', () => {
    assert.deepEqual(matchActions(list, 'refinement jira').map((a) => a.id), ['refinement-ticket']);
    assert.deepEqual(matchActions(list, 'digest jira'), []);
  });

  it('description absente ou nulle d’un ancien serveur : ni plantage ni « null » cherché', () => {
    assert.deepEqual(matchActions(list, 'null'), []);
    assert.deepEqual(matchActions(list, 'undefined'), []);
  });

  it('description non textuelle (donnée abîmée) : ignorée', () => {
    const broken = [action('x', 'Autre', { description: 42 as unknown as string })];
    assert.deepEqual(matchActions(broken, '42'), []);
    assert.deepEqual(matchActions(broken, 'autre').length, 1);
  });
});

describe('actionDescription (#79, seconde ligne de « Lancer »)', () => {
  it('rend la description telle quelle, bords retirés', () => {
    assert.equal(actionDescription(action('a', 'A', { description: '  Une phrase.  ' })), 'Une phrase.');
  });

  it('texte brut : du HTML ou du Markdown reste tel quel', () => {
    assert.equal(actionDescription(action('a', 'A', { description: '<script>x</script> **gras**' })), '<script>x</script> **gras**');
  });

  it('null, absente, vide ou non textuelle : null (la seconde ligne reste « fournisseur · id »)', () => {
    assert.equal(actionDescription(action('a', 'A')), null);
    assert.equal(actionDescription(action('a', 'A', { description: null })), null);
    assert.equal(actionDescription(action('a', 'A', { description: '   ' })), null);
    assert.equal(actionDescription(action('a', 'A', { description: 7 as unknown as string })), null);
  });
});

describe('historyShortcuts (#79, ADR-0034 §5)', () => {
  // Jeudi 26 novembre 2026, heure locale.
  const now = new Date(2026, 10, 26, 10, 30);
  const shortcuts = historyShortcuts(now);
  const byId = (id: string) => shortcuts.find((shortcut) => shortcut.id === id);

  it('quatre raccourcis, libellés de l’ADR, sans préfixe, dans l’ordre', () => {
    assert.deepEqual(
      shortcuts.map((shortcut) => shortcut.label),
      ['À traiter', 'Pannes des 7 derniers jours', 'CR non lus', 'En cours'],
    );
  });

  it('identifiants uniques, préfixés « history: » pour ne jamais heurter une valeur cmdk existante', () => {
    const ids = shortcuts.map((shortcut) => shortcut.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, /^history:/);
  });

  it('chaque raccourci a une méta, des mots-clés et une query string sans « ? »', () => {
    for (const shortcut of shortcuts) {
      assert.ok(shortcut.meta.length > 0, shortcut.id);
      assert.ok(shortcut.keywords.length > 0, shortcut.id);
      assert.ok(!shortcut.search.startsWith('?'), shortcut.id);
      assert.ok(shortcut.search.length > 0, shortcut.id);
    }
  });

  it('« À traiter » : group=a-traiter, relu à l’identique par parseFilters', () => {
    const filters = parseFilters(byId('history:a-traiter')!.search);
    assert.deepEqual(filters.groups, ['a-traiter']);
    assert.equal(byId('history:a-traiter')!.search, 'group=a-traiter');
  });

  it('« Pannes des 7 derniers jours » : group=pannes et période 7 jours calculée sur `now`', () => {
    const search = byId('history:pannes-7j')!.search;
    const filters = parseFilters(search);
    assert.deepEqual(filters.groups, ['pannes']);
    assert.equal(filters.from, '2026-11-20');
    assert.equal(filters.to, '');
    assert.equal(filters.last24h, false);
    assert.equal(periodOf(filters, now), '7d');
  });

  it('la période suit `now` : un autre jour donne une autre borne', () => {
    const later = historyShortcuts(new Date(2026, 11, 3, 8, 0));
    const filters = parseFilters(later.find((shortcut) => shortcut.id === 'history:pannes-7j')!.search);
    assert.equal(filters.from, '2026-11-27');
  });

  it('« CR non lus » : unread=1 ; « En cours » : group=en-cours', () => {
    assert.equal(parseFilters(byId('history:non-lus')!.search).unread, true);
    assert.equal(byId('history:non-lus')!.search, 'unread=1');
    assert.deepEqual(parseFilters(byId('history:en-cours')!.search).groups, ['en-cours']);
  });

  it('chaque raccourci ne pose que ce qu’il annonce : aucun autre filtre', () => {
    const a = parseFilters(byId('history:a-traiter')!.search);
    assert.equal(a.q, '');
    assert.equal(a.unread, false);
    assert.equal(a.from, '');
    const u = parseFilters(byId('history:non-lus')!.search);
    assert.deepEqual(u.groups, []);
    assert.equal(u.from, '');
  });

  it('la recherche de la palette les retrouve par libellé et mots-clés, sans accents', () => {
    const find = (query: string) => matchCommands(shortcuts, query).map((shortcut) => shortcut.id);
    assert.deepEqual(find('traiter'), ['history:a-traiter']);
    assert.ok(find('panne').includes('history:pannes-7j'));
    assert.ok(find('non lus').includes('history:non-lus'));
    assert.ok(find('historique').length === 4);
    assert.deepEqual(find('zzz'), []);
  });
});
