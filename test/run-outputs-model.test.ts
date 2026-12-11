// Encart « Fichiers produits » groupé par run d'origine (#250) : regroupement du run et de ses ancêtres, gestes adressés
// au run d'origine de la ligne, présence dans « À décider ». Pur, sans DOM (les .tsx ne se chargent pas sous node --test).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { AncestorOutputs, RunDetail, RunOutput } from '../web/src/api.ts';
import {
  outputGesture, outputGroupsOf, outputNameId, outputsShownInDecide, performOutputGesture, totalOutputs,
} from '../web/src/runOutputsModel.ts';

const out = (n: number, name = `f${n}.pptx`): RunOutput => ({ n, name, state: 'ok' });

function run(outputs: RunOutput[], ancestorOutputs: AncestorOutputs[] = []): RunDetail {
  return { id: 'run-c', actionId: 'suite', label: 'Suite', createdAt: '2026-12-11T09:00:00.000Z', outputs, ancestorOutputs } as unknown as RunDetail;
}

const parent: AncestorOutputs = { runId: 'run-b', actionId: 'preparer-reunion', createdAt: '2026-12-10T08:30:00.000Z', outputs: [out(1, 'support.pptx')] };
const grand: AncestorOutputs = { runId: 'run-a', actionId: 'brief', createdAt: '2026-12-09T08:30:00.000Z', outputs: [out(1, 'notes.md'), out(2)] };

describe('outputGroupsOf', () => {
  it('pièces propres puis un groupe par ancêtre, dans l\'ordre reçu', () => {
    const groups = outputGroupsOf(run([out(1)], [parent, grand]));
    assert.deepEqual(groups.map((g) => [g.runId, g.own, g.outputs.length]), [['run-c', true, 1], ['run-b', false, 1], ['run-a', false, 2]]);
  });

  it('sans pièce propre : le groupe du run est omis, aucun groupe vide', () => {
    const groups = outputGroupsOf(run([], [parent]));
    assert.deepEqual(groups.map((g) => [g.runId, g.own]), [['run-b', false]]);
    assert.ok(groups.every((g) => g.outputs.length > 0));
  });

  it('un ancêtre sans pièce est omis', () => {
    const groups = outputGroupsOf(run([out(1)], [{ ...parent, outputs: [] }]));
    assert.deepEqual(groups.map((g) => g.runId), ['run-c']);
  });

  it('rien du tout : aucun groupe', () => {
    assert.deepEqual(outputGroupsOf(run([])), []);
  });

  it('ancien serveur sans ancestorOutputs : seulement les pièces propres', () => {
    const old = { id: 'r', actionId: 'a', createdAt: '2026-12-11T09:00:00.000Z', outputs: [out(1)] } as unknown as RunDetail;
    assert.equal(outputGroupsOf(old).length, 1);
  });

  it('le libellé d\'un groupe hérité dit l\'action et la date ; celui du run propre est vide', () => {
    const groups = outputGroupsOf(run([out(1)], [parent]), (id) => (id === 'preparer-reunion' ? 'Préparer la réunion' : null));
    assert.equal(groups[0]!.label, '');
    assert.match(groups[1]!.label, /^Préparer la réunion · /);
    assert.match(groups[1]!.label, /déc\./);
  });

  it('libellé inconnu : l\'id de l\'action', () => {
    assert.match(outputGroupsOf(run([], [parent]))[0]!.label, /^preparer-reunion · /);
  });
});

describe('totalOutputs', () => {
  it('somme les pièces de tous les groupes', () => {
    assert.equal(totalOutputs(outputGroupsOf(run([out(1)], [parent, grand]))), 4);
    assert.equal(totalOutputs([]), 0);
  });
});

describe('outputNameId', () => {
  it('id du bouton « nom » : run-file-<runId>-<n>', () => {
    assert.equal(outputNameId('run-b', 3), 'run-file-run-b-3');
  });
});

describe('gestes d\'une ligne héritée', () => {
  const groups = outputGroupsOf(run([out(1)], [parent]));
  const inherited = groups[1]!;

  it('le geste vise le runId du groupe d\'origine et le n de la pièce', () => {
    assert.deepEqual(outputGesture(inherited, inherited.outputs[0]!, 'open'), { kind: 'open', runId: 'run-b', n: 1 });
    assert.deepEqual(outputGesture(groups[0]!, groups[0]!.outputs[0]!, 'reveal'), { kind: 'reveal', runId: 'run-c', n: 1 });
  });

  it('« Ouvrir » appelle open avec le runId de l\'ancêtre, « Afficher » appelle reveal', async () => {
    const calls: string[] = [];
    const handlers = {
      open: async (runId: string, n: number) => { calls.push(`open ${runId} ${n}`); },
      reveal: async (runId: string, n: number) => { calls.push(`reveal ${runId} ${n}`); },
    };
    await performOutputGesture(outputGesture(inherited, inherited.outputs[0]!, 'open'), handlers);
    await performOutputGesture(outputGesture(inherited, inherited.outputs[0]!, 'reveal'), handlers);
    assert.deepEqual(calls, ['open run-b 1', 'reveal run-b 1']);
  });
});

describe('outputsShownInDecide', () => {
  const withOwn = run([out(1)]);
  const withInherited = run([], [parent]);
  const empty = run([]);

  it('brouillon, révision et recette : l\'encart sous le CR dès qu\'il y a une pièce, propre ou héritée', () => {
    for (const kind of ['brouillon', 'revision', 'recette'] as const) {
      assert.equal(outputsShownInDecide(kind, withOwn), true, kind);
      assert.equal(outputsShownInDecide(kind, withInherited), true, kind);
      assert.equal(outputsShownInDecide(kind, empty), false, kind);
    }
  });

  it('question, proposition, pièces : jamais', () => {
    for (const kind of ['question', 'proposition', 'pieces'] as const) {
      assert.equal(outputsShownInDecide(kind, withOwn), false, kind);
    }
  });
});

describe('câblage des vues (lu dans la source : les .tsx ne se chargent pas sous node --test)', () => {
  const source = (file: string): string => readFileSync(join(import.meta.dirname, '..', 'web', 'src', 'components', file), 'utf8');

  it('page du run et panneau en direct : l\'encart dès qu\'il y a une pièce, propre ou héritée', () => {
    for (const file of ['RunDetailView.tsx', 'LivePanel.tsx']) {
      assert.match(source(file), /outputGroupsOf\(run\)\.length > 0 \? <RunOutputs run=\{run\} \/> : null/, file);
      assert.doesNotMatch(source(file), /run\.outputs\.length > 0/, file);
    }
  });

  it('« À décider » : RunOutputs sous le compte rendu, avant la barre de gestes, gardé par outputsShownInDecide', () => {
    const text = source('DecideItem.tsx');
    assert.match(text, /<ReportExcerpt run=\{run\} \/>\s*\{outputsShownInDecide\(item\.kind, run\) \? <RunOutputs run=\{run\} \/> : null\}\s*<GestureBar/);
  });

  it('les gestes passent par le groupe d\'origine de la ligne', () => {
    assert.match(source('OutputRow.tsx'), /outputGesture\(group, output, kind\)/);
  });
});
