// Mode skill du runner claude (03-05, ADR-0014) : motif des paramètres, instantané, arguments de claude, suite d'un
// run skill, API des actions. Jamais de claude réel : le faux claude (AGENTICOS_CLAUDE) enregistre ce qu'il reçoit.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { ClaudeAction, ClaudeSnapshot } from '../src/registry/schema.ts';
import { claudeArgs, SUITE_NOTE, usesSystemPrompt } from '../src/runners/claude.ts';
import { LaunchError } from '../src/runners/process.ts';
import { buildContinuation } from '../src/runs/continue.ts';
import { addDirProblem, expandAddDirs, resolveParams, skillBody, snapshotAction } from '../src/runs/params.ts';
import type { RunMeta } from '../src/runs/store.ts';
import { waitRunFinal } from './helpers/wait.ts';
import { createApp } from '../src/server/app.ts';
import type { IndexReader } from '../src/server/app.ts';
import type { LaunchRequest } from '../src/server/launcher.ts';
import { MarksStore } from '../src/server/marks.ts';
import { SearchIndex } from '../src/server/search.ts';

const root = path.join(import.meta.dirname, '..');
const cli = path.join(root, 'src', 'cli.ts');
const fixtures = path.join(import.meta.dirname, 'fixtures');
const fakeClaude = path.join(fixtures, 'fake-claude.mjs');
const skillDir = path.join(fixtures, 'skill');
const registryFile = path.join(skillDir, 'actions.yaml');
const docsDir = path.join(skillDir, 'docs');
const SID = '0f8e2c1a-1111-4222-8333-44445555bbbb';
const BASE_ARGS = ['-p', '--output-format', 'stream-json', '--verbose', '--settings', '{"disableAllHooks":true}'];

let scratch: string;
let extraDir: string;
let secretDir: string;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-skill-'));
  extraDir = path.join(scratch, 'dossier en plus');
  secretDir = path.join(scratch, 'secret');
  mkdirSync(extraDir);
  mkdirSync(secretDir);
  writeFileSync(path.join(scratch, 'fichier.txt'), 'x');
});
after(() => rmSync(scratch, { recursive: true, force: true }));

const action = (overrides: Partial<ClaudeAction> = {}): ClaudeAction => ({
  id: 'agent', label: 'Agent', runner: 'claude', provider: 'P', cwd: skillDir, timeoutMs: 60_000, allowedTools: ['Read'], outputs: [],
  params: [
    { name: 'ticket', type: 'string', required: true, pattern: '[A-Z]+-[0-9]+' },
    { name: 'mode', type: 'string', required: false, default: 'court' },
    { name: 'dossier', type: 'path', required: false },
  ],
  skill: 'product-spec', skillArgs: '{{ticket}} --mode {{mode}}', addDirs: [docsDir, '{{dossier}}'],
  source: { file: 'f', line: 1 }, ...overrides,
});

describe('resolveParams : pattern', () => {
  it('valeur donnée ou par défaut conforme → acceptée ; facultatif vide → non contrôlé', () => {
    assert.deepEqual(resolveParams(action(), { ticket: 'IDT-42' }, scratch), { values: { ticket: 'IDT-42', mode: 'court' } });
    const optional = action({ params: [{ name: 'ref', type: 'string', required: false, pattern: '[0-9]+' }] });
    assert.deepEqual(resolveParams(optional, {}, scratch), { values: {} });
    assert.deepEqual(resolveParams(optional, { ref: '' }, scratch), { values: { ref: '' } });
    assert.deepEqual(resolveParams(optional, { ref: '12' }, scratch), { values: { ref: '12' } });
  });

  it('valeur hors motif → erreur exacte ; la valeur entière doit correspondre', () => {
    for (const ticket of ['idt-42', 'IDT-42 ; rm -rf', 'x IDT-42', 'IDT-42\n--flag', ' IDT-42']) {
      assert.deepEqual(resolveParams(action(), { ticket }, scratch), {
        error: 'paramètre invalide pour agent : --ticket ne respecte pas le motif [A-Z]+-[0-9]+',
      }, JSON.stringify(ticket));
    }
    // Un facultatif fait d'espaces n'est pas vide : il est contrôlé.
    const optional = action({ params: [{ name: 'ref', type: 'string', required: false, pattern: '[0-9]+' }] });
    assert.deepEqual(resolveParams(optional, { ref: ' ' }, scratch), { error: 'paramètre invalide pour agent : --ref ne respecte pas le motif [0-9]+' });
  });

  it('défaut hors motif ou motif illisible (action construite à la main) → erreur, jamais une valeur acceptée', () => {
    const badDefault = action({ params: [{ name: 'ref', type: 'string', required: false, default: 'abc', pattern: '[0-9]+' }] });
    assert.deepEqual(resolveParams(badDefault, {}, scratch), { error: 'paramètre invalide pour agent : --ref ne respecte pas le motif [0-9]+' });
    const badPattern = action({ params: [{ name: 'ref', type: 'string', required: false, pattern: '[a-z' }] });
    assert.ok('error' in resolveParams(badPattern, { ref: 'a' }, scratch));
  });

  it('plusieurs paramètres hors motif : tous cités', () => {
    const two = action({ params: [
      { name: 'a', type: 'string', required: true, pattern: 'x' },
      { name: 'b', type: 'text', required: false, pattern: 'y+' },
    ] });
    assert.deepEqual(resolveParams(two, { a: '1', b: '2' }, scratch), {
      error: 'paramètre invalide pour agent : --a ne respecte pas le motif x ; --b ne respecte pas le motif y+',
    });
  });
});

describe('snapshotAction : mode skill', () => {
  it('skill : consigne « /nom arguments », arguments substitués puis rognés, marqueur et dossiers gardés', () => {
    const snapshot = snapshotAction(action(), { ticket: 'IDT-42', mode: 'court', dossier: extraDir }) as ClaudeSnapshot;
    assert.equal(snapshot.prompt, '/product-spec IDT-42 --mode court');
    assert.equal(snapshot.skill, 'product-spec');
    assert.equal(snapshot.skillArgs, '{{ticket}} --mode {{mode}}');
    assert.deepEqual(snapshot.addDirs, [docsDir, extraDir]);
  });

  it('skill sans argument, ou arguments vides après substitution → « /nom » seul', () => {
    assert.equal((snapshotAction(action({ skill: 'specs-reader:specs-reader', skillArgs: undefined, addDirs: undefined }), {}) as ClaudeSnapshot).prompt, '/specs-reader:specs-reader');
    const blank = action({ skillArgs: '  {{mode}} ', params: [{ name: 'mode', type: 'string', required: false }], addDirs: undefined });
    assert.equal((snapshotAction(blank, {}) as ClaudeSnapshot).prompt, '/product-spec');
    assert.equal('addDirs' in snapshotAction(blank, {}), false);
  });

  it('skill_file : corps sans frontmatter précédé des arguments ; le corps n’est jamais substitué', () => {
    const file = path.join(skillDir, 'skills', 'revue', 'SKILL.md');
    const base = action({ skill: undefined, skillFile: file, skillArgs: '{{ticket}}', addDirs: undefined });
    const snapshot = snapshotAction(base, { ticket: 'IDT-7' }) as ClaudeSnapshot;
    assert.match(snapshot.prompt!, /^Applique le skill ci-dessous\.\n\nArguments : IDT-7\n\n---\n\n# Revue\r?\n/);
    assert.ok(snapshot.prompt!.endsWith('{{sans}} substitution dans ce corps.'));
    assert.doesNotMatch(snapshot.prompt!, /description:|name: revue/);
    assert.equal(snapshot.skillFile, file);
    assert.equal(snapshot.skill, undefined);
    const noArgs = snapshotAction({ ...base, skillArgs: undefined }, {}) as ClaudeSnapshot;
    assert.match(noArgs.prompt!, /^Applique le skill ci-dessous\.\n\nArguments : aucun\n\n---\n\n# Revue/);
  });

  it('skillBody : frontmatter de tête retiré (BOM, CRLF, vide), `---` plus bas gardé, pas de frontmatter → inchangé', () => {
    assert.equal(skillBody('---\nname: x\n---\n\nCorps\n'), 'Corps');
    assert.equal(skillBody('\uFEFF---\r\nname: x\r\n---\r\nCorps\r\n---\r\nSuite'), 'Corps\r\n---\r\nSuite');
    assert.equal(skillBody('---\n---\nCorps'), 'Corps');
    assert.equal(skillBody('Sans entête\n---\nreste'), 'Sans entête\n---\nreste');
    assert.equal(skillBody('---\nname: x\n---'), '');
  });

  it('skill_file illisible ou vide → exception (aucun run)', () => {
    const base = action({ skill: undefined, addDirs: undefined, skillArgs: undefined });
    assert.throws(() => snapshotAction({ ...base, skillFile: path.join(scratch, 'absent.md') }, {}), /skill_file illisible/);
    const empty = path.join(scratch, 'vide.md');
    writeFileSync(empty, '---\nname: x\n---\n');
    assert.throws(() => snapshotAction({ ...base, skillFile: empty }, {}), /skill_file vide/);
  });

  it('addDirs : paramètre facultatif vide retiré, doublon retiré, consigne classique servie aussi', () => {
    const none = snapshotAction(action(), { ticket: 'IDT-1', mode: 'court' }) as ClaudeSnapshot;
    assert.deepEqual(none.addDirs, [docsDir]);
    const blank = snapshotAction(action(), { ticket: 'IDT-1', mode: 'court', dossier: '' }) as ClaudeSnapshot;
    assert.deepEqual(blank.addDirs, [docsDir]);
    const twice = snapshotAction(action(), { ticket: 'IDT-1', mode: 'court', dossier: docsDir }) as ClaudeSnapshot;
    assert.deepEqual(twice.addDirs, [docsDir]);
    const classic = snapshotAction(action({ skill: undefined, skillArgs: undefined, prompt: 'Bonjour {{ticket}}' }), { ticket: 'IDT-1', dossier: extraDir }) as ClaudeSnapshot;
    assert.equal(classic.prompt, 'Bonjour IDT-1');
    assert.deepEqual(classic.addDirs, [docsDir, extraDir]);
    assert.equal(classic.skill, undefined);
  });

  it('addDirs refusé : absent, non dossier, racine de volume, non absolu, forme interdite → exception claire', () => {
    const values = (dossier: string) => ({ ticket: 'IDT-1', mode: 'court', dossier });
    const absent = path.join(scratch, 'absent');
    assert.throws(() => snapshotAction(action(), values(absent)), new RegExp(`add_dirs : dossier introuvable : ${absent.replace(/[\\.]/g, '\\$&')}`));
    assert.throws(() => snapshotAction(action(), values(path.join(scratch, 'fichier.txt'))), /add_dirs : pas un dossier : /);
    const volume = path.parse(scratch).root;
    assert.throws(() => snapshotAction(action(), values(volume)), /add_dirs : racine de volume refusée : /);
    assert.throws(() => snapshotAction(action(), values(path.join(volume, 'x', '..'))), /racine de volume refusée/, 'chemin normalisé avant le contrôle');
    assert.throws(() => snapshotAction(action(), values('relatif')), /add_dirs : chemin non absolu : relatif/);
    assert.throws(() => snapshotAction(action({ addDirs: ['docs'] }), values('')), /chemin non absolu : docs/);
    assert.throws(() => snapshotAction(action({ addDirs: [path.join(scratch, 'absent-litteral')] }), values('')), /dossier introuvable/);
    assert.throws(() => snapshotAction(action({ addDirs: ['{{ticket}}'] }), values('')), /n'est pas un paramètre de type path/);
    assert.throws(() => snapshotAction(action({ addDirs: [`${extraDir}/{{dossier}}`] }), values('x')), /entrée refusée/);
    assert.throws(() => snapshotAction(action({ addDirs: ['{{absent}}'] }), values('')), /n'est pas un paramètre de type path/);
  });

  it('addDirProblem : préfixes d’appareil (\\\\?\\, \\\\.\\, //?/, //./) refusés, dont le partage administratif', () => {
    for (const dir of ['\\\\?\\UNC\\localhost\\C$', '\\\\?\\C:\\', '\\\\?\\C:\\Windows', '\\\\.\\C:', '//?/UNC/localhost/C$', '//./C:/', '//?/C:/Windows']) {
      assert.match(addDirProblem(dir, () => true) ?? '', /préfixe de chemin d’appareil/, dir);
    }
    assert.equal(addDirProblem(extraDir), null);
  });

  it('expandAddDirs et addDirProblem : substitution sans disque, contrôle au cas par cas', () => {
    assert.deepEqual(expandAddDirs(action(), { dossier: path.join(scratch, 'absent') }), [docsDir, path.join(scratch, 'absent')]);
    assert.equal(addDirProblem(extraDir), null);
    assert.equal(addDirProblem(extraDir, () => null), `dossier introuvable : ${extraDir}`);
    assert.equal(addDirProblem(extraDir, () => false), `pas un dossier : ${extraDir}`);
  });
});

describe('claudeArgs : mode skill et dossiers en plus', () => {
  const sys = path.join(tmpdir(), 'run', 'system-prompt.md');
  const snapshot = (overrides: Partial<ClaudeSnapshot> = {}): ClaudeSnapshot => ({
    ...action({ addDirs: [docsDir, 'C:\\autre dossier'], allowedTools: ['Read', 'Grep'], model: 'opus' }), prompt: '/product-spec X', ...overrides,
  });

  it('ordre fixe : modèle, reprise, prompt système, dossiers, outils ; aucune option de permission', () => {
    assert.deepEqual(claudeArgs(snapshot({ resume: SID }), sys), [
      ...BASE_ARGS, '--model', 'opus', '--strict-mcp-config', '--resume', SID, '--fork-session', '--append-system-prompt-file', sys,
      '--add-dir', docsDir, 'C:\\autre dossier', '--allowedTools', 'Read', 'Grep',
    ]);
    assert.deepEqual(claudeArgs(snapshot({ addDirs: undefined, allowedTools: [], model: undefined }), sys), [...BASE_ARGS, '--strict-mcp-config', '--append-system-prompt-file', sys]);
    // skill_file : tout sur stdin, jamais de prompt système, même si un fichier est fourni.
    assert.deepEqual(claudeArgs(snapshot({ addDirs: [], skillFile: 'C:\\x\\SKILL.md', skill: undefined, allowedTools: [], model: undefined }), sys), [...BASE_ARGS, '--strict-mcp-config']);
    assert.equal(usesSystemPrompt({ skill: 'x' }), true);
    assert.equal(usesSystemPrompt({ skill: undefined }), false);
    assert.ok(!claudeArgs(snapshot({ resume: SID }), sys).some((arg) => /permission|dangerously/i.test(arg)));
  });

  it('hors mode skill : pas de prompt système même si un fichier est fourni ; --add-dir passé', () => {
    const classic = snapshot({ skill: undefined, skillArgs: undefined, prompt: 'x' });
    assert.deepEqual(claudeArgs(classic, sys), [...BASE_ARGS, '--model', 'opus', '--strict-mcp-config', '--add-dir', docsDir, 'C:\\autre dossier', '--allowedTools', 'Read', 'Grep']);
    assert.deepEqual(claudeArgs(classic), claudeArgs(classic, sys));
  });

  it('mode skill sans fichier de prompt système, ou fichier non absolu → LaunchError', () => {
    assert.throws(() => claudeArgs(snapshot()), (error) => error instanceof LaunchError && /prompt système non fourni/.test(error.message));
    assert.throws(() => claudeArgs(snapshot(), 'system-prompt.md'), LaunchError);
    assert.throws(() => claudeArgs(snapshot(), '--settings'), LaunchError);
  });

  it('addDirs relu d’un meta.json : option déguisée, chemin relatif, racine de volume, préfixe d’appareil, valeur non texte ou non liste → LaunchError', () => {
    const forgedDirs = [
      ['--dangerously-skip-permissions'], ['-p'], ['docs'], [docsDir, '--permission-mode'], [42], 'C:\\', { 0: 'x' },
      ['C:\\'], [docsDir, 'C:\\'], ['\\\\?\\UNC\\localhost\\C$'], ['\\\\?\\C:\\'], ['\\\\.\\C:'], ['//?/UNC/localhost/C$'], ['//./C:/'],
    ];
    for (const addDirs of forgedDirs) {
      assert.throws(
        () => claudeArgs(snapshot({ addDirs: addDirs as unknown as string[] }), sys),
        (error) => error instanceof LaunchError && /dossier en plus invalide|addDirs invalide/.test(error.message),
        JSON.stringify(addDirs),
      );
    }
  });
});

describe('buildContinuation : suite d’un run en mode skill', () => {
  const parent = (snapshot: Partial<ClaudeSnapshot> = {}, params: Record<string, string> = { ticket: 'IDT-1', mode: 'court', dossier: extraDir }) => ({
    status: 'PARTIEL' as const, sessionId: SID, params,
    action: { ...action({ addDirs: [docsDir, extraDir] }), prompt: '/product-spec IDT-1 --mode court', ...snapshot } as ClaudeSnapshot,
  });

  it('mode gardé, marqueur pris au registre, consigne saisie seule (sans /skill), seul le dossier littéral conservé', () => {
    const suite = buildContinuation(parent(), 'Option B pour le point 2.', action(), [], { warn: () => {} });
    assert.equal(suite.prompt, 'Option B pour le point 2.');
    assert.equal(suite.skill, 'product-spec');
    assert.equal(suite.skillFile, undefined);
    assert.equal('skillArgs' in suite, false);
    assert.deepEqual(suite.addDirs, [docsDir]);
    assert.equal(suite.resume, SID);
    const sys = path.join(scratch, 'system-prompt.md');
    assert.deepEqual(claudeArgs(suite, sys), [
      ...BASE_ARGS, '--model', 'sonnet', '--strict-mcp-config', '--resume', SID, '--fork-session', '--append-system-prompt-file', sys, '--add-dir', docsDir, '--allowedTools', 'Read',
    ]);
  });

  it('marqueur : jamais du seul meta.json (parent classique trafiqué), ni du seul registre (action devenue skill)', () => {
    // Parent en mode skill, action du registre redevenue classique : suite classique.
    const classicNow = buildContinuation(parent(), 'x', action({ skill: undefined, skillArgs: undefined, prompt: 'Bonjour' }));
    assert.equal(classicNow.skill, undefined);
    assert.equal(classicNow.skillFile, undefined);
    // Parent classique dont l'action est devenue skill au registre : la session reprise est classique, la suite aussi.
    const classicParent = parent({ skill: undefined, skillArgs: undefined, prompt: 'Bonjour' });
    assert.equal(buildContinuation(classicParent, 'x', action()).skill, undefined);
    // Marqueur du parent différent de celui du registre : c'est celui du registre qui passe.
    const forged = parent({ skill: undefined, skillFile: path.join(secretDir, 'SKILL.md') });
    const suite = buildContinuation(forged, 'x', action());
    assert.equal(suite.skill, 'product-spec');
    assert.equal(suite.skillFile, undefined);
    const fileNow = buildContinuation(parent(), 'x', action({ skill: undefined, skillFile: 'C:\\skills\\revue\\SKILL.md' }));
    assert.deepEqual([fileNow.skill, fileNow.skillFile], [undefined, 'C:\\skills\\revue\\SKILL.md']);
  });

  it('addDirs (ADR-0022) : les littéraux du registre au départ de la suite, jamais un {{param}}', () => {
    const quiet = { warn: () => {} };
    // Dossier ajouté à la main dans meta.json : absent du registre, donc absent de la suite.
    const forged = parent({ addDirs: [docsDir, extraDir, secretDir] });
    assert.deepEqual(buildContinuation(forged, 'x', action(), [], quiet).addDirs, [docsDir]);
    // Littéral retiré du registre depuis le run : la suite le perd ; un {{param}} n'est jamais reconduit.
    assert.equal('addDirs' in buildContinuation(parent(), 'x', action({ addDirs: ['{{dossier}}'] }), [], quiet), false);
    assert.equal('addDirs' in buildContinuation(parent(), 'x', action({ addDirs: undefined }), [], quiet), false);
    // Dossier ajouté au registre depuis le run : la suite le gagne (manifeste corrigé puis « Continuer »).
    assert.deepEqual(buildContinuation(parent({ addDirs: [docsDir] }), 'x', action({ addDirs: [docsDir, secretDir, '{{dossier}}'] })).addDirs, [docsDir, secretDir]);
    // Paramètre du parent vide ou absent : même résultat, le dossier du parent n'est pas reconduit.
    assert.deepEqual(buildContinuation(parent({}, { ticket: 'IDT-1' }), 'x', action(), [], quiet).addDirs, [docsDir]);
    // Parent sans addDirs, ou addDirs illisible : les littéraux du registre.
    assert.deepEqual(buildContinuation(parent({ addDirs: undefined }), 'x', action()).addDirs, [docsDir]);
    assert.deepEqual(buildContinuation(parent({ addDirs: 'C:\\' as unknown as string[] }), 'x', action()).addDirs, [docsDir]);
  });

  it('addDirs (revue) : params et action.addDirs du meta.json trafiqués vers un dossier quelconque → absents de la suite', () => {
    const quiet = { warn: () => {} };
    // Le parent dit {{dossier}} = secretDir et son instantané porte secretDir ; le registre ne le déclare qu'en {{param}}.
    const forged = parent({ addDirs: [docsDir, secretDir] }, { ticket: 'IDT-1', dossier: secretDir });
    assert.deepEqual(buildContinuation(forged, 'x', action(), [], quiet).addDirs, [docsDir]);
    // Registre réduit à {{dossier}} : rien n'est reconduit, même avec des params trafiqués.
    assert.equal('addDirs' in buildContinuation(forged, 'x', action({ addDirs: ['{{dossier}}'] }), [], quiet), false);
  });

  it('addDirs : même trafiqués ensemble, params et addDirs ne donnent ni racine de volume ni dossier disparu', () => {
    const quiet = { warn: () => {} };
    const volume = path.parse(scratch).root;
    const rooted = parent({ addDirs: [docsDir, volume] }, { ticket: 'IDT-1', dossier: volume });
    assert.deepEqual(buildContinuation(rooted, 'x', action(), [], quiet).addDirs, [docsDir]);
    // Littéral du registre disparu du disque depuis le run : retiré.
    const gone = buildContinuation(parent(), 'x', action(), [], { ...quiet, isDirectory: (dir) => (dir === docsDir ? null : true) });
    assert.equal('addDirs' in gone, false);
    // Paramètres illisibles (meta.json trafiqué) : aucune exception, seuls les littéraux du registre restent.
    const weird = { ...parent(), params: { dossier: 42 } as unknown as Record<string, string> };
    assert.deepEqual(buildContinuation(weird, 'x', action(), [], quiet).addDirs, [docsDir]);
  });

  it('addDirs (trace) : chaque dossier du parent non reconduit est signalé par une ligne d’avertissement', () => {
    const lines: string[] = [];
    const warn = (line: string) => lines.push(line);
    // {{dossier}} non reconduit et dossier inconnu du registre : deux avertissements.
    assert.deepEqual(buildContinuation(parent({ addDirs: [docsDir, extraDir, secretDir] }), 'x', action(), [], { warn }).addDirs, [docsDir]);
    assert.deepEqual(lines, [
      `Avertissement : dossier autorisé non reconduit dans la suite : ${extraDir}`,
      `Avertissement : dossier autorisé non reconduit dans la suite : ${secretDir}`,
    ]);
    // Littéral disparu du disque : signalé.
    lines.length = 0;
    buildContinuation(parent({ addDirs: [docsDir] }), 'x', action(), [], { warn, isDirectory: () => null });
    assert.deepEqual(lines, [`Avertissement : dossier autorisé non reconduit dans la suite : ${docsDir}`]);
    // Rien de perdu, rien de dit ; un dossier gagné (ajouté au registre) n'est pas signalé non plus.
    lines.length = 0;
    buildContinuation(parent({ addDirs: [docsDir] }), 'x', action(), [], { warn });
    buildContinuation(parent({ addDirs: undefined }), 'x', action(), [], { warn });
    assert.deepEqual(lines, []);
  });

  it('parent ARRETE : note d’interruption en tête, mode skill gardé', () => {
    const suite = buildContinuation({ ...parent(), status: 'ARRETE' }, 'Reprends.', action());
    assert.match(suite.prompt!, /^Note d’iZy OS : .+\n\nReprends\.$/s);
    assert.equal(suite.skill, 'product-spec');
  });
});

// --- CLI de bout en bout, avec le faux claude ----------------------------------------------------------------------

describe('agenticos run / continue en mode skill (CLI, faux claude)', () => {
  let runsDir: string;
  let lockDir: string;
  let config: string;
  let out: string;
  const statut = readFileSync(path.join(root, 'prompts', '_statut.md'), 'utf8').trimEnd();
  const skillPreamble = readFileSync(path.join(root, 'prompts', '_skill.md'), 'utf8').trimEnd();
  const AUCUN = 'Outils proposables : aucun';
  const REMINDER = '---\n\nRappel : ta sortie finale commence par la ligne STATUT:, seule sur la première ligne, comme défini en tête de cette consigne.';

  before(() => {
    runsDir = path.join(scratch, 'runs');
    lockDir = path.join(scratch, 'lock');
    config = path.join(scratch, 'config');
    out = path.join(scratch, 'out');
    for (const dir of [lockDir, out, path.join(config, 'projects', 'C--fixtures-skill')]) mkdirSync(dir, { recursive: true });
  });

  const addSession = (sid: string) => writeFileSync(path.join(config, 'projects', 'C--fixtures-skill', `${sid}.jsonl`), '{}\n');
  const recorded = (name: string) => path.join(out, name);

  function cliRun(args: string[], extra: NodeJS.ProcessEnv = {}, input?: string) {
    for (const name of ['args.json', 'stdin.txt', 'sysprompt.md']) rmSync(recorded(name), { force: true });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      AGENTICOS_RUNS_DIR: runsDir,
      AGENTICOS_LOCK_DIR: lockDir,
      AGENTICOS_CLAUDE: fakeClaude,
      CLAUDE_CONFIG_DIR: config,
      FAKE_CLAUDE_ARGS: recorded('args.json'),
      FAKE_CLAUDE_STDIN: recorded('stdin.txt'),
      FAKE_CLAUDE_SYSPROMPT: recorded('sysprompt.md'),
      ...extra,
    };
    // Herméticité : jamais de claude réel.
    assert.equal(env.AGENTICOS_CLAUDE, fakeClaude);
    const result = spawnSync(process.execPath, [cli, ...args, '--registry', registryFile], {
      cwd: tmpdir(), encoding: 'utf8', env, ...(input !== undefined && { input }), timeout: 60_000,
    });
    return { code: result.status, stdout: result.stdout, stderr: result.stderr, id: /^Run (\S+)/m.exec(result.stdout)?.[1] };
  }

  const readMetaOf = (id: string) => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8')) as RunMeta;
  const runCount = () => (existsSync(runsDir) ? readdirSync(runsDir).length : 0);
  const args = () => JSON.parse(readFileSync(recorded('args.json'), 'utf8')) as string[];
  const stdin = () => readFileSync(recorded('stdin.txt'), 'utf8');
  const sysprompt = () => readFileSync(recorded('sysprompt.md'), 'utf8');

  /** Statut final relu dans meta.json (issue #32 : attente d'un fait, plafond anti-blocage seulement). */
  const waitFinal = (id: string): Promise<RunMeta> => waitRunFinal<RunMeta>(runsDir, id);

  /** Copie d'un meta.json sous un nouvel id, modifiée : un meta.json trafiqué sans lancer de run. */
  function fabricate(base: RunMeta, overrides: Partial<RunMeta>, suffix: string): string {
    const id = `${base.id.slice(0, 15)}-fab-${suffix}`;
    mkdirSync(path.join(runsDir, id));
    writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify({ ...base, id, ...overrides }));
    return id;
  }

  it('skill nommé : arguments exacts, stdin = « /skill arguments » seul, préambule et consigne commune en prompt système', () => {
    const result = cliRun(['run', 'skill-nomme', '--ticket', 'IDT-42', '--dossier', extraDir]);
    assert.equal(result.code, 0, result.stderr);
    const meta = readMetaOf(result.id!);
    assert.equal(meta.status, 'OK');
    const systemPromptFile = path.join(runsDir, result.id!, 'system-prompt.md');
    assert.deepEqual(args(), [
      ...BASE_ARGS, '--model', 'test-model', '--strict-mcp-config', '--append-system-prompt-file', systemPromptFile,
      '--add-dir', docsDir, extraDir, '--allowedTools', 'Read', 'Grep',
    ]);
    assert.ok(!args().some((arg) => /permission|dangerously/i.test(arg)));
    assert.equal(stdin(), '/product-spec IDT-42 --mode court');
    assert.equal(sysprompt(), `${statut}\n\n${AUCUN}\n\n${skillPreamble}\n`, 'contenu lu par claude à son démarrage');
    assert.equal(readFileSync(systemPromptFile, 'utf8'), sysprompt());
    const snapshot = meta.action as ClaudeSnapshot;
    assert.equal(snapshot.skill, 'product-spec');
    assert.equal(snapshot.prompt, '/product-spec IDT-42 --mode court');
    assert.deepEqual(snapshot.addDirs, [docsDir, extraDir]);
    assert.deepEqual(meta.params, { ticket: 'IDT-42', mode: 'court', dossier: extraDir });
  });

  it('skill sans argument ni dossier ; skill par fichier : tout sur stdin, aucun prompt système', () => {
    const bare = cliRun(['run', 'skill-nu']);
    assert.equal(bare.code, 0, bare.stderr);
    assert.deepEqual(args(), [...BASE_ARGS, '--model', 'sonnet', '--strict-mcp-config', '--append-system-prompt-file', path.join(runsDir, bare.id!, 'system-prompt.md')]);
    assert.equal(stdin(), '/specs-reader:specs-reader');

    const byFile = cliRun(['run', 'skill-fichier', '--objet', 'le ticket IDT-7']);
    assert.equal(byFile.code, 0, byFile.stderr);
    const snapshot = readMetaOf(byFile.id!).action as ClaudeSnapshot;
    assert.deepEqual(args(), [...BASE_ARGS, '--model', 'sonnet', '--strict-mcp-config'], 'ni --append-system-prompt-file ni option de permission');
    assert.equal(existsSync(recorded('sysprompt.md')), false);
    assert.equal(existsSync(path.join(runsDir, byFile.id!, 'system-prompt.md')), false, 'aucun fichier de prompt système dans le dossier du run');
    // Ordre exact : préambule, outils proposables, consigne commune, consigne du run (SKILL.md), rappel final.
    assert.equal(stdin(), `${statut}\n\n${AUCUN}\n\n${skillPreamble}\n\n${snapshot.prompt!.trimEnd()}\n\n${REMINDER}`);
    assert.match(snapshot.prompt!, /^Applique le skill ci-dessous\.\n\nArguments : le ticket IDT-7\n\n---\n\n# Revue\r?\n/);
    assert.ok(snapshot.prompt!.endsWith('{{sans}} substitution dans ce corps.'));
    assert.equal(snapshot.skillFile, path.join(skillDir, 'skills', 'revue', 'SKILL.md'));
  });

  it('suite d’un run skill_file : même disposition sur stdin (consigne saisie, rappel final), aucun prompt système', async () => {
    addSession(SID);
    const first = cliRun(['run', 'skill-fichier', '--objet', 'x'], { FAKE_CLAUDE_SESSION_ID: SID });
    assert.equal(first.code, 0, first.stderr);
    const next = cliRun(['continue', first.id!], {}, 'Option B.\nEt oui pour le reste.');
    assert.equal(next.code, 0, next.stderr);
    const suite = await waitFinal(next.id!);
    assert.equal(suite.status, 'OK');
    assert.deepEqual(args(), [...BASE_ARGS, '--model', 'claude-test', '--strict-mcp-config', '--resume', SID, '--fork-session']);
    assert.equal(existsSync(path.join(runsDir, suite.id, 'system-prompt.md')), false);
    assert.equal(stdin(), `${statut}\n\n${AUCUN}\n\n${skillPreamble}\n\nOption B.\nEt oui pour le reste.\n\n${REMINDER}`);
    assert.equal((suite.action as ClaudeSnapshot).skillFile, path.join(skillDir, 'skills', 'revue', 'SKILL.md'));
  });

  it('non-régression du skill nommé : prompt système avec la ligne des outils, stdin = commande seule', () => {
    const result = cliRun(['run', 'skill-nu']);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(stdin(), '/specs-reader:specs-reader');
    assert.equal(sysprompt(), `${statut}\n\n${AUCUN}\n\n${skillPreamble}\n`);
    assert.equal(readFileSync(path.join(runsDir, result.id!, 'system-prompt.md'), 'utf8'), sysprompt());
  });

  it('non-régression du mode classique : préambule en tête de stdin, aucun prompt système, --add-dir passé', () => {
    const result = cliRun(['run', 'classique']);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(args(), [...BASE_ARGS, '--model', 'sonnet', '--strict-mcp-config', '--add-dir', docsDir]);
    assert.equal(stdin(), `${statut}\n\n${AUCUN}\n\nBonjour.`);
    assert.equal(existsSync(recorded('sysprompt.md')), false);
    assert.equal(existsSync(path.join(runsDir, result.id!, 'system-prompt.md')), false);
  });

  it('paramètre hors motif, dossier absent, non dossier ou racine de volume → code 2, message clair, aucun run créé', () => {
    const cases: [string, string[], RegExp][] = [
      ['motif', ['--ticket', 'idt 42'], /^paramètre invalide pour skill-nomme : --ticket ne respecte pas le motif \[A-Z\]\+-\[0-9\]\+$/m],
      ['absent', ['--ticket', 'IDT-1', '--dossier', path.join(scratch, 'absent')], /^Lancement impossible pour skill-nomme : add_dirs : dossier introuvable : /m],
      ['fichier', ['--ticket', 'IDT-1', '--dossier', path.join(scratch, 'fichier.txt')], /^Lancement impossible pour skill-nomme : add_dirs : pas un dossier : /m],
      ['racine', ['--ticket', 'IDT-1', `--dossier=${path.parse(scratch).root}`], /^Lancement impossible pour skill-nomme : add_dirs : racine de volume refusée : /m],
    ];
    for (const [label, params, message] of cases) {
      const before = runCount();
      const result = cliRun(['run', 'skill-nomme', ...params]);
      assert.equal(result.code, 2, `${label} : ${result.stdout}${result.stderr}`);
      assert.match(result.stderr, message, label);
      assert.equal(runCount(), before, `${label} : aucun run créé`);
      assert.equal(existsSync(recorded('args.json')), false, `${label} : claude jamais lancé`);
    }
  });

  it('consigne commune absente ou préambule absent → ECHEC avant tout lancement ; AGENTICOS_SKILL_PREAMBLE la remplace', () => {
    const missing = path.join(scratch, 'absent-skill.md');
    const noSkill = cliRun(['run', 'skill-nu'], { AGENTICOS_SKILL_PREAMBLE: missing });
    assert.equal(noSkill.code, 1);
    assert.equal(readMetaOf(noSkill.id!).status, 'ECHEC');
    assert.equal(readMetaOf(noSkill.id!).cause, `consigne commune du mode skill introuvable : ${missing}`);
    assert.equal(readMetaOf(noSkill.id!).childPid, null);
    const noPreamble = cliRun(['run', 'skill-nu'], { AGENTICOS_PREAMBLE: missing });
    assert.equal(readMetaOf(noPreamble.id!).cause, `préambule introuvable : ${missing}`);

    const custom = path.join(scratch, 'skill-perso.md');
    writeFileSync(custom, 'Consigne commune de test.\n\n');
    const replaced = cliRun(['run', 'skill-nu'], { AGENTICOS_SKILL_PREAMBLE: custom });
    assert.equal(replaced.code, 0, replaced.stderr);
    assert.equal(sysprompt(), `${statut}\n\n${AUCUN}\n\nConsigne commune de test.\n`);
  });

  it('suite d’un run skill : mode gardé, consigne seule sur stdin, dossiers intersectés ; meta.json trafiqué sans effet', async () => {
    addSession(SID);
    const first = cliRun(['run', 'skill-nomme', '--ticket', 'IDT-9', '--dossier', extraDir], { FAKE_CLAUDE_SESSION_ID: SID });
    assert.equal(first.code, 0, first.stderr);
    const parent = readMetaOf(first.id!);
    assert.equal(parent.sessionId, SID);

    const prompt = 'Point 1 : option B.\nPoint 2 : oui.';
    const next = cliRun(['continue', parent.id], {}, prompt);
    assert.equal(next.code, 0, next.stderr);
    const suite = await waitFinal(next.id!);
    assert.equal(suite.status, 'OK');
    assert.equal(suite.parentRunId, parent.id);
    assert.deepEqual(args(), [
      ...BASE_ARGS, '--model', 'test-model', '--strict-mcp-config', '--resume', SID, '--fork-session',
      '--append-system-prompt-file', path.join(runsDir, suite.id, 'system-prompt.md'),
      '--add-dir', docsDir, '--allowedTools', 'Read', 'Grep',
    ]);
    assert.ok(next.stderr.includes(`Avertissement : dossier autorisé non reconduit dans la suite : ${extraDir}`), next.stderr);
    // Une reprise garde le prompt système du parent (run 20261123-153354 : l'agent lisait « aucun ») : la ligne à jour
    // des outils proposables passe en tête de stdin, sans préambule ni /skill.
    assert.equal(stdin(), `${AUCUN}\n${SUITE_NOTE}\n\n${prompt}`);
    assert.equal(sysprompt(), `${statut}\n\n${AUCUN}\n\n${skillPreamble}\n`);
    const snapshot = suite.action as ClaudeSnapshot;
    assert.equal(snapshot.skill, 'product-spec');
    assert.equal('skillArgs' in snapshot, false);
    assert.deepEqual(snapshot.addDirs, [docsDir]);

    // meta.json trafiqué : dossier en plus, marqueur de mode changé, outil en plus. Rien de cela ne passe à la suite.
    const forged = fabricate(parent, {
      action: {
        ...parent.action, skill: undefined, skillFile: path.join(secretDir, 'SKILL.md'),
        addDirs: [docsDir, extraDir, secretDir, '--dangerously-skip-permissions'], allowedTools: ['Read', 'Grep', 'Bash'],
      } as unknown as RunMeta['action'],
    }, 'trafique');
    const forgedNext = cliRun(['continue', forged], {}, 'Encore.');
    assert.equal(forgedNext.code, 0, forgedNext.stderr);
    const forgedSuite = await waitFinal(forgedNext.id!);
    assert.equal(forgedSuite.status, 'OK');
    assert.deepEqual(args(), [
      ...BASE_ARGS, '--model', 'test-model', '--strict-mcp-config', '--resume', SID, '--fork-session',
      '--append-system-prompt-file', path.join(runsDir, forgedSuite.id, 'system-prompt.md'),
      '--add-dir', docsDir, '--allowedTools', 'Read', 'Grep',
    ]);
    assert.ok(!args().includes(secretDir));
    assert.ok(forgedNext.stderr.includes(`dossier autorisé non reconduit dans la suite : ${secretDir}`), forgedNext.stderr);
    const forgedSnapshot = forgedSuite.action as ClaudeSnapshot;
    assert.equal(forgedSnapshot.skill, 'product-spec');
    assert.equal(forgedSnapshot.skillFile, undefined);

    // Paramètre retiré du meta.json : la suite n'a de toute façon que le littéral du registre.
    const noParam = fabricate(parent, { params: { ticket: 'IDT-9', mode: 'court' } }, 'sans-param');
    const reduced = cliRun(['continue', noParam], {}, 'Encore.');
    assert.equal(reduced.code, 0, reduced.stderr);
    await waitFinal(reduced.id!);
    assert.deepEqual(args().slice(args().indexOf('--add-dir'), args().indexOf('--allowedTools')), ['--add-dir', docsDir]);
  });

  it('suite d’un run classique dont le meta.json porte un marqueur de skill : reste classique', async () => {
    addSession(SID);
    const first = cliRun(['run', 'classique'], { FAKE_CLAUDE_SESSION_ID: SID });
    assert.equal(first.code, 0, first.stderr);
    const parent = readMetaOf(first.id!);
    const forged = fabricate(parent, { action: { ...parent.action, skill: 'product-spec', addDirs: [docsDir, secretDir] } as unknown as RunMeta['action'] }, 'faux-skill');
    const next = cliRun(['continue', forged], {}, 'Suite.');
    assert.equal(next.code, 0, next.stderr);
    const suite = await waitFinal(next.id!);
    assert.equal(suite.status, 'OK');
    assert.deepEqual(args(), [...BASE_ARGS, '--model', 'claude-test', '--strict-mcp-config', '--resume', SID, '--fork-session', '--add-dir', docsDir]);
    assert.equal(stdin(), `${statut}\n\n${AUCUN}\n\nSuite.`);
    assert.equal((suite.action as ClaudeSnapshot).skill, undefined);
  });
});

// --- API ------------------------------------------------------------------------------------------------------------

describe('/api/actions et POST /api/runs : skill et pattern', () => {
  const empty: IndexReader = { epoch: 0, startedAt: '', list: () => [], get: () => undefined, report: () => null, errors: () => [] };
  const calls: LaunchRequest[] = [];
  const headers = { host: '127.0.0.1:1', 'x-agenticos': '1', 'content-type': 'application/json' };
  const makeApp = () => createApp({
    index: empty, marks: new MarksStore({ index: { ...empty, setMarks: () => {} } }), search: new SearchIndex(), distDir: skillDir,
    getPort: () => 1, registry: loadRegistry(registryFile), registryFile,
    launch: async (request) => {
      calls.push(request);
      return { ok: false, status: 503, error: 'simulé' };
    },
  });

  it('expose skill (nom, ou dossier du skill_file) et pattern, sans chemin absolu ni champ interne', async () => {
    const response = await makeApp().request('/api/actions', { headers });
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.doesNotMatch(text, /[A-Za-z]:\\\\|[A-Za-z]:\//, 'aucun chemin absolu');
    assert.ok(!text.includes(JSON.stringify(skillDir).slice(1, -1)));
    for (const key of ['skillFile', 'skillArgs', 'addDirs', 'add_dirs', 'skill_file', 'cwd', 'prompt', 'allowedTools']) {
      assert.ok(!text.includes(`"${key}"`), key);
    }
    const items = JSON.parse(text).items as { id: string; skill: string | null; params: { name: string; pattern?: string }[] }[];
    const byId = Object.fromEntries(items.map((item) => [item.id, item]));
    assert.equal(byId['skill-nomme']!.skill, 'product-spec');
    assert.equal(byId['skill-fichier']!.skill, 'revue');
    assert.equal(byId['skill-nu']!.skill, 'specs-reader:specs-reader');
    assert.equal(byId['classique']!.skill, null);
    assert.deepEqual(byId['skill-nomme']!.params, [
      { name: 'ticket', type: 'string', required: true, pattern: '[A-Z]+-[0-9]+' },
      { name: 'mode', type: 'string', required: false, default: 'court' },
      { name: 'dossier', type: 'path', required: false },
    ]);
  });

  it('POST /api/runs : valeur hors motif → 400 lisible avant tout spawn ; valeur conforme → passée au lanceur', async () => {
    const app = makeApp();
    calls.length = 0;
    const refused = await app.request('/api/runs', { method: 'POST', headers, body: JSON.stringify({ actionId: 'skill-nomme', params: { ticket: 'pas un ticket' } }) });
    assert.equal(refused.status, 400);
    assert.deepEqual(await refused.json(), { error: 'paramètre invalide pour skill-nomme : --ticket ne respecte pas le motif [A-Z]+-[0-9]+' });
    assert.equal(calls.length, 0, 'le CLI n’est pas lancé');
    const accepted = await app.request('/api/runs', { method: 'POST', headers, body: JSON.stringify({ actionId: 'skill-nomme', params: { ticket: 'IDT-42' } }) });
    assert.equal(accepted.status, 503, 'passé au lanceur simulé');
    assert.equal(calls.length, 1);
  });
});
