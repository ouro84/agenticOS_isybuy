/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Commandes de préférences de la palette (#82, ADR-0035) : « Tenue de Noël » n’existe qu’en saison, son libellé suit la préférence.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCommands, decideCommand, liveCommand, matchCommands, qualityActionCommands, qualityCommand, screenCommands } from '../web/src/palette.ts';
import type { PaletteCommand, ThemeState } from '../web/src/palette.ts';
import { DEFAULT_PREFS } from '../web/src/prefs.ts';
import type { BubbleLevel, Prefs } from '../web/src/prefs.ts';

function recorder() {
  const calls: Array<['sound', boolean] | ['bubbles', BubbleLevel] | ['season', boolean]> = [];
  return {
    calls,
    actions: {
      setSound: (actif: boolean) => calls.push(['sound', actif]),
      setBubbles: (level: BubbleLevel) => calls.push(['bubbles', level]),
      setSeason: (saison: boolean) => calls.push(['season', saison]),
      setAvatar: () => undefined,
    },
  };
}

const prefs = (saison: boolean): Prefs => ({ ...DEFAULT_PREFS, saison });
const theme: ThemeState = { choice: 'dark', scheme: 'dark', setTheme: () => undefined };
const find = (list: PaletteCommand[]): PaletteCommand | undefined => list.find((command) => command.id === 'cmd:saison');

describe('cmd:saison (#82)', () => {
  it('hors saison : aucune commande, que `inSeason` soit absent ou faux, quelle que soit la préférence', () => {
    const { actions } = recorder();
    for (const saison of [true, false]) {
      assert.equal(find(buildCommands(prefs(saison), actions)), undefined);
      assert.equal(find(buildCommands(prefs(saison), actions, theme)), undefined);
      assert.equal(find(buildCommands(prefs(saison), actions, theme, false)), undefined);
    }
  });

  it('en saison, tenue active : « Ranger la tenue de Noël », méta, mots-clés, pas « actuel »', () => {
    const { actions } = recorder();
    const command = find(buildCommands(prefs(true), actions, undefined, true));
    assert.ok(command);
    assert.equal(command.label, 'Ranger la tenue de Noël');
    assert.equal(command.meta, 'iZy porte sa tenue de Noël · jusqu’au 31 décembre');
    assert.equal(command.keywords, 'noel bonnet neige saison tenue fetes');
    assert.equal(command.current, false);
  });

  it('en saison, tenue rangée : « Mettre la tenue de Noël » et sa méta', () => {
    const { actions } = recorder();
    const command = find(buildCommands(prefs(false), actions, undefined, true));
    assert.ok(command);
    assert.equal(command.label, 'Mettre la tenue de Noël');
    assert.equal(command.meta, 'La tenue de Noël est rangée');
    assert.equal(command.current, false);
  });

  it('`run` appelle setSeason avec l’inverse de la préférence, et rien d’autre', () => {
    const active = recorder();
    find(buildCommands(prefs(true), active.actions, undefined, true))?.run();
    assert.deepEqual(active.calls, [['season', false]]);
    const rangee = recorder();
    find(buildCommands(prefs(false), rangee.actions, undefined, true))?.run();
    assert.deepEqual(rangee.calls, [['season', true]]);
  });

  it('se place après cmd:son, avant les bulles ; les commandes existantes gardent leur ordre', () => {
    const { actions } = recorder();
    const sans = buildCommands(prefs(true), actions, theme).map((command) => command.id);
    const avec = buildCommands(prefs(true), actions, theme, true).map((command) => command.id);
    assert.equal(avec[0], 'cmd:son');
    assert.equal(avec[1], 'cmd:saison');
    assert.deepEqual(avec.filter((id) => id !== 'cmd:saison'), sans);
  });

  it('la recherche la retrouve par « noel », « bonnet », « neige », « fêtes » et « saison »', () => {
    const { actions } = recorder();
    const list = buildCommands(prefs(true), actions, theme, true);
    for (const query of ['noel', 'Noël', 'bonnet', 'neige', 'fêtes', 'saison', 'tenue noel']) {
      assert.ok(
        matchCommands(list, query).some((command) => command.id === 'cmd:saison'),
        `« ${query} » devrait retrouver cmd:saison`,
      );
    }
    assert.deepEqual(matchCommands(list, 'noel').map((command) => command.id), ['cmd:saison']);
  });

  it('la recherche ne la retrouve pas hors saison', () => {
    const { actions } = recorder();
    const list = buildCommands(prefs(true), actions, theme, false);
    assert.deepEqual(matchCommands(list, 'noel'), []);
  });
});

describe('entrées des quatre onglets (ADR-0059)', () => {
  it('Accueil, Lancer, Runs, Sujets, dans l’ordre de la barre, vers leurs routes', () => {
    const commands = screenCommands();
    assert.deepEqual(commands.map((c) => c.label), ['Accueil', 'Lancer', 'Runs', 'Sujets']);
    assert.deepEqual(commands.map((c) => c.path), ['/', '/actions', '/runs', '/sujets']);
  });
  it('les anciens noms retrouvent leur écran : « dashboard », « historique », « actions »', () => {
    const commands = screenCommands();
    assert.deepEqual(matchCommands(commands, 'dashboard').map((c) => c.label), ['Accueil']);
    assert.deepEqual(matchCommands(commands, 'historique').map((c) => c.label), ['Runs']);
    assert.deepEqual(matchCommands(commands, 'actions').map((c) => c.label), ['Lancer']);
  });
});

describe('entrée « À décider » (#41, ADR-0038)', () => {
  it('existe, mène au filtre « À décider » de Runs (ADR-0059) et se trouve par « décider », « à décider » ou « file »', () => {
    const command = decideCommand(3);
    assert.equal(command.id, 'cmd:decide');
    assert.equal(command.label, 'À décider');
    assert.equal(command.path, '/runs?view=a-decider');
    for (const query of ['décider', 'decider', 'à décider', 'file']) assert.equal(matchCommands([command], query).length, 1, query);
  });

  it('la deuxième ligne dit le compte de la file, au singulier comme au pluriel, ou qu\'elle est vide', () => {
    assert.match(decideCommand(3).meta, /3 éléments/);
    assert.match(decideCommand(1).meta, /1 élément(?!s)/);
    assert.match(decideCommand(0).meta, /rien/i);
    assert.match(decideCommand(null).meta, /file/i);
    assert.match(decideCommand(null).meta, /attendent votre décision/);
    assert.ok(!/t’attendent/.test(decideCommand(null).meta));
  });
});

describe('entrée « Run en cours » (#41, D225, ADR-0059)', () => {
  it('mène au run en cours et se trouve par « run », « direct » ou « en cours »', () => {
    const command = liveCommand('2026-11-27T08-00-00-a');
    assert.equal(command.id, 'cmd:live');
    assert.equal(command.label, 'Run en cours');
    assert.equal(command.path, '/runs/2026-11-27T08-00-00-a');
    for (const query of ['run', 'direct', 'en cours']) assert.equal(matchCommands([command], query).length, 1, query);
  });

  it('sans run en cours : dit qu\'aucun ne tourne et ne mène nulle part', () => {
    const command = liveCommand(null);
    assert.equal(command.path, null);
    assert.match(command.meta, /aucun run/i);
  });
});

describe('entrées vers la qualité (#42, lot 10)', () => {
  const actions = [
    { id: 'digest', label: 'Digest du jour', provider: 'agentpo', params: [] },
    { id: 'recette', label: 'Préparer une recette', provider: 'agentpo', params: [] },
  ] as unknown as Parameters<typeof qualityActionCommands>[0];

  it('« Qualité » : commande de l’écran, route /qualite', () => {
    const command = qualityCommand();
    assert.equal(command.id, 'cmd:quality');
    assert.equal(command.label, 'Qualité');
    assert.equal(command.path, '/qualite');
    assert.deepEqual(matchCommands([command], 'qual').map((c) => c.id), ['cmd:quality']);
    assert.deepEqual(matchCommands([command], 'qualité').map((c) => c.id), ['cmd:quality']);
  });

  it('« qual » + un nom d’action propose la qualité de cette action', () => {
    const hits = qualityActionCommands(actions, 'qual digest');
    assert.deepEqual(hits.map((c) => [c.id, c.label, c.path]), [['cmd:quality:digest', 'Qualité · Digest du jour', '/qualite?action=digest']]);
    assert.equal(qualityActionCommands(actions, 'qualité recette')[0]?.path, '/qualite?action=recette');
  });

  it('rien sans « qual », ni avec « qual » seul', () => {
    assert.deepEqual(qualityActionCommands(actions, 'digest'), []);
    assert.deepEqual(qualityActionCommands(actions, 'qual'), []);
    assert.deepEqual(qualityActionCommands(actions, ''), []);
    assert.deepEqual(qualityActionCommands(actions, 'qual inconnue'), []);
  });
});

describe('cmd:tour (#226, D522)', () => {
  it('sans `startTour` : aucune commande « Tour guidé »', () => {
    const { actions } = recorder();
    assert.equal(buildCommands(prefs(true), actions).find((command) => command.id === 'cmd:tour'), undefined);
  });

  it('avec `startTour` : « Tour guidé », retrouvée par « visite » ou « aide », et la lance', () => {
    let started = 0;
    const { actions } = recorder();
    const list = buildCommands(prefs(true), { ...actions, startTour: () => (started += 1) }, theme);
    const tour = list.find((command) => command.id === 'cmd:tour');
    assert.ok(tour);
    assert.equal(tour.label, 'Tour guidé');
    assert.equal(tour.current, false);
    for (const query of ['tour', 'visite', 'aide', 'decouvrir']) {
      assert.ok(matchCommands(list, query).some((command) => command.id === 'cmd:tour'), query);
    }
    tour.run();
    assert.equal(started, 1);
  });
});
