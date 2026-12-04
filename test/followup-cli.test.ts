// `agenticos sujet suivi clore` (#159, ADR-0057) : codes de sortie comme `sujet marquer`, rien d'écrit au refus.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { recordReleves, referenceMondays } from '../src/subjects/followup.ts';

const cli = path.resolve('src/cli.ts');
const MEP = '2026-09-02';
let dir: string;
const run = (...args: string[]) => spawnSync(process.execPath, [cli, 'sujet', 'suivi', ...args], {
  encoding: 'utf8', env: { ...process.env, AGENTICOS_SUBJECTS_DIR: dir, AGENTICOS_LOCK_DIR: dir },
});
const week = (debut: string) => ({ debut, sessions: 1, utilisateurs: 1, part: 1, clients: 1, gestes: [], qualite: null });

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'agenticos-followup-cli-'));
  mkdirSync(path.join(dir, 'panier'));
  writeFileSync(path.join(dir, 'panier', 'sujet.yaml'), 'titre: Panier\nparcours: produit\nstatut: actif\n');
  await recordReleves([{ sujet: 'panier', version: { id: '10234', nom: 'v', mep: MEP }, perimetre: { pages: ['a'], gestes: [] }, reference: referenceMondays(MEP).map(week), semaines: [] },
    { sujet: 'panier', version: { id: '20', nom: 'en attente', mep: MEP }, attente: 'Quel écran ?' }],
    { runId: 'r1', now: new Date('2026-12-04T10:00:00Z'), scope: null, dir });
});
after(() => rmSync(dir, { recursive: true, force: true }));

describe('sujet suivi clore', () => {
  it('refus (2) sans rien écrire : suivi absent, sujet inconnu, version invalide, usage', () => {
    const before = readFileSync(path.join(dir, 'panier', 'suivi.json'), 'utf8');
    for (const args of [['clore', '--', 'panier', '999'], ['clore', '--', 'inconnu', '1'], ['clore', '--', 'panier', 'abc'], ['clore', 'panier'], ['autre']]) {
      const r = run(...args);
      assert.equal(r.status, 2, args.join(' '));
    }
    assert.match(run('clore', '--', 'panier', '999').stderr, /Clôture impossible : /);
    assert.equal(readFileSync(path.join(dir, 'panier', 'suivi.json'), 'utf8'), before);
    assert.equal(existsSync(path.join(dir, 'inconnu')), false);
  });
  it('refus (2) d\'un suivi en attente (périmètre nul), sans rien écrire', () => {
    const before = readFileSync(path.join(dir, 'panier', 'suivi.json'), 'utf8');
    const r = run('clore', '--', 'panier', '20');
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /Clôture impossible : .*en attente/);
    assert.equal(readFileSync(path.join(dir, 'panier', 'suivi.json'), 'utf8'), before);
  });
  it('demande posée (0), puis refus d\'un suivi clos', () => {
    const r = run('clore', '--', 'panier', '10234');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^Clôture demandée : panier 10234/);
    assert.ok(JSON.parse(readFileSync(path.join(dir, 'panier', 'suivi.json'), 'utf8')).livraisons['10234'].clotureDemandeeLe);
  });
});
