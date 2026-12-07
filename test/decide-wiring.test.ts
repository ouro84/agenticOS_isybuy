// Branchements de la file « À décider » (#41, lot H) : ce que les composants doivent porter, lu dans les sources
// (les .tsx ne s'importent pas sous node). Le comportement des routes est dans routes-decide.test.ts.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (file: string): string => readFileSync(join(WEB, file), 'utf8');

describe('App', () => {
  const app = read('App.tsx');
  it('monte DecideProvider (le lot en cours survit à un changement d\'écran) et la route decide', () => {
    assert.match(app, /<DecideProvider>/);
    assert.match(app, /case 'decide':\s*\n\s*return <DecideView/);
  });
});

describe('DecideView', () => {
  const view = read('components/DecideView.tsx');
  it('lit la route, sans doublon de l\'évènement de navigation ni de location.search', () => {
    assert.ok(!view.includes('agenticos:navigate'));
    assert.ok(!/NAV_EVENT/.test(view));
    assert.ok(!/location\.search/.test(view));
    assert.match(view, /useRoute\(\)/);
  });
});

describe('Header', () => {
  const header = read('components/Header.tsx');
  it('quatre onglets dans l’ordre : Accueil, Lancer, Runs, Sujets ; plus de « Décider » ni de « Run en direct » (ADR-0058)', () => {
    const order = ['Accueil</span>', 'Lancer</span>', 'Runs</span>', 'Sujets</span>'].map((s) => header.indexOf(s));
    assert.ok(order.every((i) => i > 0), `onglets : ${order.join(',')}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    for (const gone of ['Décider</span>', 'Dashboard</span>', 'Historique</span>', 'en direct', 'Aujourd’hui</span>']) {
      assert.ok(!header.includes(gone), gone);
    }
  });
  it('pastilles de l’onglet Runs : en cours puis à décider ; « à décider » vaut le total de la file', () => {
    const running = header.indexOf('data-status="EN_COURS"');
    const decide = header.indexOf('data-status="A_VALIDER"');
    assert.ok(running > header.indexOf('Runs</span>') && decide > running);
    assert.match(header, /useDecide\(\)\.state\.data\?\.total/);
    assert.match(header, /runsTabLabel\(/);
  });
  it('« à relire » et « pannes 24 h » ont quitté la barre (ils vivent sur l’Accueil)', () => {
    assert.ok(!header.includes('rereadOutsideQueue'));
    assert.ok(!header.includes('pannes 24 h'));
  });
});

describe('accueil', () => {
  it('le voyant devient « À décider » et mène à /decider', () => {
    const ann = read('components/HomeAnnunciator.tsx');
    assert.match(ann, /label="À décider"/);
    assert.ok(!/label="À valider"/.test(ann));
    assert.match(ann, /decidePath\(\)/);
  });
  it('« À relire » cède les cases de décision à une ligne « à décider »', () => {
    const inbox = read('components/HomeInbox.tsx');
    assert.ok(!inbox.includes('CR à répondre'));
    assert.ok(!inbox.includes('Propositions à valider'));
    assert.match(inbox, /à décider/);
    assert.match(inbox, /decidePath\(\)/);
  });
});
