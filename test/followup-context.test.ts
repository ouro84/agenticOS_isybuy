// Bloc injecté `contexte_sujets: suivis` (#159, ADR-0057) : même bloc que `actifs`, suivi des suivis ouverts ou en attente.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { activeSubjectsBlock, followupSubjectsBlock, MAX_ACTIVE_BLOCK_BYTES } from '../src/subjects/active-context.ts';
import { recordReleves, referenceMondays } from '../src/subjects/followup.ts';

const NOW = new Date('2026-12-22T10:00:00Z');
const MEP = '2026-12-02';
let dir: string;
before(() => { dir = mkdtempSync(path.join(tmpdir(), 'agenticos-followup-ctx-')); });
after(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); subject('panier'); });

function subject(id: string): void {
  mkdirSync(path.join(dir, id), { recursive: true });
  writeFileSync(path.join(dir, id, 'sujet.yaml'), `${JSON.stringify({ titre: `Sujet ${id}`, parcours: 'produit', statut: 'actif' })}\n`);
}
const week = (debut: string) => ({ debut, sessions: 5, utilisateurs: 1, part: 1, clients: 1, gestes: [], qualite: null });
const opening = (extra: Record<string, unknown> = {}) => ({
  sujet: 'panier', version: { id: '10234', nom: 'IDT 2026.12', mep: MEP }, perimetre: { pages: ['app/a.php'], gestes: ['Supprimer'], source: 'x' },
  reference: referenceMondays(MEP).map(week), semaines: [week('2026-12-07')], ...extra,
});

describe('followupSubjectsBlock', () => {
  it('sans suivi : identique au bloc actifs', () => {
    assert.equal(followupSubjectsBlock(null, dir, NOW), activeSubjectsBlock(null, dir));
    assert.equal(followupSubjectsBlock('panier', dir, NOW), activeSubjectsBlock('panier', dir));
  });
  it('suivi ouvert : préfixe du bloc actifs, puis ses lignes', async () => {
    await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir });
    const block = followupSubjectsBlock(null, dir, NOW)!;
    assert.ok(block.startsWith(activeSubjectsBlock(null, dir)!));
    for (const fragment of ['suivi : version 10234, IDT 2026.12, MEP 2026-12-02', 'pages : app/a.php', 'gestes : Supprimer',
      'référence : 2026-10-05 à 2026-11-29 (8 semaines)', 'semaines relevées : 2026-12-07', 'prochaine semaine attendue : 2026-12-14']) {
      assert.ok(block.includes(fragment), fragment);
    }
    assert.ok(!block.includes('cloture demandee'));
  });
  it('clôture demandée et attente affichées ; suivi clos absent', async () => {
    await recordReleves([opening(), { sujet: 'panier', version: { id: '2', nom: 'v2', mep: MEP }, attente: 'Quel écran ?' }], { runId: 'r1', now: NOW, scope: null, dir });
    const { requestClose } = await import('../src/subjects/followup.ts');
    await requestClose('panier', '10234', NOW, { dir });
    const block = followupSubjectsBlock('panier', dir, NOW)!;
    assert.match(block, /cloture demandee : 2026-12-22/);
    assert.match(block, /en attente de périmètre — Quel écran \?/);
    await recordReleves([{ sujet: 'panier', version: { id: '10234', nom: 'x', mep: MEP }, bilan: { verdict: 'succes', texte: 'ok' } }], { runId: 'r2', now: NOW, scope: null, dir });
    assert.ok(!followupSubjectsBlock('panier', dir, NOW)!.includes('version 10234'));
  });
  it('texte forgé nettoyé : une ligne, « et » retirés', async () => {
    await recordReleves([opening({ perimetre: { pages: ['«a»  b'], gestes: [] } })], { runId: 'r1', now: NOW, scope: null, dir });
    const block = followupSubjectsBlock('panier', dir, NOW)!;
    assert.ok(block.includes('pages : "a" b'));
  });
  it('plafond de 16 Ko pour le bloc entier', async () => {
    for (let i = 0; i < 12; i++) subject(`s${i}`);
    for (let i = 0; i < 12; i++) {
      const entries = Array.from({ length: 8 }, (_, j) => opening({ sujet: `s${i}`, version: { id: String(100 + j), nom: 'v', mep: MEP }, perimetre: { pages: Array(10).fill('p'.repeat(200)), gestes: Array(10).fill('g'.repeat(80)) } }));
      await recordReleves(entries, { runId: 'r1', now: NOW, scope: null, dir });
    }
    const block = followupSubjectsBlock(null, dir, NOW)!;
    assert.ok(Buffer.byteLength(block, 'utf8') <= MAX_ACTIVE_BLOCK_BYTES);
    assert.match(block, /tronqué/);
  });
});
