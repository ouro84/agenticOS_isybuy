/// <reference lib="dom" />
// Logique pure du bloc Notion d'un sujet et des commandes de sujet de la palette (#38, ADR-0037, lot G).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NotionLinkState } from '../web/src/api.ts';
import {
  FAILED_CONTINUATION_WARNING, attachLabel, attachUrlProblem, describeNotionError, notionChipStatus, notionItemTitle, notionLineView,
} from '../web/src/notionLinkModel.ts';
import { matchCommands, subjectCommands } from '../web/src/palette.ts';

const fmt = (iso: string): string => `le ${iso.slice(0, 10)}`;
const view = (link: NotionLinkState | undefined | null) => notionLineView(link, { formatDate: fmt });
const URL_A = 'https://www.notion.so/Item-0123456789abcdef0123456789abcdef';

describe('ligne compacte (#131)', () => {
  it('seul un sujet local sans proposition passée se réduit à la pastille', () => {
    assert.equal(view({ kind: 'proposable', refusedAt: null, failedRunId: null })?.compact, true);
    assert.equal(view({ kind: 'proposable', refusedAt: '2026-12-01T10:00:00.000Z', failedRunId: null })?.compact, false);
    assert.equal(view({ kind: 'proposable', refusedAt: null, failedRunId: 'r1' })?.compact, false);
    assert.equal(view({ kind: 'en-cours', runId: 'r2' })?.compact, false);
  });
});

describe('indisponible avec motif (C5)', () => {
  it('une ligne sans bouton ni lien, qui dit le motif ; sans motif, aucune ligne', () => {
    const line = view({ kind: 'indisponible', reason: 'la valeur notion de sujet.yaml est illisible' });
    assert.equal(line?.kind, 'indisponible');
    assert.equal(line?.propose, false);
    assert.equal(line?.runId, null);
    assert.match(line?.text ?? '', /illisible/);
    assert.equal(view({ kind: 'indisponible' }), null);
  });
});

describe('describeNotionError : 409 selon l’état (C5)', () => {
  const conflict = (kind: string | null, runId: string | null = null) => ({ status: 409, message: 'état', kind, runId });
  it('en-cours : run qui tourne, avec le lien', () => {
    const out = describeNotionError(conflict('en-cours', 'r1'), 'propose');
    assert.deepEqual([out.kind, out.runId, out.runLabel], ['occupe', 'r1', 'Ouvrir le run en cours']);
  });
  it('a-decider : message propre, lien vers le CR à décider, pas « un run tourne »', () => {
    const out = describeNotionError(conflict('a-decider', 'r2'), 'propose');
    assert.equal(out.kind, 'etat');
    assert.match(out.message, /décision/);
    assert.deepEqual([out.runId, out.runLabel, out.runTo], ['r2', 'Décider', '/runs?view=a-decider&run=r2']);
  });
  it('autres états : message par état, jamais de runId', () => {
    for (const kind of ['a-rattacher', 'lie', 'indisponible', 'proposable']) {
      const out = describeNotionError(conflict(kind, 'r9'), 'propose');
      assert.equal(out.kind, 'etat', kind);
      assert.equal(out.runId, null, kind);
      assert.equal(out.stale, true, kind);
    }
    assert.match(describeNotionError(conflict('a-rattacher'), 'propose').message, /rattacher/);
    assert.match(describeNotionError(conflict('lie'), 'link').message, /déjà rattaché/);
  });
  it('serveur plus ancien (sans kind) : runId = run qui tourne, sinon message du serveur', () => {
    assert.equal(describeNotionError(conflict(null, 'r1'), 'propose').kind, 'occupe');
    assert.match(describeNotionError(conflict(null), 'propose').message, /état/);
  });
});

describe('notionLineView : un état, une ligne', () => {
  it('aucune ligne sans état, indisponible ou lié', () => {
    assert.equal(view(undefined), null);
    assert.equal(view(null), null);
    assert.equal(view({ kind: 'indisponible' }), null);
    assert.equal(view({ kind: 'lie', url: 'https://www.notion.so/x' }), null);
  });

  it('a : local, bouton Proposer seul', () => {
    const line = view({ kind: 'proposable', refusedAt: null, failedRunId: null });
    assert.equal(line?.kind, 'proposable');
    assert.equal(line?.propose, true);
    assert.equal(line?.status, null);
    assert.equal(line?.warning, null);
    assert.equal(line?.runId, null);
    assert.equal(line?.askUrl, false);
  });

  it('b : en cours, lien vers le run, pas de bouton', () => {
    const line = view({ kind: 'en-cours', runId: 'r1' });
    assert.deepEqual([line?.status, line?.propose, line?.runId, line?.runLabel], ['EN_COURS', false, 'r1', 'Suivre le run']);
    assert.equal(line?.runTo, null);
  });

  it('c : à décider, lien vers le CR à valider', () => {
    const line = view({ kind: 'a-decider', runId: 'r2' });
    assert.deepEqual([line?.status, line?.propose, line?.runId, line?.runLabel], ['A_VALIDER', false, 'r2', 'Décider']);
    assert.equal(line?.runTo, '/runs?view=a-decider&run=r2');
  });

  it('d : refusée le …, bouton de nouveau', () => {
    const line = view({ kind: 'proposable', refusedAt: '2026-11-26T10:52:00Z', failedRunId: null });
    assert.equal(line?.title, 'Proposition refusée le le 2026-11-26');
    assert.equal(line?.propose, true);
  });

  it('e : une candidate, bouton Rattacher, pas de champ', () => {
    const line = view({ kind: 'a-rattacher', runId: 'r3', candidate: { url: URL_A } });
    assert.equal(line?.candidateUrl, URL_A);
    assert.equal(line?.askUrl, false);
    assert.equal(line?.propose, false);
    assert.equal(line?.status, 'OK');
  });

  it('f : sans candidate, champ de saisie', () => {
    const line = view({ kind: 'a-rattacher', runId: 'r3', candidate: null });
    assert.equal(line?.candidateUrl, null);
    assert.equal(line?.askUrl, true);
  });

  it('D163 : suite en échec, avertissement, Proposer, candidate si le CR en porte une', () => {
    const line = view({ kind: 'proposable', refusedAt: null, failedRunId: 'r4', failedIsContinuation: true, candidate: { url: URL_A } });
    assert.equal(line?.warning, FAILED_CONTINUATION_WARNING);
    assert.match(FAILED_CONTINUATION_WARNING, /^La suite a échoué : vérifiez dans Notion qu’aucune page n’a été créée avant de reproposer/);
    assert.equal(line?.propose, true);
    assert.equal(line?.runId, 'r4');
    assert.equal(line?.candidateUrl, URL_A);
    const without = view({ kind: 'proposable', refusedAt: null, failedRunId: 'r4', failedIsContinuation: true });
    assert.equal(without?.candidateUrl, null);
    assert.equal(without?.warning, FAILED_CONTINUATION_WARNING);
  });

  it('run racine en échec : ni avertissement ni candidate, Proposer reste offert', () => {
    const line = view({ kind: 'proposable', refusedAt: null, failedRunId: 'r5', failedIsContinuation: false, candidate: { url: URL_A } });
    assert.equal(line?.warning, null);
    assert.equal(line?.candidateUrl, null);
    assert.equal(line?.propose, true);
    assert.equal(line?.runId, 'r5');
  });
});

describe('libellés', () => {
  it('attachLabel', () => assert.equal(attachLabel('Facturation'), 'Rattacher à « Facturation »'));

  it('attachUrlProblem : vide, hors http, identifiants, valide', () => {
    assert.match(attachUrlProblem('  ') ?? '', /attendue/);
    assert.match(attachUrlProblem('notion.so/x') ?? '', /en https:\/\//);
    assert.equal(attachUrlProblem('https://u:p@www.notion.so/x'), 'URL sans identifiants attendue.');
    assert.equal(attachUrlProblem('pas une adresse'), 'URL sans espace ni caractère de contrôle attendue.');
    assert.equal(attachUrlProblem(' https://www.notion.so/x '), null);
  });

  it('plaque Notion : statut lu, ou « statut inconnu » hors cache', () => {
    assert.equal(notionChipStatus({ title: 'T', status: 'En cours', horizon: null }), 'En cours');
    assert.equal(notionChipStatus({ title: 'T', status: null, horizon: null }), 'statut inconnu');
    assert.equal(notionChipStatus(null), 'statut inconnu');
    assert.equal(notionChipStatus(undefined), 'statut inconnu');
    assert.equal(notionItemTitle({ title: ' T ', status: null, horizon: null }), 'T');
    assert.equal(notionItemTitle(null), null);
  });
});

describe('describeNotionError', () => {
  const err = (status: number, message: string, runId: string | null = null) => Object.assign(new Error(message), { status, runId });

  it('409 avec run : un run tourne déjà, lien vers lui', () => {
    const out = describeNotionError(err(409, 'Une proposition tourne', 'r9'), 'propose');
    assert.equal(out.kind, 'occupe');
    assert.equal(out.runId, 'r9');
    assert.equal(out.stale, true);
  });

  it('409 sans run : état changé, page relue', () => {
    const out = describeNotionError(err(409, 'Le sujet n’est plus proposable.'), 'propose');
    assert.deepEqual([out.kind, out.stale, out.runId], ['etat', true, null]);
    assert.match(out.message, /Le sujet n’est plus proposable\./);
  });

  it('422 : le message du serveur, saisie gardée (pas de relecture)', () => {
    const out = describeNotionError(err(422, 'Rattachement impossible : hôte non Notion.'), 'link');
    assert.deepEqual([out.kind, out.stale, out.message], ['refus', false, 'Rattachement impossible : hôte non Notion.']);
    assert.match(out.title, /^Rattachement impossible/);
  });

  it('422 du rattachement : la raison du refus (reason), pas le titre générique du serveur', () => {
    const out = describeNotionError(Object.assign(new Error('rattachement impossible'), { status: 422, reason: 'URL d’une page Notion attendue (notion.so ou notion.site)' }), 'link');
    assert.equal(out.message, 'URL d’une page Notion attendue (notion.so ou notion.site).');
    assert.equal(out.runId, null);
  });

  it('429, 503, 0 : réessayer', () => {
    assert.equal(describeNotionError(err(429, 'x'), 'propose').kind, 'occupe');
    assert.equal(describeNotionError(err(503, 'Verrou non obtenu.'), 'link').kind, 'panne');
    assert.match(describeNotionError(err(503, 'Verrou non obtenu.'), 'link').message, /Verrou non obtenu\./);
    assert.match(describeNotionError(err(0, 'x'), 'link').title, /le serveur ne répond pas/);
    assert.equal(describeNotionError('boum', 'propose').kind, 'panne');
  });
});

describe('subjectCommands (palette)', () => {
  it('« Créer un sujet » partout', () => {
    assert.deepEqual(subjectCommands(null).map((c) => c.id), ['cmd:subject:create']);
    assert.deepEqual(subjectCommands({ id: 's', title: 'T', linkKind: 'lie' }).map((c) => c.id), ['cmd:subject:create']);
    assert.deepEqual(subjectCommands({ id: 's', title: 'T', linkKind: undefined }).map((c) => c.id), ['cmd:subject:create']);
  });

  it('« Proposer dans Notion : titre » seulement quand proposable', () => {
    const commands = subjectCommands({ id: 's', title: 'Facturation', linkKind: 'proposable' });
    assert.deepEqual(commands.map((c) => c.label), ['Créer un sujet', 'Proposer dans Notion : Facturation']);
    for (const kind of ['en-cours', 'a-decider', 'a-rattacher', 'indisponible']) {
      assert.equal(subjectCommands({ id: 's', title: 'T', linkKind: kind }).some((c) => c.kind === 'propose'), false, kind);
    }
  });

  it('se retrouvent à la recherche, sans accents', () => {
    const commands = subjectCommands({ id: 's', title: 'Facturation', linkKind: 'proposable' });
    assert.deepEqual(matchCommands(commands, 'creer').map((c) => c.kind), ['create', 'propose']);
    assert.deepEqual(matchCommands(commands, 'proposer notion').map((c) => c.kind), ['propose']);
    assert.deepEqual(matchCommands(commands, 'nouveau sujet').map((c) => c.kind), ['create']);
    assert.deepEqual(matchCommands(commands, 'zzz'), []);
  });
});
