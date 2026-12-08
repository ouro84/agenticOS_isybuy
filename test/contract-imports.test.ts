// Règles d'ADR-0060, vérifiées sur l'arbre syntaxique du compilateur TypeScript (API `typescript/unstable/*` du
// paquet de développement) et non sur le texte : un `/*` dans un commentaire `//` ou dans une chaîne, une déclaration
// sur plusieurs lignes ou un `import()` ne trompent pas l'analyse.
// - Le front n'importe de src/ que le contrat (src/contract/**) et les modèles purs ouverts par ADR-0051
//   (src/schedule/models.ts).
// - Le contrat est pur : ni `node:*`, ni import de valeur hors de src/contract/, ni process, require, Buffer, ni
//   instruction de premier niveau qui s'exécuterait au chargement.
// - Le front ne lit pas `meta` sur une réponse de run : il lit `facts`. Le vérificateur de types dit sur quoi porte
//   chaque `.meta` ; un autre objet qui a un champ `meta` (l'état d'un lot de décisions) n'est pas visé.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { SyntaxKind } from 'typescript/unstable/ast';
import type { Node, SourceFile } from 'typescript/unstable/ast';
import { API } from 'typescript/unstable/sync';

const ROOT = path.join(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');
const CONTRACT = path.join(SRC, 'contract');
const WEB = path.join(ROOT, 'web', 'src');
/** Modules de src/ ouverts au front par une ADR, hors contrat. */
const OPEN_TO_WEB = [path.join(SRC, 'schedule', 'models.ts')];
const NOT_LITERAL = '<non littéral>';

type Project = NonNullable<ReturnType<ReturnType<API['updateSnapshot']>['getProject']>>;
/** Lecture des champs d'un nœud selon son `kind`, sans dépendre des types générés de l'API instable. */
type Loose = Node & Record<string, any>;

interface ImportRef {
  /** Spécificateur tel qu'écrit ; `<non littéral>` pour un `import()` dont l'argument n'est pas une chaîne. */
  specifier: string;
  /**
   * Effacé à l'exécution : `import type`, `export type … from`, `import type X = require()`, ou `import('…')` en
   * position de type. `import { type A } from` n'en est pas : avec `verbatimModuleSyntax` (et l'effacement des types
   * de Node), il devient `import {} from` et charge le module.
   */
  typeOnly: boolean;
  line: number;
}

/** Imports et réexports d'un fichier, relevés sur son arbre syntaxique. */
function importsOf(file: SourceFile): ImportRef[] {
  const refs: ImportRef[] = [];
  const add = (node: Node, specifier: Loose | undefined, typeOnly: boolean): void => {
    const literal = specifier?.kind === SyntaxKind.StringLiteral || specifier?.kind === SyntaxKind.NoSubstitutionTemplateLiteral;
    refs.push({ specifier: literal ? specifier!.text : NOT_LITERAL, typeOnly, line: lineOf(file, node) });
  };
  const visit = (node: Node): void => {
    const n = node as Loose;
    if (n.kind === SyntaxKind.ImportDeclaration) {
      add(n, n.moduleSpecifier, n.importClause?.phaseModifier === SyntaxKind.TypeKeyword);
    } else if (n.kind === SyntaxKind.ExportDeclaration && n.moduleSpecifier !== undefined) {
      add(n, n.moduleSpecifier, n.isTypeOnly === true);
    } else if (n.kind === SyntaxKind.ImportEqualsDeclaration && n.moduleReference.kind === SyntaxKind.ExternalModuleReference) {
      add(n, n.moduleReference.expression, n.isTypeOnly === true);
    } else if (n.kind === SyntaxKind.CallExpression && n.expression.kind === SyntaxKind.ImportKeyword) {
      add(n, n.arguments[0], false);
    } else if (n.kind === SyntaxKind.ImportType) {
      add(n, n.argument?.literal, true);
    }
    node.forEachChild(visit);
  };
  visit(file);
  return refs;
}

const lineOf = (file: SourceFile, node: Node): number => file.text.slice(0, (node as Loose).end).trimEnd().split('\n').length;

/** Lectures de `meta` (`x.meta`, `x?.meta`, `x['meta']`) sur un objet dont le type porte `facts` : une réponse de run. */
function runMetaReads(project: Project, file: SourceFile): string[] {
  const found: string[] = [];
  const visit = (node: Node): void => {
    const n = node as Loose;
    const onMeta = (n.kind === SyntaxKind.PropertyAccessExpression && n.name.text === 'meta')
      || (n.kind === SyntaxKind.ElementAccessExpression && n.argumentExpression.kind === SyntaxKind.StringLiteral && n.argumentExpression.text === 'meta');
    if (onMeta) {
      const type = project.checker.getTypeAtLocation(n.expression);
      const target = type === undefined ? undefined : project.checker.getNonNullableType(type);
      if (target !== undefined && project.checker.getPropertyOfType(target, 'facts') !== undefined) {
        found.push(`${path.relative(ROOT, file.fileName)}:${lineOf(file, n)}`);
      }
    }
    node.forEachChild(visit);
  };
  visit(file);
  return found;
}

const inside = (file: string, dir: string): boolean => {
  const rel = path.relative(dir, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** Ouvre un projet (tsconfig) avec l'API du compilateur ; `api.close()` arrête son serveur. */
function openProject(tsconfig: string): { api: API; project: Project } {
  const api = new API({ cwd: path.dirname(tsconfig) });
  const config = tsconfig.replaceAll('\\', '/');
  const project = api.updateSnapshot({ openProjects: [config] }).getProject(config);
  if (project === undefined) {
    api.close();
    throw new Error(`projet introuvable : ${tsconfig}`);
  }
  return { api, project };
}

/** Fichiers du programme du projet situés sous `dir`. */
function sourcesIn(project: Project, dir: string): SourceFile[] {
  return project.program.getSourceFileNames()
    .filter((name) => inside(path.resolve(name), dir))
    .map((name) => project.program.getSourceFile(name)!);
}

/** Analyse de fichiers écrits pour l'occasion, dans un projet temporaire. */
function analyse(files: Record<string, string>, run: (project: Project, sources: Record<string, SourceFile>) => void): void {
  const dir = mkdtempSync(path.join(tmpdir(), 'contrat-'));
  try {
    writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
      compilerOptions: {
        target: 'es2024', module: 'esnext', moduleResolution: 'bundler', strict: true, noEmit: true,
        verbatimModuleSyntax: true, allowImportingTsExtensions: true, types: [],
      },
      include: ['*.ts'],
    }));
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
    const { api, project } = openProject(path.join(dir, 'tsconfig.json'));
    try {
      const sources: Record<string, SourceFile> = {};
      for (const name of Object.keys(files)) {
        const source = project.program.getSourceFile(path.join(dir, name).replaceAll('\\', '/'));
        assert.ok(source, `fichier synthétique absent du programme : ${name}`);
        sources[name] = source;
      }
      run(project, sources);
    } finally {
      api.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const brief = (refs: ImportRef[]) => refs.map((ref) => `${ref.typeOnly ? 'type' : 'valeur'} ${ref.specifier}`);

describe('lecture des imports sur l’arbre syntaxique', () => {
  // Chacun de ces cas trompait l'ancienne lecture du texte : retrait des commentaires par expression régulière (un
  // `/*` dans un `//` ou une chaîne effaçait la suite) et `export type` d'un alias sur plusieurs lignes pris pour le
  // début d'un `export … from` (le réexport de valeur qui suit passait pour un réexport de type).
  it('ni un `/*` dans un commentaire ou une chaîne, ni un alias sur plusieurs lignes ne trompent l’analyse', () => {
    analyse({
      'a.ts': [
        '// voir /* ici',
        "import { a } from './cache-commentaire.ts';",
        '// fin */',
        'const ouvre = "/*";',
        "import { b } from './cache-chaine.ts';",
        'const ferme = "*/";',
        'export type Forme = {',
        '  champ: string',
        '}',
        "export { c } from './reexport-valeur.ts';",
        'void ouvre; void ferme; void a; void b;',
      ].join('\n'),
    }, (_project, { 'a.ts': file }) => {
      assert.deepEqual(brief(importsOf(file!)), ['valeur ./cache-commentaire.ts', 'valeur ./cache-chaine.ts', 'valeur ./reexport-valeur.ts']);
    });
  });

  it('type ou valeur : clause `type`, spécificateurs `type`, require, import() de valeur, de type ou non littéral', () => {
    analyse({
      'b.ts': [
        "import type { A } from './type-seul.ts';",
        "export type { B } from './reexport-type.ts';",
        "import { type C } from './charge-quand-meme.ts';",
        "import d = require('./require.ts');",
        "const e = await import('./dynamique.ts');",
        "type F = import('./type-importe.ts').F;",
        "import './effet.ts';",
        "const nom = './calcule.ts';",
        'const g = await import(nom);',
        "const h = await import(`./gabarit.ts`);",
        'export type { A, C, F };',
        'void d; void e; void g; void h;',
      ].join('\n'),
    }, (_project, { 'b.ts': file }) => {
      assert.deepEqual(brief(importsOf(file!)), [
        'type ./type-seul.ts', 'type ./reexport-type.ts', 'valeur ./charge-quand-meme.ts', 'valeur ./require.ts',
        'valeur ./dynamique.ts', 'type ./type-importe.ts', 'valeur ./effet.ts', `valeur ${NOT_LITERAL}`, 'valeur ./gabarit.ts',
      ]);
    });
  });

  it('lecture de `meta` : signalée sur un type qui porte `facts`, pas sur un autre objet qui a un champ `meta`', () => {
    analyse({
      'c.ts': [
        'interface RunDetail { facts?: { timeoutMs: number | null }; meta?: unknown }',
        'interface Batch { meta: Record<string, { label: string }> }',
        'declare const run: RunDetail | undefined;',
        'declare const batch: Batch | null;',
        'export const brut = (run?.meta as { action?: unknown } | undefined)?.action;',
        "export const parCle = run?.['meta'];",
        "export const lot = batch?.meta['r1']?.label;",
        'export const fait = run?.facts?.timeoutMs; // run.meta.action en commentaire : ignoré',
      ].join('\n'),
    }, (project, { 'c.ts': file }) => {
      assert.deepEqual(runMetaReads(project, file!).map((where) => where.split(':').at(-1)), ['5', '6']);
    });
  });
});

describe('contrat client/serveur (ADR-0060)', () => {
  let web: ReturnType<typeof openProject> | undefined;
  let server: ReturnType<typeof openProject> | undefined;
  before(() => {
    web = openProject(path.join(ROOT, 'web', 'tsconfig.json'));
    server = openProject(path.join(ROOT, 'tsconfig.json'));
  });
  after(() => {
    web?.api.close();
    server?.api.close();
  });

  it('le lecteur voit les formes du dépôt', () => {
    const block = web!.project.program.getSourceFile(path.join(WEB, 'components', 'PlanningBlock.tsx').replaceAll('\\', '/'));
    assert.ok(block);
    const refs = importsOf(block).filter((ref) => ref.specifier.endsWith('src/schedule/models.ts'));
    assert.ok(refs.some((ref) => !ref.typeOnly), 'import de valeur des modèles de fréquence');
    assert.ok(refs.some((ref) => ref.typeOnly), 'import de type des modèles de fréquence');
  });

  it('web/src n’importe de src/ que src/contract/** et src/schedule/models.ts', () => {
    const files = sourcesIn(web!.project, WEB);
    assert.ok(files.length > 100, `fichiers de web/src dans le programme : ${files.length}`);
    const offenders: string[] = [];
    let seen = 0;
    for (const file of files) {
      for (const { specifier, line } of importsOf(file)) {
        const where = `${path.relative(ROOT, file.fileName)}:${line} -> ${specifier}`;
        if (specifier === NOT_LITERAL) offenders.push(where);
        if (!specifier.startsWith('.')) continue;
        const target = path.resolve(path.dirname(file.fileName), specifier);
        if (!inside(target, SRC)) continue;
        seen++;
        if (inside(target, CONTRACT) || OPEN_TO_WEB.includes(target)) continue;
        offenders.push(where);
      }
    }
    assert.deepEqual(offenders, []);
    assert.ok(seen > 0, 'au moins un import du front vers src/ (contrat ou modèles de fréquence)');
  });

  it('src/contract/ est pur : ni node:*, ni import de valeur hors du contrat, ni process, require, Buffer', () => {
    const files = sourcesIn(server!.project, CONTRACT);
    assert.ok(files.length >= 3, `fichiers de src/contract/ dans le programme : ${files.length}`);
    const offenders: string[] = [];
    for (const file of files) {
      const name = path.relative(ROOT, file.fileName);
      for (const { specifier, typeOnly, line } of importsOf(file)) {
        const where = `${name}:${line} -> ${specifier}`;
        if (specifier.startsWith('node:')) offenders.push(where);
        else if (typeOnly) continue;
        else if (!specifier.startsWith('.') || !inside(path.resolve(path.dirname(file.fileName), specifier), CONTRACT)) offenders.push(where);
      }
      const visit = (node: Node): void => {
        const n = node as Loose;
        if (n.kind === SyntaxKind.Identifier && ['process', 'require', 'Buffer', '__dirname', '__filename'].includes(n.text)) {
          offenders.push(`${name}:${lineOf(file, n)} : ${n.text}`);
        }
        node.forEachChild(visit);
      };
      visit(file);
    }
    assert.deepEqual(offenders, []);
  });

  it('src/contract/ n’a aucune instruction de premier niveau autre qu’une déclaration', () => {
    const allowed = new Set<SyntaxKind>([
      SyntaxKind.ImportDeclaration, SyntaxKind.ExportDeclaration, SyntaxKind.InterfaceDeclaration, SyntaxKind.TypeAliasDeclaration,
      SyntaxKind.FunctionDeclaration, SyntaxKind.VariableStatement,
    ]);
    const offenders: string[] = [];
    for (const file of sourcesIn(server!.project, CONTRACT)) {
      for (const statement of file.statements) {
        if (!allowed.has(statement.kind)) offenders.push(`${path.relative(ROOT, file.fileName)}:${lineOf(file, statement)} : ${SyntaxKind[statement.kind]}`);
      }
    }
    assert.deepEqual(offenders, []);
  });

  it('aucun fichier de web/src ne lit `meta` sur une réponse de run : le front lit `facts`', () => {
    const reads = sourcesIn(web!.project, WEB).flatMap((file) => runMetaReads(web!.project, file));
    assert.deepEqual(reads, []);
  });
});
