// Sonde d'événements de bout en bout (#46, ADR-0052) : le CLI réel, le worker réel, le faux claude (AGENTICOS_CLAUDE) et,
// pour chaque départ, le vrai `agenticos run --declencheur` lancé par le worker. Dossiers de runs, d'état et de verrou
// temporaires, `AGENTICOS_CONFIG` temporaire (le worker lit le registre de la configuration, jamais d'un meta.json).
// Jamais de claude réel, jamais les dossiers du poste.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { waitRunFinal, waitUntil } from './helpers/wait.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');
const F = '```';

let scratch: string;
let registryFile: string;
let seq = 0;
const posts: Array<{ runsDir: string }> = [];

interface Ctx { runsDir: string; stateDir: string; lockDir: string; config: string }

/** Un poste neuf par test : runs, état et verrou propres, configuration qui pointe vers le registre du test (ou un autre). */
function newCtx(configRegistry: string = registryFile): Ctx {
  const dir = path.join(scratch, `t${++seq}`);
  const ctx: Ctx = { runsDir: path.join(dir, 'runs'), stateDir: path.join(dir, 'state'), lockDir: path.join(dir, 'lock'), config: path.join(dir, 'config.yaml') };
  for (const d of [ctx.runsDir, ctx.stateDir, ctx.lockDir]) mkdirSync(d, { recursive: true });
  writeFileSync(ctx.config, `registry: ${configRegistry}\n`);
  posts.push({ runsDir: ctx.runsDir });
  return ctx;
}

function env(ctx: Ctx, result: string): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {
    ...process.env, AGENTICOS_CONFIG: ctx.config, AGENTICOS_RUNS_DIR: ctx.runsDir, AGENTICOS_STATE_DIR: ctx.stateDir,
    AGENTICOS_LOCK_DIR: ctx.lockDir, AGENTICOS_CLAUDE: fakeClaude, FAKE_CLAUDE_SCENARIO: 'ok', FAKE_CLAUDE_RESULT: result,
  };
  assert.equal(out.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  return out;
}

/** Lance une action par le CLI et attend sa fin : le message final du faux claude est `result`. */
function runAction(ctx: Ctx, action: string, result: string): string {
  const spawned = spawnSync(process.execPath, [cli, 'run', action, '--registry', registryFile], { cwd: tmpdir(), encoding: 'utf8', env: env(ctx, result), timeout: 120_000 });
  const id = /^Run (\S+)/m.exec(spawned.stdout)?.[1];
  assert.ok(id, `${spawned.stdout}\n${spawned.stderr}`);
  return id;
}

const message = (events: unknown[] | null, status = 'STATUT: OK — relevé fait'): string =>
  `${status}\n\nRapport de la sonde.\n${events === null ? '' : `\n${F}evenements\n${JSON.stringify(events)}\n${F}\n`}`;
const metaOf = (ctx: Ctx, id: string) => JSON.parse(readFileSync(path.join(ctx.runsDir, id, 'meta.json'), 'utf8')) as Record<string, any>;
const transcriptOf = (ctx: Ctx, id: string) => readFileSync(path.join(ctx.runsDir, id, 'transcript.jsonl'), 'utf8');
/** La sonde a écrit ses départs : une entrée par événement du bloc. */
const traces = (ctx: Ctx, id: string, count: number): Promise<Array<Record<string, any>>> =>
  waitUntil(() => { const list = metaOf(ctx, id).declenchements; return Array.isArray(list) && list.length === count ? list : undefined; }, { what: `${count} départs de ${id}`, ceilingMs: 120_000 });
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};
/** Fin du worker de la sonde : statut final écrit et process sorti (un OK sans résumé n'écrit aucune ligne de toast). */
const workerDone = (ctx: Ctx, id: string) => waitUntil(() => {
  const meta = metaOf(ctx, id);
  return meta.status !== 'EN_COURS' && typeof meta.pid === 'number' && !alive(meta.pid) ? true : undefined;
}, { what: `fin du worker de ${id}`, ceilingMs: 120_000 });
const childrenOf = (ctx: Ctx) => readdirSync(ctx.runsDir).filter((name) => name.includes('-cible-'));

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-declenche-run-'));
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - id: sonde-jira',
    '    label: Sonde Jira',
    '    runner: claude',
    '    prompt: "Relève les événements."',
    '    declenche:',
    '      - evenement: recette',
    '        action: cible',
    '        params: { ticket: "{{ref}}", note: "{{cible}}" }',
    '      - evenement: question-po',
    '        action: cible',
    '        params: { ticket: "{{ref}}" }',
    '  - id: cible',
    '    label: Cible',
    '    runner: claude',
    '    prompt: "Traite {{ticket}} {{note}}."',
    '    fournit: brouillon',
    '    params:',
    '      - { name: ticket, type: string, required: true }',
    '      - { name: note, type: string }',
    '  - { id: ordinaire, label: Ordinaire, runner: claude, prompt: "Bonjour." }',
    '',
  ].join('\n'));
});

after(async () => {
  // Chaque run lancé finit (faux claude) ; leur worker de fin aussi : on attend avant de supprimer les dossiers.
  for (const { runsDir } of posts) {
    let names: string[] = [];
    try { names = readdirSync(runsDir); } catch { /* dossier absent */ }
    for (const id of names) {
      try {
        await waitRunFinal(runsDir, id, { ceilingMs: 30_000 });
      } catch {
        // run déjà nettoyé ou jamais écrit
      }
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 1500));
  rmSync(scratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
});

describe('sonde : départs lancés par le worker', () => {
  it('lance chaque événement, params rendus, trace dans meta.json ; relancée, la même clé est un doublon', async () => {
    const ctx = newCtx();
    const block = [{ type: 'recette', ref: 'IDT-1', cible: 'v2.5' }, { type: 'question-po', ref: 'IDT-2:c1' }];
    const id = runAction(ctx, 'sonde-jira', message(block));
    const list = await traces(ctx, id, 2);
    assert.deepEqual(list.map((entry) => [entry.evenement, entry.ref, entry.cle, entry.issue]), [
      ['recette', 'IDT-1', 'recette:IDT-1', 'lance'], ['question-po', 'IDT-2:c1', 'question-po:IDT-2:c1', 'lance'],
    ]);
    const [first, second] = list.map((entry) => metaOf(ctx, entry.runId as string));
    assert.equal(first.actionId, 'cible');
    assert.deepEqual(first.params, { ticket: 'IDT-1', note: 'v2.5' });
    assert.deepEqual(second.params, { ticket: 'IDT-2:c1' });
    assert.equal(first.declencheur.source, 'sonde-jira');
    assert.equal(first.declencheur.cle, 'recette:IDT-1');
    assert.equal(second.declencheur.cle, 'question-po:IDT-2:c1');
    assert.equal(first.action.provides, 'brouillon');
    // Ni la source ni la clé ne vont à l'agent déclenché : ni consigne, ni arguments de claude.
    for (const meta of [first, second]) {
      assert.doesNotMatch(JSON.stringify(meta.action), /sonde-jira|recette:IDT|question-po:/);
      assert.doesNotMatch(JSON.stringify(meta.params), /sonde-jira|recette:IDT|question-po:/); // `invocation` garde l'argv du CLI lanceur : source et clé y sont légitimes
    }
    assert.match(first.action.prompt, /^Traite IDT-1 v2\.5\.$/);
    // Le run de la sonde ne porte aucune marque de déclencheur et garde son verdict.
    const probe = metaOf(ctx, id);
    assert.equal(probe.status, 'OK');
    assert.equal(Object.hasOwn(probe, 'declencheur'), false);
    assert.ok(Object.hasOwn(probe.action, 'declenche'));
    assert.match(transcriptOf(ctx, id), /declenchement recette:IDT-1 : lance/);
    for (const entry of list) await waitRunFinal(ctx.runsDir, entry.runId as string, { ceilingMs: 60_000 });

    // Deuxième tour : mêmes événements, clés déjà vues dans les 90 jours, rien ne repart.
    await workerDone(ctx, id);
    const again = runAction(ctx, 'sonde-jira', message(block));
    const second2 = await traces(ctx, again, 2);
    assert.deepEqual(second2.map((entry) => entry.issue), ['doublon', 'doublon']);
    assert.deepEqual(second2.map((entry) => entry.runId), list.map((entry) => entry.runId), 'le run qui a consommé la clé');
    assert.equal(childrenOf(ctx).length, 2, 'aucun run créé');
  });

  it('code 5 (pause) : arrêt du tour, les suivants refusés sans lancement, l\'invalide reste invalide', async () => {
    const ctx = newCtx();
    writeFileSync(path.join(ctx.stateDir, 'autonomie.json'), JSON.stringify({ schemaVersion: 1, pause: { active: true, at: '2026-12-03T08:00:00.000Z' }, actions: {} }));
    const block = [{ type: 'question-po', ref: 'A1' }, { type: 'inconnu', ref: 'B2' }, { type: 'question-po', ref: 'C3' }];
    const id = runAction(ctx, 'sonde-jira', message(block));
    const list = await traces(ctx, id, 3);
    assert.deepEqual(list.map((entry) => entry.issue), ['refuse', 'invalide', 'refuse']);
    assert.match(list[0].raison, /pause/);
    assert.equal(list[1].raison, 'type absent de la table');
    assert.equal(list[2].raison, 'départs suspendus pour ce tour');
    assert.equal(list[2].runId, undefined);
    assert.deepEqual(childrenOf(ctx), [], 'aucun run créé');
    assert.equal(metaOf(ctx, id).status, 'OK', 'le verdict de la sonde ne bouge pas');
  });

  it('événement invalide (type hors table, cible manquante) : tracé, rien ne part pour lui, les autres partent', async () => {
    const ctx = newCtx();
    const block = [{ type: 'inconnu', ref: 'X1' }, { type: 'recette', ref: 'IDT-9' }, { type: 'question-po', ref: 'IDT-10:c2' }];
    const id = runAction(ctx, 'sonde-jira', message(block));
    const list = await traces(ctx, id, 3);
    assert.deepEqual(list.map((entry) => entry.issue), ['invalide', 'invalide', 'lance']);
    assert.equal(list[0].cle, 'inconnu:X1');
    assert.match(list[1].raison, /note.*cible/);
    assert.equal(childrenOf(ctx).length, 1);
    await waitRunFinal(ctx.runsDir, list[2].runId as string, { ceilingMs: 60_000 });
  });

  it('avertissements du bloc : dans le transcript ; entrée invalide écartée seule', async () => {
    const ctx = newCtx();
    const id = runAction(ctx, 'sonde-jira', message([{ type: 'Question PO', ref: 'IDT-1' }, { type: 'question-po', ref: 'IDT-2', extra: 1 }]));
    const list = await traces(ctx, id, 1);
    assert.equal(list[0].ref, 'IDT-2');
    const transcript = transcriptOf(ctx, id);
    assert.match(transcript, /evenements : Événement 1 écarté/);
    assert.match(transcript, /evenements : Événement 2 : champ « extra » ignoré/);
    await waitRunFinal(ctx.runsDir, list[0].runId as string, { ceilingMs: 60_000 });
  });

  it('sonde sans bloc : rien d\'écrit, meta.json sans declenchements, aucun run créé', async () => {
    const ctx = newCtx();
    const id = runAction(ctx, 'sonde-jira', message(null));
    await workerDone(ctx, id);
    const meta = metaOf(ctx, id);
    assert.equal(Object.hasOwn(meta, 'declenchements'), false);
    assert.equal(meta.status, 'OK');
    assert.deepEqual(childrenOf(ctx), []);
    assert.doesNotMatch(transcriptOf(ctx, id), /evenements :|declenchement/);
  });

  it('deux blocs : erreur dans le transcript, aucun départ', async () => {
    const ctx = newCtx();
    const one = `${F}evenements\n[{"type":"question-po","ref":"A1"}]\n${F}\n`;
    const id = runAction(ctx, 'sonde-jira', `STATUT: OK\n\n${one}\n${one}`);
    await workerDone(ctx, id);
    assert.equal(Object.hasOwn(metaOf(ctx, id), 'declenchements'), false);
    assert.match(transcriptOf(ctx, id), /evenements : 2 blocs/);
    assert.deepEqual(childrenOf(ctx), []);
  });

  it('verdict autre que OK ou PARTIEL : le bloc n\'est pas lu', async () => {
    const ctx = newCtx();
    const id = runAction(ctx, 'sonde-jira', message([{ type: 'question-po', ref: 'A1' }], 'STATUT: PANNE — Jira injoignable'));
    await workerDone(ctx, id);
    assert.equal(metaOf(ctx, id).status, 'PANNE');
    assert.equal(Object.hasOwn(metaOf(ctx, id), 'declenchements'), false);
    assert.deepEqual(childrenOf(ctx), []);
  });

  it('PARTIEL : les événements partent', async () => {
    const ctx = newCtx();
    const id = runAction(ctx, 'sonde-jira', message([{ type: 'question-po', ref: 'A1' }], 'STATUT: PARTIEL — une source manque'));
    const list = await traces(ctx, id, 1);
    assert.equal(metaOf(ctx, id).status, 'PARTIEL');
    assert.equal(list[0].issue, 'lance');
    await waitRunFinal(ctx.runsDir, list[0].runId as string, { ceilingMs: 60_000 });
  });

  it('table de l\'instantané différente de celle du registre courant : aucun départ, chaque événement est erreur', async () => {
    // Le CLI lit `registryFile` (l'instantané porte sa table) ; la configuration du poste, qui fait foi au retour du worker, en a une autre.
    const changed = path.join(scratch, 'actions-modifiee.yaml');
    writeFileSync(changed, readFileSync(registryFile, 'utf8').replace('params: { ticket: "{{ref}}" }\n  - id: cible', 'params: { ticket: "x-{{ref}}" }\n  - id: cible'));
    assert.notEqual(readFileSync(changed, 'utf8'), readFileSync(registryFile, 'utf8'), 'la table a bien changé');
    const ctx = newCtx(changed);
    const id = runAction(ctx, 'sonde-jira', message([{ type: 'question-po', ref: 'IDT-1:c1' }, { type: 'recette', ref: 'IDT-2', cible: 'v1' }]));
    const list = await traces(ctx, id, 2);
    assert.deepEqual(list.map((entry) => [entry.issue, entry.raison]), [
      ['erreur', 'table de la sonde différente du registre'], ['erreur', 'table de la sonde différente du registre'],
    ]);
    assert.deepEqual(list.map((entry) => entry.cle), ['question-po:IDT-1:c1', 'recette:IDT-2']);
    assert.deepEqual(childrenOf(ctx), [], 'aucun run créé');
    assert.equal(metaOf(ctx, id).status, 'OK', 'le verdict de la sonde ne bouge pas');
    assert.match(transcriptOf(ctx, id), /table de la sonde différente du registre/);
  });

  it('sonde absente du registre courant : aucun départ, erreur', async () => {
    const without = path.join(scratch, 'actions-sans-sonde.yaml');
    writeFileSync(without, [
      'actions:',
      '  - { id: cible, label: Cible, runner: claude, prompt: "Traite {{ticket}}.", params: [{ name: ticket, type: string, required: true }] }',
      '',
    ].join('\n'));
    const ctx = newCtx(without);
    const id = runAction(ctx, 'sonde-jira', message([{ type: 'question-po', ref: 'A1' }]));
    const list = await traces(ctx, id, 1);
    assert.deepEqual([list[0].issue, list[0].raison], ['erreur', 'table de la sonde différente du registre']);
    assert.deepEqual(childrenOf(ctx), []);
  });

  /** Copie du run fini `id` sous un nouvel id, remise EN_COURS, puis lancée par `__worker` avec le message `result`. */
  async function reRun(ctx: Ctx, id: string, suffix: string, patch: Record<string, unknown>, result: string): Promise<string> {
    const forged = `${id.slice(0, 16)}sonde-jira-${suffix}`;
    cpSync(path.join(ctx.runsDir, id), path.join(ctx.runsDir, forged), { recursive: true });
    const meta: Record<string, unknown> = { ...metaOf(ctx, id), id: forged, status: 'EN_COURS', cause: null, endedAt: null, durationMs: null, exitCode: null, pid: null, childPid: null, ...patch };
    delete meta.declenchements;
    writeFileSync(path.join(ctx.runsDir, forged, 'meta.json'), JSON.stringify(meta));
    const spawned = spawnSync(process.execPath, [cli, '__worker', forged], { cwd: tmpdir(), encoding: 'utf8', env: env(ctx, result), timeout: 120_000 });
    assert.equal(spawned.status, 0, spawned.stderr);
    return forged;
  }

  it('une suite (parentRunId) qui garderait declenche dans son instantané ne lance rien ; sans parent, les mêmes événements partent', async () => {
    const ctx = newCtx();
    const id = runAction(ctx, 'sonde-jira', message(null));
    await workerDone(ctx, id);
    const block = message([{ type: 'question-po', ref: 'IDT-7:c1' }]);
    // Témoin : sans parent, l'instantané forgé déclenche bien (le test n'est pas vide).
    const control = await reRun(ctx, id, 'aaaa', {}, block);
    const [launched] = await traces(ctx, control, 1);
    assert.equal(launched.issue, 'lance');
    await waitRunFinal(ctx.runsDir, launched.runId as string, { ceilingMs: 60_000 });
    // Suite : même instantané, avec un parent : la garde du worker retient les départs, rien n'est écrit.
    const suite = await reRun(ctx, id, 'bbbb', { parentRunId: id, rootRunId: id }, message([{ type: 'question-po', ref: 'IDT-8:c1' }]));
    const meta = metaOf(ctx, suite);
    assert.equal(meta.status, 'OK');
    assert.equal(Object.hasOwn(meta, 'declenchements'), false);
    assert.ok(Object.hasOwn(meta.action, 'declenche'), 'l\'instantané forgé porte bien la table');
    assert.equal(childrenOf(ctx).length, 1, 'seul le départ du témoin a créé un run');
    assert.doesNotMatch(transcriptOf(ctx, suite), /declenchement |evenements :/);
  });

  it('action sans declenche : un bloc evenements dans son compte rendu ne lance rien', async () => {
    const ctx = newCtx();
    const id = runAction(ctx, 'ordinaire', message([{ type: 'question-po', ref: 'A1' }]));
    await workerDone(ctx, id);
    assert.equal(Object.hasOwn(metaOf(ctx, id), 'declenchements'), false);
    assert.equal(Object.hasOwn(metaOf(ctx, id).action, 'declenche'), false);
    assert.deepEqual(childrenOf(ctx), []);
  });
});
