import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { after, afterEach, before, describe, it } from 'node:test';
import { parseReport, RunIndex } from '../src/server/index.ts';
import { buildInbox } from '../src/server/view.ts';
import type { RunSummary } from '../src/server/view.ts';
import { writeJsonAtomic } from '../src/runs/store.ts';
import { copyRunsFixture, runMeta, waitFor } from './fixtures/runs/setup.ts';
import type { RunsFixture } from './fixtures/runs/setup.ts';

const OK_RUN = '20261014-100000-essai-a1b2';
const M0_RUN = '20261013-161741-ancien-m0a0';
const BOOT_RUN = '20200101-000000-avant-boot-0000';

let fixture: RunsFixture;
let index: RunIndex | null = null;

function startIndex(options: ConstructorParameters<typeof RunIndex>[0] = {}): RunIndex {
  index = new RunIndex(options);
  index.start();
  return index;
}

const readDisk = (id: string) => JSON.parse(readFileSync(path.join(fixture.runs, id, 'meta.json'), 'utf8'));

function addRun(id: string, patch: Record<string, unknown> = {}): void {
  mkdirSync(path.join(fixture.runs, id));
  writeJsonAtomic(path.join(fixture.runs, id, 'meta.json'), runMeta(id, patch));
}

const roots: string[] = [];
const fresh = (): RunsFixture => {
  const copy = copyRunsFixture();
  roots.push(copy.root);
  return copy;
};

before(() => {
  fixture = fresh();
});

afterEach(() => {
  index?.stop();
  index = null;
  // Chaque test repart d'une copie neuve (markOrphan écrit dans la fixture).
  fixture = fresh();
});

after(() => {
  for (const root of roots) {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // EBUSY et consorts ignorés.
    }
  }
});

describe('RunIndex — reconstruction au démarrage (AC-2)', () => {
  it('indexe les runs valides, normalise le schéma M0, ignore le reste et signale les fautifs', () => {
    const idx = startIndex({ watch: false });
    assert.deepEqual(idx.list().map((run) => run.folder), [OK_RUN, M0_RUN, BOOT_RUN]);

    const m0 = idx.get(M0_RUN)!;
    assert.equal(m0.meta.schemaVersion, 0);
    assert.equal(m0.meta.permissionDenials, null);
    assert.equal(m0.meta.outputs, null);
    assert.equal(m0.hasTranscript, false);
    assert.deepEqual(m0.marks, { readAt: null });

    const ok = idx.get(OK_RUN)!;
    assert.equal(ok.meta.status, 'OK');
    assert.equal(ok.hasTranscript, true);
    assert.equal(ok.meta.outputs?.length, 3);

    const errors = idx.errors();
    assert.ok(errors.some((error) => error.id === '20261011-080000-casse-0000'), JSON.stringify(errors));
    const copy = errors.find((error) => error.id === '20261010-070000-copie-0000');
    assert.ok(copy && copy.message.includes('différent de son dossier'), JSON.stringify(errors));
    assert.ok(!errors.some((error) => error.id.startsWith('20261012-090000-sans-meta')), 'dossier sans meta.json ignoré sans erreur');
    assert.equal(idx.get('20261012-090000-sans-meta-0000'), undefined);
  });

  it('passe ECHEC un run EN_COURS commencé avant le boot, dans son meta.json', () => {
    const idx = startIndex({ watch: false });
    const run = idx.get(BOOT_RUN)!;
    assert.equal(run.meta.status, 'ECHEC');
    assert.equal(run.meta.cause, 'worker disparu avant le redémarrage');
    assert.equal(readDisk(BOOT_RUN).status, 'ECHEC');
    assert.ok(existsSync(path.join(fixture.runs, BOOT_RUN, 'report.md')));
  });

  it('applique la règle du boot injecté même avec un pid vivant', () => {
    const id = '20261015-080000-vivant-0001';
    addRun(id, { createdAt: new Date(Date.now() - 60_000).toISOString(), startedAt: new Date(Date.now() - 60_000).toISOString() });
    const idx = startIndex({ watch: false, boot: Date.now() });
    assert.equal(idx.get(id)!.meta.status, 'ECHEC');
    assert.equal(idx.get(id)!.meta.cause, 'worker disparu avant le redémarrage');
  });

  it('laisse EN_COURS un run récent dont le worker vit', () => {
    const id = '20261015-080000-actif-0002';
    addRun(id);
    const idx = startIndex({ watch: false });
    assert.equal(idx.get(id)!.meta.status, 'EN_COURS');
    assert.equal(idx.report(id), null, 'pas de CR tant que le run tourne');
  });

  it('crée runs/ s’il manque', () => {
    process.env.AGENTICOS_RUNS_DIR = path.join(fixture.root, 'neuf', 'runs');
    const idx = startIndex({ watch: false });
    assert.ok(existsSync(process.env.AGENTICOS_RUNS_DIR));
    assert.equal(idx.list().length, 0);
  });
});

describe('RunIndex — CR', () => {
  it('sépare frontmatter et corps, et rend le texte entier sans frontmatter', () => {
    const idx = startIndex({ watch: false });
    const report = idx.report(OK_RUN)!;
    assert.equal(report.frontmatter.statut, 'OK');
    assert.equal(report.frontmatter.cout, 0.42);
    assert.match(report.body, /^# Compte rendu d'essai/);
    assert.ok(!report.body.includes('statut:'));
    assert.deepEqual(idx.report(M0_RUN), { frontmatter: {}, body: 'Rapport sans frontmatter du schéma M0.\n' });
    assert.equal(idx.report('inconnu'), null);
  });

  it('relit report.md quand il change', async () => {
    const idx = startIndex({ watch: false });
    assert.match(idx.report(OK_RUN)!.body, /Compte rendu/);
    await sleep(20);
    writeFileSync(path.join(fixture.runs, OK_RUN, 'report.md'), '---\nstatut: OK\n---\n\nNouveau corps plus long\n');
    assert.equal(idx.report(OK_RUN)!.body, 'Nouveau corps plus long\n');
  });

  it('parseReport : BOM, CRLF, frontmatter illisible', () => {
    assert.deepEqual(parseReport('﻿---\r\na: 1\r\n---\r\n\r\nCorps\r\n'), { frontmatter: { a: 1 }, body: 'Corps\r\n' });
    assert.deepEqual(parseReport('---\na: [\n---\nCorps\n'), { frontmatter: {}, body: '---\na: [\n---\nCorps\n' });
    assert.deepEqual(parseReport('Pas de frontmatter'), { frontmatter: {}, body: 'Pas de frontmatter' });
  });
});

describe('RunIndex — suivi sans redémarrage (AC-3)', () => {
  for (const watch of [true, false]) {
    it(`voit un run créé puis terminé en moins de 3 s (watcher ${watch ? 'actif' : 'désactivé'})`, async () => {
      const idx = startIndex({ watch });
      const events: string[] = [];
      idx.on('created', (id) => events.push(`created:${id}`));
      idx.on('updated', (id) => events.push(`updated:${id}`));
      const id = `20261015-09000${watch ? 1 : 2}-suivi-0003`;
      addRun(id);
      await waitFor(() => idx.get(id)?.meta.status === 'EN_COURS', 3_000, 'run EN_COURS indexé');
      writeJsonAtomic(path.join(fixture.runs, id, 'meta.json'), runMeta(id, { status: 'OK', endedAt: new Date().toISOString(), durationMs: 10 }));
      await waitFor(() => idx.get(id)?.meta.status === 'OK', 3_000, 'statut final indexé');
      assert.ok(events.includes(`created:${id}`), events.join());
      assert.ok(events.includes(`updated:${id}`), events.join());
    });
  }

  it('garde la dernière valeur sur une lecture ratée, puis se met à jour', async () => {
    const idx = startIndex({ watch: true });
    const file = path.join(fixture.runs, OK_RUN, 'meta.json');
    const original = readFileSync(file, 'utf8');
    writeFileSync(file, original.slice(0, 40));
    await waitFor(() => idx.errors().some((error) => error.id === OK_RUN), 3_000, 'erreur de lecture signalée');
    assert.equal(idx.get(OK_RUN)!.meta.status, 'OK', 'l’entrée connue reste');
    writeFileSync(file, original.replace('"cause": null', '"cause": "relu"'));
    await waitFor(() => idx.get(OK_RUN)!.meta.cause === 'relu', 3_000, 'relecture après restauration');
    assert.ok(!idx.errors().some((error) => error.id === OK_RUN), 'erreur effacée au succès');
  });

  it('retire un dossier disparu, mais rien quand readdir échoue', async () => {
    const idx = startIndex({ watch: false });
    const removed: string[] = [];
    idx.on('removed', (id) => removed.push(id));
    rmSync(path.join(fixture.runs, M0_RUN), { recursive: true });
    await waitFor(() => idx.get(M0_RUN) === undefined, 3_000, 'retrait du dossier');
    assert.deepEqual(removed, [M0_RUN]);

    const count = idx.list().length;
    process.env.AGENTICOS_RUNS_DIR = path.join(fixture.root, 'absent');
    await waitFor(() => idx.errors().some((error) => error.id === 'runs'), 3_000, 'erreur de readdir');
    assert.equal(idx.list().length, count, 'aucun retrait sur readdir en échec');
  });

  it('une exception dans un callback de timer va dans errors sans tuer le process', async () => {
    const idx = startIndex({ watch: false });
    // permissionDenials [null] fait lever le rendu du CR pendant markOrphan (run d'avant le boot).
    const id = '20261015-100000-piege-0004';
    addRun(id, { createdAt: '2020-01-01T00:00:00.000Z', startedAt: '2020-01-01T00:00:00.000Z', permissionDenials: [null] });
    await waitFor(() => idx.errors().some((error) => error.id === id), 3_000, 'erreur du tick');
    assert.equal(idx.get(id)?.meta.status, 'EN_COURS');
    assert.equal(idx.get(OK_RUN)?.meta.status, 'OK', 'l’index continue');
  });

  it('stop() ne laisse ni timer ni watcher, et rien ne se réarme', async () => {
    const idx = startIndex({ watch: true });
    const running = idx.activity();
    assert.equal(running.watcher, true);
    assert.ok(running.timers >= 2);
    idx.stop();
    const id = '20261015-110000-apres-stop-0005';
    addRun(id);
    await sleep(1_500);
    assert.deepEqual(idx.activity(), { watcher: false, timers: 0 });
    assert.equal(idx.get(id), undefined);
  });
});

describe('RunIndex — epoch', () => {
  it('fixe epoch à la construction', () => {
    const before = Date.now();
    const idx = startIndex({ watch: false });
    assert.ok(idx.epoch >= before && idx.epoch <= Date.now());
    assert.equal(idx.startedAt, new Date(idx.epoch).toISOString());
  });
});

describe('RunIndex — marks.json (02-02)', () => {
  it('voit une modification extérieure de marks.json au rescan, watcher absent, champs inconnus compris', () => {
    const idx = startIndex({ watch: false });
    const events: string[] = [];
    idx.on('updated', (id) => events.push(id));
    writeFileSync(path.join(fixture.runs, OK_RUN, 'marks.json'), JSON.stringify({ readAt: '2026-10-15T08:00:00.000Z', notifiedAt: 'x' }));
    idx.rescan();
    assert.deepEqual(idx.get(OK_RUN)!.marks, { readAt: '2026-10-15T08:00:00.000Z', notifiedAt: 'x' });
    assert.deepEqual(events, [OK_RUN]);
    rmSync(path.join(fixture.runs, OK_RUN, 'marks.json'));
    idx.rescan();
    assert.deepEqual(idx.get(OK_RUN)!.marks, { readAt: null });
  });

  it('setMarks met la mémoire à jour sans attendre le watcher et émet updated', () => {
    const idx = startIndex({ watch: false });
    const events: string[] = [];
    idx.on('updated', (id) => events.push(id));
    writeJsonAtomic(path.join(fixture.runs, OK_RUN, 'marks.json'), { readAt: '2026-10-15T09:00:00.000Z' });
    idx.setMarks(OK_RUN, { readAt: '2026-10-15T09:00:00.000Z' });
    assert.equal(idx.get(OK_RUN)!.marks.readAt, '2026-10-15T09:00:00.000Z');
    assert.deepEqual(events, [OK_RUN]);
    idx.rescan();
    assert.deepEqual(events, [OK_RUN], 'stat mémorisé : rien à relire');
    idx.setMarks('inconnu', { readAt: null });
    assert.deepEqual(events, [OK_RUN]);
  });
});

describe('RunIndex — transcript des runs EN_COURS (02-03)', () => {
  /** 20 lignes ajoutées toutes les 50 ms ; rend les instants (ms depuis le début) des signaux transcript. */
  async function appendAndWatch(idx: RunIndex, id: string): Promise<{ during: number; signals: number[]; updated: string[] }> {
    const signals: number[] = [];
    const updated: string[] = [];
    const start = Date.now();
    idx.on('transcript', (signalled) => {
      if (signalled === id) signals.push(Date.now() - start);
    });
    idx.on('updated', (changed) => updated.push(changed));
    const file = path.join(fixture.runs, id, 'transcript.jsonl');
    for (let n = 0; n < 20; n += 1) {
      appendFileSync(file, JSON.stringify({ t: new Date().toISOString(), stream: 'stdout', line: `ligne ${n}` }) + '\n');
      await sleep(50);
    }
    return { during: Date.now() - start, signals, updated };
  }

  it('20 appends espacés de 50 ms : au moins 3 signaux pendant l’écriture, aucun updated', async () => {
    const id = '20261015-120000-direct-0006';
    addRun(id);
    writeFileSync(path.join(fixture.runs, id, 'transcript.jsonl'), '');
    const idx = startIndex({ watch: true });
    await waitFor(() => idx.get(id)?.hasTranscript === true, 3_000, 'run indexé');
    await sleep(300);
    const { during, signals, updated } = await appendAndWatch(idx, id);
    await sleep(400);
    const inside = signals.filter((at) => at <= during);
    assert.ok(inside.length >= 3, `signaux pendant l’écriture : ${signals.join(', ')} (écriture ${during} ms)`);
    assert.ok(signals[0] < 300, `premier signal à ${signals[0]} ms`);
    for (let n = 1; n < signals.length; n += 1) assert.ok(signals[n] - signals[n - 1] >= 200, `signaux trop rapprochés : ${signals.join(', ')}`);
    assert.deepEqual(updated, [], 'une croissance du transcript n’émet jamais updated');
    assert.equal(idx.get(id)!.transcriptSize, statSync(path.join(fixture.runs, id, 'transcript.jsonl')).size, 'taille mémorisée');
  });

  it('sans watcher, le tick de 2 s signale une croissance en moins de 2,5 s', async () => {
    const id = '20261015-120100-repli-0007';
    addRun(id);
    writeFileSync(path.join(fixture.runs, id, 'transcript.jsonl'), '');
    const idx = startIndex({ watch: false });
    // Premier tick : la taille initiale est mémorisée.
    await waitFor(() => idx.get(id)?.transcriptSize === 0, 3_000, 'taille initiale mémorisée');
    const signals: number[] = [];
    const updated: string[] = [];
    idx.on('updated', (changed) => updated.push(changed));
    const start = Date.now();
    idx.on('transcript', () => signals.push(Date.now() - start));
    appendFileSync(path.join(fixture.runs, id, 'transcript.jsonl'), '{"t":"x","stream":"stdout","line":"a"}\n');
    await waitFor(() => signals.length > 0, 2_500, 'signal transcript par le tick');
    assert.deepEqual(updated, []);
  });

  it('aucun signal pour un run fini, et stop() coupe un signal en attente', async () => {
    const idx = startIndex({ watch: true });
    const signals: string[] = [];
    idx.on('transcript', (id) => signals.push(id));
    appendFileSync(path.join(fixture.runs, OK_RUN, 'transcript.jsonl'), '{"t":"x","stream":"stdout","line":"a"}\n');
    await sleep(2_300);
    assert.deepEqual(signals, [], 'run OK : transcript ignoré');

    const id = '20261015-120200-arret-0008';
    addRun(id);
    writeFileSync(path.join(fixture.runs, id, 'transcript.jsonl'), '');
    await waitFor(() => idx.get(id) !== undefined, 3_000, 'run indexé');
    appendFileSync(path.join(fixture.runs, id, 'transcript.jsonl'), '{"t":"x","stream":"stdout","line":"a"}\n');
    idx.stop();
    await sleep(400);
    assert.deepEqual(idx.activity(), { watcher: false, timers: 0 });
    assert.deepEqual(signals, []);
  });
});

describe('RunIndex — état « décidé » dérivé (ADR-0015)', () => {
  const PARENT = '20261117-100000-agent-0001';
  const CHILD = '20261117-100001-agent-0002';
  const AUTH = { allowed: [1], refused: [2], tools: ['mcp__s__t'], at: '2026-11-17T10:05:00.000Z' };
  const proposals = [{ n: 1, tool: 'mcp__s__t', target: 'IDT-1', preview: 'x', previewTruncated: false, issue: null }];
  const parentPatch = { runner: 'claude', status: 'A_VALIDER', cause: 'à valider', endedAt: '2026-11-17T10:01:00.000Z', proposals, proposalsError: null, createdAt: '2026-11-17T10:00:00.000Z' };
  const childPatch = { runner: 'claude', status: 'OK', parentRunId: PARENT, rootRunId: PARENT, authorization: AUTH, createdAt: '2026-11-17T10:02:00.000Z' };

  it('aucun refus ni suite autorisée : null', () => {
    addRun(PARENT, parentPatch);
    const idx = startIndex({ watch: false });
    assert.equal(idx.get(PARENT)!.decision, null);
  });

  it('suite autorisée : décision « authorized » lue sur la suite, `updated` émis pour le parent à son arrivée', () => {
    addRun(PARENT, parentPatch);
    const idx = startIndex({ watch: false });
    const updated: string[] = [];
    idx.on('updated', (id) => updated.push(id));
    addRun(CHILD, childPatch);
    idx.ingest(CHILD);
    assert.deepEqual(idx.get(PARENT)!.decision, { outcome: 'authorized', at: AUTH.at, runId: CHILD, allowed: [1], refused: [2], tools: ['mcp__s__t'] });
    assert.ok(updated.includes(PARENT));
    assert.equal(idx.get(CHILD)!.decision, null, 'la suite elle-même n’est pas décidée');
  });

  it('suite arrivée avant son parent (ordre de balayage) : décision calculée à l’arrivée du parent', () => {
    addRun(CHILD, childPatch);
    const idx = startIndex({ watch: false });
    addRun(PARENT, parentPatch);
    idx.ingest(PARENT);
    assert.equal(idx.get(PARENT)!.decision?.outcome, 'authorized');
  });

  it('suite sans `authorization` (Continuer ordinaire) : le parent n’est pas décidé', () => {
    addRun(PARENT, parentPatch);
    addRun(CHILD, { ...childPatch, authorization: null });
    assert.equal(startIndex({ watch: false }).get(PARENT)!.decision, null);
  });

  it('refus lu dans marks.json, puis marque restaurée ou effacée hors du serveur : suivi par le rescan', () => {
    addRun(PARENT, parentPatch);
    const idx = startIndex({ watch: false });
    const marksFile = path.join(fixture.runs, PARENT, 'marks.json');
    const updated: string[] = [];
    idx.on('updated', (id) => updated.push(id));
    writeFileSync(marksFile, JSON.stringify({ readAt: null, decision: { outcome: 'refused', at: '2026-11-17T11:00:00.000Z' } }));
    idx.rescan();
    assert.deepEqual(idx.get(PARENT)!.decision, { outcome: 'refused', at: '2026-11-17T11:00:00.000Z' });
    assert.ok(updated.includes(PARENT));
    rmSync(marksFile);
    idx.rescan();
    assert.equal(idx.get(PARENT)!.decision, null);
  });

  it('l’autorisation l’emporte sur un refus ; la plus récente des suites autorisées fait foi ; une suite retirée rend la main', () => {
    addRun(PARENT, parentPatch);
    writeFileSync(path.join(fixture.runs, PARENT, 'marks.json'), JSON.stringify({ readAt: null, decision: { outcome: 'refused', at: '2026-11-17T11:00:00.000Z' } }));
    const later = '20261117-100003-agent-0003';
    addRun(CHILD, childPatch);
    addRun(later, { ...childPatch, createdAt: '2026-11-17T10:30:00.000Z', authorization: { ...AUTH, at: '2026-11-17T10:31:00.000Z' } });
    const idx = startIndex({ watch: false });
    assert.equal((idx.get(PARENT)!.decision as { runId: string }).runId, later);
    rmSync(path.join(fixture.runs, later), { recursive: true });
    rmSync(path.join(fixture.runs, CHILD), { recursive: true });
    idx.rescan();
    assert.deepEqual(idx.get(PARENT)!.decision, { outcome: 'refused', at: '2026-11-17T11:00:00.000Z' });
  });
});

describe('boîte CR : A_REPONDRE', () => {
  const summary = (patch: Partial<RunSummary>): RunSummary => ({
    id: 'p', legacy: false, actionId: 'audit', label: 'Audit', provider: 'AgentPO', runner: 'claude', status: 'OK',
    cause: null, createdAt: '2026-11-23T09:00:00Z', startedAt: '2026-11-23T09:00:00Z', endedAt: null, durationMs: null,
    costUsd: null, sessionId: null, parentRunId: null, readAt: null, hasTranscript: false, outputsCount: 0, ...patch,
  });

  it('un A_REPONDRE lu et sans suite reste en tête de la boîte', () => {
    const inbox = buildInbox([summary({ status: 'PANNE' }), summary({ id: 'r', status: 'A_REPONDRE', readAt: '2026-11-23T10:00:00Z', questionsCount: 2 })]);
    assert.equal(inbox.items[0].id, 'r');
    assert.equal(inbox.items[0].group, 'a-repondre');
  });

  it('un A_REPONDRE qui a une suite sort de la boîte', () => {
    assert.equal(buildInbox([summary({ status: 'A_REPONDRE', childrenCount: 1, questionsCount: 2 })]).total, 0);
  });

  const READ = '2026-11-23T10:00:00Z';

  it('un A_REPONDRE lu sans question exploitable suit la règle ordinaire : il sort', () => {
    assert.equal(buildInbox([summary({ status: 'A_REPONDRE', readAt: READ, questionsCount: 0 })]).total, 0);
    assert.equal(buildInbox([summary({ status: 'A_REPONDRE', readAt: READ })]).total, 0, 'questionsCount absent vaut 0');
    assert.equal(buildInbox([summary({ status: 'A_REPONDRE', readAt: null, questionsCount: 0 })]).total, 1, 'non lu, il reste');
  });

  it('un A_REPONDRE lu avec questions et sans décision reste ; classé sans réponse, il sort ; classement annulé, il revient', () => {
    const open = summary({ status: 'A_REPONDRE', readAt: READ, questionsCount: 3, decision: null });
    assert.equal(buildInbox([open]).total, 1);
    const classed = { ...open, decision: { outcome: 'refused' as const, at: '2026-11-23T11:00:00Z' } };
    assert.equal(buildInbox([classed]).total, 0);
    assert.equal(buildInbox([{ ...classed, readAt: null }]).total, 1, 'classé mais non lu : règle ordinaire');
    assert.equal(buildInbox([{ ...classed, decision: null }]).total, 1);
  });
});
