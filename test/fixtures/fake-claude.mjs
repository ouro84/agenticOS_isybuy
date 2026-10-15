// Faux claude pour les tests : enregistre stdin et arguments, puis rejoue un scénario stream-json.
import { readFileSync, writeFileSync } from 'node:fs';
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
  const lines = readFileSync(path.join(import.meta.dirname, 'claude', `${scenario}.jsonl`), 'utf8').trim().split('\n');
  for (const line of lines) {
    process.stdout.write(line + '\n');
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  if (scenario === 'sans-resultat') {
    process.stderr.write('API Error: 529 overloaded\n');
    process.exit(1);
  }
});
