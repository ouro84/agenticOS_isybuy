// Modèle de l'avis de mise à jour du dashboard (#225, D531, D534 à D538) : pastille de la barre haute, lignes du panneau.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { depotDetail, depotHeadline, pillOf, panelTitle, shortSha, checkedLine, updateCommand } from '../web/src/updateModel.ts';
import type { UpdateDepot, UpdateView } from '../web/src/updateModel.ts';
import { buildCommands } from '../web/src/palette.ts';

const OLD = 'a1b2c3d4e5f6'.padEnd(40, '0');
const NEW = 'f6e5d4c3b2a1'.padEnd(40, '0');

function depot(over: Partial<UpdateDepot> = {}): UpdateDepot {
  return {
    nom: 'iZy OS', etat: 'disponible', amont: 'origin/main', commitInstalle: OLD, commitDistant: NEW, enRetard: 3, enAvance: 0,
    nbModifications: 0, fetchErreur: null, attente: null, entrees: [], migrations: [], ...over,
  };
}
function view(over: Partial<UpdateView> = {}): UpdateView {
  return {
    etat: 'disponible', migration: false, depots: [depot()], verifieLe: '2026-12-10T08:00:00.000Z', essaiLe: '2026-12-10T08:00:05.000Z',
    enCours: false, phrase: 'Lis %USERPROFILE%\\izy\\izy-os\\INSTALL.md en entier, puis suis-le pas à pas.', ...over,
  };
}

describe('pillOf (D534, D537, D538)', () => {
  it('éteinte quand rien n’est à faire, avis coupé ou pas encore lu', () => {
    for (const etat of ['a-jour', 'coupe', 'inconnu'] as const) assert.equal(pillOf(view({ etat })), null, etat);
    assert.equal(pillOf(null), null);
  });
  it('calme pour une mise à jour sans migration, alerte avec migration', () => {
    assert.deepEqual(pillOf(view()), { tone: 'calme', label: 'Mise à jour', title: 'Mise à jour disponible : iZy OS' });
    assert.equal(pillOf(view({ migration: true }))!.tone, 'migration');
    assert.match(pillOf(view({ migration: true }))!.title, /migration annoncée/);
  });
  it('redémarrage en attente', () => {
    const pill = pillOf(view({ etat: 'redemarrage', depots: [depot({ etat: 'redemarrage', enRetard: 0 })] }));
    assert.deepEqual(pill, { tone: 'calme', label: 'Redémarrage', title: 'Mise à jour tirée, redémarrage en attente' });
  });
  it('servie mais pas terminée : à finir, pas « redémarrage »', () => {
    const finir = view({ etat: 'redemarrage', migration: true, depots: [depot({ etat: 'redemarrage', enRetard: 0, attente: 'finir' })] });
    assert.deepEqual(pillOf(finir), { tone: 'migration', label: 'À finir', title: 'Mise à jour servie, pas terminée ; migration annoncée' });
    assert.equal(panelTitle(finir), 'Mise à jour à finir');
    assert.equal(depotHeadline(finir.depots[0]!), 'Servie, pas terminée');
    assert.match(depotDetail(finir.depots[0]!)[0]!, /sert la nouvelle version/);
  });
  it('nomme les dépôts concernés', () => {
    const pill = pillOf(view({ depots: [depot({ etat: 'a-jour', enRetard: 0 }), depot({ nom: 'AgentPO' })] }));
    assert.equal(pill!.title, 'Mise à jour disponible : AgentPO');
  });
});

describe('panneau', () => {
  it('titres', () => {
    assert.equal(panelTitle(view()), 'Mise à jour disponible');
    assert.equal(panelTitle(view({ etat: 'redemarrage', depots: [depot({ etat: 'redemarrage', attente: 'redemarrer' })] })), 'Redémarrage en attente');
    assert.equal(panelTitle(view({ etat: 'a-jour' })), 'Tout est à jour');
    assert.equal(panelTitle(view({ etat: 'inconnu' })), 'Pas encore vérifié');
    assert.equal(panelTitle(view({ etat: 'coupe' })), 'Avis de mise à jour coupé');
  });
  it('commit court', () => {
    assert.equal(shortSha(OLD), 'a1b2c3d');
    assert.equal(shortSha(null), '—');
  });
  it('ligne de tête d’un dépôt selon son état', () => {
    assert.equal(depotHeadline(depot()), '3 commits à tirer');
    assert.equal(depotHeadline(depot({ enRetard: 1 })), '1 commit à tirer');
    assert.equal(depotHeadline(depot({ etat: 'a-jour', enRetard: 0 })), 'À jour');
    assert.equal(depotHeadline(depot({ etat: 'redemarrage', enRetard: 0 })), 'Tirée, pas encore servie');
    assert.equal(depotHeadline(depot({ etat: 'en-avance', enAvance: 2 })), 'En avance sur l’amont');
    assert.equal(depotHeadline(depot({ etat: 'sans-amont' })), 'Branche sans amont');
    assert.equal(depotHeadline(depot({ etat: 'pas-un-clone' })), 'Pas un clone git');
    assert.equal(depotHeadline(depot({ etat: 'illisible' })), 'Dépôt illisible');
  });
  it('détails : modifications locales, cas sans avis, fetch en échec (D535, D537)', () => {
    assert.deepEqual(depotDetail(depot()), []);
    assert.deepEqual(depotDetail(depot({ nbModifications: 2 })), ['2 modifications locales : la procédure s’arrêtera pour demander quoi en faire.']);
    assert.deepEqual(depotDetail(depot({ etat: 'en-avance', enAvance: 2 })), ['Des commits locaux que l’amont n’a pas (dossier de développement) : pas d’avis.']);
    assert.deepEqual(depotDetail(depot({ etat: 'redemarrage' })), ['La procédure de mise à jour finit les migrations, puis redémarre le serveur.']);
    assert.deepEqual(depotDetail(depot({ fetchErreur: 'Could not resolve host: github.com' })), ['Dernier essai en échec : Could not resolve host: github.com']);
  });
  it('dernière vérification', () => {
    const now = Date.parse('2026-12-10T08:30:00.000Z');
    assert.equal(checkedLine(view(), now), 'Vérifié il y a 30 min');
    assert.equal(checkedLine(view({ verifieLe: null }), now), 'Jamais vérifié');
    assert.equal(checkedLine(view({ enCours: true }), now), 'Vérification en cours…');
  });
});

describe('commande de palette (D536)', () => {
  it('« Vérifier les mises à jour » appelle l’action', () => {
    let called = 0;
    const command = updateCommand(() => { called += 1; });
    assert.equal(command.id, 'cmd:mise-a-jour');
    assert.equal(command.label, 'Vérifier les mises à jour');
    assert.match(command.keywords, /version/);
    command.run();
    assert.equal(called, 1);
  });
  it('rangée dans les réglages de la palette quand l’action est fournie', () => {
    const base = { setSound: () => undefined, setBubbles: () => undefined, setSeason: () => undefined, setAvatar: () => undefined };
    const prefs = { son: { actif: false } } as never;
    assert.equal(buildCommands(prefs, base).some((command) => command.id === 'cmd:mise-a-jour'), false);
    assert.equal(buildCommands(prefs, { ...base, checkUpdates: () => undefined }).some((command) => command.id === 'cmd:mise-a-jour'), true);
  });
});
