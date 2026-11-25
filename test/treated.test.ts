// Bloc `traitees` d'un compte rendu (issue #30, ADR-0031, lot A).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterTreated, parseTreated, readTreated } from '../src/runs/treated.ts';

const block = (body: unknown) => `STATUT: OK\n\nLivrable.\n\n\`\`\`traitees\n${typeof body === 'string' ? body : JSON.stringify(body)}\n\`\`\`\n`;

test('un bloc valide rend ses items dans l\'ordre, sans erreur', () => {
  const parsed = parseTreated(block([{ id: 'q1', resume: 'Couvert section 3.' }, { id: 'q2', resume: 'Ajouté.' }]));
  assert.deepEqual(parsed, {
    items: [{ id: 'q1', summary: 'Couvert section 3.' }, { id: 'q2', summary: 'Ajouté.' }], error: null, warnings: [],
  });
});

test('sans bloc : items null, aucune erreur', () => {
  assert.deepEqual(parseTreated('STATUT: OK\n\nRien.'), { items: null, error: null, warnings: [] });
});

test('tableau vide : aucun id traité, pas une erreur', () => {
  assert.deepEqual(parseTreated(block([])), { items: [], error: null, warnings: [] });
});

test('deux blocs : error, items null', () => {
  const parsed = parseTreated(`${block([{ id: 'q1', resume: 'a' }])}\n${block([{ id: 'q2', resume: 'b' }])}`);
  assert.equal(parsed.items, null);
  assert.match(parsed.error ?? '', /2 blocs/);
});

test('bloc non fermé, JSON illisible, forme fausse : error, items null', () => {
  assert.match(parseTreated('```traitees\n[{"id":"q1","resume":"a"}]\n').error ?? '', /pas fermé/);
  assert.match(parseTreated(block('pas du json')).error ?? '', /JSON valide/);
  assert.match(parseTreated(block('{"a":1}')).error ?? '', /tableau JSON/);
  assert.equal(parseTreated(block('pas du json')).items, null);
});

test('un bloc hors colonne 0 n\'est pas un bloc', () => {
  const parsed = parseTreated('STATUT: OK\n\n  ```traitees\n[{"id":"q1","resume":"a"}]\n  ```\n');
  assert.deepEqual(parsed, { items: null, error: null, warnings: [] });
});

test('21 items ou plus de 16 Ko : error', () => {
  const many = Array.from({ length: 21 }, (_, i) => ({ id: `q${i}`, resume: 'a' }));
  assert.match(parseTreated(block(many)).error ?? '', /21 questions traitées : 20 au plus/);
  const heavy = [{ id: 'q1', resume: 'a' }, { id: 'q2', resume: 'b', pad: 'x'.repeat(17 * 1024) }];
  const parsed = parseTreated(block(heavy));
  assert.match(parsed.error ?? '', /16 Ko/);
  assert.equal(parsed.items, null);
});

test('un item invalide est écarté avec un avertissement, les autres restent', () => {
  const parsed = parseTreated(block([
    'texte', { id: 'a b', resume: 'x' }, { id: 'q1' }, { id: 'q2', resume: 'ligne\nsuivante' }, { id: 'q3', resume: '  ' },
    { id: 'q4', resume: 'y'.repeat(301) }, { id: '__proto__', resume: 'x' }, { id: 'ok', resume: 'y'.repeat(300) },
  ]));
  assert.equal(parsed.error, null);
  assert.deepEqual(parsed.items?.map((item) => item.id), ['ok']);
  assert.equal(parsed.warnings.length, 7);
});

test('id en double : première occurrence gardée, avertissement', () => {
  const parsed = parseTreated(block([{ id: 'q1', resume: 'premier' }, { id: 'q1', resume: 'second' }]));
  assert.deepEqual(parsed.items, [{ id: 'q1', summary: 'premier' }]);
  assert.match(parsed.warnings[0], /en double/);
});

test('caractères invisibles retirés du résumé et signalés', () => {
  const parsed = parseTreated(block([{ id: 'q1', resume: 'Couvert​ ici' }]));
  assert.deepEqual(parsed.items, [{ id: 'q1', summary: 'Couvert ici' }]);
  assert.match(parsed.warnings[0], /invisibles/);
});

test('forme enveloppée {traitees: [...]} acceptée', () => {
  assert.deepEqual(parseTreated(block({ traitees: [{ id: 'q1', resume: 'a' }] })).items, [{ id: 'q1', summary: 'a' }]);
});

test('filterTreated : id hors envoi ignoré', () => {
  const items = [{ id: 'q1', summary: 'a' }, { id: 'zz', summary: 'b' }, { id: 'zz', summary: 'c' }, { id: 'q2', summary: 'd' }];
  assert.deepEqual(filterTreated(items, ['q1', 'q2', 'q3']), {
    kept: [{ id: 'q1', summary: 'a' }, { id: 'q2', summary: 'd' }], ignored: ['zz'],
  });
  assert.deepEqual(filterTreated([], ['q1']), { kept: [], ignored: [] });
});

test('readTreated : relecture stricte d\'un meta.json', () => {
  assert.deepEqual(readTreated([{ id: 'q1', summary: 'a' }]), [{ id: 'q1', summary: 'a' }]);
  assert.deepEqual(readTreated([]), []);
  assert.equal(readTreated(null), null);
  assert.equal(readTreated([{ id: 'q1' }]), null);
  assert.equal(readTreated([{ id: 'q1', summary: 'a' }, { id: 'q1', summary: 'b' }]), null);
  assert.equal(readTreated([{ id: 'q1', summary: 'a\nb' }]), null);
  assert.equal(readTreated([{ id: 'q1', summary: 'x'.repeat(301) }]), null);
  assert.equal(readTreated(Array.from({ length: 21 }, (_, i) => ({ id: `q${i}`, summary: 'a' }))), null);
});

// --- relecture des champs d'envoi dans store.ts ---

import { normalizeMeta, readQuestionsFrom } from '../src/runs/store.ts';

const FP = 'a'.repeat(64);
const rawMeta = (extra: Record<string, unknown> = {}) => ({
  id: '20261125-100000-cible-ab12', actionId: 'cible', status: 'OK', createdAt: '2026-11-25T10:00:00.000Z', ...extra,
});

test('readQuestionsFrom : forme stricte', () => {
  const good = { runId: '20261125-090000-qa-0001', fingerprint: FP, ids: ['q1', 'q2'] };
  assert.deepEqual(readQuestionsFrom(good), good);
  assert.equal(readQuestionsFrom(null), null);
  assert.equal(readQuestionsFrom({ ...good, runId: '../x' }), null);
  assert.equal(readQuestionsFrom({ ...good, runId: 12 }), null);
  assert.equal(readQuestionsFrom({ ...good, fingerprint: 'A'.repeat(64) }), null);
  assert.equal(readQuestionsFrom({ ...good, fingerprint: 'a'.repeat(63) }), null);
  assert.equal(readQuestionsFrom({ ...good, ids: [] }), null);
  assert.equal(readQuestionsFrom({ ...good, ids: ['q1', 'q1'] }), null);
  assert.equal(readQuestionsFrom({ ...good, ids: ['a b'] }), null);
  assert.equal(readQuestionsFrom({ ...good, ids: ['__proto__'] }), null);
  assert.equal(readQuestionsFrom({ ...good, ids: [1] }), null);
  assert.equal(readQuestionsFrom({ ...good, ids: Array.from({ length: 21 }, (_, i) => `q${i}`) }), null);
  assert.deepEqual(readQuestionsFrom({ ...good, ids: Array.from({ length: 20 }, (_, i) => `q${i}`) })?.ids.length, 20);
});

test('normalizeMeta : un run ordinaire n\'écrit aucun champ d\'envoi', () => {
  const meta = normalizeMeta(rawMeta());
  assert.ok(meta);
  for (const key of ['questionsFrom', 'treatedQuestions', 'treatedQuestionsError']) assert.equal(Object.hasOwn(meta, key), false, key);
});

test('normalizeMeta : champs d\'envoi relus, mal formés ramenés à null', () => {
  const from = { runId: '20261125-090000-qa-0001', fingerprint: FP, ids: ['q1'] };
  const good = normalizeMeta(rawMeta({
    questionsFrom: from, treatedQuestions: [{ id: 'q1', summary: 'ok' }], treatedQuestionsError: null,
  }));
  assert.deepEqual(good?.questionsFrom, from);
  assert.deepEqual(good?.treatedQuestions, [{ id: 'q1', summary: 'ok' }]);
  assert.equal(good?.treatedQuestionsError, null);
  const bad = normalizeMeta(rawMeta({ questionsFrom: { ...from, fingerprint: 'x' }, treatedQuestions: 'oups', treatedQuestionsError: 'bloc illisible' }));
  assert.equal(bad?.questionsFrom, null);
  assert.equal(bad?.treatedQuestions, null);
  assert.equal(bad?.treatedQuestionsError, 'bloc illisible');
});

test('normalizeMeta : treatedQuestionsError relu est coupé à 300 caractères', () => {
  const meta = normalizeMeta(rawMeta({ treatedQuestionsError: 'e'.repeat(500) }));
  assert.equal(meta?.treatedQuestionsError?.length, 300);
});
