// Pièces des ancêtres d'une suite (#250, ADR-0033, ADR-0015) : `RunDetail.ancestorOutputs`. États recalculés contre
// l'action du registre COURANT de chaque ancêtre, jamais d'un meta.json ; aucun chemin absolu dans la réponse.
// Dossiers temporaires seulement.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { RunDetail } from '../src/contract/runs.ts';
import type { ScriptAction } from '../src/registry/schema.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import type { IndexedRun } from '../src/server/index.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { ancestorsOf, MAX_ANCESTOR_GROUPS, MAX_INHERITED_OUTPUTS } from '../src/server/run-outputs.ts';

const HOST = { host: '127.0.0.1:1' };

let base: string;
let sorties: string;
const cwds: Record<string, string> = {};
const ACTIONS = ['act-r', 'act-a', 'act-b', 'act-c'];

const action = (id: string, withRoot: boolean): ScriptAction => ({
  id, label: id, runner: 'script', provider: 'P', cwd: cwds[id]!, params: [], timeoutMs: 1, allowedTools: [], outputs: [],
  outputRoots: withRoot ? [{ root: sorties, glob: '**/*.pptx' }] : [], command: 'x.ps1', args: [], source: { file: 'f', line: 1 },
});

const write = (dir: string, name: string, content = 'x'): string => {
  const target = path.join(dir, name);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
  return target;
};

function fakeRun(id: string, actionId: string, parentRunId: string | null, outputs: unknown, createdAt = '2026-12-11T10:00:00.000Z'): IndexedRun {
  return {
    folder: id, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 1, size: 1 }, marksStat: null, reportCache: null,
    marks: { readAt: null },
    meta: {
      schemaVersion: 1, id, actionId, provider: 'Test', runner: 'script', status: 'OK', cause: null, params: {},
      createdAt, startedAt: null, endedAt: null, durationMs: null, costUsd: null,
      sessionId: null, parentRunId,
      // L'instantané d'action de meta.json ne porte aucun chemin (il ferait sortir un dossier dans le détail) et ne fait jamais foi.
      action: { label: actionId }, outputs, permissionDenials: null,
    },
  } as unknown as IndexedRun;
}

function makeApp(runs: IndexedRun[], rootFor: (id: string) => boolean) {
  const index = {
    list: () => runs, get: (id: string) => runs.find((run) => run.folder === id), report: () => null, errors: () => [], epoch: 1, startedAt: 0,
  } as unknown as IndexReader;
  const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
  return createApp({
    index, marks, search: new SearchIndex(), distDir: base, getPort: () => 1,
    registry: { actions: ACTIONS.map((id) => action(id, rootFor(id))), journeys: [] },
  });
}

const detailOf = async (app: ReturnType<typeof makeApp>, id: string): Promise<{ detail: RunDetail; text: string }> => {
  const res = await app.request(`/api/runs/${id}`, { headers: HOST });
  assert.equal(res.status, 200);
  const text = await res.text();
  return { detail: JSON.parse(text) as RunDetail, text };
};

before(() => {
  base = realpathSync(mkdtempSync(path.join(tmpdir(), 'izy-os-inherited-')));
  sorties = path.join(base, 'sorties');
  mkdirSync(sorties);
  for (const id of ACTIONS) {
    cwds[id] = path.join(base, id);
    mkdirSync(cwds[id]!);
  }
});
after(() => rmSync(base, { recursive: true, force: true }));

describe('ancestorsOf', () => {
  const chain = (links: Record<string, string | null>) => ({
    get: (id: string) => (id in links ? fakeRun(id, 'act-a', links[id]!, []) : undefined),
  });

  it('parent d’abord, puis grand-parent, jusqu’à la racine', () => {
    const index = chain({ r: null, a: 'r', b: 'a', c: 'b' });
    assert.deepEqual(ancestorsOf(index, index.get('c')!).map((run) => run.folder), ['b', 'a', 'r']);
  });

  it('un run sans parent n’a aucun ancêtre', () => {
    const index = chain({ r: null });
    assert.deepEqual(ancestorsOf(index, index.get('r')!), []);
  });

  it('une boucle ne bloque pas et ne répète aucun run', () => {
    const index = chain({ a: 'c', b: 'a', c: 'b' });
    assert.deepEqual(ancestorsOf(index, index.get('c')!).map((run) => run.folder), ['b', 'a']);
  });

  it('un parent absent de l’index arrête la remontée', () => {
    const index = chain({ a: 'inconnu', b: 'a', c: 'b' });
    assert.deepEqual(ancestorsOf(index, index.get('c')!).map((run) => run.folder), ['b', 'a']);
  });

  it('une lignée de plus de 1 000 runs est coupée sans boucle', () => {
    const links: Record<string, string | null> = { r0: null };
    for (let i = 1; i <= 1_500; i++) links[`r${i}`] = `r${i - 1}`;
    const index = chain(links);
    const found = ancestorsOf(index, index.get('r1500')!);
    assert.equal(found.length, 1_000);
    assert.equal(found[0]!.folder, 'r1499');
  });
});

describe('ancestorOutputs du détail d’un run', () => {
  let runs: IndexedRun[];

  /** Lignée r → a → b → c. `shared` est dans r et dans a ; b et c ont chacun leur fichier. */
  function lineage(): void {
    const shared = write(sorties, 'shared.pptx');
    const rOnly = write(cwds['act-r']!, 'r.md');
    const aOnly = write(cwds['act-a']!, 'a.md');
    const aDeck = write(sorties, 'a/deck.pptx');
    const bOnly = write(cwds['act-b']!, 'b.md');
    runs = [
      // Même fichier, noté autrement (`..`) : dédoublonné par chemin normalisé.
      fakeRun('r', 'act-r', null, [path.join(sorties, 'x', '..', 'shared.pptx'), rOnly], '2026-12-11T08:00:00.000Z'),
      fakeRun('a', 'act-a', 'r', [aOnly, shared, aDeck], '2026-12-11T09:00:00.000Z'),
      fakeRun('b', 'act-b', 'a', [bOnly], '2026-12-11T10:00:00.000Z'),
      fakeRun('c', 'act-c', 'b', [], '2026-12-11T11:00:00.000Z'),
    ];
  }

  before(lineage);

  it('une suite sans pièce propre rend les groupes b, a, r dans cet ordre, `n` pris dans le run d’origine', async () => {
    const { detail } = await detailOf(makeApp(runs, () => true), 'c');
    assert.deepEqual(detail.outputs, []);
    assert.deepEqual(detail.ancestorOutputs, [
      { runId: 'b', actionId: 'act-b', createdAt: '2026-12-11T10:00:00.000Z', outputs: [{ n: 0, name: 'b.md', state: 'ok' }] },
      {
        runId: 'a', actionId: 'act-a', createdAt: '2026-12-11T09:00:00.000Z',
        outputs: [{ n: 0, name: 'a.md', state: 'ok' }, { n: 1, name: 'shared.pptx', state: 'ok' }, { n: 2, name: 'deck.pptx', state: 'ok' }],
      },
      { runId: 'r', actionId: 'act-r', createdAt: '2026-12-11T08:00:00.000Z', outputs: [{ n: 1, name: 'r.md', state: 'ok' }] },
    ]);
  });

  it('seuls les ancêtres qui ont au moins une pièce apparaissent', async () => {
    const withoutB = runs.map((run) => (run.folder === 'b' ? fakeRun('b', 'act-b', 'a', []) : run));
    const { detail } = await detailOf(makeApp(withoutB, () => true), 'c');
    assert.deepEqual(detail.ancestorOutputs.map((group) => group.runId), ['a', 'r']);
  });

  it('une pièce propre identique à celle d’un ancêtre n’apparaît que dans outputs', async () => {
    const own = [path.join(cwds['act-a']!, 'a.md')];
    const withOwn = runs.map((run) => (run.folder === 'c' ? fakeRun('c', 'act-c', 'b', own) : run));
    const { detail } = await detailOf(makeApp(withOwn, () => true), 'c');
    assert.deepEqual(detail.outputs.map((out) => out.name), ['a.md']);
    const a = detail.ancestorOutputs.find((group) => group.runId === 'a')!;
    assert.deepEqual(a.outputs.map((out) => out.name), ['shared.pptx', 'deck.pptx']);
  });

  it('états calculés pour l’action de chaque ancêtre : racine retirée du registre pour a seul → outside, fichier supprimé → absent', async () => {
    const gone = write(cwds['act-b']!, 'gone.md');
    const sansB = runs.map((run) => (run.folder === 'b' ? fakeRun('b', 'act-b', 'a', [gone]) : run));
    unlinkSync(gone);
    const withRoot = await detailOf(makeApp(sansB, () => true), 'c');
    const states = (detail: RunDetail, runId: string) => detail.ancestorOutputs.find((group) => group.runId === runId)!.outputs.map((out) => out.state);
    assert.deepEqual(states(withRoot.detail, 'a'), ['ok', 'ok', 'ok']);
    assert.deepEqual(states(withRoot.detail, 'b'), ['absent']);
    // Sans la racine déclarée, les pièces de a sous `sorties` sortent du registre ; r, sous son cwd, reste ok.
    const withoutRoot = await detailOf(makeApp(sansB, () => false), 'c');
    assert.deepEqual(states(withoutRoot.detail, 'a'), ['ok', 'outside', 'outside']);
    assert.deepEqual(states(withoutRoot.detail, 'r'), ['ok']);
    // Action retirée du registre : action-absente, jamais d'après le meta.json forgé.
    const orphan = runs.map((run) => (run.folder === 'a' ? fakeRun('a', 'act-disparue', 'r', [path.join(cwds['act-a']!, 'a.md')]) : run));
    const gonePlain = await detailOf(makeApp(orphan, () => true), 'c');
    assert.deepEqual(states(gonePlain.detail, 'a'), ['action-absente']);
  });

  it('boucle dans la lignée (a.parentRunId = c) : la réponse arrive, chaque ancêtre une fois', async () => {
    const looping = runs.map((run) => (run.folder === 'r' ? fakeRun('r', 'act-r', 'c', run.meta.outputs) : run));
    const { detail } = await detailOf(makeApp(looping, () => true), 'c');
    assert.deepEqual(detail.ancestorOutputs.map((group) => group.runId), ['b', 'a', 'r']);
  });

  it('aucun chemin absolu dans le JSON du détail', async () => {
    const { text } = await detailOf(makeApp(runs, () => true), 'c');
    const lower = text.toLowerCase();
    // Le JSON échappe les antislashs : on cherche la forme brute, la forme JSON et la forme à barres obliques.
    for (const form of [base, JSON.stringify(base).slice(1, -1), base.replaceAll('\\', '/')]) {
      assert.ok(!lower.includes(form.toLowerCase()), 'le dossier temporaire ne doit pas apparaître');
    }
  });

  it('un run sans parent : ancestorOutputs vaut [] et ses propres pièces sont inchangées', async () => {
    const { detail } = await detailOf(makeApp(runs, () => true), 'r');
    assert.deepEqual(detail.ancestorOutputs, []);
    assert.deepEqual(detail.outputs, [{ n: 0, name: 'shared.pptx', state: 'ok' }, { n: 1, name: 'r.md', state: 'ok' }]);
  });

  it('un run dont les ancêtres n’ont aucune pièce : []', async () => {
    const bare = [fakeRun('p', 'act-r', null, []), fakeRun('q', 'act-a', 'p', [])];
    const { detail } = await detailOf(makeApp(bare, () => true), 'q');
    assert.deepEqual(detail.ancestorOutputs, []);
  });

  it('parent absent de l’index : la remontée s’arrête, les ancêtres déjà vus restent', async () => {
    const orphaned = runs.map((run) => (run.folder === 'a' ? fakeRun('a', 'act-a', 'disparu', run.meta.outputs) : run));
    const { detail } = await detailOf(makeApp(orphaned, () => true), 'c');
    assert.deepEqual(detail.ancestorOutputs.map((group) => group.runId), ['b', 'a']);
  });

  it('le détail d’un ancêtre garde ses propres sorties : l’héritage ne remonte pas vers les frères ni les descendants', async () => {
    const { detail } = await detailOf(makeApp(runs, () => true), 'a');
    assert.deepEqual(detail.ancestorOutputs.map((group) => group.runId), ['r']);
  });
});

describe('plafonds', () => {
  it('10 ancêtres au plus, 50 pièces au plus au total, les plus proches d’abord', async () => {
    const dir = cwds['act-r']!;
    const runs: IndexedRun[] = [];
    // 14 ancêtres de 6 pièces chacun : le plafond de 50 pièces tombe avant celui des 10 groupes (8 groupes pleins + 1 de 2 pièces = 9 groupes).
    for (let i = 0; i < 14; i++) {
      const files = Array.from({ length: 6 }, (_, j) => write(dir, `cap/${i}-${j}.md`));
      runs.push(fakeRun(`g${i}`, 'act-r', i === 0 ? null : `g${i - 1}`, files));
    }
    runs.push(fakeRun('leaf', 'act-a', 'g13', []));
    const { detail } = await detailOf(makeApp(runs, () => true), 'leaf');
    const groups = detail.ancestorOutputs;
    assert.equal(MAX_ANCESTOR_GROUPS, 10);
    assert.equal(MAX_INHERITED_OUTPUTS, 50);
    assert.equal(groups.reduce((sum, group) => sum + group.outputs.length, 0), 50);
    assert.equal(groups[0]!.runId, 'g13');
    assert.ok(groups.length <= 10);
    assert.deepEqual(groups.map((group) => group.runId), ['g13', 'g12', 'g11', 'g10', 'g9', 'g8', 'g7', 'g6', 'g5']);
  });

  it('une pièce écartée par le plafond de position (n ≥ 50) chez un ancêtre proche reste visible chez un ancêtre plus loin', async () => {
    const shared = write(cwds['act-r']!, 'cap3/shared.md');
    // 50 entrées invalides occupent les positions 0 à 49 : la pièce valide est en position 50, hors plafond.
    const near = [...Array.from({ length: 50 }, () => 'pas-un-chemin'), shared];
    const runs = [fakeRun('far', 'act-r', null, [shared]), fakeRun('near', 'act-r', 'far', near), fakeRun('leaf', 'act-a', 'near', [])];
    const { detail } = await detailOf(makeApp(runs, () => true), 'leaf');
    assert.deepEqual(detail.ancestorOutputs.map((group) => group.runId), ['far']);
    assert.deepEqual(detail.ancestorOutputs[0]!.outputs, [{ n: 0, name: 'shared.md', state: 'ok' }]);
  });

  it('10 groupes d’une pièce : le onzième n’apparaît pas', async () => {
    const dir = cwds['act-r']!;
    const runs: IndexedRun[] = [];
    for (let i = 0; i < 12; i++) runs.push(fakeRun(`h${i}`, 'act-r', i === 0 ? null : `h${i - 1}`, [write(dir, `cap2/${i}.md`)]));
    runs.push(fakeRun('leaf', 'act-a', 'h11', []));
    const { detail } = await detailOf(makeApp(runs, () => true), 'leaf');
    assert.equal(detail.ancestorOutputs.length, 10);
    assert.equal(detail.ancestorOutputs[9]!.runId, 'h2');
  });
});
