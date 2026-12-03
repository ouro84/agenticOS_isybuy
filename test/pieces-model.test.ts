// Modèle des pièces proposées par la collecte du contexte (#77, ADR-0053, D302) : lignes, sélection, bouton unique,
// application des résultats du serveur, bilan, regroupement par run. Câblage des composants lu dans les sources
// (les .tsx ne se chargent pas sous `node --test`).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { PendingPiece, PieceItem } from '../web/src/api.ts';
import {
  barText, collectElapsed, gestureError, gestureLabel, groupBySubject, groupCheckState, groupPendingByRun, isPending, isStaleGesture, keepChecked, mergeRows,
  outcomesOf, piecesChip, piecesUnit, planGesture, rowState, rowsOfItems, rowsOfPending, safeHref, stateLabel, subjectLabel, tally, toggleRows,
  traceSegments, traceText,
} from '../web/src/piecesModel.ts';
import type { PieceRow } from '../web/src/piecesModel.ts';

const SUBJECT_A: { id: string; title: string | null } = { id: 'a', title: 'Unifier la sélection' };
const SUBJECT_B: { id: string; title: string | null } = { id: 'b', title: null };

function item(id: string, subject = SUBJECT_A, over: Partial<PieceItem> = {}): PieceItem {
  return { id, subject, title: `Titre ${id}`, url: `https://exemple.test/${id}`, source: 'SharePoint', reason: null, state: 'a-trancher', ...over };
}
const rows = (...items: PieceItem[]): PieceRow[] => rowsOfItems(items);
const NBSP = '\u00a0';

describe('bouton unique : il dit son effet', () => {
  it('Joindre 3 · écarter 2, Joindre 3 si tout est coché, Tout écarter (5) sans coche', () => {
    assert.equal(gestureLabel(3, 2), 'Joindre 3 · écarter 2');
    assert.equal(gestureLabel(3, 0), 'Joindre 3');
    assert.equal(gestureLabel(0, 5), 'Tout écarter (5)');
  });
  it('barre : « 3 cochées » sur « 5 à trancher : les autres seront écartées »', () => {
    assert.deepEqual(barText(3, 2), { count: `3${NBSP}cochées`, detail: 'sur 5 à trancher : les autres seront écartées' });
    assert.deepEqual(barText(1, 0), { count: `1${NBSP}cochée`, detail: 'sur 1 à trancher' });
    assert.deepEqual(barText(0, 5), { count: 'Rien de coché', detail: 'sur 5 à trancher : toutes seront écartées' });
  });
});

describe('sélection : rien de coché d’avance', () => {
  const list = rows(item('p1'), item('p2'), item('p3', SUBJECT_B), item('p4', SUBJECT_A, { state: 'ajoutee' }));
  it('sans coche, tout s’écarte ; les pièces déjà tranchées ne comptent pas', () => {
    assert.deepEqual(planGesture(list, new Set()), { joindre: [], ecarter: ['p1', 'p2', 'p3'] });
  });
  it('les cochées se joignent, les autres s’écartent ; une coche sur une pièce tranchée est ignorée', () => {
    assert.deepEqual(planGesture(list, new Set(['p1', 'p4'])), { joindre: ['p1'], ecarter: ['p2', 'p3'] });
  });
  it('case de groupe : aucune, partielle, complète, ou rien à cocher', () => {
    const a = groupBySubject(list)[0]!.rows;
    assert.equal(groupCheckState(a, new Set()), 'none');
    assert.equal(groupCheckState(a, new Set(['p1'])), 'some');
    assert.equal(groupCheckState(a, new Set(['p1', 'p2'])), 'all');
    assert.equal(groupCheckState(rows(item('x', SUBJECT_A, { state: 'ecartee' })), new Set()), 'empty');
  });
  it('cocher un groupe coche ses pièces à trancher seulement ; recliquer décoche', () => {
    const a = groupBySubject(list)[0]!.rows;
    const all = toggleRows(a, new Set());
    assert.deepEqual([...all].sort(), ['p1', 'p2']);
    assert.equal(toggleRows(a, all).size, 0);
  });
  it('une coche ne survit pas à la décision de sa pièce', () => {
    assert.deepEqual([...keepChecked(list, new Set(['p1', 'p4', 'absente']))], ['p1']);
  });
});

describe('regroupement par sujet', () => {
  it('un groupe par sujet, dans l’ordre de première apparition', () => {
    const groups = groupBySubject(rows(item('1', SUBJECT_B), item('2', SUBJECT_A), item('3', SUBJECT_B)));
    assert.deepEqual(groups.map((g) => [g.subject.id, g.rows.map((r) => r.id)]), [['b', ['1', '3']], ['a', ['2']]]);
  });
  it('titre du sujet, sinon son id', () => {
    assert.equal(subjectLabel(SUBJECT_A), 'Unifier la sélection');
    assert.equal(subjectLabel(SUBJECT_B), 'b');
  });
});

describe('résultats du serveur appliqués ligne par ligne', () => {
  const at = '2026-12-04T09:12:00.000Z';
  const base = rows(item('j'), item('e'), item('r'));
  const results = [{ id: 'j', outcome: 'ajoutee' as const }, { id: 'e', outcome: 'ecartee' as const }, { id: 'r', outcome: 'refusee' as const, message: 'Sujet clos' }];
  it('jointe, écartée, refusée : la refusée reste à trancher avec sa raison', () => {
    const merged = mergeRows(base, outcomesOf(results, at));
    assert.deepEqual(merged.map(rowState), ['ajoutee', 'ecartee', 'erreur']);
    assert.equal(merged[2]!.message, 'Sujet clos');
    assert.deepEqual(merged.filter(isPending).map((r) => r.id), ['r']);
    assert.equal(merged[0]!.at, at);
  });
  it('l’état du serveur fait foi dès qu’il a tranché ; sinon le geste passe devant', () => {
    const server = rows(item('j', SUBJECT_A, { state: 'ecartee' }));
    assert.equal(mergeRows(server, outcomesOf([{ id: 'j', outcome: 'ajoutee' }], at))[0]!.state, 'ecartee');
  });
  it('une pièce refusée puis jointe au geste suivant perd son message', () => {
    const first = mergeRows(base, outcomesOf(results, at));
    const second = mergeRows(first.map((r) => ({ ...r, message: undefined, state: 'a-trancher' as const })).slice(2), outcomesOf([{ id: 'r', outcome: 'ajoutee' }], at));
    assert.equal(rowState(second[0]!), 'ajoutee');
    assert.equal(second[0]!.message, undefined);
  });
  it('étiquette : « Ajoutée · 09:12 » avec l’heure connue, le mot seul sinon', () => {
    const hm = (time: number) => `h${new Date(time).getUTCMinutes()}`;
    assert.equal(stateLabel('ajoutee', at, hm), 'Ajoutée · h12');
    assert.equal(stateLabel('ecartee', at, hm), 'Écartée · h12');
    assert.equal(stateLabel('ajoutee', undefined, hm), 'Ajoutée');
    assert.equal(stateLabel('erreur', at, hm), 'Refusée');
    assert.equal(stateLabel('a-trancher', undefined, hm), '');
  });
});

describe('trace du bilan', () => {
  const list = rows(item('1'), item('2'), item('3', SUBJECT_B), item('4'), item('5'));
  const results = [
    { id: '1', outcome: 'ajoutee' as const }, { id: '2', outcome: 'ajoutee' as const }, { id: '3', outcome: 'ecartee' as const },
    { id: '4', outcome: 'ecartee' as const }, { id: '5', outcome: 'refusee' as const, message: 'x' },
  ];
  it('« 2 liens joints à <sujet>, 2 écartés, 1 refusé. »', () => {
    assert.equal(traceText(tally(results, list)), `2${NBSP}liens joints à Unifier la sélection, 2${NBSP}écartés, 1${NBSP}refusé.`);
  });
  it('segments : le sujet joint est un lien, le reste du texte', () => {
    const segments = traceSegments(tally(results, list));
    assert.deepEqual(segments.map((s) => s.kind), ['joined', 'text', 'text']);
    assert.deepEqual(segments[0] && segments[0].kind === 'joined' ? segments[0].subject.id : null, 'a');
  });
  it('un lien, un sujet sans titre, rien joint', () => {
    assert.equal(traceText(tally([{ id: '3', outcome: 'ajoutee' }], list)), `1${NBSP}lien joint à b.`);
    assert.equal(traceText(tally([{ id: '3', outcome: 'ecartee' }], list)), `1${NBSP}écarté.`);
  });
});

describe('messages et libellés', () => {
  it('liste périmée (409 pieces-changed ou no-pieces, 422 already-decided ou unknown-piece) : relire et refaire le tri ; 429 dit de réessayer ; le reste passe tel quel', () => {
    for (const [status, code] of [[409, 'pieces-changed'], [409, 'no-pieces'], [422, 'already-decided'], [422, 'unknown-piece']] as const) {
      assert.equal(isStaleGesture(status, code), true, `${status} ${code}`);
      assert.equal(gestureError(status, code, 'x'), 'La liste a changé : rechargée, refaire le tri.');
    }
    assert.equal(isStaleGesture(422, 'duplicate'), false);
    assert.equal(isStaleGesture(409, 'busy'), false);
    assert.equal(isStaleGesture(409, null), false);
    assert.match(gestureError(429, null, 'x'), /réessayer/);
    assert.equal(gestureError(503, null, 'pieces.json illisible'), 'pieces.json illisible');
  });
  it('lien externe : http ou https seulement', () => {
    assert.equal(safeHref('https://exemple.test/a'), 'https://exemple.test/a');
    assert.equal(safeHref('javascript:alert(1)'), null);
    assert.equal(safeHref('file:///c:/x'), null);
    assert.equal(safeHref('???'), null);
  });
  it('en-tête du bloc et puce de la file', () => {
    const list = rows(item('1'), item('2', SUBJECT_B, { state: 'ajoutee' }), item('3', SUBJECT_A, { state: 'ecartee' }));
    assert.deepEqual(piecesUnit(list), { count: 3, unit: `liens · 2${NBSP}sujets · 2${NBSP}tranchés` });
    assert.deepEqual(piecesUnit(rows(item('1'))), { count: 1, unit: `lien · 1${NBSP}sujet` });
    assert.equal(piecesChip({ total: 5, subjects: 3 }), `5${NBSP}pièces · 3${NBSP}sujets`);
  });
  it('collecte en cours depuis N min', () => {
    const t = Date.parse('2026-12-04T07:30:00Z');
    assert.equal(collectElapsed('2026-12-04T07:28:00Z', t), `Collecte en cours depuis 2${NBSP}min`);
    assert.equal(collectElapsed('2026-12-04T07:29:40Z', t), 'Collecte en cours depuis moins d’une minute');
    assert.equal(collectElapsed(null, t), 'Collecte en cours');
  });
});

describe('fiche du sujet : un bloc par run, une requête par empreinte', () => {
  const pending = (id: string, runId: string, createdAt: string): PendingPiece => ({
    id, title: `T${id}`, url: `https://x.test/${id}`, source: 'Notion', reason: null, runId, runCreatedAt: createdAt, fingerprint: `fp-${runId}`,
  });
  it('regroupe par run, le plus récent d’abord, avec l’empreinte de chaque run', () => {
    const runs = groupPendingByRun(
      [pending('1', 'old', '2026-12-03T07:30:00Z'), pending('2', 'new', '2026-12-04T07:30:00Z'), pending('3', 'old', '2026-12-03T07:30:00Z')], SUBJECT_A,
    );
    assert.deepEqual(runs.map((r) => [r.runId, r.fingerprint, r.rows.map((row) => row.id)]), [['new', 'fp-new', ['2']], ['old', 'fp-old', ['1', '3']]]);
    assert.ok(runs.every((r) => r.rows.every((row) => row.subject.id === 'a' && row.state === 'a-trancher')));
  });
  it('les pièces gardent leur message de refus', () => {
    const [row] = rowsOfPending([{ ...pending('1', 'r', '2026-12-04T07:30:00Z'), message: 'Sujet clos' }], SUBJECT_A);
    assert.equal(rowState(row!), 'erreur');
  });
});

describe('câblage (lu dans les sources)', () => {
  const web = join(import.meta.dirname, '..', 'web', 'src');
  const read = (...parts: string[]) => readFileSync(join(web, ...parts), 'utf8');

  it('PiecesPanel : lien externe sûr, case de groupe, bouton occupé sans désactivation, bilan annoncé', () => {
    const tsx = read('components', 'PiecesPanel.tsx');
    assert.match(tsx, /target="_blank" rel="noopener noreferrer"/);
    assert.match(tsx, /\(nouvel onglet\)/);
    assert.match(tsx, /indeterminate/);
    assert.match(tsx, /aria-busy=/);
    assert.doesNotMatch(tsx, /[^-]disabled=/);
    assert.match(tsx, /role="status"/);
    assert.match(tsx, /decidePieces\(runId, \{ fingerprint, joindre: plan\.joindre, ecarter: plan\.ecarter \}\)/);
    assert.match(tsx, /isStaleGesture\(status, code\)\) onChanged\(\)/);
    assert.match(tsx, /className="pc-row__url" title=\{row\.url\}/);
  });
  it('page du run : le bloc est sous le compte rendu, quand le détail porte des pièces', () => {
    const tsx = read('components', 'RunDetailView.tsx');
    assert.match(tsx, /run\.pieces \? <RunPiecesPanel/);
  });
  it('« À décider » : le corps ouvert est le composant, regroupé par sujet, et classer écarte tout', () => {
    const tsx = read('components', 'DecideItem.tsx');
    assert.match(tsx, /item\.kind === 'pieces'/);
    assert.match(tsx, /<PiecesPanel[\s\S]*?grouped/);
    const api = read('decideApi.ts');
    assert.match(api, /pieces: \(id, fingerprint, ecarter\) => decidePieces\(id, \{ fingerprint, joindre: \[\], ecarter \}\)/);
  });
  it('fiche du sujet : bouton dans l’en-tête de Documents, encart en tête, ids de ce sujet seulement', () => {
    const docs = read('components', 'SubjectDocuments.tsx');
    assert.match(docs, /<CollectControl data=\{data\}/);
    assert.match(docs, /<SubjectPieces data=\{data\}/);
    const tsx = read('components', 'SubjectPieces.tsx');
    assert.match(tsx, /launchRun\(collect\.actionId, \{\}, data\.subject\.id\)/);
    assert.match(tsx, /Collecter le contexte/);
    assert.match(tsx, /voir le run/);
    assert.ok(tsx.includes("Une collecte tourne déjà (autre sujet ou passage planifié)."));
    assert.ok(tsx.includes("if (tally && runs.length < shownRuns.current) traceEl.current?.focus()"));
  });
  it('feuille : aucune couleur en dur, cibles de 44 px et mouvement réduit', () => {
    const css = read('pieces.css');
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\(/);
    assert.match(css, /var\(--touch\)/);
    assert.match(css, /prefers-reduced-motion: reduce/);
    assert.match(css, /\.pc-row__url\{[^}]*font-family:var\(--font-mono\)[^}]*white-space:nowrap[^}]*text-overflow:ellipsis/);
    assert.match(css, /\.pc-row:hover \.pc-row__url,\.pc-row:focus-within \.pc-row__url\{[^}]*overflow-wrap:anywhere/);
  });
});
