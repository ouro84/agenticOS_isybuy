// Icône du support et liste des pièces dans l'agenda (#250, ADR-0071) : modèle pur (`supportIconOf`) et câblage de
// `TodayView.tsx`, lu dans la source (les .tsx ne se chargent pas sous `node --test`).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { MeetingView } from '../web/src/api.ts';
import { prepWhenOf, supportIconOf } from '../web/src/todayModel.ts';

type Support = NonNullable<NonNullable<MeetingView['prep']>['support']>;
const meeting = (support: Support | null): MeetingView => ({
  start: '2026-12-14T09:00:00.000Z', end: '2026-12-14T10:00:00.000Z', title: 'Comité', url: null, day: '2026-12-14',
  prep: { actionId: 'prep', label: 'Préparer', param: 'quand', value: '2026-12-14_1000', launchable: true, support },
});
const ready = (over: Partial<Extract<Support, { state: 'ready' }>> = {}): Support => ({
  state: 'ready', runId: 'run-suite', at: '2026-12-14T08:00:00.000Z', pending: false,
  output: { runId: 'run-parent', n: 2, name: 'Comité.pptx' }, ...over,
});

describe('supportIconOf', () => {
  it('support prêt avec pièce : le run propriétaire, la position, le nom, PPT pour un .pptx', () => {
    assert.deepEqual(supportIconOf(meeting(ready())), {
      runId: 'run-parent', detailRunId: 'run-suite', n: 2, name: 'Comité.pptx', kind: 'PPT', label: 'Ouvrir Comité.pptx dans l’application associée',
    });
  });

  it('detailRunId est le dernier run de la réunion : sa liste de pièces remonte la lignée', () => {
    assert.equal(supportIconOf(meeting(ready({ runId: 'dernier', output: { runId: 'ancetre', n: 0, name: 'a.pptx' } })))?.detailRunId, 'dernier');
  });

  it('une autre extension donne DOC ; la casse de .PPTX est sans effet', () => {
    assert.equal(supportIconOf(meeting(ready({ output: { runId: 'r', n: 0, name: 'notes.md' } })))?.kind, 'DOC');
    assert.equal(supportIconOf(meeting(ready({ output: { runId: 'r', n: 0, name: 'DECK.PPTX' } })))?.kind, 'PPT');
  });

  it('brouillon en attente : l’icône est là quand même', () => {
    assert.notEqual(supportIconOf(meeting(ready({ pending: true }))), null);
  });

  it('prêt sans pièce, en cours, à décider, échoué, sans support, sans préparation : pas d’icône', () => {
    assert.equal(supportIconOf(meeting(ready({ output: null }))), null);
    assert.equal(supportIconOf(meeting({ state: 'running', runId: 'r', since: '2026-12-14T08:00:00.000Z' })), null);
    assert.equal(supportIconOf(meeting({ state: 'waiting', runId: 'r', status: 'A_VALIDER' })), null);
    assert.equal(supportIconOf(meeting({ state: 'failed', runId: 'r', status: 'PANNE', at: '2026-12-14T08:00:00.000Z' })), null);
    assert.equal(supportIconOf(meeting(null)), null);
    assert.equal(supportIconOf({ ...meeting(null), prep: null }), null);
  });

  it('le nom de l’application ne figure pas dans le libellé (il dépend du poste)', () => {
    assert.doesNotMatch(supportIconOf(meeting(ready()))!.label, /PowerPoint|Word/i);
  });
});

describe('prepWhenOf : la date de la confirmation « Préparer »', () => {
  const withValue = (value: string): MeetingView => ({ ...meeting(null), prep: { ...meeting(null).prep!, value } });
  it('jour + heure envoyés : « AAAA-MM-JJ à HH:MM »', () => {
    assert.equal(prepWhenOf(withValue('2026-12-14_1000')), '2026-12-14 à 10:00');
    assert.equal(prepWhenOf(withValue('2026-12-14_0905')), '2026-12-14 à 09:05');
  });
  it('jour seul envoyé : le jour de la réunion, comme avant', () => {
    assert.equal(prepWhenOf(withValue('2026-12-14')), '2026-12-14');
  });
  it('sans préparation : le jour de la réunion', () => {
    assert.equal(prepWhenOf({ ...meeting(null), prep: null }), '2026-12-14');
  });
});

describe('câblage de l’agenda (lu dans la source)', () => {
  const source = readFileSync(join(import.meta.dirname, '..', 'web', 'src', 'components', 'TodayView.tsx'), 'utf8').replace(/\r\n/g, '\n');

  it('l’icône ouvre la pièce de son run propriétaire, avec le libellé du modèle', () => {
    assert.match(source, /supportIconOf\(meeting\)/);
    assert.match(source, /openOutput\(icon\.runId, icon\.n\)/);
    assert.match(source, /aria-label=\{icon\.label\}/);
  });

  it('le bouton « Ouvrir le support » vise aussi le run propriétaire de la pièce, pas le dernier run', () => {
    assert.match(source, /openOutput\(output\.runId, output\.n\)/);
    assert.doesNotMatch(source, /openOutput\(support\.runId/);
  });

  it('une erreur d’ouverture passe par outputErrorText : jamais le texte reçu, donc jamais un chemin', () => {
    assert.match(source, /outputErrorText\(/);
    assert.doesNotMatch(source, /\b(?:err|error)\.message\b/, 'aucun texte d’erreur brut à l’écran');
  });

  it('la confirmation « Préparer » montre la date envoyée, heure comprise', () => {
    assert.match(source, /<dd>\{prepWhenOf\(meeting\)\}<\/dd>/);
  });

  it('le détail du run ne se charge qu’à l’ouverture du dépliant : useRun est dans un composant monté ouvert seulement', () => {
    assert.equal((source.match(/useRun\(/g) ?? []).length, 1);
    const panel = source.indexOf('function SupportPieces');
    assert.ok(panel > 0 && source.indexOf('useRun(') > panel);
    assert.match(source, /\{piecesOpen && icon \? <SupportPieces runId=\{icon\.detailRunId\} \/> : null\}/);
    assert.match(source, /<RunOutputs run=\{data\} \/>/);
    assert.match(source, /aria-expanded=\{piecesOpen\}/);
  });
});
