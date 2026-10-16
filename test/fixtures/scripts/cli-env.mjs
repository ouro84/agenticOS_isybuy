// Faux CLI qui écrit dans AGENTICOS_TEST_DUMP les variables AGENTICOS_* qu'il a reçues, puis affiche un id comme le vrai.
import { writeFileSync } from 'node:fs';

const seen = {};
for (const [name, value] of Object.entries(process.env)) {
  if (name.startsWith('AGENTICOS_') && name !== 'AGENTICOS_TEST_DUMP') seen[name] = value;
}
writeFileSync(process.env.AGENTICOS_TEST_DUMP, JSON.stringify(seen));
console.log('Run 20990101-000000-env-0000');
