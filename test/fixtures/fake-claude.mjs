// Faux claude pour les tests : enregistre stdin et arguments, puis rejoue un scénario stream-json.
// Scénario « attend-go » : lit `GO=<clé>` dans la consigne, écrit son pid dans `pid-<clé>`, attend le fichier
// `go-<clé>` (sondé toutes les 20 ms) puis rejoue ok.jsonl. Les deux fichiers sont dans FAKE_CLAUDE_GO (dossier) s'il
// est défini, sinon dans le dossier courant. Sans go au bout de FAKE_CLAUDE_MAX_WAIT_MS (120 s), sortie en 1.
// Enregistrements facultatifs : FAKE_CLAUDE_ARGS (argv), FAKE_CLAUDE_STDIN (consigne), FAKE_CLAUDE_CWD (dossier
// courant), FAKE_CLAUDE_CONFIG (CLAUDE_CONFIG_DIR reçu).
// Session et coût (03-03) : FAKE_CLAUDE_SESSION_ID remplace l'id des événements rejoués ; avec `--resume <sid>`, l'id
// émis est <sid> sans `--fork-session`, un id dérivé et différent avec. FAKE_CLAUDE_COST remplace total_cost_usd.
// Scénario « session-introuvable » : stderr « No conversation found with session ID: <sid> », code 1, sans result.
// Mode skill (03-05) : avec `--append-system-prompt-file <f>`, un fichier absent donne « Append system prompt file not
// found », code 1, comme le vrai claude ; FAKE_CLAUDE_SYSPROMPT reçoit le contenu du fichier lu au démarrage.
// M3 : FAKE_CLAUDE_PAD=<n> insère n caractères « é » (2 octets chacun) après la première ligne du message final.
import { appendFileSync, copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const scenario = process.env.FAKE_CLAUDE_SCENARIO ?? 'ok';
// Délai entre deux lignes rejouées (ms) : 10 par défaut, plus long pour suivre un run en direct.
const parsedDelay = Number(process.env.FAKE_CLAUDE_DELAY_MS);
const delayMs = Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 10;
// Journal de débogage (#85) : avec `--debug-file <f>`, une ligne horodatée ajoutée à <f>, comme le vrai claude. Placé
// en tête (forme de la sonde du login), il est retiré avant de reconnaître `auth status`.
const rawArgv = process.argv.slice(2);
const debugAt = rawArgv.indexOf('--debug-file');
if (debugAt >= 0 && rawArgv[debugAt + 1]) appendFileSync(rawArgv[debugAt + 1], `${new Date().toISOString()} [DEBUG] faux claude ${process.pid}\n`);
const argv = debugAt === 0 ? rawArgv.slice(2) : rawArgv;
// `auth status --json` (#34, sonde du login du serveur) : avant tout enregistrement, pour ne jamais écraser ceux d'un
// run en cours de test. Rend FAKE_CLAUDE_AUTH tel quel sur stdout (par défaut un login claude.ai valide jusqu'en 2099,
// avec des champs d'identité factices), ou ne répond jamais avec FAKE_CLAUDE_AUTH=hang. FAKE_CLAUDE_AUTH_EXIT : code de
// sortie (0 par défaut). FAKE_CLAUDE_AUTH_LOG : une ligne ajoutée par appel, avec le pid et si CLAUDE_CODE_OAUTH_TOKEN
// était présent (`pid=<n> token=oui|non args=…`). L'entrée standard n'est pas lue.
const authStatus = argv[0] === 'auth' && argv[1] === 'status';
if (authStatus) {
  if (process.env.FAKE_CLAUDE_AUTH_LOG) {
    appendFileSync(process.env.FAKE_CLAUDE_AUTH_LOG, `pid=${process.pid} token=${process.env.CLAUDE_CODE_OAUTH_TOKEN ? 'oui' : 'non'} args=${rawArgv.join(' ')}\n`);
  }
  const answer = process.env.FAKE_CLAUDE_AUTH ?? JSON.stringify({
    loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', loginExpiresAt: '2099-01-01T00:00:00.000Z',
    email: 'personne@example.test', orgId: 'org-factice', orgName: 'Organisation factice', subscriptionType: 'team',
  }, null, 2);
  if (answer === 'hang') setInterval(() => {}, 60_000);
  else process.stdout.write(`${answer}\n`, () => process.exit(Number(process.env.FAKE_CLAUDE_AUTH_EXIT ?? 0)));
}
if (!authStatus && process.env.FAKE_CLAUDE_ARGS) writeFileSync(process.env.FAKE_CLAUDE_ARGS, JSON.stringify(argv));
if (!authStatus && process.env.FAKE_CLAUDE_CWD) writeFileSync(process.env.FAKE_CLAUDE_CWD, process.cwd());
if (!authStatus && process.env.FAKE_CLAUDE_CONFIG) writeFileSync(process.env.FAKE_CLAUDE_CONFIG, process.env.CLAUDE_CONFIG_DIR ?? '');

// Rapatriement cloud (ADR-0056) : FAKE_CLAUDE_DEPOTS (dossier) est copié dans le `--add-dir` qui finit par `depots`, comme
// `ArtifactData list` y enregistrerait la collection.
if (!authStatus && process.env.FAKE_CLAUDE_DEPOTS) {
  const addAt = argv.indexOf('--add-dir');
  const target = addAt >= 0 ? argv.slice(addAt + 1).find((value) => path.basename(value) === 'depots') : undefined;
  if (target !== undefined) for (const name of readdirSync(process.env.FAKE_CLAUDE_DEPOTS)) copyFileSync(path.join(process.env.FAKE_CLAUDE_DEPOTS, name), path.join(target, name));
}

const systemPromptAt = argv.indexOf('--append-system-prompt-file');
if (!authStatus && systemPromptAt >= 0) {
  const file = argv[systemPromptAt + 1];
  if (!file || !existsSync(file)) {
    process.stderr.write(`Error: Append system prompt file not found: ${file}\n`);
    process.exit(1);
  }
  if (process.env.FAKE_CLAUDE_SYSPROMPT) writeFileSync(process.env.FAKE_CLAUDE_SYSPROMPT, readFileSync(file, 'utf8'), 'utf8');
}

const resumeAt = argv.indexOf('--resume');
const resumed = resumeAt >= 0 ? argv[resumeAt + 1] : undefined;
const forked = argv.includes('--fork-session');
/** Id de session émis : celui de la reprise (dérivé s'il y a fork), sinon FAKE_CLAUDE_SESSION_ID, sinon celui du scénario. */
function emittedSession() {
  if (resumed) return forked ? `${resumed.slice(0, -4)}${resumed.endsWith('ffff') ? 'eeee' : 'ffff'}` : resumed;
  return process.env.FAKE_CLAUDE_SESSION_ID;
}

if (!authStatus && scenario === 'ferme-tot') {
  // Sort sans lire l'entrée standard : le runner reçoit un EPIPE.
  process.stderr.write('fermé avant lecture\n');
  process.exit(1);
}

let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (stdin += chunk));
process.stdin.on('end', async () => {
  if (authStatus) return;
  if (process.env.FAKE_CLAUDE_STDIN) writeFileSync(process.env.FAKE_CLAUDE_STDIN, stdin, 'utf8');
  if (scenario === 'bloque') {
    setTimeout(() => {}, 60_000);
    return;
  }
  if (scenario === 'session-introuvable' || scenario === 'session-introuvable-sans-result') {
    // Forme réelle relevée le 9 novembre 2026 : result error_during_execution avec `errors`, stderr, code 1, sans init.
    const message = `No conversation found with session ID: ${resumed ?? 'inconnue'}`;
    if (scenario === 'session-introuvable') {
      process.stdout.write(JSON.stringify({
        type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 0, session_id: resumed,
        total_cost_usd: 0, permission_denials: [], errors: [message],
      }) + '\n');
    }
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }
  if (scenario === 'attend-go') {
    const key = /GO=(\S+)/.exec(stdin)?.[1];
    if (!key) {
      process.stderr.write('attend-go : GO=<clé> absent de la consigne\n');
      process.exit(1);
    }
    const dir = process.env.FAKE_CLAUDE_GO ? path.resolve(process.env.FAKE_CLAUDE_GO) : process.cwd();
    writeFileSync(path.join(dir, `pid-${key}`), String(process.pid));
    const parsedWait = Number(process.env.FAKE_CLAUDE_MAX_WAIT_MS);
    // 120 s et non 30 : sur un poste chargé (26 novembre 2026), les lancements de CLI d'un test dépassaient 30 s avant
    // le go, et le faux claude sortait en 1 (run-cli AC-3, continue AC-1). Aucun test ne compte sur cette sortie.
    const maxWait = Number.isFinite(parsedWait) && parsedWait > 0 ? parsedWait : 120_000;
    const deadline = Date.now() + maxWait;
    while (!existsSync(path.join(dir, `go-${key}`))) {
      if (Date.now() > deadline) {
        process.stderr.write(`attend-go : go-${key} absent après ${maxWait} ms\n`);
        process.exit(1);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  const replay = scenario === 'attend-go' ? 'ok' : scenario;
  const session = emittedSession();
  const pad = Number(process.env.FAKE_CLAUDE_PAD) > 0 ? Number(process.env.FAKE_CLAUDE_PAD) : 0;
  const cost = process.env.FAKE_CLAUDE_COST === undefined ? undefined : Number(process.env.FAKE_CLAUDE_COST);
  // Message final imposé (#9, ligne RESUME) : remplace le `result` du scénario rejoué.
  const forced = process.env.FAKE_CLAUDE_RESULT;
  const lines = readFileSync(path.join(import.meta.dirname, 'claude', `${replay}.jsonl`), 'utf8').trim().split('\n');
  for (const line of lines) {
    let out = line;
    if (session !== undefined || cost !== undefined || pad > 0 || forced !== undefined) {
      const event = JSON.parse(line);
      if (session !== undefined && 'session_id' in event) event.session_id = session;
      if (cost !== undefined && event.type === 'result') event.total_cost_usd = cost;
      if (forced !== undefined && event.type === 'result') event.result = forced;
      if (pad > 0 && event.type === 'result' && typeof event.result === 'string') {
        const cut = event.result.indexOf('\n');
        event.result = `${event.result.slice(0, cut)}\n${'é'.repeat(pad)}${event.result.slice(cut)}`;
      }
      out = JSON.stringify(event);
    }
    process.stdout.write(out + '\n');
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  if (scenario === 'sans-resultat') {
    process.stderr.write('API Error: 529 overloaded\n');
    process.exit(1);
  }
});
