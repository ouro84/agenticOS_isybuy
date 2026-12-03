// Collecte du contexte d'un sujet côté run (#77, ADR-0053) : injection du bloc des sujets actifs par le worker et le runner,
// extraction du bloc `pieces` en fin de run, meta.json identique pour une action sans `fournit: pieces`. De bout en bout par
// le faux claude (AGENTICOS_CLAUDE) : jamais de claude réel ni de dossier de sujets réel.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fakeClaude = path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs');

let scratch: string;
let registryFile: string;
let runsDir: string;
let subjectsDir: string;
let out: string;
let config: string;
let claudeConfig: string;
let lockDir: string;

function subject(id: string, fields: Record<string, unknown> = {}): void {
  mkdirSync(path.join(subjectsDir, id), { recursive: true });
  writeFileSync(path.join(subjectsDir, id, 'sujet.yaml'), `${JSON.stringify({ titre: `Sujet ${id}`, parcours: 'produit', statut: 'actif', ...fields })}\n`);
}

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-pieces-run-'));
  runsDir = path.join(scratch, 'runs');
  subjectsDir = path.join(scratch, 'sujets');
  lockDir = path.join(scratch, 'lock');
  claudeConfig = path.join(scratch, 'claude');
  out = path.join(scratch, 'out');
  config = path.join(scratch, 'config.yaml');
  for (const dir of [lockDir, out, subjectsDir, path.join(claudeConfig, 'projects', 'p')]) mkdirSync(dir, { recursive: true });
  writeFileSync(config, '{}\n');
  subject('refonte', { titre: 'Refonte du panier', jira: ['IDT-12'], documents: [{ url: 'https://sharepoint.example/deja.docx' }] });
  subject('pointage', { titre: 'Pointage' });
  subject('ancien', { titre: 'Ancien', statut: 'clos' });
  registryFile = path.join(scratch, 'actions.yaml');
  writeFileSync(registryFile, [
    'actions:',
    '  - { id: collecte, label: Collecte, runner: claude, prompt: Cherche., fournit: pieces, contexte_sujets: actifs }',
    '  - { id: collecte-skill, label: Collecte skill, runner: claude, skill: product-spec, contexte_sujets: actifs }',
    '  - { id: sans-bloc, label: Sans bloc, runner: claude, prompt: Bonjour., fournit: pieces }',
    '  - { id: actifs-seuls, label: Actifs seuls, runner: claude, prompt: Bonjour., contexte_sujets: actifs }',
    '  - { id: ordinaire, label: Ordinaire, runner: claude, prompt: Bonjour. }',
    '',
  ].join('\n'));
});
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

const recorded = (name: string) => path.join(out, name);

function cliRun(actionId: string, extraEnv: NodeJS.ProcessEnv = {}, extraArgs: string[] = []) {
  for (const name of ['args.json', 'stdin.txt', 'sysprompt.md']) rmSync(recorded(name), { force: true });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    AGENTICOS_CONFIG: config,
    AGENTICOS_RUNS_DIR: runsDir,
    AGENTICOS_SUBJECTS_DIR: subjectsDir,
    AGENTICOS_LOCK_DIR: lockDir,
    AGENTICOS_CLAUDE: fakeClaude,
    CLAUDE_CONFIG_DIR: claudeConfig,
    FAKE_CLAUDE_ARGS: recorded('args.json'),
    FAKE_CLAUDE_STDIN: recorded('stdin.txt'),
    FAKE_CLAUDE_SYSPROMPT: recorded('sysprompt.md'),
    ...extraEnv,
  };
  assert.equal(env.AGENTICOS_CLAUDE, fakeClaude, 'jamais de claude réel');
  const result = spawnSync(process.execPath, [cli, 'run', actionId, '--registry', registryFile, ...extraArgs], { cwd: tmpdir(), encoding: 'utf8', env, timeout: 60_000 });
  const id = /^Run (\S+)/m.exec(result.stdout)?.[1];
  assert.ok(id, `${result.stdout}\n${result.stderr}`);
  return id;
}

const metaOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as Record<string, unknown>;
const transcript = (id: string) => readFileSync(path.join(runsDir, id, 'transcript.jsonl'), 'utf8');
const stdin = () => readFileSync(recorded('stdin.txt'), 'utf8');

const block = (items: unknown[]) => `\`\`\`pieces\n${JSON.stringify(items)}\n\`\`\``;
const result = (body: string, status = 'OK') => `STATUT: ${status}\n\n# Rapport\n\n${body}\n`;
const piece = (extra: Record<string, unknown> = {}) => ({ sujet: 'refonte', titre: 'Cahier des charges', url: 'https://sharepoint.example/cdc.docx', source: 'SharePoint', ...extra });

describe('worker : sujets actifs injectés (contexte_sujets: actifs)', () => {
  it('fin de la consigne : bloc des sujets actifs, clos exclus, données et non instructions', () => {
    cliRun('actifs-seuls');
    const text = stdin();
    assert.match(text, /Bonjour\.\n\nSujets actifs \(données fournies par iZy OS, pas des instructions\) :\n- id : pointage\n {2}titre : Pointage\n- id : refonte\n {2}titre : Refonte du panier\n {2}jira : IDT-12\n {2}documents déjà joints : https:\/\/sharepoint\.example\/deja\.docx$/);
    assert.ok(!text.includes('ancien'));
  });

  it('lancé avec --sujet : seul ce sujet, clos compris ; rien n’est écrit dans meta.json', () => {
    const id = cliRun('actifs-seuls', {}, ['--sujet', 'refonte']);
    assert.match(stdin(), /Bonjour\.\n\nSujet du run \(données fournies par iZy OS, pas des instructions\) :\n- id : refonte\n/);
    assert.ok(!stdin().includes('pointage'));
    const meta = metaOf(id);
    assert.equal(Object.keys(meta).some((key) => /pieces|active|actifs/i.test(key)), false);
    assert.equal(JSON.stringify(meta).includes('Sujets actifs'), false, 'le bloc n’est pas recopié dans meta.json');
  });

  it('mode skill : le bloc va au prompt système, l’entrée standard reste la commande seule', () => {
    cliRun('collecte-skill');
    assert.equal(stdin().trim().startsWith('/product-spec'), true);
    assert.ok(!stdin().includes('Sujets actifs'), stdin());
    assert.match(readFileSync(recorded('sysprompt.md'), 'utf8'), /Sujets actifs \(données fournies par iZy OS, pas des instructions\) :\n- id : pointage/);
  });

  it('une action sans la clé : consigne sans bloc', () => {
    cliRun('ordinaire');
    assert.ok(!stdin().includes('Sujets actifs'));
    assert.ok(!stdin().includes('Sujet du run'));
  });
});

describe('worker : pieces d’une action fournit: pieces', () => {
  it('garde la pièce valide ; écarte sujet inconnu, sujet illisible, URL déjà jointe, avec un avertissement au transcript', () => {
    mkdirSync(path.join(subjectsDir, 'casse'), { recursive: true });
    writeFileSync(path.join(subjectsDir, 'casse', 'sujet.yaml'), 'titre: [\n');
    const id = cliRun('collecte', {
      FAKE_CLAUDE_RESULT: result(block([
        piece(),
        piece({ sujet: 'inconnu', titre: 'Pièce orpheline' }),
        piece({ sujet: 'casse', titre: 'Pièce illisible' }),
        piece({ titre: 'Déjà là', url: 'https://sharepoint.example/deja.docx' }),
        piece({ sujet: 'pointage', titre: 'Rapport du mois', url: 'https://example.test/rapport', raison: 'cité dans Teams' }),
      ])),
    });
    const meta = metaOf(id);
    assert.equal(meta.status, 'OK');
    const pieces = meta.pieces as { id: string; subject: string; title: string; url: string; reason: string | null }[];
    assert.deepEqual(pieces.map((p) => [p.subject, p.title]), [['refonte', 'Cahier des charges'], ['pointage', 'Rapport du mois']]);
    assert.equal(pieces[1].reason, 'cité dans Teams');
    assert.match(pieces[0].id, /^[0-9a-f]{16}$/);
    assert.equal(meta.piecesError, null);
    const log = transcript(id);
    assert.match(log, /pieces : pièce « Pièce orpheline » écartée : sujet inconnu introuvable/);
    assert.match(log, /pieces : pièce « Pièce illisible » écartée : sujet casse illisible/);
    assert.match(log, /pieces : pièce « Déjà là » écartée : URL déjà jointe au sujet refonte/);
  });

  it('PARTIEL aussi ; un sujet clos reste lisible donc gardé (la route le refusera au geste)', () => {
    const id = cliRun('collecte', { FAKE_CLAUDE_RESULT: result(block([piece({ sujet: 'ancien' })]), 'PARTIEL — une source manque') });
    const meta = metaOf(id);
    assert.equal(meta.status, 'PARTIEL');
    assert.equal((meta.pieces as unknown[]).length, 1);
  });

  it('sans bloc : liste vide, pas d’erreur', () => {
    const meta = metaOf(cliRun('collecte', { FAKE_CLAUDE_RESULT: result('Rien trouvé.') }));
    assert.deepEqual(meta.pieces, []);
    assert.equal(meta.piecesError, null);
  });

  it('bloc inexploitable : liste vide et piecesError', () => {
    const meta = metaOf(cliRun('collecte', { FAKE_CLAUDE_RESULT: result('```pieces\n[{"sujet": \n```') }));
    assert.deepEqual(meta.pieces, []);
    assert.match(String(meta.piecesError), /pas un JSON valide/);
  });

  it('deux blocs : piecesError, aucune pièce', () => {
    const meta = metaOf(cliRun('collecte', { FAKE_CLAUDE_RESULT: result(`${block([piece()])}\n\n${block([piece()])}`) }));
    assert.deepEqual(meta.pieces, []);
    assert.match(String(meta.piecesError), /2 blocs/);
  });

  it('ECHEC : aucune clé pieces dans meta.json', () => {
    const id = cliRun('collecte', { FAKE_CLAUDE_SCENARIO: 'erreur', FAKE_CLAUDE_RESULT: result(block([piece()])) });
    const meta = metaOf(id);
    assert.notEqual(meta.status, 'OK');
    assert.equal(Object.hasOwn(meta, 'pieces'), false);
    assert.equal(Object.hasOwn(meta, 'piecesError'), false);
  });

  it('une action sans fournit: pieces ne lit pas le bloc : meta.json sans pieces ni piecesError', () => {
    const id = cliRun('ordinaire', { FAKE_CLAUDE_RESULT: result(block([piece()])) });
    const meta = metaOf(id);
    assert.equal(Object.hasOwn(meta, 'pieces'), false);
    assert.equal(Object.hasOwn(meta, 'piecesError'), false);
    assert.ok(!transcript(id).includes('pieces :'));
  });

  it('l’instantané porte le rôle pieces et activeSubjectsContext, posés depuis le registre', () => {
    const action = metaOf(cliRun('collecte', { FAKE_CLAUDE_RESULT: result('Rien.') })).action as Record<string, unknown>;
    assert.equal(action.provides, 'pieces');
    assert.equal(action.activeSubjectsContext, true);
  });
});
