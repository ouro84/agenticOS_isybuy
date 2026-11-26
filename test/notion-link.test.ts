import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunStatus } from '../src/runs/status.ts';
import { notionCandidates, notionItemOf, notionLinkState } from '../src/subjects/notion-link.ts';
import type { ProposalRunView } from '../src/subjects/notion-link.ts';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const PAGE_A = `https://www.notion.so/Titre-${A}`;
const PAGE_B = `https://www.notion.so/Autre-${B}`;

describe('notionCandidates', () => {
  it('une URL Notion valide donne un candidat', () => {
    assert.deepEqual(notionCandidates(`Page créée : ${PAGE_A}`), [{ url: PAGE_A }]);
  });
  it('texte vide ou sans URL : aucun', () => {
    assert.deepEqual(notionCandidates(''), []);
    assert.deepEqual(notionCandidates('rien ici'), []);
  });
  it('deux pages différentes : deux candidats', () => {
    assert.equal(notionCandidates(`${PAGE_A}\n${PAGE_B}`).length, 2);
  });
  it('la même page sous deux formes (?p= et chemin) : un seul', () => {
    const peek = `https://www.notion.so/workspace/base-${B}?v=1&p=${A}`;
    assert.equal(notionCandidates(`${peek} puis ${PAGE_A}`).length, 1);
  });
  it('identifiant avec tirets et même page sans tirets : un seul', () => {
    const dashed = `${A.slice(0, 8)}-${A.slice(8, 12)}-${A.slice(12, 16)}-${A.slice(16, 20)}-${A.slice(20)}`;
    assert.equal(notionCandidates(`https://notion.so/${dashed} et ${PAGE_A}`).length, 1);
  });
  it('accepte notion.so, www.notion.so et *.notion.site', () => {
    const urls = [`https://notion.so/x-${A}`, `https://www.notion.so/x-${B}`, `https://equipe.notion.site/x-${'c'.repeat(32)}`];
    assert.equal(notionCandidates(urls.join(' ')).length, 3);
  });
  it('écarte les identifiants dans l\'URL', () => {
    assert.deepEqual(notionCandidates(`https://user:pw@www.notion.so/x-${A}`), []);
  });
  it('écarte un hôte hors Notion, http, javascript:, et un hôte qui imite', () => {
    assert.deepEqual(notionCandidates(`https://example.com/x-${A}`), []);
    assert.deepEqual(notionCandidates(`http://www.notion.so/x-${A}`), []);
    assert.deepEqual(notionCandidates(`javascript:alert(1)//www.notion.so/x-${A}`), []);
    assert.deepEqual(notionCandidates(`https://notion.so.evil.test/x-${A}`), []);
    assert.deepEqual(notionCandidates(`https://evilnotion.so/x-${A}`), []);
  });
  it('écarte une URL sans identifiant de page', () => {
    assert.deepEqual(notionCandidates('https://www.notion.so/workspace'), []);
  });
  it('retire la ponctuation finale et les marqueurs Markdown', () => {
    assert.deepEqual(notionCandidates(`Voir ${PAGE_A}.`), [{ url: PAGE_A }]);
    assert.deepEqual(notionCandidates(`[page](${PAGE_A})`), [{ url: PAGE_A }]);
    assert.deepEqual(notionCandidates(`<${PAGE_A}>, fin`), [{ url: PAGE_A }]);
  });
  it('20 candidats au plus', () => {
    const many = Array.from({ length: 30 }, (_, i) => `https://www.notion.so/x-${String(i).padStart(32, '0')}`).join('\n');
    assert.equal(notionCandidates(many).length, 20);
  });
  it('100 Ko de texte sans bloquer', () => {
    const start = Date.now();
    notionCandidates('https://' + 'a'.repeat(100_000));
    notionCandidates('x '.repeat(50_000));
    notionCandidates('https://www.notion.so/'.repeat(5000));
    assert.ok(Date.now() - start < 2000);
  });
  it('entrée non texte : aucun candidat, pas d\'exception', () => {
    assert.deepEqual(notionCandidates(undefined as unknown as string), []);
  });
});

let seq = 0;
function run(partial: Partial<ProposalRunView> & { status: RunStatus }): ProposalRunView {
  seq++;
  return { id: `r${seq}`, parentRunId: null, createdAt: `2026-11-26T10:${String(seq).padStart(2, '0')}:00Z`, refusedAt: null, authorized: false, ...partial };
}
function state(runs: ProposalRunView[], opts: { status?: 'actif' | 'clos'; notion?: string | null; hasAction?: boolean; reports?: Record<string, string | null> } = {}) {
  return notionLinkState({
    status: opts.status ?? 'actif', notion: opts.notion ?? null, hasAction: opts.hasAction ?? true, runs,
    reportOf: (id) => opts.reports?.[id] ?? null,
  });
}

describe('notionLinkState', () => {
  it('sans action du rôle : indisponible', () => {
    assert.deepEqual(state([], { hasAction: false }), { kind: 'indisponible' });
  });
  it('sujet clos : indisponible', () => {
    assert.deepEqual(state([], { status: 'clos' }), { kind: 'indisponible' });
  });
  it('sujet clos et lié : lié (le lien reste affiché)', () => {
    assert.deepEqual(state([], { status: 'clos', notion: PAGE_A }), { kind: 'lie', url: PAGE_A });
  });
  it('notion rempli : lie quel que soit le run, même sans action', () => {
    const r = run({ status: 'EN_COURS' });
    assert.deepEqual(state([r], { notion: PAGE_A }), { kind: 'lie', url: PAGE_A });
    assert.deepEqual(state([], { notion: PAGE_A, hasAction: false }), { kind: 'lie', url: PAGE_A });
  });
  it('aucun run : proposable', () => {
    assert.deepEqual(state([]), { kind: 'proposable', refusedAt: null, failedRunId: null });
  });
  it('racine en cours : en-cours', () => {
    const r = run({ status: 'EN_COURS' });
    assert.deepEqual(state([r]), { kind: 'en-cours', runId: r.id });
  });
  it('racine A_VALIDER sans refus ni suite : a-decider', () => {
    const r = run({ status: 'A_VALIDER' });
    assert.deepEqual(state([r]), { kind: 'a-decider', runId: r.id });
  });
  it('racine A_VALIDER refusée : proposable avec refusedAt', () => {
    const r = run({ status: 'A_VALIDER', refusedAt: '2026-11-26T11:00:00Z' });
    assert.deepEqual(state([r]), { kind: 'proposable', refusedAt: '2026-11-26T11:00:00Z', failedRunId: null });
  });
  it('refus puis nouvelle proposition : la plus récente décide', () => {
    const old = run({ status: 'A_VALIDER', refusedAt: '2026-11-26T11:00:00Z' });
    const fresh = run({ status: 'EN_COURS' });
    assert.deepEqual(state([old, fresh]), { kind: 'en-cours', runId: fresh.id });
    const decided = run({ status: 'A_VALIDER' });
    assert.deepEqual(state([old, decided]), { kind: 'a-decider', runId: decided.id });
  });
  for (const status of ['ECHEC', 'TIMEOUT', 'ARRETE', 'PANNE', 'PARTIEL', 'INCONNU'] as const) {
    it(`racine ${status} : proposable avec failedRunId`, () => {
      const r = run({ status });
      assert.deepEqual(state([r]), { kind: 'proposable', refusedAt: null, failedRunId: r.id, failedIsContinuation: false });
    });
  }
  it('suite autorisée en cours : en-cours sur la suite', () => {
    const root = run({ status: 'A_VALIDER' });
    const next = run({ status: 'EN_COURS', parentRunId: root.id, authorized: true });
    assert.deepEqual(state([root, next]), { kind: 'en-cours', runId: next.id });
  });
  it('suite autorisée en échec : proposable avec failedRunId de la suite', () => {
    const root = run({ status: 'A_VALIDER' });
    const next = run({ status: 'ECHEC', parentRunId: root.id, authorized: true });
    assert.deepEqual(state([root, next]), { kind: 'proposable', refusedAt: null, failedRunId: next.id, failedIsContinuation: true });
  });
  it('suite autorisée OK avec une seule URL : a-rattacher et candidat', () => {
    const root = run({ status: 'A_VALIDER' });
    const next = run({ status: 'OK', parentRunId: root.id, authorized: true });
    assert.deepEqual(state([root, next], { reports: { [next.id]: `Créé : ${PAGE_A}` } }), { kind: 'a-rattacher', runId: next.id, candidate: { url: PAGE_A } });
  });
  it('suite OK avec deux URL : candidat null (saisie)', () => {
    const root = run({ status: 'A_VALIDER' });
    const next = run({ status: 'OK', parentRunId: root.id, authorized: true });
    assert.deepEqual(state([root, next], { reports: { [next.id]: `${PAGE_A} ${PAGE_B}` } }), { kind: 'a-rattacher', runId: next.id, candidate: null });
  });
  it('suite OK sans URL, CR absent ou illisible : candidat null', () => {
    const root = run({ status: 'A_VALIDER' });
    const next = run({ status: 'OK', parentRunId: root.id, authorized: true });
    assert.deepEqual(state([root, next], { reports: { [next.id]: 'fait' } }), { kind: 'a-rattacher', runId: next.id, candidate: null });
    assert.deepEqual(state([root, next]), { kind: 'a-rattacher', runId: next.id, candidate: null });
    const throwing = notionLinkState({ status: 'actif', notion: null, hasAction: true, runs: [root, next], reportOf: () => { throw new Error('boom'); } });
    assert.deepEqual(throwing, { kind: 'a-rattacher', runId: next.id, candidate: null });
  });
  it('suite non autorisée ou d\'une autre racine : ignorée', () => {
    const root = run({ status: 'A_VALIDER' });
    const stray = run({ status: 'OK', parentRunId: root.id, authorized: false });
    const foreign = run({ status: 'OK', parentRunId: 'autre', authorized: true });
    assert.deepEqual(state([root, stray, foreign]), { kind: 'a-decider', runId: root.id });
  });
  it('la suite autorisée OK la plus récente l\'emporte', () => {
    const root = run({ status: 'A_VALIDER' });
    const first = run({ status: 'OK', parentRunId: root.id, authorized: true });
    const second = run({ status: 'OK', parentRunId: root.id, authorized: true });
    const out = state([root, first, second], { reports: { [first.id]: PAGE_A, [second.id]: PAGE_B } });
    assert.deepEqual(out, { kind: 'a-rattacher', runId: second.id, candidate: { url: PAGE_B } });
  });
});

describe('notionItemOf', () => {
  const items = [{ url: PAGE_A, title: 'a' }, { url: 'https://example.com/x', title: 'x' }];
  it('même page par identifiant, quelle que soit la forme', () => {
    assert.equal(notionItemOf(items, `https://notion.so/ws/base-${B}?p=${A}`)?.title, 'a');
  });
  it('à défaut, URL égale', () => {
    assert.equal(notionItemOf(items, 'https://example.com/x')?.title, 'x');
  });
  it('rien : null', () => {
    assert.equal(notionItemOf(items, PAGE_B), null);
  });
});
