// Champ `ref` des questions (ADR-0025, précision de l'ADR-0031, issue #30, lot A).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseQuestionsBlock, questionsFingerprint, readQuestions, storedQuestions } from '../src/runs/questions.ts';
import type { Question } from '../src/runs/questions.ts';

const block = (items: unknown[]) => `Texte\n\n\`\`\`questions\n${JSON.stringify(items)}\n\`\`\`\n`;

const libre = (extra: Record<string, unknown> = {}) => ({ id: 'q1', question: 'Quel périmètre ?', type: 'libre', ...extra });

test('ref : lu, nettoyé sur une ligne, absent = null', () => {
  const parsed = parseQuestionsBlock(block([libre({ ref: 'US-42 Facture' }), libre({ id: 'q2' })]));
  assert.equal(parsed.error, null);
  assert.equal(parsed.questions?.[0].ref, 'US-42 Facture');
  assert.equal(parsed.questions?.[0].issue, null);
  assert.equal(parsed.questions?.[1].ref, null);
});

test('ref de 120 caractères accepté, de 121 : ignoré (null) avec avertissement, question exploitable', () => {
  const ok = parseQuestionsBlock(block([libre({ ref: 'x'.repeat(120) })])).questions?.[0];
  assert.equal(ok?.issue, null);
  assert.equal(ok?.ref?.length, 120);
  const parsed = parseQuestionsBlock(block([libre({ ref: 'x'.repeat(121) })]));
  assert.equal(parsed.questions?.[0].issue, null);
  assert.equal(parsed.questions?.[0].ref, null);
  assert.match(parsed.warnings?.[0] ?? '', /ref : 120 caractères au plus/);
});

test('ref : type erroné ou caractères invisibles ignorés avec avertissement, question exploitable', () => {
  const typed = parseQuestionsBlock(block([libre({ ref: 3 })]));
  assert.equal(typed.questions?.[0].issue, null);
  assert.equal(typed.questions?.[0].ref, null);
  assert.match(typed.warnings?.[0] ?? '', /ref : chaîne attendue/);
  const hidden = parseQuestionsBlock(block([libre({ ref: 'US​-1' })]));
  assert.equal(hidden.questions?.[0].issue, null);
  assert.equal(hidden.questions?.[0].ref, null);
  assert.match(hidden.warnings?.[0] ?? '', /ref : caractères invisibles/);
});

test('ref sain : aucun avertissement', () => {
  assert.equal(parseQuestionsBlock(block([libre({ ref: 'US-1' })])).warnings, undefined);
});

// Valeur calculée par le code d'origin/main (avant #30) sur ces deux questions.
const BEFORE_FINGERPRINT = 'f0f63914f637c62b5c11b41d0fbc69f0031381b0f29afc09a201a6e14abf1e34';
const BEFORE_REPORT = block([
  {
    id: 'q1', question: 'Quel périmètre ?', type: 'unique', options: [{ id: 'a', libelle: 'Un' }, { id: 'b', libelle: 'Deux' }],
    recommandation: ['a'], raison: 'Parce que', source_manquante: 'spec', source: 'docs/x.md', theme: 'T', bloquante: true,
  },
  { id: 'q2', question: 'Libre ?', type: 'libre' },
]);

test('empreinte : une question sans ref garde l\'empreinte d\'avant #30', () => {
  const questions = parseQuestionsBlock(BEFORE_REPORT).questions as Question[];
  assert.equal(questionsFingerprint(questions), BEFORE_FINGERPRINT);
  // Même résultat après un aller-retour par meta.json (clé `ref` absente d'un meta antérieur ou null).
  const stored = JSON.parse(JSON.stringify(questions)) as Array<Record<string, unknown>>;
  assert.equal(questionsFingerprint(readQuestions(stored) as Question[]), BEFORE_FINGERPRINT);
  for (const item of stored) delete item.ref;
  assert.equal(questionsFingerprint(readQuestions(stored) as Question[]), BEFORE_FINGERPRINT);
});

test('empreinte : un ref non nul change l\'empreinte', () => {
  const questions = parseQuestionsBlock(BEFORE_REPORT).questions as Question[];
  const withRef = questions.map((question, index) => (index === 0 ? { ...question, ref: 'US-1' } : question));
  assert.notEqual(questionsFingerprint(withRef), BEFORE_FINGERPRINT);
  const other = questions.map((question, index) => (index === 0 ? { ...question, ref: 'US-2' } : question));
  assert.notEqual(questionsFingerprint(withRef), questionsFingerprint(other));
});

test('readQuestions : ref relu, absent = null, mauvais type = liste rejetée, falsification d\'un ref trop long rejetée', () => {
  const questions = parseQuestionsBlock(block([libre({ ref: 'US-9' })])).questions as Question[];
  const stored = JSON.parse(JSON.stringify(questions)) as Array<Record<string, unknown>>;
  assert.equal(readQuestions(stored)?.[0].ref, 'US-9');
  assert.equal(readQuestions([{ ...stored[0], ref: 12 }])?.[0].ref, null);
  assert.equal(readQuestions([{ ...stored[0], ref: 'x'.repeat(121) }])?.[0].ref, null);
});

test('readQuestions : ref vide ou d\'espaces normalisé en null (empreinte inchangée)', () => {
  const questions = parseQuestionsBlock(BEFORE_REPORT).questions as Question[];
  const stored = JSON.parse(JSON.stringify(questions)) as Array<Record<string, unknown>>;
  for (const value of ['', '   ']) {
    const read = readQuestions(stored.map((item) => ({ ...item, ref: value }))) as Question[];
    assert.equal(read[0].ref, null);
    assert.equal(questionsFingerprint(read), BEFORE_FINGERPRINT);
  }
});

// Sérialisation de meta.json calculée par le code d'origin/main (avant #30) sur BEFORE_REPORT.
const BEFORE_META_QUESTIONS = '[{"n":1,"id":"q1","text":"Quel périmètre ?","type":"unique","options":[{"id":"a","label":"Un"},{"id":"b","label":"Deux"}],"recommended":["a"],"reason":"Parce que","missingSource":"spec","source":"docs/x.md","theme":"T","blocking":true,"origin":"block","issue":null},{"n":2,"id":"q2","text":"Libre ?","type":"libre","options":[],"recommended":[],"reason":null,"missingSource":null,"source":null,"theme":null,"blocking":false,"origin":"block","issue":null}]';

test("M5 : meta.json d'un run sans ref identique à l'octet à celui d'origin/main ; clé ref seulement si non nulle", () => {
  const questions = parseQuestionsBlock(BEFORE_REPORT).questions as Question[];
  assert.equal(JSON.stringify(storedQuestions(questions)), BEFORE_META_QUESTIONS);
  const withRef = storedQuestions(questions.map((question, index) => (index === 0 ? { ...question, ref: 'US-1' } : question)));
  assert.equal((withRef as unknown as Array<Record<string, unknown>>)[0].ref, 'US-1');
  assert.equal(Object.hasOwn((withRef as unknown as Array<Record<string, unknown>>)[1], 'ref'), false);
  assert.equal(storedQuestions(null), null);
});
