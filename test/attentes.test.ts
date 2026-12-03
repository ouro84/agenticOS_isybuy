// Analyseurs des attentes (#48, ADR-0055, D344) : bloc ```attentes et attentes.json relu. Donnée non fiable : un
// élément fautif est écarté seul.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  attentesFileContent, extractAttentes, MAX_ATTENTES, MAX_ATTENTES_BLOCK_BYTES, MAX_EXCERPT, parseAttentesFile,
} from '../src/runs/attentes.ts';

const F = '```';
const block = (data: unknown): string => `${F}attentes\n${typeof data === 'string' ? data : JSON.stringify(data)}\n${F}`;
const report = (body: string): string => `STATUT: OK — lu\n\nTexte.\n\n${body}\n`;
const item = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  source: 'Teams', titre: 'Question sur la recette', url: 'https://teams.example.com/l/message/1', depuis: '2026-12-01',
  auteur: 'Camille Martin', extrait: 'Peux-tu confirmer le périmètre ?', ...over,
});

describe('extractAttentes', () => {
  it('lit un bloc valide : clés françaises en entrée, anglaises en sortie', () => {
    const r = extractAttentes(report(block({ tronque: false, items: [item()] })));
    assert.equal(r.error, null);
    assert.deepEqual(r.attentes, {
      truncated: false,
      items: [{
        source: 'Teams', title: 'Question sur la recette', url: 'https://teams.example.com/l/message/1', since: '2026-12-01',
        author: 'Camille Martin', excerpt: 'Peux-tu confirmer le périmètre ?',
      }],
    });
  });

  it('sans bloc : absent ; deux blocs, non fermé, JSON invalide, trop gros : erreur', () => {
    const none = extractAttentes('STATUT: PANNE — rien');
    assert.equal(none.attentes, null);
    assert.equal(none.absent, true);
    const two = extractAttentes(report(`${block({ items: [item()] })}\n\n${block({ items: [item()] })}`));
    assert.equal(two.attentes, null);
    assert.match(two.error!, /2 blocs/);
    const open = extractAttentes(`STATUT: OK — x\n\n${F}attentes\n{"items":[]}\n`);
    assert.match(open.error!, /pas fermé/);
    assert.equal(open.absent, undefined);
    assert.match(extractAttentes(report(block('{"items": ['))).error!, /JSON valide/);
    const big = extractAttentes(report(block({ items: [item({ extrait: 'x'.repeat(MAX_ATTENTES_BLOCK_BYTES) })] })));
    assert.equal(big.attentes, null);
    assert.match(big.error!, /128 Ko/);
  });

  it('liste vide exploitable ; items pas un tableau → erreur ; aucun élément exploitable → erreur', () => {
    assert.deepEqual(extractAttentes(report(block({ items: [] }))).attentes, { truncated: false, items: [] });
    const notArray = extractAttentes(report(block({ items: 'x' })));
    assert.equal(notArray.attentes, null);
    assert.match(notArray.error!, /items/);
    assert.equal(extractAttentes(report(block({}))).attentes, null);
    const none = extractAttentes(report(block({ items: [item({ url: undefined }), 'texte', null] })));
    assert.equal(none.attentes, null);
    assert.match(none.error!, /Aucun élément exploitable/);
  });

  it('tronque : true reporté ; null ou absent = faux ; autre type → erreur', () => {
    assert.equal(extractAttentes(report(block({ tronque: true, items: [item()] }))).attentes?.truncated, true);
    assert.equal(extractAttentes(report(block({ tronque: null, items: [item()] }))).attentes?.truncated, false);
    assert.equal(extractAttentes(report(block({ items: [item()] }))).attentes?.truncated, false);
    const bad = extractAttentes(report(block({ tronque: 1, items: [item()] })));
    assert.equal(bad.attentes, null);
    assert.match(bad.error!, /tronque/);
  });

  it('élément sans URL (ou URL refusée), sans source ou sans titre : écarté seul', () => {
    const bad = [
      item({ url: undefined }), item({ url: '' }), item({ url: 'javascript:alert(1)' }), item({ url: 'https://u:p@x.example.com/a' }),
      item({ url: 'ftp://x.example.com/a' }), item({ url: 'https://x.example.com/a b' }), item({ source: '' }), item({ titre: 5 }),
    ];
    const r = extractAttentes(report(block({ items: [...bad, item({ url: 'https://ok.example.com/1' })] })));
    assert.deepEqual(r.attentes?.items.map((entry) => entry.url), ['https://ok.example.com/1']);
  });

  it('URL http refusée : https seulement, comme le lien de réunion', () => {
    const r = extractAttentes(report(block({ items: [item({ url: 'http://intranet.example.com/m/1' }), item({ url: 'https://intranet.example.com/m/2' })] })));
    assert.deepEqual(r.attentes?.items.map((it) => it.url), ['https://intranet.example.com/m/2']);
  });

  it('depuis invalide ou absent → null, élément gardé', () => {
    for (const depuis of ['2026-02-30', '01/12/2026', '2026-12-01T10:00:00Z', 20261201, null, undefined, '']) {
      const r = extractAttentes(report(block({ items: [item({ depuis })] })));
      assert.equal(r.attentes?.items.length, 1, String(depuis));
      assert.equal(r.attentes?.items[0]!.since, null, String(depuis));
    }
  });

  it('auteur et extrait absents → null ; extrait coupé à 160 ; une ligne, invisibles retirés', () => {
    const none = extractAttentes(report(block({ items: [item({ auteur: undefined, extrait: null })] })));
    assert.equal(none.attentes?.items[0]!.author, null);
    assert.equal(none.attentes?.items[0]!.excerpt, null);
    assert.equal(MAX_EXCERPT, 160);
    const long = extractAttentes(report(block({ items: [item({ extrait: `Ligne un\nligne deux‮​ ${'y'.repeat(400)}` })] })));
    const excerpt = long.attentes!.items[0]!.excerpt!;
    assert.equal(excerpt.length, 160);
    assert.ok(excerpt.startsWith('Ligne un ligne deux'));
    assert.ok(!/[\n‮​]/.test(excerpt));
  });

  it('source coupée à 24, titre à 120, auteur à 60', () => {
    const r = extractAttentes(report(block({ items: [item({ source: 's'.repeat(80), titre: 't'.repeat(300), auteur: 'a'.repeat(200) })] })));
    const entry = r.attentes!.items[0]!;
    assert.deepEqual([entry.source.length, entry.title.length, entry.author!.length], [24, 120, 60]);
  });

  it('doublons d’URL retirés (premier gardé)', () => {
    const r = extractAttentes(report(block({ items: [item({ titre: 'A' }), item({ titre: 'B' }), item({ titre: 'C', url: 'https://x.example.com/c' })] })));
    assert.deepEqual(r.attentes?.items.map((entry) => entry.title), ['A', 'C']);
  });

  it('tri : le plus ancien d’abord, sans date en dernier, ordre du fournisseur à date égale', () => {
    const items = [
      item({ titre: 'sans-1', url: 'https://x.example.com/1', depuis: null }),
      item({ titre: 'recent', url: 'https://x.example.com/2', depuis: '2026-12-03' }),
      item({ titre: 'egal-a', url: 'https://x.example.com/3', depuis: '2026-12-01' }),
      item({ titre: 'ancien', url: 'https://x.example.com/4', depuis: '2026-11-20' }),
      item({ titre: 'egal-b', url: 'https://x.example.com/5', depuis: '2026-12-01' }),
      item({ titre: 'sans-2', url: 'https://x.example.com/6', depuis: 'faux' }),
    ];
    const r = extractAttentes(report(block({ items })));
    assert.deepEqual(r.attentes?.items.map((entry) => entry.title), ['ancien', 'egal-a', 'egal-b', 'recent', 'sans-1', 'sans-2']);
  });

  it('50 éléments acceptés ; au-delà, les 50 premiers sont gardés et la liste est tronquée', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => item({ titre: `t${i}`, url: `https://x.example.com/p${i}` }));
    assert.equal(MAX_ATTENTES, 50);
    const ok = extractAttentes(report(block({ items: many(50) })));
    assert.equal(ok.attentes?.items.length, 50);
    assert.equal(ok.attentes?.truncated, false);
    const over = extractAttentes(report(block({ items: many(51) })));
    assert.equal(over.attentes?.items.length, 50);
    assert.equal(over.attentes?.truncated, true);
    assert.ok(!over.attentes!.items.some((entry) => entry.title === 't50'));
  });
});

describe('parseAttentesFile', () => {
  const file = (over: Record<string, unknown> = {}) => ({
    schemaVersion: 1, truncated: false,
    items: [{ source: 'Teams', title: 'Question', url: 'https://x.example.com/1', since: '2026-12-01', author: 'Camille', excerpt: 'Extrait' }],
    ...over,
  });

  it('relit un fichier valide ; aller-retour avec attentesFileContent', () => {
    const parsed = parseAttentesFile(file());
    assert.deepEqual(parsed, { truncated: false, items: file().items });
    const attentes = extractAttentes(report(block({ tronque: true, items: [item()] }))).attentes!;
    const content = attentesFileContent(attentes);
    assert.equal(content.schemaVersion, 1);
    assert.deepEqual(parseAttentesFile(JSON.parse(JSON.stringify(content))), attentes);
  });

  it('schemaVersion faux ou absent, pas un objet, truncated non booléen, items non tableau → null', () => {
    assert.equal(parseAttentesFile(file({ schemaVersion: 2 })), null);
    assert.equal(parseAttentesFile(file({ schemaVersion: undefined })), null);
    for (const raw of [null, undefined, 'x', 3, [], [file()]]) assert.equal(parseAttentesFile(raw), null);
    assert.equal(parseAttentesFile(file({ truncated: 'oui' })), null);
    assert.equal(parseAttentesFile(file({ items: {} })), null);
  });

  it('revalide chaque élément : sans URL ou URL à identifiants écartés, date fausse → null, extrait recoupé, plafond 50', () => {
    const base = file().items[0]!;
    const parsed = parseAttentesFile(file({
      items: [
        { ...base, url: undefined }, { ...base, url: 'https://u:p@x.example.com/a' },
        { ...base, url: 'https://x.example.com/ok', since: '2026-02-30', excerpt: 'z'.repeat(500) },
      ],
    }));
    assert.equal(parsed?.items.length, 1);
    assert.equal(parsed?.items[0]!.since, null);
    assert.equal(parsed?.items[0]!.excerpt?.length, 160);
    const many = Array.from({ length: 51 }, (_, i) => ({ ...base, url: `https://x.example.com/${i}` }));
    const over = parseAttentesFile(file({ items: many }));
    assert.equal(over?.items.length, 50);
    assert.equal(over?.truncated, true);
  });
});
