/// <reference lib="dom" />
// Échéance d'un item d'« À décider » (#47, D323, D324, D327, maquette docs/design/agenda-rituels-47) : libellés calculés avec le
// jour local, tri du groupe brouillon côté écran, et ce que le composant et la feuille de style portent (lu dans les sources).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { DecideItem, DecideKind } from '../web/src/decideApi.ts';
import { echeanceLabel, flatten, groupQueue, localDayOf } from '../web/src/decideView.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (...parts: string[]): string => readFileSync(join(WEB, ...parts), 'utf8').replace(/\r\n/g, '\n');
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

const TODAY = '2026-12-03';

describe('echeanceLabel', () => {
  it('aujourd\'hui et demain', () => {
    assert.deepEqual(echeanceLabel('2026-12-03', TODAY), { text: 'pour aujourd\'hui', name: 'échéance : aujourd\'hui', when: 'today' });
    assert.deepEqual(echeanceLabel('2026-12-04', TODAY), { text: 'pour demain', name: 'échéance : demain', when: 'tomorrow' });
  });
  it('plus loin : jour abrégé, jour, mois abrégé ; demain à cheval sur un mois ou une année', () => {
    assert.deepEqual(echeanceLabel('2026-12-08', TODAY), { text: 'pour le mar. 8 déc.', name: 'échéance : mardi 8 décembre', when: 'future' });
    assert.equal(echeanceLabel('2027-01-01', '2026-12-31')?.when, 'tomorrow');
    assert.equal(echeanceLabel('2026-03-01', '2026-02-28')?.when, 'tomorrow');
  });
  it('passée : date, puis « passée » ; nom accessible dédié', () => {
    assert.deepEqual(echeanceLabel('2026-11-30', TODAY), { text: 'lun. 30 nov.', name: 'échéance passée : lundi 30 novembre', when: 'past' });
    assert.equal(echeanceLabel('2026-12-02', TODAY)?.when, 'past');
  });
  it('date invalide, absente ou au mauvais format : pas de puce', () => {
    for (const bad of [null, undefined, '', '2026-02-30', '2026-12-3', '2026-12-08\n', 'demain']) assert.equal(echeanceLabel(bad, TODAY), null, String(bad));
  });
  it('localDayOf : jour local du poste', () => {
    assert.equal(localDayOf(new Date(2026, 11, 3, 23, 59)), '2026-12-03');
    assert.equal(localDayOf(new Date(2026, 0, 5, 0, 1)), '2026-01-05');
  });
});

describe('groupQueue : tri du groupe brouillon', () => {
  const NOW = Date.parse('2026-11-27T12:00:00Z');
  const item = (id: string, kind: DecideKind, daysAgo: number, echeance?: string | null): DecideItem => ({
    kind, decideOn: id, waitingSince: new Date(NOW - daysAgo * 86_400_000).toISOString(), subject: null, echeance,
    run: { id, label: 'x', paramPreview: null } as unknown as DecideItem['run'],
  });
  it('à venir, sans échéance, passées ; les autres groupes gardent le plus ancien d\'abord', () => {
    const groups = groupQueue([
      item('passee', 'brouillon', 9, '2026-11-30'), item('sans-recent', 'brouillon', 1, null), item('loin', 'brouillon', 3, '2026-12-20'),
      item('jour', 'brouillon', 2, TODAY), item('sans-ancien', 'brouillon', 6), item('proche', 'brouillon', 4, '2026-12-04'),
      item('r2', 'recette', 1, '2026-12-01'), item('r1', 'recette', 5, '2026-12-30'),
    ], new Set(), TODAY);
    assert.deepEqual(flatten(groups).map((i) => i.run.id), ['r1', 'r2', 'jour', 'proche', 'loin', 'sans-ancien', 'sans-recent', 'passee']);
  });
});

describe('composant et feuille de style', () => {
  const row = read('components', 'DecideItem.tsx');
  const list = read('components', 'DecideList.tsx');
  const css = bare(read('decide.css'));
  it('la puce vient en tête de drow__meta, avant la marque automatique, avec son nom accessible', () => {
    const meta = row.indexOf('className="drow__meta"');
    const chip = row.indexOf('className="dech"');
    assert.ok(meta > 0 && chip > meta, 'puce .dech dans drow__meta');
    assert.ok(chip < row.indexOf('dkind dkind--auto', meta), 'avant la marque dkind--auto');
    assert.match(row, /data-when=/);
    assert.match(row, /dech__past/);
    // Nom accessible par texte masqué, partie visible cachée aux lecteurs d'écran (pas d'aria-label sur un span).
    assert.match(row, /<span className="visually-hidden">\{due\.name\}<\/span>\s*<span aria-hidden="true">/);
    assert.doesNotMatch(row, /className="dech"[^>]*aria-label/);
  });
  it('l\'item passé porte data-past', () => {
    assert.match(list, /data-past=/);
  });
  it('le corps déplié ajoute « , pour le » et la date en gras', () => {
    assert.match(row, /, pour le /);
  });
  it('règles de la maquette', () => {
    for (const selector of ['.dech{', ".dech[data-when='today']", ".dech[data-when='past']", '.dech__past{', '.ditem[data-past] .drow__label', '.ditem[data-past] .badge']) {
      assert.ok(css.includes(selector), selector);
    }
  });
});
