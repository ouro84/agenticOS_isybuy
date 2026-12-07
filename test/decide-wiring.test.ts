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
  it('monte DecideProvider (le lot en cours survit à un changement d\'écran) ; plus d\'écran Décider à part (ADR-0058)', () => {
    assert.match(app, /<DecideProvider>/);
    assert.ok(!/case 'decide':/.test(app));
    assert.ok(!app.includes('DecideView'));
  });
});

describe('DecideView, filtre « À décider » de Runs (ADR-0058)', () => {
  const view = read('components/DecideView.tsx');
  const runs = read('components/HistoryView.tsx');
  it('reçoit le lien profond de l’écran Runs, sans lire l’adresse ni l’évènement de navigation elle-même', () => {
    assert.ok(!view.includes('agenticos:navigate'));
    assert.ok(!/NAV_EVENT/.test(view));
    assert.ok(!/location\.search/.test(view));
    assert.match(view, /export function DecideView\(\{ wanted, onWantedHandled \}: Props\)/);
    assert.match(view, /onWantedHandled\(\);/);
  });
  it('n’est plus un écran : ni <main> ni <h1>, une ligne de compte qui prend le focus', () => {
    assert.ok(!/<main\b/.test(view));
    assert.ok(!/<h1\b/.test(view));
    assert.match(view, /className="decide__count"/);
  });
  it('l’écran Runs la monte sous le filtre « À décider », avec ?run= lu par runFromSearch', () => {
    assert.match(runs, /applied\.decide \? \(\s*<DecideView wanted=\{wanted\} onWantedHandled=\{onWantedHandled\} \/>/);
    assert.match(runs, /runFromSearch\(location\.search\)/);
  });
  it('file vide : on le fête et on renvoie vers les CR à relire (filtre Non lus)', () => {
    assert.match(view, /Plus rien n’attend une décision\./);
    assert.match(view, /historyPath\('\?unread=1'\)/);
    assert.match(view, /Voir les CR à relire/);
  });
  it('l’id d’action en police mono a quitté la ligne et le volet', () => {
    const item = read('components/DecideItem.tsx');
    assert.ok(!/<span className="mono"> · \{action\}<\/span>/.test(item));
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
  it('« Ce qui bloque » résume la file en une ligne et mène à /decider (ADR-0058)', () => {
    const today = read('components/TodayView.tsx');
    assert.match(today, /\{decisions\.title\}/);
    assert.match(today, /<Link to=\{decidePath\(\)\}[^>]*>\s*Décider/);
  });
  it('« À relire » ne liste plus aucune décision : la file reste dans « Ce qui bloque »', () => {
    const inbox = read('components/HomeInbox.tsx');
    assert.ok(!inbox.includes('CR à répondre'));
    assert.ok(!inbox.includes('Propositions à valider'));
    assert.ok(!/decidePath\(\)/.test(inbox));
  });
});
