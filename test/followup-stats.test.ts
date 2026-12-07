// Écarts d'affichage d'un suivi (#159, ADR-0057) : fonction pure, depuis les chiffres rangés.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeEcarts } from '../src/subjects/followup-stats.ts';
import { followedMondays, referenceMondays } from '../src/subjects/followup.ts';
import type { Livraison, Week } from '../src/subjects/followup.ts';

const MEP = '2026-12-02';
const w = (debut: string, sessions: number, extra: Partial<Week> = {}): Week => ({ debut, sessions, utilisateurs: null, part: null, clients: null, gestes: [], qualite: null, ...extra });
function livraison(refSessions: number, followed: number[], extra: Partial<Livraison> = {}, weekExtra: Partial<Week> = {}): Livraison {
  return {
    version: { id: '1', nom: 'v', mep: MEP }, ouvertLe: '2026-12-10T10:00:00.000Z', perimetre: { pages: ['a'], gestes: ['Supprimer'], source: null },
    reference: referenceMondays(MEP).map((d) => w(d, refSessions, weekExtra)), semaines: followed.map((s, i) => w(followedMondays(MEP)[i], s, weekExtra)),
    autresLivraisons: [], resume: null, dernierReleve: null, runs: [], attente: null, clotureDemandeeLe: null, bilan: null, ...extra,
  };
}

describe('computeEcarts', () => {
  it('attente : null', () => {
    assert.equal(computeEcarts(livraison(1, [], { perimetre: null, reference: [] })), null);
  });
  it('tendance : none sous 2 semaines, good / bad / flat au seuil de 10 %', () => {
    assert.equal(computeEcarts(livraison(100, [200]))!.tendance, 'none');
    assert.equal(computeEcarts(livraison(100, [120, 130]))!.tendance, 'good');
    assert.equal(computeEcarts(livraison(100, [80, 85]))!.tendance, 'bad');
    assert.equal(computeEcarts(livraison(100, [105, 108]))!.tendance, 'flat');
  });
  it('figure des sessions : moyennes, écarts au dernier, à la référence, à la précédente', () => {
    const { sessions } = computeEcarts(livraison(100, [110, 150]))!;
    assert.deepEqual(sessions, { ref: 100, depuisMep: 130, pct: 30, dernier: 150, dernierVsRefPct: 50, dernierVsPrecPct: 36.4 });
  });
  it('référence nulle : pourcentages null', () => {
    const { sessions } = computeEcarts(livraison(0, [10, 20]))!;
    assert.equal(sessions.pct, null);
    assert.equal(sessions.dernierVsRefPct, null);
  });
  it('part en points ; utilisateurs null ignorés', () => {
    const e = computeEcarts(livraison(1, [1, 1], {}, { part: 2 }))!;
    assert.equal(e.part.ptsDepuisMep, 0);
    assert.equal(e.utilisateurs.ref, null);
    const l = livraison(1, [1, 1]);
    l.semaines[1] = { ...l.semaines[1], part: 5 };
    l.reference[7] = { ...l.reference[7], part: 3 };
    const p = computeEcarts(l)!.part;
    assert.equal(p.dernierVsRefPts, 2);
  });
  it('part d’écran à deux décimales : une page peu vue ne tombe pas à 0 (#131)', () => {
    const l = livraison(1, [1, 1]);
    l.reference = l.reference.map((x, i) => ({ ...x, part: [0.03, 0.02, 0.02, 0.02, 0.02, 0.03, 0.04, 0.04][i]! }));
    l.semaines = l.semaines.map((x) => ({ ...x, part: 0.01 }));
    const p = computeEcarts(l)!.part;
    assert.equal(p.ref, 0.03);
    assert.equal(p.dernier, 0.01);
    assert.equal(p.dernierVsRefPts, -0.02);
    assert.equal(p.ptsDepuisMep, -0.02);
    assert.equal(p.dernierVsPrecPts, 0);
  });
  it('qualité : null sans donnée, sinon moyennes avant et après', () => {
    assert.equal(computeEcarts(livraison(1, [1]))!.qualite, null);
    const q = { erreurs: 2, frustration: 4, chargement_p75_ms: 1000 };
    const e = computeEcarts(livraison(1, [1, 1], {}, { qualite: q }))!;
    assert.deepEqual(e.qualite!.erreurs, { ref: 2, apres: 2, pct: 0 });
  });
  it('gestes : périmètre d\'abord, nouveaux ensuite, séries de 8 + 12 avec null', () => {
    const l = livraison(1, [1, 1]);
    l.reference = l.reference.map((x) => ({ ...x, gestes: [{ nom: 'Supprimer', sessions: 10 }] }));
    l.semaines = l.semaines.map((x) => ({ ...x, gestes: [{ nom: 'Supprimer', sessions: 20 }, { nom: 'Exporter', sessions: 4 }] }));
    const { gestes } = computeEcarts(l)!;
    assert.deepEqual(gestes.map((g) => [g.nom, g.spec, g.ref, g.apres, g.pct, g.nouveau]), [['Supprimer', true, 10, 20, 100, false], ['Exporter', false, 0, 4, null, true]]);
    assert.equal(gestes[0].serie.length, 20);
    assert.equal(gestes[0].serie[19], null);
    assert.equal(gestes[0].serie[8], 20);
  });
  it('geste masqué ou absent d’une semaine relevée : null dans la série, ignoré par les moyennes (M7)', () => {
    const l = livraison(1, [1, 1, 1]);
    l.reference = l.reference.map((x, i) => ({ ...x, gestes: i < 2 ? [{ nom: 'Supprimer', sessions: 10 }] : i < 4 ? [{ nom: 'Supprimer', sessions: null }] : [] }));
    l.semaines = l.semaines.map((x, i) => ({ ...x, gestes: i === 0 ? [{ nom: 'Supprimer', sessions: 30 }] : i === 1 ? [{ nom: 'Supprimer', sessions: null }] : [] }));
    const supprimer = computeEcarts(l)!.gestes[0];
    assert.deepEqual(supprimer.serie.slice(0, 5), [10, 10, null, null, null]);
    assert.deepEqual(supprimer.serie.slice(8, 12), [30, null, null, null]);
    assert.equal(supprimer.ref, 10, 'moyenne des seules semaines chiffrées, pas tirée vers 0');
    assert.equal(supprimer.apres, 30);
    assert.equal(supprimer.pct, 200);
  });
});
