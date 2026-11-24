// Faux CLI qui affiche un id puis traîne (test du délai du lanceur après l'id lu). Avec FIXTURE_MARKER, crée ce fichier
// une fois l'id passé au tube de stdout : le test déclenche le délai sur ce fait, jamais au bout d'une durée (issue #32).
import { writeFileSync } from 'node:fs';

process.stdout.write('Run 20990101-000000-traine-0000\n', () => {
  if (process.env.FIXTURE_MARKER) writeFileSync(process.env.FIXTURE_MARKER, '');
});
setTimeout(() => {}, 20_000);
