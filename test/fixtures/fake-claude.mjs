// Faux claude pour les tests : enregistre stdin et arguments, puis rejoue un scénario stream-json.
// Scénario « attend-go » : lit `GO=<clé>` dans la consigne, écrit son pid dans `pid-<clé>`, attend le fichier
// `go-<clé>` (sondé toutes les 20 ms) puis rejoue ok.jsonl. Les deux fichiers sont dans FAKE_CLAUDE_GO (dossier) s'il
// est défini, sinon dans le dossier courant. Sans go au bout de FAKE_CLAUDE_MAX_WAIT_MS (30 s), sortie en 1.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const scenario = process.env.FAKE_CLAUDE_SCENARIO ?? 'ok';
// Délai entre deux lignes rejouées (ms) : 10 par défaut, plus long pour suivre un run en direct.
const parsedDelay = Number(process.env.FAKE_CLAUDE_DELAY_MS);
const delayMs = Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 10;
if (process.env.FAKE_CLAUDE_ARGS) writeFileSync(process.env.FAKE_CLAUDE_ARGS, JSON.stringify(process.argv.slice(2)));

if (scenario === 'ferme-tot') {
  // Sort sans lire l'entrée standard : le runner reçoit un EPIPE.
  process.stderr.write('fermé avant lecture\n');
  process.exit(1);
}

let stdin = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (stdin += chunk));
process.stdin.on('end', async () => {
  if (process.env.FAKE_CLAUDE_STDIN) writeFileSync(process.env.FAKE_CLAUDE_STDIN, stdin, 'utf8');
  if (scenario === 'bloque') {
    setTimeout(() => {}, 60_000);
    return;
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
    const maxWait = Number.isFinite(parsedWait) && parsedWait > 0 ? parsedWait : 30_000;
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
  const lines = readFileSync(path.join(import.meta.dirname, 'claude', `${replay}.jsonl`), 'utf8').trim().split('\n');
  for (const line of lines) {
    process.stdout.write(line + '\n');
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  if (scenario === 'sans-resultat') {
    process.stderr.write('API Error: 529 overloaded\n');
    process.exit(1);
  }
});
