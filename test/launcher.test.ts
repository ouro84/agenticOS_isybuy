// Lancement depuis le serveur (03-01) : POST /api/runs → `agenticos run … --detach` par le CLI, jamais un runner.
// Registre fixture des scripts seulement (aucune action claude) ; runs et état dans des dossiers temporaires.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { ClientRequest } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { RunMeta } from '../src/runs/store.ts';
import { AGENTICOS_ROOT } from '../src/runs/store.ts';
import {
  cliArgs, commandLineLength, launchByCli, MAX_ERROR_BYTES, translateCliExit, usageMessage,
} from '../src/server/launcher.ts';
import type { CliExit, LaunchRequest, LaunchResult, Launcher } from '../src/server/launcher.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { waitUntil } from './helpers/wait.ts';

const scripts = path.join(import.meta.dirname, 'fixtures', 'scripts');
const registry = path.join(scripts, 'actions.yaml');

let root: string;
let runsDir: string;
let stateDir: string;
/** Variables d'environnement du process de test, rétablies dans `after` (`undefined` : absente au départ). */
const savedEnv = {
  AGENTICOS_RUNS_DIR: process.env.AGENTICOS_RUNS_DIR,
  AGENTICOS_STATE_DIR: process.env.AGENTICOS_STATE_DIR,
  AGENTICOS_LOCK_DIR: process.env.AGENTICOS_LOCK_DIR,
  FIXTURE_GO_DIR: process.env.FIXTURE_GO_DIR,
};
/** Dossier des fichiers go-<id> : un run de `cinq-secondes.ps1` (actions cinq et lent) attend le sien (issue #32). */
let goDir: string;
let main: ServerHandle;
let aux: ServerHandle;
let auxRegistry: string;
/** Lancements vus par le lanceur du serveur principal : un refus « sans spawn » n'en ajoute aucun. */
const calls: LaunchRequest[] = [];
/** Lanceur du serveur auxiliaire, remplacé test par test. */
let auxLaunch: Launcher = (request) => launchByCli(request);
/** Runs réellement lancés : attendus jusqu'à leur statut final avant le nettoyage (workers détachés). */
const launched = new Set<string>();

interface Reply {
  status: number;
  body: string;
  json: any;
}

function send(server: ServerHandle, target: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({
      host: '127.0.0.1', port: server.port, path: target, method: options.method ?? 'GET',
      headers: { host: `127.0.0.1:${server.port}`, ...options.headers },
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        let json: unknown = null;
        try {
          json = JSON.parse(body);
        } catch {
          // Corps non JSON (garde : texte).
        }
        resolve({ status: res.statusCode ?? 0, body, json });
      });
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

const JSON_WRITE = { 'x-agenticos': '1', 'content-type': 'application/json' };

/** POST /api/runs ; `raw` envoie le corps tel quel. Un 202 inscrit le run dans `launched`. */
async function launch(body: unknown, options: { on?: ServerHandle; headers?: Record<string, string>; raw?: string } = {}): Promise<Reply> {
  const reply = await send(options.on ?? main, '/api/runs', {
    method: 'POST', headers: options.headers ?? JSON_WRITE, body: options.raw ?? JSON.stringify(body),
  });
  if (reply.status === 202) launched.add(reply.json.id);
  return reply;
}

const metaOf = (id: string): RunMeta => JSON.parse(readFileSync(path.join(runsDir, id, 'meta.json'), 'utf8'));
/** Laisse finir un run de `cinq-secondes.ps1` : il attend ce fichier, jamais une durée. */
const release = (id: string) => writeFileSync(path.join(goDir, `go-${id}`), '');

async function waitFinal(id: string): Promise<RunMeta> {
  let meta: RunMeta | undefined;
  try {
    await waitUntil(() => {
      meta = metaOf(id);
      return meta.status !== 'EN_COURS';
    }, { what: `run ${id} final` });
  } catch (error) {
    // Diagnostic : run resté en file (startedAt null) ou runner lent (startedAt, childPid) ?
    const seen = meta && { pid: meta.pid, startedAt: meta.startedAt, queuedAt: meta.queuedAt, childPid: meta.childPid };
    throw new Error(`${(error as Error).message} ; dernier état : ${JSON.stringify(seen ?? null)}`);
  }
  return meta!;
}

/** Lignes stdout du transcript, dans l'ordre. */
function stdoutLines(id: string): string[] {
  return readFileSync(path.join(runsDir, id, 'transcript.jsonl'), 'utf8').trim().split('\n')
    .map((line) => JSON.parse(line) as { stream: string; line: string })
    .filter((event) => event.stream === 'stdout')
    .map((event) => event.line);
}

/** Registre auxiliaire : une action de 5 s avec paramètres (doublon sur paramètres résolus), et ok. */
const slowRegistry = () => [
  'actions:',
  '  - id: lent',
  '    label: Lent',
  '    runner: script',
  `    command: '${path.join(scripts, 'cinq-secondes.ps1')}'`,
  '    args: ["{{dossier}}", "{{mode}}"]',
  '    params:',
  '      - { name: dossier, type: path, required: true }',
  '      - { name: mode, default: complet }',
  `  - { id: ok, label: OK, runner: script, command: '${path.join(scripts, 'ok.ps1')}' }`,
  // Action claude (#81) : jamais lancée pour de vrai, le lanceur auxiliaire est simulé dans les tests du modèle.
  '  - { id: redige, label: Rédige, runner: claude, prompt: Bonjour. }',
  '',
].join('\n');

before(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-launcher-'));
  runsDir = path.join(root, 'runs');
  stateDir = path.join(root, 'state');
  const site = path.join(root, 'site');
  for (const dir of [runsDir, stateDir, site]) mkdirSync(dir);
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
  // Hérités par le CLI lancé : il écrit là où l'index lit.
  process.env.AGENTICOS_RUNS_DIR = runsDir;
  process.env.AGENTICOS_STATE_DIR = stateDir;
  // Verrou de la file du CLI et des workers : jamais dans le vrai %LOCALAPPDATA% pendant les tests.
  process.env.AGENTICOS_LOCK_DIR = path.join(root, 'verrou');
  // Hérité par le CLI, son worker et le script : les runs cinq et lent finissent quand le test le décide.
  goDir = path.join(root, 'go');
  mkdirSync(goDir);
  process.env.FIXTURE_GO_DIR = goDir;
  auxRegistry = path.join(root, 'actions.yaml');
  writeFileSync(auxRegistry, slowRegistry());
  const webDir = path.join(root, 'pas-de-web');
  main = await startServer({
    port: 0, distDir: site, webDir, registryFile: registry,
    launch: (request) => {
      calls.push(request);
      return launchByCli(request);
    },
  });
  aux = await startServer({ port: 0, distDir: site, webDir, registryFile: auxRegistry, launch: (request) => auxLaunch(request) });
});

after(async () => {
  // Chaque run lancé finit avant le nettoyage : un worker vivant tiendrait son dossier.
  for (const id of launched) release(id);
  for (const id of launched) {
    try {
      await waitFinal(id);
    } catch {
      // Run fictif (lanceur simulé) ou déjà parti : rien à attendre.
    }
  }
  await main?.close();
  await aux?.close();
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  try {
    rmSync(root, { recursive: true, force: true });
  } catch {
    // Windows (OneDrive, antivirus) peut tenir un fichier.
  }
});

// --- fonctions pures ---

const exit = (patch: Partial<CliExit>): CliExit => ({ code: 0, signal: null, stdout: '', stderr: '', timedOut: false, spawnError: null, ...patch });
const ID = '20261016-120000-ok-ab12';

describe('translateCliExit (table de la tâche 1)', () => {
  const table: [string, CliExit, LaunchResult][] = [
    ['code 0 et id lu', exit({ stdout: `Run ${ID}\n` }), { ok: true, id: ID }],
    ['code 0 sans id', exit({ stdout: 'rien\n' }), { ok: false, status: 503, error: 'le CLI n’a pas rendu d’id' }],
    ['code 2', exit({ code: 2, stderr: 'paramètre inconnu pour echo : --x\n\nUsage : agenticos <commande>\n  run …\n' }), { ok: false, status: 400, error: 'paramètre inconnu pour echo : --x' }],
    [
      'code 2 sur --piece (pièce absente) : 400 étiqueté pieces',
      exit({ code: 2, stderr: '--piece : pièce absente du sujet refonte-panier : "pj:parti.pdf"\n\nUsage : agenticos <commande>\n' }),
      { ok: false, status: 400, error: '--piece : pièce absente du sujet refonte-panier : "pj:parti.pdf"', code: 'pieces' },
    ],
    ['code 1 et id lu', exit({ code: 1, stdout: `Run ${ID}\nECHEC — le worker n'a pas pu démarrer\n` }), { ok: false, status: 500, error: 'le worker n’a pas pu démarrer', runId: ID }],
    ['code 1 sans id (pile)', exit({ code: 1, stderr: 'Error: Cannot find module \'x\'\n    at Module._resolveFilename (node:internal)\n' }), { ok: false, status: 503, error: 'file d’attente occupée ou CLI en échec, réessayer' }],
    ['code 1 sans id (verrou de la file)', exit({ code: 1, stderr: 'file d\'attente occupée : verrou non obtenu en 20 s\n' }), { ok: false, status: 503, error: 'file d’attente occupée ou CLI en échec, réessayer' }],
    ['code 4 et id du doublon', exit({ code: 4, stdout: `Doublon ${ID}\n`, stderr: 'Doublon : ok tourne déjà\n' }), { ok: false, status: 409, error: 'un run identique est déjà en cours', runId: ID }],
    ['code 4 sans id', exit({ code: 4, stdout: '' }), { ok: false, status: 409, error: 'un run identique est déjà en cours', runId: null }],
    ['code 0, run en file', exit({ stdout: `Run ${ID}\r\nEn file (position 1)\r\n` }), { ok: true, id: ID }],
    ['code 3 (impossible avec --detach)', exit({ code: 3, stdout: `Run ${ID}\n` }), { ok: false, status: 503, error: 'le CLI a échoué' }],
    ['signal', exit({ code: null, signal: 'SIGTERM' }), { ok: false, status: 503, error: 'le CLI a échoué' }],
    ['erreur de spawn', exit({ code: null, spawnError: new Error('spawn ENOENT') }), { ok: false, status: 503, error: 'le CLI n’a pas pu démarrer' }],
    ['délai dépassé, id lu', exit({ code: null, signal: 'SIGTERM', timedOut: true, stdout: `Run ${ID}\n` }), { ok: true, id: ID }],
    ['délai dépassé sans id', exit({ code: null, signal: 'SIGTERM', timedOut: true }), { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' }],
  ];
  for (const [label, input, expected] of table) {
    it(label, () => assert.deepEqual(translateCliExit(input), expected));
  }

  it('message d’usage : premier paragraphe, aide retirée, 1 Ko au plus sans couper un caractère', () => {
    assert.equal(usageMessage('valeur manquante pour --x\r\n\r\nUsage : agenticos\r\n'), 'valeur manquante pour --x');
    assert.equal(usageMessage('Action inconnue ou invalide : y\n\nLe registre contient 1 erreur(s) :\n  a.yaml:1 — z\n'), 'Action inconnue ou invalide : y');
    assert.equal(usageMessage(''), 'paramètres refusés par le CLI');
    const long = usageMessage('é'.repeat(5_000));
    assert.ok(Buffer.byteLength(long, 'utf8') <= MAX_ERROR_BYTES, `${Buffer.byteLength(long)} octets`);
    assert.ok(long.endsWith('…') && !long.includes('�'));
  });

  it('avertissements de stderr (sujet introuvable, anti-doublon) avant un refus : ignorés par usageMessage, refus bien traduit (ADR-0029)', () => {
    const subject = 'Avertissement : sujet disparu du run d\'origine introuvable : run non rattaché\n';
    const busy = 'Avertissement : 2 run(s) récent(s) illisible(s) pour l\'instant ; l\'anti-doublon ne les voit pas.\n';
    assert.equal(usageMessage(`${subject}Autoriser impossible : une suite autorisée existe déjà\n\nUsage : agenticos\n`), 'Autoriser impossible : une suite autorisée existe déjà');
    assert.equal(usageMessage(`${subject}${busy}valeur manquante pour --x\r\n`), 'valeur manquante pour --x');
    assert.equal(usageMessage(subject), 'paramètres refusés par le CLI');
    // Sujet supprimé puis double « Autoriser et continuer » : 409 et motif du refus, pas 400 ni l'avertissement.
    assert.deepEqual(
      translateCliExit(exit({ code: 2, stderr: `${subject}Autoriser impossible : une suite autorisée existe déjà pour ce run\n` }), 'authorize'),
      { ok: false, status: 409, error: 'autorisation impossible', code: 'cli-refused', reason: 'une suite autorisée existe déjà pour ce run' },
    );
    // Continuer : le motif ne commence pas par l'avertissement.
    assert.deepEqual(
      translateCliExit(exit({ code: 2, stderr: `${subject}Continuer impossible : session claude introuvable\n` }), 'continue'),
      { ok: false, status: 409, error: 'continuation impossible', reason: 'session claude introuvable' },
    );
    // Run : l'avertissement anti-doublon n'est pas l'erreur d'usage.
    assert.deepEqual(
      translateCliExit(exit({ code: 2, stderr: `${busy}Sujet introuvable : x\n` })),
      { ok: false, status: 400, error: 'Sujet introuvable : x' },
    );
  });

  it('arguments : paramètres en --nom=valeur, puis --detach et --registry en dernier', () => {
    const args = cliArgs({ actionId: 'echo', params: { dossier: '.', mode: '--registry=autre.yaml' }, registryFile: registry }, 'cli.ts');
    assert.deepEqual(args, ['cli.ts', 'run', 'echo', '--dossier=.', '--mode=--registry=autre.yaml', '--detach', '--registry', registry]);
    // Sujet (ADR-0029) : `--sujet=<id>` après `--replay-of`, avant `--detach` ; sans sujet, la ligne est celle d'avant.
    assert.deepEqual(
      cliArgs({ actionId: 'echo', params: { a: 'b' }, registryFile: registry, replayOf: '20261124-x', subjectId: 'facturation-lot-2' }, 'cli.ts'),
      ['cli.ts', 'run', 'echo', '--a=b', '--replay-of=20261124-x', '--sujet=facturation-lot-2', '--detach', '--registry', registry],
    );
    assert.deepEqual(
      cliArgs({ actionId: 'echo', params: {}, registryFile: registry, subjectId: 's1' }, 'cli.ts'),
      ['cli.ts', 'run', 'echo', '--sujet=s1', '--detach', '--registry', registry],
    );
    // Modèle (#81, ADR-0042) : `--modele=<m>` après `--sujet`, avant `--detach`.
    assert.deepEqual(
      cliArgs({ actionId: 'echo', params: {}, registryFile: registry, subjectId: 's1', model: 'opus' }, 'cli.ts'),
      ['cli.ts', 'run', 'echo', '--sujet=s1', '--modele=opus', '--detach', '--registry', registry],
    );
    // Par argument : sa longueur, deux guillemets, l'espace de libuv, et 1 de plus par `"` ou `\`.
    assert.equal(commandLineLength(['a"b', 'c\\']), (3 + 3 + 1) + (2 + 3 + 1));
    assert.equal(commandLineLength(['a', 'b', 'c']), 3 * (1 + 3));
  });
});

// --- AC-1, AC-1b ---

describe('POST /api/runs — lancement par le CLI (AC-1, AC-1b)', () => {
  it('AC-1 : 202 { id } une fois le run indexé, GET 200 aussitôt, événement SSE run, CLI avec --detach --registry du serveur', async () => {
    let sse = '';
    let stream: ClientRequest | undefined;
    await new Promise<void>((resolve, reject) => {
      stream = request({ host: '127.0.0.1', port: main.port, path: '/api/events', headers: { host: `127.0.0.1:${main.port}` } }, (res) => {
        res.setEncoding('utf8');
        res.on('data', (chunk) => (sse += chunk));
        resolve();
      });
      stream.on('error', reject);
      stream.end();
    });
    try {
      const before = calls.length;
      const reply = await launch({ actionId: 'ok', params: {} });
      assert.equal(reply.status, 202, reply.body);
      assert.deepEqual(Object.keys(reply.json), ['id']);
      const { id } = reply.json as { id: string };
      assert.equal(calls.length, before + 1);
      const detail = await send(main, `/api/runs/${id}`);
      assert.equal(detail.status, 200, 'détail visible aussitôt après le 202');
      assert.equal(detail.json.id, id);
      await waitUntil(() => sse.includes('event: run') && sse.includes(`"id":"${id}"`), { what: 'événement SSE run' });

      const meta = await waitFinal(id);
      assert.equal(meta.status, 'OK');
      assert.deepEqual(meta.params, {});
      assert.deepEqual(meta.invocation.argv, ['run', 'ok', '--detach', '--registry', registry]);
      assert.equal(meta.invocation.detached, true);
      assert.equal(meta.invocation.cwd, AGENTICOS_ROOT);
    } finally {
      stream?.destroy();
    }
  });

  it('AC-1b : 202 sur `cinq` pendant que le run est EN_COURS, puis OK', async () => {
    // Le script attend go-<id>, écrit seulement après les contrôles : le 202 arrive pendant le run, prouvé par ce fait et
    // non par une borne de temps (issue #32). La durée est relevée.
    const start = Date.now();
    const reply = await launch({ actionId: 'cinq' });
    assert.equal(reply.status, 202, reply.body);
    console.log(`AC-1b : 202 en ${Date.now() - start} ms`);
    assert.equal(metaOf(reply.json.id).status, 'EN_COURS');
    // Pendant le run : même action, mêmes paramètres → 409 avec le run en cours (AC-3).
    const again = await launch({ actionId: 'cinq', params: {} });
    assert.equal(again.status, 409, again.body);
    assert.equal(again.json.runId, reply.json.id);
    release(reply.json.id);
    assert.equal((await waitFinal(reply.json.id)).status, 'OK');
  });
});

// --- AC-2 ---

describe('POST /api/runs — valeurs reçues à l’identique (AC-2)', () => {
  // CRLF, tabulation, apostrophes droite et typographique, ", \", %PATH%, ^&|<>, $(calc), emoji, -Force, --detach, \ final.
  const PIEGE = 'ligne 1\r\n\tit\'s ‘a’ "q" \\"x\\" %PATH% ^&|<> $(calc) 😀 -Force --detach fin\\';

  it('valeur piégée dans `valeur` : intacte dans meta.json et dans les lignes […] du transcript ; --mode=--detach intact', async () => {
    const reply = await launch({ actionId: 'echo', params: { dossier: '.', mode: '--detach', valeur: PIEGE } });
    assert.equal(reply.status, 202, reply.body);
    const meta = await waitFinal(reply.json.id);
    assert.equal(meta.status, 'OK', meta.cause ?? '');
    assert.equal(meta.params.valeur, PIEGE);
    assert.equal(meta.params.mode, '--detach');
    assert.equal(meta.params.dossier, AGENTICOS_ROOT);
    // Le runner découpe la sortie en lignes : la valeur se recompose avec son CRLF.
    const lines = stdoutLines(reply.json.id);
    assert.equal(lines.at(-1), 'n=3');
    assert.equal(lines.slice(0, -1).join('\r\n'), `[${AGENTICOS_ROOT}]\r\n[--detach]\r\n[${PIEGE}]`);
  });

  it('--valeur=-Force ressort tel quel, valeur positionnelle et non nom de paramètre PowerShell', async () => {
    const reply = await launch({ actionId: 'echo', params: { dossier: '.', valeur: '-Force' } });
    assert.equal(reply.status, 202, reply.body);
    const meta = await waitFinal(reply.json.id);
    assert.equal(meta.status, 'OK', meta.cause ?? '');
    assert.equal(meta.params.valeur, '-Force');
    assert.deepEqual(stdoutLines(reply.json.id), [`[${AGENTICOS_ROOT}]`, '[complet]', '[-Force]', 'n=3']);
  });
});

describe('POST /api/runs — refus avant tout spawn (AC-2, AC-3)', () => {
  const refusals: [string, unknown, number, RegExp][] = [
    ['action inconnue', { actionId: 'inconnue' }, 404, /action inconnue/],
    ['actionId flag du CLI', { actionId: '--registry=x' }, 404, /action inconnue/],
    ['cloud-trigger', { actionId: 'brief' }, 422, /se lit, elle ne se lance pas/],
    ['paramètre inconnu', { actionId: 'echo', params: { dossier: '.', couleur: 'x' } }, 400, /--couleur.*attendus : --dossier, --mode, --valeur/],
    ['requis manquant', { actionId: 'echo', params: {} }, 400, /requis manquant.*--dossier/],
    ['requis vide', { actionId: 'echo', params: { dossier: '  ' } }, 400, /requis vide.*--dossier/],
    ['valeur nombre', { actionId: 'echo', params: { dossier: 1 } }, 400, /chaîne/],
    ['valeur null', { actionId: 'echo', params: { dossier: null } }, 400, /chaîne/],
    ['valeur objet', { actionId: 'echo', params: { dossier: { a: 1 } } }, 400, /chaîne/],
    ['params tableau', { actionId: 'echo', params: ['.'] }, 400, /params/],
    ['params null', { actionId: 'echo', params: null }, 400, /params/],
    ['corps tableau', [], 400, /objet/],
    ['actionId non chaîne', { actionId: 3 }, 400, /actionId/],
    ['champ inattendu', { actionId: 'ok', registry: 'x' }, 400, /champ inattendu/],
    ['caractère NUL', { actionId: 'echo', params: { dossier: 'a\u0000b' } }, 400, /NUL/],
    ['constructor', { actionId: 'echo', params: { dossier: '.', constructor: 'x' } }, 400, /réservé/],
    ['registry', { actionId: 'echo', params: { dossier: '.', registry: 'autre.yaml' } }, 400, /réservé/],
    ['detach', { actionId: 'echo', params: { dossier: '.', detach: '1' } }, 400, /réservé/],
  ];
  for (const [label, body, status, message] of refusals) {
    it(`${label} → ${status} sans spawn`, async () => {
      const before = calls.length;
      const reply = await launch(body);
      assert.equal(reply.status, status, reply.body);
      assert.match(reply.json.error, message);
      assert.equal(calls.length, before, 'aucun lancement');
    });
  }

  it('__proto__ et UTF-16 mal formé (JSON brut) → 400 sans spawn', async () => {
    const before = calls.length;
    const proto = await launch(null, { raw: '{"actionId":"echo","params":{"dossier":".","__proto__":"x"}}' });
    assert.equal(proto.status, 400, proto.body);
    assert.match(proto.json.error, /réservé.*__proto__/);
    const surrogate = await launch(null, { raw: '{"actionId":"echo","params":{"dossier":"a\\ud800b"}}' });
    assert.equal(surrogate.status, 400, surrogate.body);
    assert.match(surrogate.json.error, /UTF-16/);
    assert.equal(calls.length, before);
  });

  it('403 sans X-AgenticOS ; 415 sans Content-Type JSON ; 400 JSON invalide ou vide ; 413 corps > 64 Ko', async () => {
    const before = calls.length;
    assert.equal((await launch({ actionId: 'ok' }, { headers: { 'content-type': 'application/json' } })).status, 403);
    assert.equal((await launch({ actionId: 'ok' }, { headers: { 'x-agenticos': '1' } })).status, 415);
    assert.equal((await launch({ actionId: 'ok' }, { headers: { 'x-agenticos': '1', 'content-type': 'text/plain' } })).status, 415);
    // Type MIME exact : des types qui commencent par application/json ne passent pas.
    for (const type of ['application/jsonp', 'application/json-seq', 'application/jsonx; charset=utf-8']) {
      assert.equal((await launch({ actionId: 'ok' }, { headers: { 'x-agenticos': '1', 'content-type': type } })).status, 415, type);
    }
    // Paramètres et casse tolérés : le corps est lu, puis refusé plus loin (action inconnue, sans spawn).
    for (const type of ['application/json; charset=utf-8', 'Application/JSON', ' application/json ;charset=utf-8']) {
      const reply = await launch({ actionId: 'inconnue' }, { headers: { 'x-agenticos': '1', 'content-type': type } });
      assert.equal(reply.status, 404, `${type} : ${reply.body}`);
    }
    for (const raw of ['{"actionId":', '', 'nul']) {
      const reply = await launch(null, { raw });
      assert.equal(reply.status, 400, `${JSON.stringify(raw)} : ${reply.body}`);
      assert.equal(reply.json.error, 'JSON invalide');
    }
    const big = await launch({ actionId: 'echo', params: { dossier: '.', valeur: 'x'.repeat(70 * 1024) } });
    assert.equal(big.status, 413, big.body);
    assert.match(big.json.error, /64 Ko/);
    assert.equal(calls.length, before);
  });

  it('413 au-delà de 30 000 caractères de ligne de commande, message clair', async () => {
    const before = calls.length;
    // Sous les 64 Ko de corps, au-delà de la ligne de commande une fois les guillemets échappés.
    const reply = await launch({ actionId: 'echo', params: { dossier: '.', valeur: '"'.repeat(16_000) } });
    assert.equal(reply.status, 413, reply.body);
    assert.match(reply.json.error, /ligne de commande Windows/);
    assert.equal(calls.length, before);
  });
});

// --- AC-3 et chemins d'erreur du CLI (serveur auxiliaire, registre temporaire) ---

describe('POST /api/runs — doublon, plafond, erreurs du CLI (AC-2, AC-3)', () => {
  it('doublon sur paramètres résolus (défaut appliqué, chemin relatif résolu) → 409 { error, runId } ; autres paramètres → 202', async () => {
    auxLaunch = (request) => launchByCli(request);
    const first = await launch({ actionId: 'lent', params: { dossier: 'specs' } }, { on: aux });
    assert.equal(first.status, 202, first.body);
    const same = await launch({ actionId: 'lent', params: { dossier: path.join(AGENTICOS_ROOT, 'specs'), mode: 'complet' } }, { on: aux });
    assert.equal(same.status, 409, same.body);
    assert.deepEqual(Object.keys(same.json).sort(), ['error', 'runId']);
    assert.equal(same.json.runId, first.json.id);
    const other = await launch({ actionId: 'lent', params: { dossier: 'specs', mode: 'rapide' } }, { on: aux });
    assert.equal(other.status, 202, other.body);
    release(first.json.id);
    release(other.json.id);
    await Promise.all([waitFinal(first.json.id), waitFinal(other.json.id)]);
  });

  it('deux POST identiques simultanés → un 202 et un 409 venu du CLI, avec l’id du run créé', async () => {
    auxLaunch = (request) => launchByCli(request);
    const body = { actionId: 'lent', params: { dossier: 'simultane' } };
    const replies = await Promise.all([launch(body, { on: aux }), launch(body, { on: aux })]);
    assert.deepEqual(replies.map((reply) => reply.status).sort(), [202, 409], replies.map((reply) => reply.body).join(' | '));
    const created = replies.find((reply) => reply.status === 202)!;
    const refused = replies.find((reply) => reply.status === 409)!;
    assert.deepEqual(refused.json, { error: 'un run identique est déjà en cours', runId: created.json.id });
    const same = readdirSync(runsDir).filter((name) => metaOf(name).params.dossier?.endsWith('simultane'));
    assert.deepEqual(same, [created.json.id], 'un seul run créé');
    release(created.json.id);
    assert.equal((await waitFinal(created.json.id)).status, 'OK');
    // L'index d'aux voit le statut final : le run ne bloque plus les tests suivants.
    await waitUntil(async () => (await send(aux, `/api/runs/${created.json.id}`)).json?.status === 'OK', { what: 'run final dans l’index' });
  });

  it('plus de 4 lancements en vol → 429', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let started = 0;
    auxLaunch = async () => {
      started++;
      await gate;
      return { ok: false, status: 503, error: 'simulé' };
    };
    const pending = ['a', 'b', 'c', 'd'].map((dossier) => launch({ actionId: 'lent', params: { dossier } }, { on: aux }));
    await waitUntil(() => started === 4, { what: '4 lancements en vol' });
    const fifth = await launch({ actionId: 'lent', params: { dossier: 'e' } }, { on: aux });
    assert.equal(fifth.status, 429, fifth.body);
    assert.equal(started, 4);
    release();
    assert.deepEqual((await Promise.all(pending)).map((reply) => reply.status), [503, 503, 503, 503]);
  });

  it('500 { error, runId } quand le run est créé sans worker ; run absent de l’index → 202 et launch:<id> dans health', async () => {
    auxLaunch = async () => ({ ok: false, status: 500, error: 'le worker n’a pas pu démarrer', runId: '20990101-000000-mort-0000' });
    const failed = await launch({ actionId: 'lent', params: { dossier: 'mort' } }, { on: aux });
    assert.equal(failed.status, 500);
    assert.deepEqual(failed.json, { error: 'le worker n’a pas pu démarrer', runId: '20990101-000000-mort-0000' });

    const ghost = '20990101-000000-fantome-0000';
    auxLaunch = async () => ({ ok: true, id: ghost });
    const start = Date.now();
    const reply = await send(aux, '/api/runs', { method: 'POST', headers: JSON_WRITE, body: JSON.stringify({ actionId: 'lent', params: { dossier: 'fantome' } }) });
    assert.equal(reply.status, 202);
    // Borne basse seulement (issue #32) : le serveur a bien attendu le run dans son index avant de répondre.
    assert.ok(Date.now() - start >= 1_900, 'attente de l’indexation avant le 202');
    const health = await send(aux, '/api/health');
    assert.ok(health.json.errors.some((error: { id: string }) => error.id === `launch:${ghost}`), health.body);
  });

  it('503 exécutable introuvable, 503 script CLI introuvable : ni pile ni « Cannot find module » dans le corps', async () => {
    const original = console.error;
    const logged: string[] = [];
    console.error = (...args: unknown[]) => logged.push(args.join(' '));
    try {
      for (const options of [{ nodePath: path.join(root, 'nexiste-pas', 'node.exe') }, { cliPath: path.join(root, 'nexiste-pas.ts') }]) {
        auxLaunch = (request) => launchByCli(request, options);
        const reply = await launch({ actionId: 'lent', params: { dossier: Object.keys(options)[0] } }, { on: aux });
        assert.equal(reply.status, 503, reply.body);
        assert.deepEqual(Object.keys(reply.json), ['error']);
        assert.doesNotMatch(reply.body, /Cannot find module|\bat\s|node:internal|nexiste-pas/);
      }
    } finally {
      console.error = original;
    }
    // Le détail reste dans le journal du serveur.
    assert.ok(logged.some((line) => line.includes('Cannot find module')), logged.join('\n'));
  });

  it('CLI muet au-delà du délai : tué, 503 ; id déjà lu : 202', async () => {
    const original = console.error;
    console.error = () => {};
    try {
      const request = { actionId: 'ok', params: {}, registryFile: auxRegistry };
      // Muet : quel que soit l'instant du délai, rien n'a été écrit, la réponse est la même.
      const mute = await launchByCli(request, { cliPath: path.join(scripts, 'cli-muet.mjs'), timeoutMs: 500 });
      assert.deepEqual(mute, { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' });
      // Id déjà écrit : le délai est déclenché par le test une fois le marqueur posé par le faux CLI, jamais au bout d'une
      // durée (issue #32).
      const marker = path.join(mkdtempSync(path.join(tmpdir(), 'agenticos-id-muet-')), 'id-ecrit');
      let fire: (() => void) | undefined;
      const savedMarker = process.env.FIXTURE_MARKER;
      process.env.FIXTURE_MARKER = marker;
      let pending: Promise<LaunchResult>;
      try {
        pending = launchByCli(request, {
          cliPath: path.join(scripts, 'cli-id-muet.mjs'),
          setTimer: (onTimeout) => {
            fire = onTimeout;
            return () => {};
          },
        });
      } finally {
        if (savedMarker === undefined) delete process.env.FIXTURE_MARKER;
        else process.env.FIXTURE_MARKER = savedMarker;
      }
      await waitUntil(() => existsSync(marker), { what: 'id écrit par le faux CLI' });
      fire!();
      assert.deepEqual(await pending, { ok: true, id: '20990101-000000-traine-0000' });
    } finally {
      console.error = original;
    }
  });

  it('lanceur qui lève une exception → 500, et le compteur en vol est relâché : le POST identique repart (pas 409)', async () => {
    const original = console.error;
    console.error = () => {};
    try {
      auxLaunch = async () => {
        throw new Error('lanceur cassé');
      };
      const failed = await launch({ actionId: 'lent', params: { dossier: 'verrou' } }, { on: aux });
      assert.equal(failed.status, 500, failed.body);
      auxLaunch = async () => ({ ok: false, status: 503, error: 'simulé' });
      const again = await launch({ actionId: 'lent', params: { dossier: 'verrou' } }, { on: aux });
      assert.equal(again.status, 503, `relancé, pas 409 : ${again.body}`);
      assert.equal(again.json.error, 'simulé');
    } finally {
      console.error = original;
    }
  });

  it('environnement du CLI : AGENTICOS_PARENT_PID retiré, AGENTICOS_RUNS_DIR et STATE_DIR conservés', async () => {
    const dump = path.join(root, 'env-cli.json');
    const saved = { dump: process.env.AGENTICOS_TEST_DUMP, parent: process.env.AGENTICOS_PARENT_PID };
    process.env.AGENTICOS_TEST_DUMP = dump;
    process.env.AGENTICOS_PARENT_PID = '4242';
    try {
      const result = await launchByCli(
        { actionId: 'ok', params: {}, registryFile: auxRegistry },
        { cliPath: path.join(scripts, 'cli-env.mjs') },
      );
      assert.deepEqual(result, { ok: true, id: '20990101-000000-env-0000' });
    } finally {
      for (const [name, value] of [['AGENTICOS_TEST_DUMP', saved.dump], ['AGENTICOS_PARENT_PID', saved.parent]] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
    const seen = JSON.parse(readFileSync(dump, 'utf8')) as Record<string, string>;
    assert.equal('AGENTICOS_PARENT_PID' in seen, false, 'le pid de la tâche ne passe pas au CLI');
    assert.equal(seen.AGENTICOS_RUNS_DIR, runsDir);
    assert.equal(seen.AGENTICOS_STATE_DIR, stateDir);
  });

  it('action retirée du registre depuis le démarrage → 404 sans spawn (registre relu à la demande, 03-04)', async () => {
    let spawned = 0;
    auxLaunch = (request) => {
      spawned++;
      return launchByCli(request);
    };
    // Le serveur relit le fichier comme le CLI (ADR-0013) : l'action retirée n'est plus lançable.
    const saved = readFileSync(auxRegistry, 'utf8');
    writeFileSync(auxRegistry, 'actions: []\n');
    try {
      const before = readdirSync(runsDir).length;
      const reply = await launch({ actionId: 'ok' }, { on: aux });
      assert.equal(reply.status, 404, reply.body);
      assert.deepEqual(reply.json, { error: 'action inconnue' });
      assert.equal(spawned, 0);
      assert.equal(readdirSync(runsDir).length, before, 'aucun run créé');
    } finally {
      writeFileSync(auxRegistry, saved);
      auxLaunch = (request) => launchByCli(request);
    }
  });
});

// --- 03-02 : Stop depuis le dashboard et position dans la file, de bout en bout (vrais CLI et workers) ---

describe('POST /api/runs/:id/stop et file, de bout en bout (AC-5, AC-3)', () => {
  const stop = (id: string, on: ServerHandle = aux) => send(on, `/api/runs/${id}/stop`, { method: 'POST', headers: { 'x-agenticos': '1' } });

  it('MAX=1 : 2e et 3e en file ; Stop du 1er → ARRETE, le 2e démarre, la position du 3e passe à 1 par événement ; Stop en file → ARRETE sans runner', { timeout: 120_000 }, async () => {
    // Le test précédent a vidé le registre auxiliaire relu par le CLI.
    writeFileSync(auxRegistry, slowRegistry());
    auxLaunch = (request) => launchByCli(request);
    const saved = { max: process.env.AGENTICOS_MAX_RUNS, queue: process.env.AGENTICOS_QUEUE_POLL_MS, stopPoll: process.env.AGENTICOS_STOP_POLL_MS };
    // Hérités par les CLI lancés par le serveur, puis par leurs workers.
    Object.assign(process.env, { AGENTICOS_MAX_RUNS: '1', AGENTICOS_QUEUE_POLL_MS: '50', AGENTICOS_STOP_POLL_MS: '50' });
    let stream: ClientRequest | undefined;
    try {
      const detail = async (id: string) => (await send(aux, `/api/runs/${id}`)).json;
      const first = await launch({ actionId: 'lent', params: { dossier: 'q1' } }, { on: aux });
      assert.equal(first.status, 202, first.body);
      await waitUntil(() => metaOf(first.json.id).startedAt !== null, { what: '1er démarré' });
      const second = await launch({ actionId: 'lent', params: { dossier: 'q2' } }, { on: aux });
      assert.equal(second.status, 202, second.body);
      await waitUntil(async () => (await detail(second.json.id)).queuePosition === 1, { what: '2e en file, n° 1' });
      const third = await launch({ actionId: 'lent', params: { dossier: 'q3' } }, { on: aux });
      assert.equal(third.status, 202, third.body);
      await waitUntil(async () => (await detail(third.json.id)).queuePosition === 2, { what: '3e en file, n° 2' });
      const queuedView = await detail(third.json.id);
      assert.equal(queuedView.queued, true);
      assert.equal(queuedView.startedAt, null);
      assert.equal(queuedView.stopRequestedAt, null);
      const running = await detail(first.json.id);
      assert.equal(running.queued, false);
      assert.equal(running.queuePosition, null);

      let sse = '';
      await new Promise<void>((resolve, reject) => {
        stream = request({ host: '127.0.0.1', port: aux.port, path: '/api/events', headers: { host: `127.0.0.1:${aux.port}` } }, (res) => {
          res.setEncoding('utf8');
          res.on('data', (chunk) => (sse += chunk));
          resolve();
        });
        stream.on('error', reject);
        stream.end();
      });

      const childPid = metaOf(first.json.id).childPid;
      const requested = await stop(first.json.id);
      assert.equal(requested.status, 202, requested.body);
      assert.deepEqual(requested.json, { id: first.json.id, status: 'requested' });
      const stopRequest = JSON.parse(readFileSync(path.join(runsDir, first.json.id, 'stop.request'), 'utf8')) as { requestedAt: string; by: string };
      assert.equal(stopRequest.by, 'dashboard');
      assert.equal((await detail(first.json.id)).stopRequestedAt, stopRequest.requestedAt, 'arrêt demandé visible aussitôt');
      const stopped = await waitFinal(first.json.id);
      // Relevé, jamais borné (issue #32) : la cause exacte, sans « le process ne répondait plus », prouve le kill abouti.
      const delay = Date.parse(stopped.endedAt!) - Date.parse(stopRequest.requestedAt);
      console.log(`AC-5 (Stop dashboard) : ARRETE ${delay} ms après la demande`);
      assert.equal(stopped.status, 'ARRETE');
      assert.equal(stopped.cause, 'arrêté à la demande (dashboard)');
      assert.match(readFileSync(path.join(runsDir, first.json.id, 'report.md'), 'utf8'), /Arrêt demandé par le dashboard le /);
      if (childPid) await waitUntil(() => { try { process.kill(childPid, 0); return false; } catch { return true; } }, { what: 'PowerShell tué' });

      // Le 2e prend la place ; le 3e passe en tête, annoncé par un événement `run`.
      await waitUntil(() => metaOf(second.json.id).startedAt !== null, { what: '2e démarré' });
      await waitUntil(() => sse.split('\n').some((line) => line.startsWith('data:') && line.includes(`"id":"${third.json.id}"`) && line.includes('"queuePosition":1')), { what: 'position du 3e mise à jour par événement' });
      assert.equal((await detail(third.json.id)).queuePosition, 1);
      const late = await stop(first.json.id);
      assert.equal(late.status, 409);
      assert.deepEqual(late.json, { error: 'run déjà terminé', status: 'ARRETE' });

      // Stop d'un run en file : ARRETE sans que le runner ait démarré.
      assert.equal((await stop(third.json.id)).status, 202);
      const queuedStop = await waitFinal(third.json.id);
      assert.equal(queuedStop.status, 'ARRETE');
      assert.equal(queuedStop.childPid, null);
      assert.equal(queuedStop.startedAt, null);
      assert.equal((await stop(second.json.id)).status, 202);
      assert.equal((await waitFinal(second.json.id)).status, 'ARRETE');
      // Un run final n'affiche plus d'arrêt demandé.
      await waitUntil(async () => (await detail(second.json.id)).status === 'ARRETE', { what: 'final dans l’index' });
      assert.equal((await detail(second.json.id)).stopRequestedAt, null);
    } finally {
      stream?.destroy();
      for (const [name, value] of [['AGENTICOS_MAX_RUNS', saved.max], ['AGENTICOS_QUEUE_POLL_MS', saved.queue], ['AGENTICOS_STOP_POLL_MS', saved.stopPoll]] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });
});

// --- Autoriser et continuer (M3, ADR-0015) ---

describe('Autoriser — arguments du CLI et traduction de ses codes', () => {
  const EXPECT = 'ab'.repeat(32);
  const authorize = { command: 'authorize' as const, runId: ID, allow: [1, 3], expect: EXPECT, note: '', registryFile: registry };

  it('arguments : continue --allow <numéros> --expect <empreinte> --detach --registry <fichier> -- <id>, sans note ni nom d’outil', () => {
    assert.deepEqual(cliArgs({ ...authorize, note: 'REFUSE --allow 9' }, 'cli.ts'), [
      'cli.ts', 'continue', '--allow', '1,3', '--expect', EXPECT, '--detach', '--registry', registry, '--', ID,
    ]);
    // Un id qui commence par `-` reste un id.
    assert.equal(cliArgs({ ...authorize, runId: '--registry=x' }, 'cli.ts').at(-1), '--registry=x');
  });

  const table: [string, CliExit, LaunchResult][] = [
    ['code 0 et id', exit({ stdout: `Run ${ID}\n` }), { ok: true, id: ID }],
    ['code 3 et id (verdict non OK)', exit({ code: 3, stdout: `Run ${ID}\n` }), { ok: true, id: ID }],
    ['code 3 sans id', exit({ code: 3 }), { ok: false, status: 503, error: 'le CLI a échoué' }],
    [
      'code 2 : refus motivé → 409, raison sans préfixe, aide retirée',
      exit({ code: 2, stderr: 'Autoriser impossible : la proposition 2 n’est pas accordable\n\nUsage : agenticos continue\n' }),
      { ok: false, status: 409, error: 'autorisation impossible', code: 'cli-refused', reason: 'la proposition 2 n’est pas accordable' },
    ],
    ['code 2 sans le préfixe → 400 d’usage', exit({ code: 2, stderr: 'valeur manquante pour --allow\n' }), { ok: false, status: 400, error: 'valeur manquante pour --allow' }],
    [
      'code 4 : doublon → 409 avec l’id du run',
      exit({ code: 4, stdout: `Doublon ${ID}\n`, stderr: 'Doublon : …\n' }),
      { ok: false, status: 409, error: 'une suite de ce run est déjà en cours', runId: ID },
    ],
    ['code 1 sans id : verrou occupé → 503', exit({ code: 1, stderr: 'file d’attente occupée\n' }), { ok: false, status: 503, error: 'file d’attente occupée ou CLI en échec, réessayer' }],
    ['code 1 et id : worker non démarré → 500', exit({ code: 1, stdout: `Run ${ID}\n` }), { ok: false, status: 500, error: 'le worker n’a pas pu démarrer', runId: ID }],
    ['délai dépassé, id lu', exit({ code: null, signal: 'SIGTERM', timedOut: true, stdout: `Run ${ID}\n` }), { ok: true, id: ID }],
  ];
  for (const [label, input, expected] of table) {
    it(label, () => assert.deepEqual(translateCliExit(input, 'authorize'), expected));
  }

  it('le préfixe « Autoriser impossible : » n’est reconnu que pour une autorisation', () => {
    const refused = exit({ code: 2, stderr: 'Autoriser impossible : x\n' });
    assert.deepEqual(translateCliExit(refused, 'run'), { ok: false, status: 400, error: 'Autoriser impossible : x' });
    assert.equal(translateCliExit(refused, 'continue').ok, false);
    assert.equal((translateCliExit(refused, 'continue') as { reason?: string }).reason, 'Autoriser impossible : x');
  });

  describe('launchByCli avec un faux CLI', () => {
    const fakeCli = path.join(scripts, 'cli-authorize.mjs');
    const dump = () => path.join(root, 'authorize-dump.json');
    const run = async (note: string) => {
      process.env.AGENTICOS_TEST_DUMP = dump();
      try {
        return await launchByCli({ ...authorize, note }, { cliPath: fakeCli });
      } finally {
        delete process.env.AGENTICOS_TEST_DUMP;
      }
    };
    const seen = () => JSON.parse(readFileSync(dump(), 'utf8')) as { args: string[]; stdin: string };

    it('la précision passe par l’entrée standard en UTF-8, jamais en argument ; id rendu', async () => {
      assert.deepEqual(await run('Précision « é » — ok'), { ok: true, id: '20990101-000000-suite-0002' });
      assert.deepEqual(seen().args, ['continue', '--allow', '1,3', '--expect', EXPECT, '--detach', '--registry', registry, '--', ID]);
      assert.equal(seen().stdin, 'Précision « é » — ok');
      assert.ok(!seen().args.some((arg) => arg.includes('Précision')));
    });

    it('précision vide acceptée : stdin vide, suite lancée', async () => {
      assert.deepEqual(await run(''), { ok: true, id: '20990101-000000-suite-0002' });
      assert.equal(seen().stdin, '');
    });

    it('code 2 « Autoriser impossible » → 409 ; code 4 → doublon ; code 3 → lancé', async () => {
      assert.deepEqual(await run('REFUSE'), {
        ok: false, status: 409, error: 'autorisation impossible', code: 'cli-refused', reason: 'la proposition 2 n’est pas accordable',
      });
      assert.deepEqual(await run('DOUBLON'), { ok: false, status: 409, error: 'une suite de ce run est déjà en cours', runId: '20990101-000000-suite-0001' });
      assert.deepEqual(await run('CODE3'), { ok: true, id: '20990101-000000-suite-0002' });
    });
  });
});

describe('Sujet new — arguments du CLI et traduction de ses codes (#37, ADR-0030)', () => {
  const base = { command: 'subject-new' as const, title: 'Facturation', journeyId: 'produit', notion: 'https://www.notion.so/x-1', jiraKey: 'IDT-12', registryFile: registry };

  it('arguments : chaque valeur collée à son option, --registry en dernier', () => {
    assert.deepEqual(cliArgs(base, 'cli.ts'), [
      'cli.ts', 'sujet', 'new', '--titre=Facturation', '--parcours=produit', '--notion=https://www.notion.so/x-1', '--jira=IDT-12', '--registry', registry,
    ]);
    assert.deepEqual(cliArgs({ ...base, notion: null, jiraKey: null, id: 'facturation-2' }, 'cli.ts'), [
      'cli.ts', 'sujet', 'new', '--titre=Facturation', '--parcours=produit', '--id=facturation-2', '--registry', registry,
    ]);
  });

  it('création locale : une option --jira= par clé de jiraKeys, documents et id imposé, --registry en dernier', () => {
    const args = cliArgs({
      ...base, notion: null, jiraKey: null, jiraKeys: ['IDT-1', 'MT-2'], documents: [{ title: 'A|B', url: 'https://x.test/d' }, { title: null, url: 'https://y.test/e' }], id: 'sujet-20261127',
    }, 'cli.ts');
    assert.deepEqual(args, [
      'cli.ts', 'sujet', 'new', '--titre=Facturation', '--parcours=produit', '--jira=IDT-1', '--jira=MT-2',
      '--document=A|B|https://x.test/d', '--document=https://y.test/e', '--id=sujet-20261127', '--registry', registry,
    ]);
  });

  it('un titre qui commence par `-` ou imite une option reste un seul argument collé à --titre', () => {
    const args = cliArgs({ ...base, title: '-x --registry=y' }, 'cli.ts');
    assert.ok(args.includes('--titre=-x --registry=y'));
    assert.equal(args.filter((arg) => arg === '--registry').length, 1);
  });

  const table: [string, CliExit, LaunchResult][] = [
    ['code 0 : id sur la ligne Sujet', exit({ stdout: 'Sujet facturation\nC:/x/sujet.yaml\n' }), { ok: true, id: 'facturation' }],
    ['code 0 sans id', exit({ stdout: 'rien\n' }), { ok: false, status: 503, error: 'le CLI n’a pas rendu d’id' }],
    [
      'code 2 : id pris → 409 taken',
      exit({ code: 2, stderr: 'Sujet déjà existant : facturation\n' }),
      { ok: false, status: 409, error: 'Sujet déjà existant : facturation', code: 'taken' },
    ],
    [
      'code 2 : autre refus → 422 avec le message, aide retirée',
      exit({ code: 2, stderr: 'parcours inconnu : "x" (connus : produit)\n\nUsage : agenticos sujet new\n' }),
      { ok: false, status: 422, error: 'parcours inconnu : "x" (connus : produit)' },
    ],
    ['code 1 : panne', exit({ code: 1, stderr: 'écriture impossible\n' }), { ok: false, status: 503, error: 'le CLI a échoué' }],
    ['erreur de spawn', exit({ code: null, spawnError: new Error('spawn ENOENT') }), { ok: false, status: 503, error: 'le CLI n’a pas pu démarrer' }],
    ['délai dépassé, id lu', exit({ code: null, timedOut: true, stdout: 'Sujet facturation\n' }), { ok: true, id: 'facturation' }],
    ['délai dépassé, sans id', exit({ code: null, timedOut: true }), { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' }],
  ];
  for (const [label, input, expected] of table) {
    it(label, () => assert.deepEqual(translateCliExit(input, 'subject-new'), expected));
  }
});

describe('Sujet marquer — arguments du CLI et traduction de ses codes (#39, ADR-0032)', () => {
  const base = { command: 'subject-mark' as const, subjectId: 'facturation', stepId: 'spec', state: 'fait' as const, registryFile: registry };

  it('arguments en tableau : --registry avant `--`, positionnels après, état seulement s’il y en a un', () => {
    assert.deepEqual(cliArgs(base, 'cli.ts'), ['cli.ts', 'sujet', 'marquer', '--registry', registry, '--', 'facturation', 'spec', 'fait']);
    assert.deepEqual(cliArgs({ ...base, state: 'sans-objet' as const }, 'cli.ts').slice(-3), ['facturation', 'spec', 'sans-objet']);
    assert.deepEqual(cliArgs({ ...base, state: null }, 'cli.ts'), ['cli.ts', 'sujet', 'marquer', '--annuler', '--registry', registry, '--', 'facturation', 'spec']);
  });

  it('aucune valeur collée à une option : seul le `--` précède les positionnels', () => {
    const args = cliArgs({ ...base, subjectId: '-x', stepId: '--registry' }, 'cli.ts');
    assert.ok(args.indexOf('--') < args.indexOf('-x'));
    assert.ok(args.every((arg) => !/^--[a-z-]+=/.test(arg)));
    assert.equal(args.filter((arg) => arg === '--registry').length, 2, 'l’id d’étape reste un positionnel, après `--`');
  });

  const table: [string, CliExit, LaunchResult][] = [
    ['code 0 : ligne Marque', exit({ stdout: 'Marque facturation spec fait\n' }), { ok: true, id: 'facturation' }],
    ['code 0 sans ligne', exit({ stdout: 'rien\n' }), { ok: false, status: 503, error: 'le CLI n’a pas rendu de confirmation' }],
    [
      'code 2 « Marquage impossible : » → 409 cli-refused',
      exit({ code: 2, stderr: 'Marquage impossible : sujet clos\n\nUsage : agenticos sujet marquer\n' }),
      { ok: false, status: 409, error: 'marquage impossible', code: 'cli-refused', reason: 'sujet clos' },
    ],
    ['autre code 2 → 400', exit({ code: 2, stderr: 'état attendu : fait ou sans-objet\n' }), { ok: false, status: 400, error: 'état attendu : fait ou sans-objet' }],
    ['code 1 : verrou ou écriture → 503', exit({ code: 1, stderr: 'verrou non obtenu\n' }), { ok: false, status: 503, error: 'le CLI a échoué' }],
    ['erreur de spawn', exit({ code: null, spawnError: new Error('spawn ENOENT') }), { ok: false, status: 503, error: 'le CLI n’a pas pu démarrer' }],
    ['délai dépassé, sans ligne', exit({ code: null, timedOut: true }), { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' }],
  ];
  for (const [label, input, expected] of table) {
    it(label, () => assert.deepEqual(translateCliExit(input, 'subject-mark'), expected));
  }
});

describe('Sujet new --document et sujet lier — arguments du CLI et traduction de ses codes (#38)', () => {
  const newBase = { command: 'subject-new' as const, title: 'Facturation', journeyId: 'produit', notion: null, jiraKey: null, registryFile: registry };

  it('subject-new : un --document collé par document, avec ou sans titre, dans l\'ordre, avant --registry', () => {
    const documents = [{ title: 'A|B', url: 'https://x.test/1' }, { title: null, url: 'https://x.test/2' }];
    assert.deepEqual(cliArgs({ ...newBase, documents }, 'cli.ts'), [
      'cli.ts', 'sujet', 'new', '--titre=Facturation', '--parcours=produit',
      '--document=A|B|https://x.test/1', '--document=https://x.test/2', '--registry', registry,
    ]);
    assert.deepEqual(cliArgs({ ...newBase, documents: [] }, 'cli.ts'), cliArgs(newBase, 'cli.ts'));
  });

  it('subject-new : un titre de document qui commence par `-` reste collé à --document', () => {
    const args = cliArgs({ ...newBase, documents: [{ title: '--registry=x', url: 'https://x.test/1' }] }, 'cli.ts');
    assert.ok(args.includes('--document=--registry=x|https://x.test/1'));
    assert.equal(args.filter((arg) => arg === '--registry').length, 1);
  });

  const link = { command: 'subject-link' as const, subjectId: 'facturation', notion: 'https://www.notion.so/x-0123456789abcdef0123456789abcdef' };

  it('subject-link : --notion collé, id derrière `--`, aucun --registry', () => {
    assert.deepEqual(cliArgs(link, 'cli.ts'), ['cli.ts', 'sujet', 'lier', `--notion=${link.notion}`, '--', 'facturation']);
    const odd = cliArgs({ ...link, subjectId: '-x' }, 'cli.ts');
    assert.ok(odd.indexOf('--') < odd.indexOf('-x'));
  });

  const table: [string, CliExit, LaunchResult][] = [
    ['code 0 : ligne « Sujet <id> lié »', exit({ stdout: 'Sujet facturation lié\n' }), { ok: true, id: 'facturation' }],
    ['code 0 sans ligne', exit({ stdout: 'Sujet facturation\n' }), { ok: false, status: 503, error: 'le CLI n’a pas rendu de confirmation' }],
    [
      'code 2 « Rattachement impossible : » → 422 cli-refused avec la raison',
      exit({ code: 2, stderr: 'Rattachement impossible : notion déjà rempli\n\nUsage : agenticos sujet lier\n' }),
      { ok: false, status: 422, error: 'rattachement impossible', code: 'cli-refused', reason: 'notion déjà rempli' },
    ],
    ['autre code 2 → 400', exit({ code: 2, stderr: '--notion manquant\n' }), { ok: false, status: 400, error: '--notion manquant' }],
    ['code 1 : verrou ou écriture → 503', exit({ code: 1, stderr: 'Rattachement impossible : verrou des sujets non obtenu en 5 s\n' }), { ok: false, status: 503, error: 'le CLI a échoué' }],
    ['erreur de spawn', exit({ code: null, spawnError: new Error('spawn ENOENT') }), { ok: false, status: 503, error: 'le CLI n’a pas pu démarrer' }],
    ['délai dépassé, sans ligne', exit({ code: null, timedOut: true }), { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' }],
    ['délai dépassé, ligne lue', exit({ code: null, timedOut: true, stdout: 'Sujet facturation lié\n' }), { ok: true, id: 'facturation' }],
  ];
  for (const [label, input, expected] of table) {
    it(label, () => assert.deepEqual(translateCliExit(input, 'subject-link'), expected));
  }
});

describe('subject-attach (#76, ADR-0044)', () => {
  const file = { command: 'subject-attach' as const, subjectId: 'facturation', file: 'C:\\state\\depots\\x.part', name: '--registry=x.pdf' };
  const url = { command: 'subject-attach' as const, subjectId: 'facturation', url: 'https://x.test/a', title: '-t' };

  it('fichier : --fichier et --nom collés, id derrière `--`, aucun --registry', () => {
    assert.deepEqual(cliArgs(file, 'cli.ts'), ['cli.ts', 'sujet', 'attach', '--fichier=C:\\state\\depots\\x.part', '--nom=--registry=x.pdf', '--', 'facturation']);
    const odd = cliArgs({ ...file, subjectId: '-x' }, 'cli.ts');
    assert.ok(odd.indexOf('--') < odd.indexOf('-x'));
  });

  it('lien : --url et --titre collés, sans --fichier', () => {
    assert.deepEqual(cliArgs(url, 'cli.ts'), ['cli.ts', 'sujet', 'attach', '--url=https://x.test/a', '--titre=-t', '--', 'facturation']);
    assert.deepEqual(cliArgs({ ...url, title: undefined }, 'cli.ts'), ['cli.ts', 'sujet', 'attach', '--url=https://x.test/a', '--', 'facturation']);
  });

  const table: [string, CliExit, LaunchResult][] = [
    ['code 0 : nom final', exit({ stdout: 'Pièce jointe ajoutée : rapport-2.pdf\n' }), { ok: true, id: 'rapport-2.pdf' }],
    ['code 0 : nom avec espaces et fin CRLF', exit({ stdout: 'Pièce jointe ajoutée : mon rapport.pdf\r\n' }), { ok: true, id: 'mon rapport.pdf' }],
    ['code 0 sans ligne', exit({ stdout: 'rien\n' }), { ok: false, status: 503, error: 'le CLI n’a pas rendu de confirmation' }],
    [
      'code 2 « Ajout impossible : » → 422 cli-refused, message du CLI gardé',
      exit({ code: 2, stderr: 'Ajout impossible : type de fichier refusé (.exe)\n\nUsage : agenticos sujet attach\n' }),
      { ok: false, status: 422, error: 'Ajout impossible : type de fichier refusé (.exe)', code: 'cli-refused', reason: 'type de fichier refusé (.exe)' },
    ],
    ['code 1 : verrou ou écriture → 503', exit({ code: 1, stderr: 'Ajout impossible : verrou des sujets non obtenu en 5 s\n' }), { ok: false, status: 503, error: 'le CLI a échoué' }],
    ['erreur de spawn', exit({ code: null, spawnError: new Error('spawn ENOENT') }), { ok: false, status: 503, error: 'le CLI n’a pas pu démarrer' }],
    ['délai dépassé, sans ligne', exit({ code: null, timedOut: true }), { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' }],
  ];
  for (const [label, input, expected] of table) {
    it(label, () => assert.deepEqual(translateCliExit(input, 'subject-attach'), expected));
  }
});

describe('modèle au lancement et au Rejouer (#81, ADR-0042)', () => {
  /** Lanceur auxiliaire simulé : garde la requête, ne lance rien. */
  const capture = () => {
    const seen: LaunchRequest[] = [];
    auxLaunch = async (request) => {
      seen.push(request);
      return { ok: false, status: 503, error: 'simulé' };
    };
    return seen;
  };

  it('model de la liste sur une action claude → transmis au CLI ; absent → rien', async () => {
    const seen = capture();
    await launch({ actionId: 'redige', model: 'opus' }, { on: aux });
    await launch({ actionId: 'redige' }, { on: aux });
    assert.equal(seen.length, 2);
    assert.equal((seen[0] as { model?: string }).model, 'opus');
    assert.ok(!Object.hasOwn(seen[1], 'model'));
  });

  const refusals: [string, unknown, RegExp][] = [
    ['hors liste', { actionId: 'redige', model: 'gpt' }, /modèle invalide : haiku, sonnet ou opus/],
    ['identifiant complet', { actionId: 'redige', model: 'claude-opus-5-5' }, /modèle invalide : haiku, sonnet ou opus/],
    ['non chaîne', { actionId: 'redige', model: 3 }, /modèle invalide : haiku, sonnet ou opus/],
    ['action script', { actionId: 'ok', model: 'opus' }, /action claude seulement/],
  ];
  for (const [label, body, message] of refusals) {
    it(`model ${label} → 400 sans spawn`, async () => {
      const seen = capture();
      const reply = await launch(body, { on: aux });
      assert.equal(reply.status, 400, reply.body);
      assert.match(reply.json.error, message);
      assert.equal(seen.length, 0);
    });
  }

  it('Rejouer garde le choix du run d’origine ; sans choix (ou choix trafiqué), aucun --modele', async () => {
    const seen = capture();
    const fabricate = (suffix: string, extra: Record<string, unknown>) => {
      const id = `20261130-090000-redige-${suffix}`;
      mkdirSync(path.join(runsDir, id), { recursive: true });
      writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify({
        schemaVersion: 1, id, actionId: 'redige', provider: 'test', runner: 'claude', params: {},
        action: { id: 'redige', label: 'Rédige', runner: 'claude', provider: 'test', prompt: 'Bonjour.' },
        invocation: { argv: [], cwd: root, detached: true }, status: 'OK', cause: null,
        createdAt: '2026-11-30T09:00:00.000Z', startedAt: '2026-11-30T09:00:01.000Z', endedAt: '2026-11-30T09:00:02.000Z',
        durationMs: 1000, exitCode: 0, pid: null, childPid: null, costUsd: 0, sessionId: null, parentRunId: null, ...extra,
      }));
      return id;
    };
    const chosen = fabricate('a001', { modelChoice: 'haiku' });
    const plain = fabricate('a002', {});
    const forged = fabricate('a003', { modelChoice: '--dangerously-skip-permissions' });
    for (const id of [chosen, plain, forged]) {
      await waitUntil(async () => (await send(aux, `/api/runs/${id}`)).status === 200, { what: `run ${id} indexé` });
    }
    for (const id of [chosen, plain, forged]) {
      await send(aux, `/api/runs/${id}/replay`, { method: 'POST', headers: JSON_WRITE, body: '{}' });
    }
    assert.equal(seen.length, 3);
    assert.equal((seen[0] as { model?: string }).model, 'haiku');
    assert.ok(!Object.hasOwn(seen[1], 'model'));
    assert.ok(!Object.hasOwn(seen[2], 'model'));
  });
});
