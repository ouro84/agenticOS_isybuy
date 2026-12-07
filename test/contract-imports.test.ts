// Règle d'ADR-0060 : le front n'importe de src/ que le contrat (src/contract/**) et les modèles purs ouverts par
// ADR-0051 (src/schedule/models.ts) ; le contrat est pur (ni `node:*`, ni import de valeur hors de src/contract/).
// Lecture du texte source : chaque spécificateur d'import ou de réexport est résolu depuis son fichier.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const ROOT = path.join(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');
const CONTRACT = path.join(SRC, 'contract');
const WEB = path.join(ROOT, 'web', 'src');
/** Modules de src/ ouverts au front par une ADR, hors contrat. */
const OPEN_TO_WEB = [path.join(SRC, 'schedule', 'models.ts')];

function sourcesOf(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourcesOf(full));
    else if (/\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

interface ImportRef {
  specifier: string;
  /** `import type …` ou `export type … from` : effacé à la compilation. */
  typeOnly: boolean;
}

/** Spécificateurs statiques (`import … from`, `export … from`, `import '…'`) et dynamiques (`import('…')`), commentaires retirés. */
function importsOf(file: string): ImportRef[] {
  const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const refs: ImportRef[] = [];
  for (const match of text.matchAll(/^\s*(import|export)\s+(type\s+)?([^'";]*?)\s*from\s*['"]([^'"]+)['"]/gm)) {
    refs.push({ specifier: match[4]!, typeOnly: match[2] !== undefined });
  }
  for (const match of text.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) refs.push({ specifier: match[1]!, typeOnly: false });
  for (const match of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) refs.push({ specifier: match[1]!, typeOnly: false });
  return refs;
}

const inside = (file: string, dir: string): boolean => {
  const rel = path.relative(dir, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

describe('contrat client/serveur (ADR-0060)', () => {
  it('le lecteur d’imports voit les formes du dépôt', () => {
    const refs = importsOf(path.join(WEB, 'components', 'PlanningBlock.tsx'));
    assert.ok(refs.some((ref) => ref.specifier.endsWith('src/schedule/models.ts') && !ref.typeOnly));
    assert.ok(refs.some((ref) => ref.specifier.endsWith('src/schedule/models.ts') && ref.typeOnly));
  });

  it('web/src n’importe de src/ que src/contract/** et src/schedule/models.ts', () => {
    const offenders: string[] = [];
    let seen = 0;
    for (const file of sourcesOf(WEB)) {
      for (const { specifier } of importsOf(file)) {
        if (!specifier.startsWith('.')) continue;
        const target = path.resolve(path.dirname(file), specifier);
        if (!inside(target, SRC)) continue;
        seen++;
        if (inside(target, CONTRACT) || OPEN_TO_WEB.includes(target)) continue;
        offenders.push(`${path.relative(ROOT, file)} -> ${specifier}`);
      }
    }
    assert.deepEqual(offenders, []);
    assert.ok(seen > 0, 'au moins un import du front vers src/ (contrat ou modèles de fréquence)');
  });

  it('src/contract/ est pur : ni node:*, ni import de valeur hors du contrat', () => {
    const files = sourcesOf(CONTRACT);
    assert.ok(files.length > 0, 'src/contract/ existe');
    const offenders: string[] = [];
    for (const file of files) {
      for (const { specifier, typeOnly } of importsOf(file)) {
        const where = `${path.relative(ROOT, file)} -> ${specifier}`;
        if (specifier.startsWith('node:')) offenders.push(where);
        else if (typeOnly) continue;
        else if (!specifier.startsWith('.') || !inside(path.resolve(path.dirname(file), specifier), CONTRACT)) offenders.push(where);
      }
    }
    assert.deepEqual(offenders, []);
  });

  it('le contrat n’emploie ni process, ni require, ni Buffer, ni effet de bord au chargement', () => {
    for (const file of sourcesOf(CONTRACT)) {
      const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      assert.doesNotMatch(text, /\b(process|require|Buffer|__dirname)\b/, path.relative(ROOT, file));
      // Une instruction de premier niveau autre qu'une déclaration ou un import serait un effet de bord.
      for (const line of text.split(/\r?\n/)) {
        if (!/^\S/.test(line)) continue;
        assert.match(line, /^(import|export|const|let|function|interface|type|\}|\)|\]|;)/, `${path.relative(ROOT, file)} : ${line}`);
      }
    }
  });
});
