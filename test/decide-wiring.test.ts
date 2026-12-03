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
  it('onglets Aujourd’hui, Dashboard, puis « Décider », avant « Run en direct » (#48)', () => {
    const today = header.indexOf('Aujourd’hui</span>');
    const home = header.indexOf('Dashboard</span>');
    const decide = header.indexOf('Décider</span>');
    const run = header.indexOf('nav__long');
    assert.ok(today > 0 && home > today && decide > home && run > decide);
  });
  it('compteurs dans l\'ordre : en cours, à décider, à relire, pannes', () => {
    const order = ['label="en cours"', 'label="à décider"', 'label="à relire"', 'label="pannes 24 h"'].map((s) => header.indexOf(s));
    assert.ok(order.every((i) => i > 0), `libellés : ${order.join(',')}`);
    assert.deepEqual([...order].sort((a, b) => a - b), order);
  });
  it('« à relire » exclut la file (rereadOutsideQueue) ; « à décider » vaut le total de la file', () => {
    assert.match(header, /rereadOutsideQueue\(/);
    assert.match(header, /decide\.data\?\.total|queue\?\.total/);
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
