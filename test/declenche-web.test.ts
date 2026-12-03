/// <reference lib="dom" />
// Écran de la sonde d'événements (#46, ADR-0052, maquette docs/design/sonde-collecte-46-77) : bilan et lien de chaque
// départ (logique pure), appels de la route brouillon, et ce que les composants et les feuilles de style doivent porter
// (lu dans les sources : les .tsx ne s'importent pas sous node).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import type { Declenchement, RunSummary } from '../web/src/api.ts';
import { cleanReason, ISSUE_GLYPH, ISSUE_LABEL, ISSUE_ORDER, runLink, runsById, summaryParts } from '../web/src/declencheModel.ts';
import { clearBrouillon, setBrouillon } from '../web/src/decideApi.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const read = (...parts: string[]): string => readFileSync(join(WEB, ...parts), 'utf8').replace(/\r\n/g, '\n');
const bare = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

const entry = (issue: Declenchement['issue'], over: Partial<Declenchement> = {}): Declenchement => ({
  evenement: 'recette', ref: 'IDT-1', cle: 'recette:IDT-1', issue, ...over,
});
const run = (id: string, over: Partial<RunSummary> = {}): RunSummary => ({
  id, actionId: 'product-recette', label: 'Recette', provider: 'AgentPO', runner: 'claude', status: 'OK', cause: null,
  createdAt: '2026-12-04T10:00:00.000Z', startedAt: null, endedAt: null, durationMs: null, costUsd: null, sessionId: null,
  parentRunId: null, readAt: null, hasTranscript: false, outputsCount: 0, queued: false, ...over,
}) as RunSummary;

describe('summaryParts : le bilan en une ligne', () => {
  it('compte chaque issue présente, dans l’ordre, accorde le pluriel et met les lancés en gras', () => {
    const parts = summaryParts([entry('lance'), entry('lance'), entry('doublon'), entry('refuse', { raison: 'plafond atteint : 10/10 aujourd’hui' }), entry('invalide', { cle: null })]);
    assert.deepEqual(parts.map((p) => p.text), [
      '2\u00a0lancés', '1\u00a0doublon', '1\u00a0refusé (plafond atteint : 10/10 aujourd’hui)', '1\u00a0invalide',
    ]);
    assert.deepEqual(parts.map((p) => p.strong), [true, false, false, false]);
  });
  it('les raisons de refus distinctes se joignent, les identiques se confondent', () => {
    const parts = summaryParts([entry('refuse', { raison: 'pause' }), entry('refuse', { raison: 'pause' }), entry('refuse', { raison: 'plafond' })]);
    assert.equal(parts[0]?.text, '3\u00a0refusés (pause ; plafond)');
  });
  it('un refus sans raison n’ouvre pas de parenthèse ; une erreur garde son compte', () => {
    assert.deepEqual(summaryParts([entry('refuse'), entry('erreur'), entry('erreur')]).map((p) => p.text), ['1\u00a0refusé', '2\u00a0erreurs']);
  });
  it('liste vide : aucun morceau', () => {
    assert.deepEqual(summaryParts([]), []);
  });
});

describe('issues', () => {
  it('chaque issue a un libellé et une forme de statut distincte de la couleur', () => {
    for (const issue of ISSUE_ORDER) {
      assert.ok(ISSUE_LABEL[issue].length > 0);
      assert.ok(ISSUE_GLYPH[issue]);
    }
    assert.deepEqual(ISSUE_ORDER.map((i) => ISSUE_GLYPH[i]), ['OK', 'ARRETE', 'PARTIEL', 'PANNE', 'PANNE']);
  });
});

describe('cleanReason', () => {
  it('une ligne, bornée à 200 caractères', () => {
    assert.equal(cleanReason('plafond\n  atteint'), 'plafond atteint');
    assert.equal(cleanReason('x'.repeat(500))?.length, 200);
    assert.equal(cleanReason('   '), null);
    assert.equal(cleanReason(undefined), null);
  });
});

describe('runLink : la colonne « Run »', () => {
  const runs = runsById([run('r-lance'), run('r-doublon', { createdAt: '2026-12-03T14:00:00.000Z', status: 'PARTIEL' })]);
  it('lancé : action et heure, avec la pastille de statut de la liste', () => {
    const link = runLink(entry('lance', { runId: 'r-lance' }), runs);
    assert.equal(link?.id, 'r-lance');
    assert.equal(link?.status, 'OK');
    assert.match(link?.label ?? '', /^product-recette · \d\d:\d\d$/);
  });
  it('doublon : « déjà traité » et la date du run qui avait la clé', () => {
    const link = runLink(entry('doublon', { runId: 'r-doublon' }), runs);
    assert.equal(link?.status, 'PARTIEL');
    assert.match(link?.label ?? '', /^déjà traité · /);
  });
  it('run absent de la liste : l’id seul, sans pastille', () => {
    assert.deepEqual(runLink(entry('lance', { runId: 'inconnu' }), runs), { id: 'inconnu', status: null, label: 'inconnu' });
  });
  it('sans runId (refus, erreur, invalide) : aucun lien', () => {
    for (const issue of ['refuse', 'erreur', 'invalide'] as const) assert.equal(runLink(entry(issue), runs), null);
  });
});

describe('setBrouillon et clearBrouillon', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  function stub(response: Response): { calls: Array<{ url: string; init: RequestInit }> } {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return response;
    }) as typeof fetch;
    return { calls };
  }
  it('POST /api/runs/:id/brouillon avec { outcome } et la garde X-AgenticOS', async () => {
    const { calls } = stub(Response.json({ id: 'b 1' }));
    await setBrouillon('b 1', 'relu');
    assert.equal(calls[0]?.url, '/api/runs/b%201/brouillon');
    assert.equal(calls[0]?.init.method, 'POST');
    assert.equal(calls[0]?.init.body, JSON.stringify({ outcome: 'relu' }));
    assert.equal((calls[0]?.init.headers as Record<string, string>)['X-AgenticOS'], '1');
  });
  it('DELETE annule, sans corps', async () => {
    const { calls } = stub(Response.json({ id: 'b1' }));
    await clearBrouillon('b1');
    assert.equal(calls[0]?.init.method, 'DELETE');
    assert.equal(calls[0]?.init.body, undefined);
  });
  it('un 409 remonte la raison du serveur', async () => {
    stub(Response.json({ error: 'pas un brouillon', code: 'not-a-brouillon' }, { status: 409 }));
    await assert.rejects(setBrouillon('b1', 'classe'), (err: Error & { status?: number }) => err.status === 409 && err.message === 'pas un brouillon');
  });
});

describe('branchements', () => {
  it('la page d’un run monte le panneau sous le compte rendu, seulement quand le détail porte des départs', () => {
    const view = read('components', 'RunDetailView.tsx');
    assert.match(view, /run\.declenchements && run\.declenchements\.length > 0 \? <Declenchements items=\{run\.declenchements\} \/>/);
    assert.ok(view.indexOf('id="cr-title"') < view.indexOf('<Declenchements'));
    assert.ok(view.indexOf('<Declenchements') < view.indexOf('<RunExtras run={run} />\n        </div>'));
  });
  it('le panneau est un tableau à quatre colonnes avec les glyphes de statut', () => {
    const panel = read('components', 'Declenchements.tsx');
    for (const head of ['Événement', 'Clé', 'Issue', 'Run']) assert.ok(panel.includes(`<th scope="col">${head}</th>`), head);
    assert.match(panel, /StatusGlyph status=\{ISSUE_GLYPH\[entry\.issue\]\}/);
    assert.match(panel, /StatusBadge status=\{link\.status\} compact/);
    assert.match(panel, /runPath\(link\.id\)/);
  });
  it('le panneau relit les runs seulement à la fin d\'un run, et seulement si une ligne porte un runId', () => {
    const panel = read('components', 'Declenchements.tsx');
    assert.match(panel, /useRunsOnSettle\(RECENT_RUNS, items\.some\(\(entry\) => entry\.runId !== undefined\)\)/);
    assert.doesNotMatch(panel, /useRuns\(/);
    const hooks = read('hooks.ts');
    const settled = /const settledChanged = [^;]*;/s.exec(hooks)?.[0] ?? '';
    for (const type of ['hello', 'end', 'removed', 'rescan']) assert.ok(settled.includes(`'${type}'`), type);
    for (const type of ['run', 'tick']) assert.ok(!settled.includes(`'${type}'`), `jamais ${type}`);
  });
  it('la ligne d’un brouillon porte la marque ardoise et les gestes appellent la route brouillon', () => {
    const item = read('components', 'DecideItem.tsx');
    assert.match(item, /className="dkind dkind--auto"/);
    assert.match(item, /<AutoGlyph \/>/);
    assert.match(item, /setBrouillon\(item\.decideOn, 'classe'\)/);
    assert.match(item, /setBrouillon\(item\.decideOn, 'relu'\)/);
    assert.match(item, /Brouillon relu \?/);
  });
  it('la trace et le lot annulent un brouillon par sa route, comme une recette', () => {
    const view = read('components', 'DecideView.tsx');
    assert.equal(view.match(/clearBrouillon\(/g)?.length, 2);
  });
});

describe('feuilles de style', () => {
  const css = bare(read('declenche.css'));
  const decide = bare(read('decide.css'));
  it('reprend les classes de la maquette', () => {
    for (const cls of ['.tg', '.tg__sum', '.tg-table', '.tg-iss', '.tg-run', '.tg-why']) assert.ok(css.includes(cls), cls);
    for (const issue of ['lance', 'doublon', 'refuse', 'erreur', 'invalide']) assert.ok(css.includes(`data-issue='${issue}'`), issue);
    assert.ok(decide.includes('.dkind--auto'));
  });
  it('aucune couleur en dur', () => {
    assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(|oklch\(|hsl\(/i.test(css), 'declenche.css');
    const auto = decide.split('\n').filter((l) => l.includes('.dkind--auto')).join('\n');
    assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(|oklch\(/i.test(auto), '.dkind--auto');
  });
  it('sous 820 px le tableau passe en cartes, avec des cibles de 44 px', () => {
    const small = css.slice(css.indexOf('@media (max-width: 819.98px)'));
    assert.match(small, /\.tg-table tr\s*\{[^}]*display: grid/);
    assert.match(small, /\.tg-table thead,\s*\.tg-table colgroup\s*\{\s*display: none/);
    assert.match(small, /\.tg-run\s*\{\s*min-height: var\(--touch\)/);
  });
  it('rien ne force une largeur : colonnes en table-layout fixe, texte qui se replie', () => {
    assert.match(css, /table-layout: fixed/);
    assert.match(css, /overflow-wrap: anywhere/);
    assert.ok(!/min-width:\s*\d{3,}px/.test(css));
  });
});
