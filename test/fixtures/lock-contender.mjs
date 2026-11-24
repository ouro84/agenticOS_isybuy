// Concurrent des tests du verrou de la file (named pipe, ADR-0011 amendée).
// take : N prises successives ; dans la section critique, le fichier témoin doit être absent, on le crée, on incrémente
//        le compteur, on le supprime ; l'intervalle [entrée, sortie] (process.hrtime.bigint(), horloge QPC commune à
//        tous les process) est relevé et écrit en fin de course dans <intervalles>.
//        Usage : node lock-contender.mjs take <dossier du verrou> <témoin> <compteur> <prises> <intervalles>
// hold : prend le verrou, crée le fichier <marqueur> s'il est donné (« verrou pris », issue #32), écrit HELD sur stdout
//        et le garde jusqu'à sa mort.
//        Usage : node lock-contender.mjs hold <dossier du verrou> [marqueur]
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { acquireQueueLock, withQueueLock } from '../../src/runs/lock.ts';

const [mode, lockDir, witness, counter, count, intervalsFile] = process.argv.slice(2);

if (mode === 'hold') {
  await acquireQueueLock({ lockDir, waitMs: 10_000 });
  // En mode hold, le 3e argument est le fichier « verrou pris » (facultatif).
  if (witness) writeFileSync(witness, String(process.pid));
  process.stdout.write('HELD\n');
  setInterval(() => {}, 1_000);
} else {
  let overlaps = 0;
  const intervals = [];
  for (let index = 0; index < Number(count); index++) {
    await withQueueLock(() => {
      const enter = process.hrtime.bigint();
      if (existsSync(witness)) overlaps++;
      writeFileSync(witness, String(process.pid), { flag: 'w' });
      writeFileSync(counter, String(Number(readFileSync(counter, 'utf8')) + 1));
      rmSync(witness, { force: true });
      intervals.push([enter.toString(), process.hrtime.bigint().toString()]);
    }, { lockDir, waitMs: 60_000 });
  }
  writeFileSync(intervalsFile, JSON.stringify({ pid: process.pid, intervals }));
  process.stdout.write(JSON.stringify({ pid: process.pid, overlaps }) + '\n');
  process.exitCode = overlaps === 0 ? 0 : 1;
}
