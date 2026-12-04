// Relevés post-livraison côté run (#159, ADR-0057) : extraction du bloc `releves` en fin de run par le worker, rangement dans
// suivi.json, `meta.releves`, et `GET /api/runs/:id` qui le porte au niveau haut. De bout en bout par le faux claude
// (AGENTICOS_CLAUDE) : jamais de claude réel ni de dossier de sujets réel.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';
import { SubjectIndex } from '../src/server/subjects.ts';
import { referenceMondays } from '../src/subjects/followup.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');

// MEP du mercredi 2 septembre 2026 : sa référence (6 juillet au 24 août) et la semaine du 7 septembre sont closes.
const MEP = '2026-09-02';

let scratch: string;
let registryFile: string;
let runsDir: string;
let subjectsDir: string;
let config: string;
let claudeConfig: string;
let lockDir: string;
let savedRunsDir: string | undefined;

function subject(id: string): void {
  mkdirSync(path.join(subjectsDir, id), { recursive: true });
  writeFileSync(path.join(subjectsDir, id, 'sujet.yaml'), `${JSON.stringify({ titre: `Sujet ${id}`, parcours: 'produit', statut: 'actif' })}\n`);
}

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-releves-run-'));
  runsDir = path.join(scratch, 'runs');
  subjectsDir = path.join(scratch, 'sujets');
  lockDir = path.join(scratch, 'lock');
  claudeConfig = path.join(scratch, 'claude');
  config = path.join(scratch, 'config.yaml');
  for (const dir of [lockDir, subjectsDir, path.join(claudeConfig, 'projects', 'p')]) mkdirSync(dir, { recursive: true });
  writeFileSync(config, '{}\n');
  subject('refonte');
  subject('pointage');
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - { id: suivi, label: Suivi, runner: claude, prompt: Relève., fournit: releves, contexte_sujets: suivis }',
    '  - { id: ordinaire, label: Ordinaire, runner: claude, prompt: Bonjour. }',
    '',
  ].join('\n'));
  savedRunsDir = process.env.AGENTICOS_RUNS_DIR;
});
after(() => {
  if (savedRunsDir === undefined) delete process.env.AGENTICOS_RUNS_DIR;
  else process.env.AGENTICOS_RUNS_DIR = savedRunsDir;
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

function cliRun(actionId: string, extraEnv: NodeJS.ProcessEnv = {}, extraArgs: string[] = []): string {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    AGENTICOS_CONFIG: config,
    AGENTICOS_RUNS_DIR: runsDir,
    AGENTICOS_SUBJECTS_DIR: subjectsDir,
    AGENTICOS_LOCK_DIR: lockDir,
    AGENTICOS_CLAUDE: fakeClaude,
    CLAUDE_CONFIG_DIR: claudeConfig,
    ...extraEnv,
  };
  assert.equal(env.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  const result = spawnSync(process.execPath, [cli, 'run', actionId, '--registry', registryFile, ...extraArgs], { cwd: tmpdir(), encoding: 'utf8', env, timeout: 60_000 });
  const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
  assert.ok(id, `${result.stdout}\n${result.stderr}`);
  return id;
}

const metaOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as Record<string, any>;
const transcript = (id: string) => readFileSync(path.join(runsDir, id, 'transcript.jsonl'), 'utf8');
const suiviOf = (id: string) => JSON.parse(readFileSync(path.join(subjectsDir, id, 'suivi.json'), 'utf8')) as Record<string, any>;

const week = (debut: string, sessions: number) => ({ debut, sessions, utilisateurs: 12, part: 2.5, clients: 6, gestes: [{ nom: 'Supprimer', sessions: 9 }], qualite: null });
const entry = (sujet: string, extra: Record<string, unknown> = {}) => ({
  sujet, version: { id: '10234', nom: 'IDT 2026.12', mep: MEP }, perimetre: { pages: ['app/a.php'], gestes: ['Supprimer'], source: 'IDT-1' },
  reference: referenceMondays(MEP).map((day) => week(day, 50)), semaines: [week('2026-09-07', 80)], resume: 'Adoption en hausse.', ...extra,
});
const block = (items: unknown[]) => `\`\`\`releves\n${JSON.stringify(items)}\n\`\`\``;
const result = (body: string, status = 'OK') => `STATUT: ${status}\n\n# Rapport\n\n${body}\n`;

async function detailOf(id: string): Promise<Record<string, any>> {
  process.env.AGENTICOS_RUNS_DIR = runsDir;
  const { RunIndex } = await import('../src/server/index.ts');
  const index = new RunIndex({ watch: false });
  index.start();
  try {
    const marks = new MarksStore({ index: { ...index, setMarks: () => {} } as never });
    const registry = loadRegistry(registryFile);
    const app = createApp({
      index: index as unknown as IndexReader, marks, search: new SearchIndex(), distDir: scratch, getPort: () => 1,
      registry: { actions: registry.actions, journeys: [] }, registryFile, subjects: new SubjectIndex({ dir: subjectsDir }),
    });
    const response = await app.request(`/api/runs/${id}`, { headers: { host: '127.0.0.1:1' } });
    assert.equal(response.status, 200);
    return (await response.json()) as Record<string, any>;
  } finally {
    index.stop?.();
  }
}

describe('worker : relevés d’une action fournit: releves', () => {
  it('range suivi.json, pose meta.releves, finit OK ; GET /api/runs/:id porte releves au niveau haut, sans le bloc brut', async () => {
    const id = cliRun('suivi', { FAKE_CLAUDE_RESULT: result(block([entry('refonte')])) });
    const meta = metaOf(id);
    assert.equal(meta.status, 'OK');
    assert.deepEqual(meta.releves, {
      enregistres: 1, ecartes: 0, avertissements: meta.releves.avertissements, bilans: 0,
      suivis: [{ sujet: 'refonte', version: '10234', semaines: 1, ouvert: true, bilan: false, attente: false }],
    });
    const stored = suiviOf('refonte').livraisons['10234'];
    assert.equal(stored.version.nom, 'IDT 2026.12');
    assert.equal(stored.semaines.length, 1);
    assert.equal(stored.semaines[0].sessions, 80);
    assert.deepEqual(stored.runs, [id]);
    assert.equal(stored.resume, 'Adoption en hausse.');
    // Effectifs 6 et 9 (≥ 5) : conservés tels quels.
    assert.equal(stored.semaines[0].clients, 6);

    const detail = await detailOf(id);
    assert.deepEqual(detail.releves, meta.releves, 'releves est au niveau haut du détail, pas seulement dans meta');
    assert.equal(detail.status, 'OK');
    assert.ok(!String(detail.report?.body ?? '').includes('```releves'), 'le bloc brut ne sort pas du serveur');
  });

  it('une action sans fournit: releves : le bloc est ignoré, releves vaut null dans le détail', async () => {
    const id = cliRun('ordinaire', { FAKE_CLAUDE_RESULT: result(block([entry('pointage')])) });
    assert.equal(Object.hasOwn(metaOf(id), 'releves'), false);
    assert.equal(existsSync(path.join(subjectsDir, 'pointage', 'suivi.json')), false);
    assert.equal((await detailOf(id)).releves, null);
  });

  it('avec un sujet de run : l’entrée d’un autre sujet est écartée avec un avertissement, rien n’est écrit chez lui', () => {
    const id = cliRun('suivi', { FAKE_CLAUDE_RESULT: result(block([entry('refonte', { version: { id: '555', nom: 'IDT 2026.13', mep: MEP } }), entry('pointage')])) }, ['--sujet', 'refonte']);
    const meta = metaOf(id);
    assert.equal(meta.status, 'OK');
    assert.equal(meta.releves.enregistres, 1);
    assert.equal(meta.releves.ecartes, 1);
    assert.deepEqual(meta.releves.suivis.map((s: { sujet: string }) => s.sujet), ['refonte']);
    assert.match(meta.releves.avertissements.join('\n'), /sujet hors de la portée du run/);
    assert.match(transcript(id), /releves : Relevé 2 écarté : sujet hors de la portée du run/);
    assert.equal(existsSync(path.join(subjectsDir, 'pointage', 'suivi.json')), false);
    assert.ok(Object.hasOwn(suiviOf('refonte').livraisons, '555'));
  });

  it('ECHEC : aucun relevé rangé, aucune clé releves', () => {
    const id = cliRun('suivi', { FAKE_CLAUDE_SCENARIO: 'erreur', FAKE_CLAUDE_RESULT: result(block([entry('refonte', { version: { id: '777', nom: 'IDT 2026.14', mep: MEP } })])) });
    const meta = metaOf(id);
    assert.notEqual(meta.status, 'OK');
    assert.equal(Object.hasOwn(meta, 'releves'), false);
    assert.equal(Object.hasOwn(suiviOf('refonte').livraisons, '777'), false);
  });
});
