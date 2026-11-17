// Faux CLI de `continue --allow` : écrit dans AGENTICOS_TEST_DUMP ses arguments et l'entrée standard lue en entier,
// puis répond selon la précision reçue : « REFUSE » → code 2 et « Autoriser impossible : … », « DOUBLON » → code 4,
// « CODE3 » → id puis code 3, sinon un id comme le vrai.
import { readFileSync, writeFileSync } from 'node:fs';

const stdin = readFileSync(0, 'utf8');
writeFileSync(process.env.AGENTICOS_TEST_DUMP, JSON.stringify({ args: process.argv.slice(2), stdin }));
if (stdin.includes('REFUSE')) {
  process.stderr.write('Autoriser impossible : la proposition 2 n’est pas accordable\n\nUsage : agenticos continue <id> --allow 1,3\n');
  process.exit(2);
}
if (stdin.includes('DOUBLON')) {
  console.log('Doublon 20990101-000000-suite-0001');
  process.stderr.write('Doublon : une suite de ce run tourne déjà\n');
  process.exit(4);
}
console.log('Run 20990101-000000-suite-0002');
process.exit(stdin.includes('CODE3') ? 3 : 0);
