import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  extractQuestions,
  MAX_QUESTIONS_BLOCK_BYTES,
  parseQuestionsBlock,
  parseQuestionsMarkdown,
  questionsFingerprint,
  readQuestions,
  stripQuestionsBlock,
} from '../src/runs/questions.ts';
import { scanFencedBlocks } from '../src/runs/proposals.ts';
import { WAIT_CEILING_MS } from './helpers/wait.ts';

const F = '```';
const block = (items: unknown[]): string => `${F}questions\n${JSON.stringify(items)}\n${F}`;
const report = (body: string): string => `STATUT: A_REPONDRE — 1 question(s) bloquante(s)\n\nTexte du rapport.\n\n${body}\n`;
const q = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'adresse-api',
  question: 'Qui peut écrire ?',
  type: 'unique',
  options: [{ id: 'A', libelle: 'les droits de l’API' }, { id: 'B', libelle: 'ceux de l’écran' }],
  ...over,
});
const MD_Q1 = '> **Q1.** Qui peut écrire ?\n> Options : A. les droits de l’API ; B. ceux de l’écran.\n> Recommandation : A. Ces profils écrivent déjà.';

describe('scanFencedBlocks', () => {
  it('repère un bloc nommé en colonne 0 et ignore un autre nom', () => {
    const s = scanFencedBlocks(`a\n${F}questions\n[]\n${F}\n${F}propositions\n[]\n${F}`, 'questions');
    assert.equal(s.blocks.length, 1);
    assert.deepEqual(s.blocks[0], { open: 1, close: 3 });
  });
});

describe('extractQuestions (bloc)', () => {
  it('lit un bloc questions valide', () => {
    const r = extractQuestions(report(block([q({ recommandation: ['A'] })])));
    assert.equal(r.error, null);
    assert.equal(r.questions![0].id, 'adresse-api');
    assert.deepEqual(r.questions![0].recommended, ['A']);
    assert.equal(r.questions![0].origin, 'block');
    assert.equal(r.questions![0].issue, null);
    assert.equal(r.questions![0].blocking, false);
  });
  it('lit tous les champs', () => {
    const r = parseQuestionsBlock(report(block([q({ raison: 'parce que', source_manquante: 'rien', source: 'C:/x/a.md', theme: 'Droits', bloquante: true, type: 'multiple', recommandation: ['A', 'B'] })])));
    const item = r.questions![0];
    assert.deepEqual([item.reason, item.missingSource, item.source, item.theme, item.blocking, item.type], ['parce que', 'rien', 'C:/x/a.md', 'Droits', true, 'multiple']);
  });
  it('accepte un objet {questions: [...]}', () => {
    const r = parseQuestionsBlock(`${F}questions\n${JSON.stringify({ questions: [q()] })}\n${F}`);
    assert.equal(r.questions!.length, 1);
  });
  it('libre : sans options', () => {
    const r = parseQuestionsBlock(report(block([{ id: 'delai', question: 'Quel délai ?', type: 'libre' }])));
    assert.equal(r.questions![0].issue, null);
    assert.deepEqual(r.questions![0].options, []);
  });
  it('libre avec options : issue', () => {
    assert.notEqual(parseQuestionsBlock(report(block([q({ type: 'libre' })]))).questions![0].issue, null);
  });
  it('unique sans options : issue', () => {
    assert.notEqual(parseQuestionsBlock(report(block([q({ options: [] })]))).questions![0].issue, null);
  });
  it('neuf options : issue', () => {
    const options = Array.from({ length: 9 }, (_, i) => ({ id: `o${i}`, libelle: 'x' }));
    assert.notEqual(parseQuestionsBlock(report(block([q({ options })]))).questions![0].issue, null);
  });
  it('id d’option en double : issue', () => {
    const options = [{ id: 'A', libelle: 'x' }, { id: 'A', libelle: 'y' }];
    assert.notEqual(parseQuestionsBlock(report(block([q({ options })]))).questions![0].issue, null);
  });
  it('id invalide : issue', () => {
    assert.match(parseQuestionsBlock(report(block([q({ id: 'a b!' })]))).questions![0].issue!, /id/);
  });
  it('type inconnu : issue', () => {
    assert.notEqual(parseQuestionsBlock(report(block([q({ type: 'radio' })]))).questions![0].issue, null);
  });
  it('texte vide : issue', () => {
    assert.notEqual(parseQuestionsBlock(report(block([q({ question: '  ' })]))).questions![0].issue, null);
  });
  it('texte trop long : coupé et signalé', () => {
    const item = parseQuestionsBlock(report(block([q({ question: 'x'.repeat(1001) })]))).questions![0];
    assert.equal(item.text.length, 1000);
    assert.notEqual(item.issue, null);
  });
  it('libellé trop long : signalé', () => {
    const options = [{ id: 'A', libelle: 'x'.repeat(301) }];
    assert.notEqual(parseQuestionsBlock(report(block([q({ options })]))).questions![0].issue, null);
  });
  it('caractères invisibles : retirés et signalés', () => {
    const item = parseQuestionsBlock(report(block([q({ question: 'Qui\u202e peut ?' })]))).questions![0];
    assert.equal(item.text, 'Qui peut ?');
    assert.notEqual(item.issue, null);
  });
  it('élément non objet : issue', () => {
    assert.notEqual(parseQuestionsBlock(report(block(['texte']))).questions![0].issue, null);
  });
  it('refuse 21 questions', () => {
    assert.match(extractQuestions(report(block(Array.from({ length: 21 }, (_, i) => q({ id: `q${i}` }))))).error!, /20 au plus/);
  });
  it('accepte 20 questions', () => {
    assert.equal(extractQuestions(report(block(Array.from({ length: 20 }, (_, i) => q({ id: `q${i}` }))))).questions!.length, 20);
  });
  it('bloc vide, non tableau, JSON invalide, non fermé', () => {
    assert.equal(parseQuestionsBlock(report(block([]))).questions, null);
    assert.equal(parseQuestionsBlock(`${F}questions\n{"a":1}\n${F}`).questions, null);
    assert.equal(parseQuestionsBlock(`${F}questions\nnon\n${F}`).questions, null);
    assert.equal(parseQuestionsBlock(`${F}questions\n[]\n`).questions, null);
  });
  it('bloc de plus de 64 Ko : refusé', () => {
    const big = `${F}questions\n[{"id":"a","question":"${'x'.repeat(MAX_QUESTIONS_BLOCK_BYTES)}","type":"libre"}]\n${F}`;
    assert.equal(parseQuestionsBlock(big).questions, null);
  });
  it('id en double : la seconde porte une issue', () => {
    const r = extractQuestions(report(block([q({ id: 'a' }), q({ id: 'a' })])));
    assert.equal(r.questions![0].issue, null);
    assert.match(r.questions![1].issue!, /id/);
  });
  it('recommandation hors options : issue', () => {
    assert.notEqual(extractQuestions(report(block([q({ recommandation: ['Z'] })]))).questions![0].issue, null);
  });
  it('deux recommandations pour un type unique : issue', () => {
    assert.notEqual(extractQuestions(report(block([q({ recommandation: ['A', 'B'] })]))).questions![0].issue, null);
  });
  it('deux blocs : rien d’exploitable', () => {
    assert.equal(extractQuestions(report(`${block([q()])}\n${block([q()])}`)).questions, null);
  });
  it('bloc indenté ou dans un bloc de code ordinaire : ignoré', () => {
    assert.equal(parseQuestionsBlock(`  ${F}questions\n[]\n  ${F}`).questions, null);
    assert.equal(parseQuestionsBlock(`${F}${F}\n${F}questions\n[]\n${F}\n${F}${F}`).questions, null);
  });
  it('clés héritées du prototype ignorées', () => {
    const r = parseQuestionsBlock(`${F}questions\n[{"__proto__": {"id": "x"}, "question": "a", "type": "libre"}]\n${F}`);
    assert.match(r.questions![0].issue!, /id/);
  });
});

describe('extractQuestions (motif markdown)', () => {
  it('le bloc gagne sur le motif markdown', () => {
    const r = extractQuestions(`${MD_Q1}\n\n${block([q({ id: 'x' })])}`);
    assert.deepEqual(r.questions!.map((item) => item.id), ['x']);
  });
  it('lit le motif > **Q1.** sans bloc', () => {
    const r = extractQuestions('> **Q1.** Qui peut écrire ?\n> Options : A. les droits de l’API ; B. ceux de l’écran.\n> Recommandation : A. Ces profils écrivent déjà.\n> Source manquante : aucune règle.');
    assert.deepEqual(r.questions![0], {
      n: 1, id: 'q1', text: 'Qui peut écrire ?', type: 'unique',
      options: [{ id: 'A', label: 'les droits de l’API' }, { id: 'B', label: 'ceux de l’écran.' }], recommended: ['A'],
      reason: 'Ces profils écrivent déjà.', missingSource: 'aucune règle.', source: null, theme: null, ref: null, blocking: false, origin: 'markdown', issue: null,
    });
  });
  it('> **Q.** sans numéro prend son rang', () => {
    assert.equal(extractQuestions('> **Q.** A ou B ?\n> Options : A. a ; B. b').questions![0].id, 'q1');
  });
  it('question sans options : type libre', () => {
    const item = extractQuestions('> **Q2.** Quel délai ?').questions![0];
    assert.equal(item.type, 'libre');
    assert.equal(item.n, 1);
    assert.equal(item.id, 'q2');
  });
  it('Recommandation : A, parce que …', () => {
    const item = parseQuestionsMarkdown('> **Q1.** x ?\n> Options : A. a ; B. b\n> Recommandation : A, parce que c’est simple.').questions![0];
    assert.deepEqual(item.recommended, ['A']);
    assert.equal(item.reason, 'parce que c’est simple.');
  });
  it('lettre recommandée absente des options : recommended vide, sans issue', () => {
    const item = parseQuestionsMarkdown('> **Q1.** x ?\n> Options : A. a ; B. b\n> Recommandation : C. parce que.').questions![0];
    assert.deepEqual(item.recommended, []);
    assert.equal(item.issue, null);
  });
  it('recommandation sans lettre : raison seule', () => {
    const item = parseQuestionsMarkdown('> **Q1.** x ?\n> Options : A. a ; B. b\n> Recommandation : suivre l’existant.').questions![0];
    assert.deepEqual(item.recommended, []);
    assert.equal(item.reason, 'suivre l’existant.');
  });
  it('options qui ne sont pas des lettres : libre', () => {
    const item = parseQuestionsMarkdown('> **Q1.** x ?\n> Options : la réponse appartient à l’équipe mobile.').questions![0];
    assert.equal(item.type, 'libre');
    assert.deepEqual(item.options, []);
  });
  it('aucune question : null', () => {
    assert.equal(parseQuestionsMarkdown('rien ici').questions, null);
  });
  it('plus de 20 questions : refusé', () => {
    const md = Array.from({ length: 21 }, (_, i) => `> **Q${i + 1}.** x ?`).join('\n\n');
    assert.match(parseQuestionsMarkdown(md).error!, /20 au plus/);
  });
  it('ignore le motif dans un bloc de code', () => {
    assert.equal(parseQuestionsMarkdown(`${F}\n> **Q1.** x ?\n${F}`).questions, null);
  });
  // Garde contre un retour arrière catastrophique (issue #32) : plus de borne de 100 ms, qui dépendait de la charge ;
  // un temps quadratique sur 100 000 espaces dépasse de loin le plafond anti-blocage. Test synchrone : le `timeout` de
  // node:test ne l'interrompt pas, la durée est donc comparée au plafond après coup (pas une mesure de performance).
  it('ligne de 100 000 espaces : analysée sans retour arrière catastrophique', () => {
    const sp = ' '.repeat(100_000);
    const started = Date.now();
    const cases: Array<[string, (result: ReturnType<typeof parseQuestionsMarkdown>) => void]> = [
      [`> **Q1.**${sp}\r`, (r) => assert.equal(r.questions?.[0]?.text, '')],
      [`> **Q1.** x\n> Options :${sp}\n`, (r) => assert.deepEqual(r.questions?.[0]?.options, [])],
      [`> **Q1.** x\n> Options : A.${sp}\n`, (r) => assert.equal(r.questions?.length, 1)],
      [`> **Q1.** x\n> Recommandation : A${sp}.\n`, (r) => assert.equal(r.questions?.length, 1)],
      [`> Options${sp}x\n`, (r) => assert.equal(r.questions, null)],
    ];
    for (const [text, check] of cases) check(parseQuestionsMarkdown(text));
    const elapsed = Date.now() - started;
    assert.ok(elapsed < WAIT_CEILING_MS, `analyse trop longue : ${elapsed} ms (plafond ${WAIT_CEILING_MS} ms)`);
  });
  it('rapport réel : 8 questions', (t) => {
    const file = path.join(import.meta.dirname, '..', 'runs', '20261123-141932-product-spec-79c2', 'report.md');
    if (!existsSync(file)) {
      t.skip('rapport réel absent');
      return;
    }
    const r = extractQuestions(readFileSync(file, 'utf8'));
    assert.equal(r.questions!.length, 8);
    assert.equal(r.questions![0].recommended[0], 'A');
    assert.equal(r.questions![5].type, 'libre');
  });
});

describe('empreinte et relecture', () => {
  const list = () => extractQuestions(report(block([q({ recommandation: ['A'] }), q({ id: 'b' })]))).questions!;
  it('empreinte stable et sensible au texte', () => {
    const a = questionsFingerprint(list());
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.equal(questionsFingerprint(list()), a);
    const changed = list();
    changed[0] = { ...changed[0], text: 'Autre texte' };
    assert.notEqual(questionsFingerprint(changed), a);
  });
  it('empreinte sensible aux options', () => {
    const changed = list();
    changed[0] = { ...changed[0], options: [{ id: 'A', label: 'autre' }] };
    assert.notEqual(questionsFingerprint(changed), questionsFingerprint(list()));
  });
  it('readQuestions relit une liste valide', () => {
    assert.deepEqual(readQuestions(JSON.parse(JSON.stringify(list()))), list());
  });
  it('readQuestions refuse un n décalé', () => {
    const valid = JSON.parse(JSON.stringify(list()))[0];
    assert.equal(readQuestions([{ ...valid, n: 2 }]), null);
  });
  it('readQuestions refuse un meta.json falsifié', () => {
    const [a, b] = JSON.parse(JSON.stringify(list()));
    assert.equal(readQuestions([{ ...a, id: '../x' }]), null);
    assert.equal(readQuestions([{ ...a, text: 'x'.repeat(1_000_000) }]), null);
    assert.equal(readQuestions([a, { ...b, id: a.id }]), null);
    assert.equal(readQuestions([{ ...a, recommended: ['Z'] }]), null);
    assert.equal(readQuestions([{ ...a, options: [{ id: 'A', label: 'x' }, { id: 'A', label: 'y' }] }]), null);
    assert.equal(readQuestions([{ ...a, type: 'libre' }]), null);
    assert.equal(readQuestions([{ ...a, theme: 'x'.repeat(61) }]), null);
  });
  it('readQuestions garde une question déjà signalée invalide', () => {
    const parsed = extractQuestions(report(block([q({ id: 'a b!' })]))).questions!;
    assert.deepEqual(readQuestions(JSON.parse(JSON.stringify(parsed))), parsed);
  });
  it('readQuestions refuse vide, trop long, mauvais types', () => {
    const valid = JSON.parse(JSON.stringify(list()))[0];
    assert.equal(readQuestions([]), null);
    assert.equal(readQuestions('x'), null);
    assert.equal(readQuestions(Array.from({ length: 21 }, (_, i) => ({ ...valid, n: i + 1 }))), null);
    assert.equal(readQuestions([{ ...valid, type: 'radio' }]), null);
    assert.equal(readQuestions([{ ...valid, options: [{ id: 'A' }] }]), null);
    assert.equal(readQuestions([{ ...valid, blocking: 'oui' }]), null);
    assert.equal(readQuestions([{ ...valid, origin: 'autre' }]), null);
    assert.equal(readQuestions([{ ...valid, recommended: [1] }]), null);
    assert.equal(readQuestions([{ ...valid, reason: 3 }]), null);
  });
});

describe('stripQuestionsBlock', () => {
  it('retire le bloc et garde le reste', () => {
    const out = stripQuestionsBlock(`avant\n${block([q()])}\naprès`);
    assert.equal(out, 'avant\naprès');
  });
  it('garde un autre bloc et un rapport sans bloc', () => {
    assert.equal(stripQuestionsBlock('rien'), 'rien');
    const other = `${F}propositions\n[]\n${F}`;
    assert.equal(stripQuestionsBlock(other), other);
  });
  it('garde un bloc non fermé', () => {
    const open = `a\n${F}questions\n[]`;
    assert.equal(stripQuestionsBlock(open), open);
  });
});

describe('extractQuestions (absent)', () => {
  it('absent: true pour un CR sans bloc ni motif', () => {
    const r = extractQuestions(report('Rien à demander.'));
    assert.equal(r.questions, null);
    assert.equal(r.absent, true);
  });
  it('pas d’absent pour un bloc présent mais inutilisable (JSON invalide)', () => {
    const r = extractQuestions(report('```questions\n{pas du json\n```'));
    assert.equal(r.questions, null);
    assert.notEqual(r.error, null);
    assert.equal(r.absent, undefined);
  });
});

describe('ids réservés', () => {
  for (const id of ['__proto__', 'constructor', 'prototype']) {
    it(`un bloc dont l'id est ${id} porte une issue, relue à l'identique`, () => {
      const r = parseQuestionsBlock(report(block([q({ id })])));
      assert.match(r.questions![0].issue!, /réservé/);
      const forged = r.questions!.map((item) => ({ ...item, issue: null }));
      assert.equal(readQuestions(forged), null);
    });
  }
});
