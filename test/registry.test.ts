import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { parseDuration } from '../src/registry/duration.ts';
import { loadRegistry } from '../src/registry/load.ts';
import { descriptionProblem, MAX_DESCRIPTION_LENGTH, paramPatternRegExp } from '../src/registry/schema.ts';
import type { ClaudeSnapshot, RegistryIssue } from '../src/registry/schema.ts';
import { resolveParams, snapshotAction } from '../src/runs/params.ts';

const fixtures = path.join(import.meta.dirname, 'fixtures', 'registry');
const fixture = (...parts: string[]) => path.join(fixtures, ...parts);

function errorFor(errors: RegistryIssue[], field: string, fragment: string): RegistryIssue {
  const found = errors.find((issue) => issue.field === field && issue.message.includes(fragment));
  assert.ok(found, `erreur attendue sur ${field} contenant « ${fragment} », reçu :\n${JSON.stringify(errors, null, 2)}`);
  return found;
}

describe('parseDuration', () => {
  it('convertit secondes, minutes et heures', () => {
    assert.equal(parseDuration('90s'), 90_000);
    assert.equal(parseDuration('15m'), 900_000);
    assert.equal(parseDuration('1h'), 3_600_000);
  });

  it('rejette les formes illisibles', () => {
    for (const text of ['', '15', 'm', '1.5h', '0m', 'bientôt', '15 min']) assert.equal(parseDuration(text), null, text);
  });
});

describe('loadRegistry', () => {
  it('charge les includes avant les actions propres, chemins résolus par manifeste', () => {
    const registry = loadRegistry(fixture('valid', 'actions.yaml'));
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    assert.deepEqual(registry.actions.map((action) => action.id), ['audit', 'graphe', 'brief', 'lire-specs']);

    const [audit, graphe, brief, lireSpecs] = registry.actions;
    assert.equal(audit.runner, 'claude');
    assert.equal(audit.provider, 'sub');
    assert.equal(audit.cwd, fixture('valid', 'sub'));
    assert.equal(audit.runner === 'claude' && audit.promptFile, fixture('valid', 'sub', 'consigne.md'));
    assert.equal(audit.timeoutMs, 90_000);
    assert.deepEqual(audit.allowedTools, ['Read']);
    assert.deepEqual(audit.source, { file: fixture('valid', 'sub', '.agenticos', 'actions.yaml'), line: 2 });

    assert.equal(graphe.runner === 'script' && graphe.command, fixture('valid', 'sub', 'run.ps1'));
    assert.deepEqual(graphe.runner === 'script' && graphe.args, ['-Mode', '{{mode}}']);
    assert.deepEqual(graphe.params, [{ name: 'mode', type: 'string', required: false, default: 'complet' }]);

    assert.equal(brief.runner === 'cloud-trigger' && brief.triggerId, 'trig_123');

    assert.equal(lireSpecs.provider, 'AgenticOS');
    assert.equal(lireSpecs.gainMinutes, 30);
    assert.deepEqual(lireSpecs.params, [{ name: 'dossier', type: 'path', required: true }]);
  });

  it('applique les valeurs par défaut', () => {
    const registry = loadRegistry(fixture('valid', 'actions.yaml'));
    const lireSpecs = registry.actions.find((action) => action.id === 'lire-specs');
    assert.ok(lireSpecs);
    assert.equal(lireSpecs.timeoutMs, 15 * 60_000);
    assert.equal(lireSpecs.cwd, fixture('valid'));
    assert.deepEqual(lireSpecs.allowedTools, []);
    assert.deepEqual(lireSpecs.outputs, []);
  });

  it('signale chaque erreur avec fichier, ligne et champ, et garde les actions valides', () => {
    const file = fixture('invalid.yaml');
    const registry = loadRegistry(file);
    assert.deepEqual(registry.actions.map((action) => action.id), ['bonne', 'champ-en-trop']);
    for (const issue of registry.errors) assert.equal(issue.file, file);

    assert.equal(errorFor(registry.errors, 'runner', 'docker').line, 8);
    assert.equal(errorFor(registry.errors, 'id', 'requis').line, 10, 'champ absent : ligne de début de l’action');
    assert.equal(errorFor(registry.errors, 'prompt', 'exactement un').line, 13);
    assert.equal(errorFor(registry.errors, 'timeout', 'bientôt').line, 22);
    assert.equal(errorFor(registry.errors, 'prompt', '{{dossier}}').line, 26);
    assert.equal(errorFor(registry.errors, 'params.name', 'deux fois').line, 33);
    assert.equal(errorFor(registry.errors, 'params.default', 'required').line, 34);
    assert.equal(errorFor(registry.errors, 'command', 'introuvable').line, 38);

    const warning = registry.warnings.find((issue) => issue.field === 'couleur');
    assert.equal(warning?.line, 43);
  });

  it('signale un include absent sans perdre les actions du manifeste', () => {
    const registry = loadRegistry(fixture('missing-include.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id), ['seule']);
    const error = errorFor(registry.errors, 'include', 'introuvable');
    assert.equal(error.line, 2);
  });

  it('détecte un cycle d’include sans boucler', () => {
    const registry = loadRegistry(fixture('cycle-a.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id).sort(), ['a', 'b']);
    const error = errorFor(registry.errors, 'include', 'cycle');
    assert.equal(error.file, fixture('cycle-b.yaml'));
  });

  it('rejette toujours la seconde déclaration d’un id en citant la première', () => {
    const registry = loadRegistry(fixture('duplicate.yaml'));
    assert.equal(registry.actions.length, 1);
    assert.equal(registry.actions[0].label, 'Inclus', 'les includes passent avant les actions propres');
    const error = errorFor(registry.errors, 'id', 'déjà déclaré');
    assert.equal(error.file, fixture('duplicate.yaml'));
    assert.ok(error.message.includes(`${fixture('duplicate-included.yaml')}:2`));
  });

  it('invalide un fichier en erreur de syntaxe sans lever d’exception', () => {
    const registry = loadRegistry(fixture('syntax-error.yaml'));
    assert.deepEqual(registry.actions, []);
    assert.ok(registry.errors.length > 0);
    assert.ok(registry.errors.every((issue) => issue.message.startsWith('YAML invalide')));
  });

  it('signale un registre racine absent', () => {
    const registry = loadRegistry(fixture('absent.yaml'));
    assert.deepEqual(registry.actions, []);
    assert.equal(registry.errors[0].line, 0);
  });

  it('lit un manifeste UTF-8 avec BOM et CRLF en gardant les bons numéros de ligne', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-'));
    const file = path.join(dir, 'actions.yaml');
    const lines = [
      'actions:',
      '  - id: accentuee',
      '    label: Collecte du reporting hebdomadaire — équipe',
      '    runner: claude',
      '    prompt: Prépare la matière.',
      '  - id: fautive',
      '    label: Fautive',
      '    runner: claude',
      '    prompt: x',
      '    timeout: été',
    ];
    writeFileSync(file, '﻿' + lines.join('\r\n') + '\r\n', 'utf8');
    const registry = loadRegistry(file);
    assert.equal(registry.actions[0].label, 'Collecte du reporting hebdomadaire — équipe');
    assert.equal(errorFor(registry.errors, 'timeout', 'été').line, 10);
  });
});

describe('legacy_journal', () => {
  const ACTION = ['actions:', '  - id: audit', '    label: Audit', '    runner: claude', '    prompt: x'];
  const BLOCK = [
    'legacy_journal:',
    '  file: journal/_execution.log',
    '  format: agentpo-execution-log',
    '  actions: { hygiene: audit }',
    '  statuses: { OK: OK, A-COMPLETER: PARTIEL }',
  ];
  function manifest(block: string[], dir = mkdtempSync(path.join(tmpdir(), 'agenticos-legacy-'))): string {
    const file = path.join(dir, 'actions.yaml');
    writeFileSync(file, [...block, ...ACTION].join('\n') + '\n', 'utf8');
    return file;
  }

  it('bloc valide sans provider : fournisseur du manifeste, fichier résolu depuis son dossier', () => {
    const file = manifest(BLOCK);
    const registry = loadRegistry(file);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    assert.deepEqual(registry.legacyJournals, [{
      provider: 'AgenticOS',
      file: path.join(path.dirname(file), 'journal', '_execution.log'),
      format: 'agentpo-execution-log',
      actions: { hygiene: 'audit' },
      statuses: { OK: 'OK', 'A-COMPLETER': 'PARTIEL' },
      source: { file, line: 1 },
    }]);
  });

  it('bloc valide avec provider explicite ; fournisseur par défaut = dossier parent de .agenticos', () => {
    const withProvider = loadRegistry(manifest(['legacy_journal:', '  provider: AgentPO', ...BLOCK.slice(1)]));
    assert.deepEqual(withProvider.errors, []);
    assert.equal(withProvider.legacyJournals[0].provider, 'AgentPO');

    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'agenticos-legacy-')), 'Fournisseur', '.agenticos');
    mkdirSync(dir, { recursive: true });
    const nested = loadRegistry(manifest(BLOCK, dir));
    assert.equal(nested.legacyJournals[0].provider, 'Fournisseur');
  });

  it('fichier de journal absent : pas une erreur de registre', () => {
    const registry = loadRegistry(manifest(BLOCK));
    assert.deepEqual(registry.errors, []);
  });

  it('format inconnu : erreur avec ligne, les actions restent chargées', () => {
    const registry = loadRegistry(manifest(['legacy_journal:', '  file: j.log', '  format: autre-format']));
    assert.equal(errorFor(registry.errors, 'legacy_journal.format', 'autre-format').line, 3);
    assert.deepEqual(registry.legacyJournals, []);
    assert.deepEqual(registry.actions.map((action) => action.id), ['audit']);
  });

  it('statut cible hors ADR-0005 : erreur avec ligne de la valeur', () => {
    const registry = loadRegistry(manifest([...BLOCK.slice(0, 4), '  statuses:', '    OK: OK', '    PANNE-MOTCLE: PANEN']));
    assert.equal(errorFor(registry.errors, 'legacy_journal.statuses', 'PANEN').line, 7);
    assert.deepEqual(registry.legacyJournals, []);
    assert.deepEqual(registry.actions.map((action) => action.id), ['audit']);
  });

  it('steps : liste de mots en minuscules lue ; mot invalide ou non-liste en erreur', () => {
    const ok = loadRegistry(manifest([...BLOCK, '  steps: [calcul, extraction]']));
    assert.deepEqual(ok.errors, []);
    assert.deepEqual(ok.legacyJournals[0].steps, ['calcul', 'extraction']);

    const bad = loadRegistry(manifest([...BLOCK, '  steps: [calcul, OK]']));
    errorFor(bad.errors, 'legacy_journal.steps', 'minuscules');
    assert.deepEqual(bad.legacyJournals, []);

    const scalar = loadRegistry(manifest([...BLOCK, '  steps: calcul']));
    errorFor(scalar.errors, 'legacy_journal.steps', 'liste');
  });

  it('champs requis absents et types invalides : erreurs', () => {
    const registry = loadRegistry(manifest(['legacy_journal:', '  actions: [a, b]']));
    errorFor(registry.errors, 'legacy_journal.file', 'requis');
    errorFor(registry.errors, 'legacy_journal.format', 'requis');
    errorFor(registry.errors, 'legacy_journal.actions', 'objet');
    assert.deepEqual(registry.legacyJournals, []);
  });

  it('id d\'action invalide dans actions : erreur', () => {
    const registry = loadRegistry(manifest([...BLOCK.slice(0, 3), '  actions: { hygiene: Audit_Hygiene }']));
    errorFor(registry.errors, 'legacy_journal.actions', 'Audit_Hygiene');
  });

  it('clé inconnue dans le bloc : avertissement, le bloc reste valide', () => {
    const registry = loadRegistry(manifest([...BLOCK, '  inconnu: 1']));
    assert.deepEqual(registry.errors, []);
    const warning = registry.warnings.find((issue) => issue.field === 'legacy_journal.inconnu');
    assert.ok(warning);
    assert.equal(warning.message, 'champ inconnu, ignoré');
    assert.equal(warning.line, 6);
    assert.equal(registry.legacyJournals.length, 1);
  });

  it('action absente du registre : avertissement avec ligne, bloc conservé', () => {
    const registry = loadRegistry(manifest([...BLOCK.slice(0, 3), '  actions: { hygiene: audit, graphe: fantome }', BLOCK[4]]));
    assert.deepEqual(registry.errors, []);
    const warning = registry.warnings.find((issue) => issue.message.includes('fantome'));
    assert.ok(warning);
    assert.equal(warning.line, 4);
    assert.equal(registry.legacyJournals.length, 1);
  });

  it('le bloc du registre racine du projet est valide', () => {
    const registry = loadRegistry(path.join(import.meta.dirname, '..', 'actions.yaml'));
    assert.equal(registry.legacyJournals.length, 1);
    assert.equal(registry.legacyJournals[0].provider, 'AgentPO');
    assert.equal(registry.legacyJournals[0].statuses['A-COMPLETER'], 'PARTIEL');
  });
});

describe('champs url, schedule et state_of', () => {
  const issueAt = (issues: RegistryIssue[], field: string, line: number) =>
    issues.find((issue) => issue.field === field && issue.line === line);

  it('url : http(s) sans identifiants, sinon erreur de champ avec la ligne', () => {
    const registry = loadRegistry(fixture('champs', 'url.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id), ['url-ok']);
    assert.equal(registry.actions[0].url, 'https://example.com/page?x=1');
    assert.ok(issueAt(registry.errors, 'url', 12)?.message.includes('ftp:'));
    assert.ok(issueAt(registry.errors, 'url', 17)?.message.includes('identifiants'));
    assert.ok(!registry.errors.some((issue) => issue.message.includes('secret')), 'le mot de passe ne figure pas dans le message');
    assert.ok(issueAt(registry.errors, 'url', 22)?.message.includes('illisible'));
    assert.ok(issueAt(registry.errors, 'url', 27)?.message.includes('javascript:'));
    assert.equal(registry.errors.length, 4);
  });

  it('schedule : une ligne, 120 caractères au plus', () => {
    const registry = loadRegistry(fixture('champs', 'schedule.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id), ['schedule-ok', 'schedule-limite']);
    assert.equal(registry.actions[0].schedule, 'lun, mer, ven 6h52 (cloud, heure de Paris)');
    assert.equal(registry.actions[1].schedule?.length, 120);
    assert.ok(issueAt(registry.errors, 'schedule', 12)?.message.includes('une seule ligne'));
    assert.ok(issueAt(registry.errors, 'schedule', 19)?.message.includes('120'));
    assert.equal(registry.errors.length, 2);
  });

  it('state_of : cible absente, non cloud-trigger, auto-référence et cible partagée donnent un avertissement avec ligne', () => {
    const registry = loadRegistry(fixture('champs', 'state-of.yaml'));
    const byId = (id: string) => registry.actions.find((action) => action.id === id);
    assert.equal(byId('lecteur-ok')?.stateOf, 'cible-seule');
    assert.ok(issueAt(registry.warnings, 'state_of', 20)?.message.includes('fantome'));
    assert.ok(issueAt(registry.warnings, 'state_of', 25)?.message.includes('cloud-trigger'));
    assert.ok(issueAt(registry.warnings, 'state_of', 34)?.message.includes('elle-même'));
    assert.ok(issueAt(registry.warnings, 'state_of', 44)?.message.includes('plusieurs actions'));
    assert.equal(issueAt(registry.warnings, 'state_of', 11), undefined, "un seul lecteur d'une cible : rien à signaler");
    assert.equal(issueAt(registry.warnings, 'state_of', 39), undefined, "le premier lecteur n'est pas signalé seul");
    assert.equal(registry.warnings.length, 4);
    // Un id invalide est une erreur de champ : l'action n'est pas chargée.
    assert.ok(issueAt(registry.errors, 'state_of', 49));
    assert.equal(byId('lecteur-invalide'), undefined);
    assert.equal(registry.errors.length, 1);
  });

  it("state_of résolu entre manifestes : la cible peut venir d'un autre fichier", () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-stateof-'));
    writeFileSync(path.join(dir, 'cible.yaml'), 'actions:\n  - id: cible\n    label: C\n    runner: cloud-trigger\n    trigger_id: t\n', 'utf8');
    writeFileSync(path.join(dir, 'actions.yaml'), 'include: [cible.yaml]\nactions:\n  - id: lecteur\n    label: L\n    runner: claude\n    prompt: x\n    state_of: cible\n', 'utf8');
    const registry = loadRegistry(path.join(dir, 'actions.yaml'));
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
  });

  it('les trois champs sont connus : aucun avertissement « champ inconnu »', () => {
    for (const name of ['url.yaml', 'schedule.yaml', 'state-of.yaml']) {
      const registry = loadRegistry(fixture('champs', name));
      assert.ok(!registry.warnings.some((issue) => issue.message.includes('champ inconnu')), name);
    }
  });
});

describe('champ description (#79, ADR-0034)', () => {
  type Case = { id: string; yaml: string | null };
  /** Manifeste de n actions cloud-trigger ; `yaml` = lignes brutes de la description (null : champ omis). */
  function loadDescriptions(cases: Case[]) {
    const lines = ['provider: desc', 'actions:'];
    const descriptionLine: Record<string, number> = {};
    for (const { id, yaml } of cases) {
      lines.push(`  - id: ${id}`, '    label: L', '    runner: cloud-trigger', `    trigger_id: t-${id}`);
      if (yaml !== null) {
        descriptionLine[id] = lines.length + 1;
        lines.push(...yaml.split('\n'));
      }
    }
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-desc-'));
    const file = path.join(dir, 'actions.yaml');
    writeFileSync(file, lines.join('\n') + '\n', 'utf8');
    const registry = loadRegistry(file);
    const action = (id: string) => registry.actions.find((entry) => entry.id === id);
    const issues = (field = 'description') => registry.errors.filter((issue) => issue.field === field);
    return { registry, file, action, descriptionLine, issues };
  }

  it('description valide chargée telle quelle, bords retirés, texte inerte conservé', () => {
    const loaded = loadDescriptions([
      { id: 'simple', yaml: '    description: "Prépare le CR de l\'epic, une phrase."' },
      { id: 'bords', yaml: '    description: "   avec bords   "' },
      { id: 'inerte', yaml: '    description: "<script>alert(1)</script> **gras** [lien](javascript:x)"' },
      { id: 'sans', yaml: null },
    ]);
    assert.deepEqual(loaded.registry.errors, []);
    assert.deepEqual(loaded.registry.warnings, [], 'description est une clé connue');
    assert.equal(loaded.action('simple')?.description, "Prépare le CR de l'epic, une phrase.");
    assert.equal(loaded.action('bords')?.description, 'avec bords');
    assert.equal(loaded.action('inerte')?.description, '<script>alert(1)</script> **gras** [lien](javascript:x)');
  });

  it('description absente : propriété undefined, pas de clé', () => {
    const loaded = loadDescriptions([{ id: 'sans', yaml: null }, { id: 'nulle', yaml: '    description:' }]);
    assert.deepEqual(loaded.registry.errors, []);
    for (const id of ['sans', 'nulle']) {
      const action = loaded.action(id);
      assert.ok(action, id);
      assert.equal(action.description, undefined, id);
      assert.ok(!('description' in action), id);
    }
  });

  it('240 caractères exacts acceptés, 241 refusés avec fichier, ligne et décompte', () => {
    const loaded = loadDescriptions([
      { id: 'limite', yaml: `    description: "${'a'.repeat(240)}"` },
      { id: 'trop-long', yaml: `    description: "${'b'.repeat(241)}"` },
    ]);
    assert.equal(loaded.action('limite')?.description?.length, 240);
    const [issue, ...rest] = loaded.issues();
    assert.deepEqual(rest, []);
    assert.equal(issue.file, loaded.file);
    assert.equal(issue.line, loaded.descriptionLine['trop-long']);
    assert.ok(issue.message.includes('241') && issue.message.includes('240'), issue.message);
    // Non bloquant : l'action est chargée, sans description.
    const action = loaded.action('trop-long');
    assert.ok(action);
    assert.equal(action.description, undefined);
    assert.ok(!('description' in action));
    assert.equal(loaded.registry.errors.length, 1);
  });

  it('la longueur se compte en points de code, pas en unités UTF-16', () => {
    const loaded = loadDescriptions([
      { id: 'emojis-240', yaml: `    description: "${'😀'.repeat(240)}"` },
      { id: 'emojis-241', yaml: `    description: "${'😀'.repeat(241)}"` },
    ]);
    assert.equal(Array.from(loaded.action('emojis-240')?.description ?? '').length, 240);
    assert.equal(loaded.action('emojis-241')?.description, undefined);
    assert.equal(loaded.issues().length, 1);
    assert.ok(loaded.issues()[0].message.includes('241'));
  });

  it('saut de ligne, tabulation, nombre, liste, objet, chaîne vide ou blanche : erreur de champ, action chargée sans description', () => {
    const cases: Case[] = [
      { id: 'multiligne', yaml: '    description: |\n      une\n      deux' },
      { id: 'saut-echappe', yaml: '    description: "une\\ndeux"' },
      { id: 'tabulation', yaml: '    description: "une\\tdeux"' },
      { id: 'separateur', yaml: '    description: "une\\u2028deux"' },
      { id: 'direction-rlo', yaml: '    description: "une\\u202edeux"' },
      { id: 'direction-alm', yaml: '    description: "une\\u061cdeux"' },
      { id: 'nombre', yaml: '    description: 42' },
      { id: 'liste', yaml: '    description: [a, b]' },
      { id: 'objet', yaml: '    description: { a: b }' },
      { id: 'vide', yaml: '    description: ""' },
      { id: 'blanche', yaml: '    description: "   "' },
    ];
    const loaded = loadDescriptions(cases);
    assert.deepEqual(loaded.registry.actions.map((action) => action.id), cases.map((entry) => entry.id), 'toutes les actions restent chargées');
    for (const { id } of cases) {
      const action = loaded.action(id);
      assert.equal(action?.description, undefined, id);
      const issue = loaded.issues().find((candidate) => candidate.line === loaded.descriptionLine[id]);
      assert.ok(issue, `erreur attendue pour ${id} à la ligne ${loaded.descriptionLine[id]}`);
      assert.equal(issue.file, loaded.file, id);
      assert.notEqual(issue.message, '', id);
    }
    assert.equal(loaded.issues().length, cases.length);
    assert.equal(loaded.registry.errors.length, cases.length, 'aucune autre erreur');
    const multiline = loaded.issues().find((issue) => issue.line === loaded.descriptionLine.multiligne);
    assert.ok(multiline?.message.includes('une ligne'), multiline?.message);
  });

  it('une action rejetée pour une autre raison ne laisse pas de diagnostic de description orphelin ; la description d’une action valide vit avec son runner', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-desc-'));
    writeFileSync(path.join(dir, 'run.ps1'), '# x\n', 'utf8');
    writeFileSync(
      path.join(dir, 'actions.yaml'),
      [
        'provider: desc',
        'actions:',
        '  - id: claude-a',
        '    label: A',
        '    runner: claude',
        '    prompt: bonjour',
        '    description: "Décrit une action claude."',
        '  - id: script-a',
        '    label: S',
        '    runner: script',
        '    command: run.ps1',
        '    description: "Décrit une action script."',
        '  - id: rejetee',
        '    label: R',
        '    runner: docker',
        '    description: "x"',
      ].join('\n') + '\n',
      'utf8',
    );
    const registry = loadRegistry(path.join(dir, 'actions.yaml'));
    assert.deepEqual(registry.actions.map((action) => [action.id, action.description]), [
      ['claude-a', 'Décrit une action claude.'],
      ['script-a', 'Décrit une action script.'],
    ]);
    assert.equal(registry.errors.filter((issue) => issue.field === 'description').length, 0);
  });

  it('descriptionProblem : texte d’une ligne de 240 points de code au plus, null si valide', () => {
    assert.equal(descriptionProblem('Une phrase.'), null);
    // Caractères de direction du texte : refusés, au milieu comme aux bords (trim ne les retire pas). Écrits par code de point.
    for (const code of [0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]) {
      const mark = String.fromCodePoint(code);
      for (const text of [`a${mark}b`, `${mark}abc`, `abc${mark}`]) {
        assert.ok(descriptionProblem(text)?.includes('direction'), `U+${code.toString(16)} dans ${text.length} caractères`);
      }
    }
    assert.equal(descriptionProblem('a'.repeat(240)), null);
    assert.equal(descriptionProblem(`  ${'a'.repeat(240)}  `), null, 'les bords ne comptent pas');
    assert.equal(descriptionProblem('😀'.repeat(240)), null);
    assert.ok(descriptionProblem('a'.repeat(241))?.includes('241 caractères, 240 au plus'));
    assert.ok(descriptionProblem('😀'.repeat(241))?.includes('241'));
    for (const bad of ['', '   ', 'a\nb', 'a\r\nb', 'a\tb', 'a\u0000b', 'a\u007fb', 'a\u0085b', 'a\u2028b', 'a\u2029b']) {
      assert.ok(descriptionProblem(bad), JSON.stringify(bad));
    }
    for (const bad of [42, null, undefined, ['a'], { a: 'b' }, true]) assert.ok(descriptionProblem(bad), String(bad));
    assert.equal(MAX_DESCRIPTION_LENGTH, 240);
  });

  it('garde M5 : snapshotAction recopie description telle quelle, sans code de run modifié', () => {
    const loaded = loadDescriptions([{ id: 'decrite', yaml: '    description: "Phrase du fournisseur."' }]);
    const action = loaded.action('decrite');
    assert.ok(action);
    assert.equal(snapshotAction(action, {}).description, 'Phrase du fournisseur.');
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-desc-'));
    writeFileSync(path.join(dir, 'run.ps1'), '# x\n', 'utf8');
    writeFileSync(
      path.join(dir, 'actions.yaml'),
      'provider: d\nactions:\n  - id: c\n    label: C\n    runner: claude\n    prompt: x\n    description: "claude"\n  - id: s\n    label: S\n    runner: script\n    command: run.ps1\n    description: "script"\n',
      'utf8',
    );
    const registry = loadRegistry(path.join(dir, 'actions.yaml'));
    assert.deepEqual(registry.actions.map((entry) => snapshotAction(entry, {}).description), ['claude', 'script']);
  });
});

describe('champ details (#120, ADR-0040)', () => {
  type Case = { id: string; yaml: string | null };
  /** Manifeste de n actions cloud-trigger ; `yaml` = lignes brutes de details (null : champ omis). Ligne du champ notée. */
  function loadDetails(cases: Case[]) {
    const lines = ['provider: details', 'actions:'];
    const detailsLine: Record<string, number> = {};
    for (const { id, yaml } of cases) {
      lines.push(`  - id: ${id}`, '    label: L', '    runner: cloud-trigger', `    trigger_id: t-${id}`);
      if (yaml !== null) {
        detailsLine[id] = lines.length + 1;
        lines.push(...yaml.split('\n'));
      }
    }
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-details-'));
    const file = path.join(dir, 'actions.yaml');
    writeFileSync(file, lines.join('\n') + '\n', 'utf8');
    const registry = loadRegistry(file);
    const action = (id: string) => registry.actions.find((entry) => entry.id === id);
    const issues = () => registry.errors.filter((issue) => issue.field === 'details');
    return { registry, file, action, detailsLine, issues };
  }

  it('details valide : trois clés ou une seule, bords retirés, texte inerte conservé ; clé connue du chargeur', () => {
    const loaded = loadDetails([
      {
        id: 'complet',
        yaml: [
          '    details:',
          '      depart: "Un besoin brut."',
          '      deroule: "  Lit le besoin, pose les questions, rédige.  "',
          '      arrivee: "<b>US</b> au gabarit [lien](javascript:x)"',
        ].join('\n'),
      },
      { id: 'partiel', yaml: '    details:\n      arrivee: "Un CR."' },
      { id: 'sans', yaml: null },
      { id: 'nul', yaml: '    details:' },
    ]);
    assert.deepEqual(loaded.registry.errors, []);
    assert.deepEqual(loaded.registry.warnings, [], 'details est une clé connue');
    assert.deepEqual(loaded.action('complet')?.details, {
      depart: 'Un besoin brut.',
      deroule: 'Lit le besoin, pose les questions, rédige.',
      arrivee: '<b>US</b> au gabarit [lien](javascript:x)',
    });
    assert.deepEqual(loaded.action('partiel')?.details, { arrivee: 'Un CR.' });
    for (const id of ['sans', 'nul']) {
      const action = loaded.action(id);
      assert.ok(action, id);
      assert.ok(!('details' in action), id);
    }
  });

  it('map vide, clé inconnue, valeur trop longue, multiligne, non-texte, pas une map : diagnostic non bloquant, action chargée sans details', () => {
    const cases: Case[] = [
      { id: 'vide', yaml: '    details: {}' },
      { id: 'inconnue', yaml: '    details:\n      depart: "ok"\n      sortie: "x"' },
      { id: 'trop-long', yaml: `    details:\n      deroule: "${'d'.repeat(241)}"` },
      { id: 'multiligne', yaml: '    details:\n      arrivee: |\n        une\n        deux' },
      { id: 'nombre', yaml: '    details:\n      depart: 42' },
      { id: 'valeur-nulle', yaml: '    details:\n      depart:' },
      { id: 'texte', yaml: '    details: "pas une map"' },
      { id: 'liste', yaml: '    details: [depart, arrivee]' },
    ];
    const loaded = loadDetails(cases);
    assert.deepEqual(loaded.registry.actions.map((action) => action.id), cases.map((entry) => entry.id), 'toutes les actions restent chargées');
    for (const { id } of cases) {
      const action = loaded.action(id);
      assert.ok(action, id);
      assert.ok(!('details' in action), `${id} : aucun details, même partiel`);
    }
    assert.equal(loaded.issues().length, cases.length, 'un diagnostic par action fautive');
    assert.equal(loaded.registry.errors.length, cases.length, 'aucune autre erreur');
    for (const issue of loaded.issues()) assert.equal(issue.file, loaded.file);
    const at = (id: string) => loaded.issues().find((issue) => issue.line >= loaded.detailsLine[id] && issue.line <= loaded.detailsLine[id] + 3);
    assert.ok(at('vide')?.message.includes('map vide'), at('vide')?.message);
    assert.equal(at('vide')?.line, loaded.detailsLine.vide);
    assert.ok(at('inconnue')?.message.includes('« sortie »'), at('inconnue')?.message);
    assert.equal(at('inconnue')?.line, loaded.detailsLine.inconnue + 2, 'ligne de la clé fautive');
    assert.ok(at('trop-long')?.message.includes('deroule') && at('trop-long')?.message.includes('241'), at('trop-long')?.message);
    assert.equal(at('trop-long')?.line, loaded.detailsLine['trop-long'] + 1, 'ligne de la valeur fautive');
    assert.ok(at('multiligne')?.message.includes('une ligne'), at('multiligne')?.message);
    assert.ok(at('texte')?.message.includes('map attendue'), at('texte')?.message);
    assert.ok(at('liste')?.message.includes('map attendue'), at('liste')?.message);
  });

  it('deux problèmes dans un même details : deux diagnostics', () => {
    const loaded = loadDetails([{ id: 'double', yaml: '    details:\n      intrus: "x"\n      arrivee: ""' }]);
    assert.equal(loaded.issues().length, 2);
    assert.ok(!('details' in (loaded.action('double') ?? {})));
  });

  it('une action rejetée pour une autre raison ne laisse pas de diagnostic de details orphelin', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-details-'));
    writeFileSync(
      path.join(dir, 'actions.yaml'),
      'provider: d\nactions:\n  - id: rejetee\n    label: R\n    runner: docker\n    details: {}\n',
      'utf8',
    );
    const registry = loadRegistry(path.join(dir, 'actions.yaml'));
    assert.deepEqual(registry.actions, []);
    assert.equal(registry.errors.filter((issue) => issue.field === 'details').length, 0);
  });
});

describe('variable réservée {{now}}', () => {
  it('{{now}} est accepté sans paramètre déclaré, une autre variable inconnue reste refusée', () => {
    const registry = loadRegistry(fixture('champs', 'now.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id), ['now-libre', 'now-argument']);
    const unknown = errorFor(registry.errors, 'prompt', '{{autre}}');
    assert.equal(unknown.line, 22);
  });

  it('un paramètre nommé now est refusé : nom réservé', () => {
    const registry = loadRegistry(fixture('champs', 'now.yaml'));
    const issue = errorFor(registry.errors, 'params.name', 'nom réservé');
    assert.equal(issue.line, 17);
    assert.equal(registry.errors.length, 2);
  });
});

describe('noms réservés par le CLI (03-03)', () => {
  const write = (content: string) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-cli-flags-'));
    const file = path.join(dir, 'actions.yaml');
    writeFileSync(file, content, 'utf8');
    return loadRegistry(file);
  };

  it('detach et registry sont refusés comme noms de paramètre ; replay-of par le motif', () => {
    const registry = write([
      'actions:',
      '  - { id: a, label: A, runner: claude, prompt: P, params: [{ name: detach }] }',
      '  - { id: b, label: B, runner: claude, prompt: P, params: [{ name: registry }] }',
      '  - { id: c, label: C, runner: claude, prompt: P, params: [{ name: replay-of }] }',
      '  - { id: d, label: D, runner: claude, prompt: P, params: [{ name: detach_ok }] }',
    ].join('\n'));
    assert.equal(errorFor(registry.errors, 'params.name', 'nom réservé par le CLI (--detach)').line, 2);
    assert.equal(errorFor(registry.errors, 'params.name', 'nom réservé par le CLI (--registry)').line, 3);
    assert.equal(errorFor(registry.errors, 'params.name', 'lettres, chiffres et _').line, 4);
    assert.deepEqual(registry.actions.map((action) => action.id), ['d']);
  });

  it('modele est refusé comme nom de paramètre : réservé au choix du modèle (#81)', () => {
    const registry = write([
      'actions:',
      '  - { id: a, label: A, runner: claude, prompt: P, params: [{ name: modele }] }',
    ].join('\n'));
    assert.equal(errorFor(registry.errors, 'params.name', 'nom réservé par le CLI (--modele)').line, 2);
    assert.deepEqual(registry.actions, []);
  });

  it('{{registry}} dans une consigne reste une erreur ; une clé resume: est ignorée (champ inconnu)', () => {
    const registry = write([
      'actions:',
      '  - { id: a, label: A, runner: claude, prompt: "Voir {{registry}}" }',
      '  - { id: b, label: B, runner: claude, prompt: "Bonjour", resume: 0f8e2c1a-1111-4222-8333-444455556666 }',
    ].join('\n'));
    errorFor(registry.errors, 'prompt', '{{registry}}');
    const b = registry.actions.find((action) => action.id === 'b');
    assert.ok(b);
    assert.equal('resume' in b, false);
    assert.ok(registry.warnings.some((issue) => issue.field === 'resume' && issue.message.includes('champ inconnu')));
  });
});

describe('mode skill, add_dirs et pattern (03-05)', () => {
  /** Manifeste écrit dans un dossier temporaire, avec les fichiers voisins donnés ; rend le registre et le dossier. */
  const load = (lines: string[], files: Record<string, string> = {}) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-skill-load-'));
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), content, 'utf8');
    }
    const file = path.join(dir, 'actions.yaml');
    writeFileSync(file, lines.join('\n') + '\n', 'utf8');
    return { registry: loadRegistry(file), dir, file };
  };
  const claude = (id: string, ...rest: string[]) => [`  - id: ${id}`, `    label: ${id}`, '    runner: claude', ...rest.map((line) => `    ${line}`)];

  it('agent (ADR-0021) : fiche du cwd chargée ; nom invalide, fiche absente ou nommée autrement → erreur avec ligne', () => {
    const fiche = (name: string) => `---\nname: ${name}\ntools: Read, Skill\nmodel: sonnet\n---\nCorps`;
    const { registry } = load([
      'actions:',
      ...claude('ok', 'skill: product-release', 'agent: product-agent-delivery', 'mcp: claudeai'),
      ...claude('majuscule', 'prompt: x', 'agent: Product'),
      ...claude('absente', 'prompt: x', 'agent: product-agent-inconnu'),
      ...claude('autre-nom', 'prompt: x', 'agent: product-agent-alias'),
    ], {
      '.claude/agents/product-agent-delivery.md': fiche('product-agent-delivery'),
      '.claude/agents/product-agent-alias.md': fiche('product-agent-strategie'),
    });
    assert.deepEqual(registry.warnings, []);
    const ok = registry.actions.find((action) => action.id === 'ok');
    assert.ok(ok?.runner === 'claude');
    assert.equal(ok.agent, 'product-agent-delivery');
    assert.equal(ok.mcp, 'claudeai');
    assert.equal(errorFor(registry.errors, 'agent', 'invalide').line, 12);
    errorFor(registry.errors, 'agent', 'introuvable');
    errorFor(registry.errors, 'agent', 'product-agent-strategie');
    assert.deepEqual(registry.actions.map((action) => action.id), ['ok']);
  });

  it('hooks (ADR-0033) : keep ou none ; absent : non renseigné ; autre valeur → erreur avec ligne', () => {
    const { registry } = load([
      'actions:',
      ...claude('garde', 'prompt: x', 'hooks: keep'),
      ...claude('coupe', 'prompt: x', 'hooks: none'),
      ...claude('defaut', 'prompt: x'),
      ...claude('faux', 'prompt: x', 'hooks: tout'),
    ]);
    const byId = (id: string) => registry.actions.find((action) => action.id === id);
    const garde = byId('garde');
    assert.ok(garde?.runner === 'claude');
    assert.equal(garde.hooks, 'keep');
    const coupe = byId('coupe');
    assert.ok(coupe?.runner === 'claude');
    assert.equal(coupe.hooks, 'none');
    const defaut = byId('defaut');
    assert.ok(defaut?.runner === 'claude');
    assert.equal(defaut.hooks, undefined);
    errorFor(registry.errors, 'hooks', 'tout');
    assert.equal(byId('faux'), undefined);
  });

  it('skill, skill_file, skill_args, add_dirs et pattern valides : champs chargés, chemins résolus', () => {
    const { registry, dir } = load([
      'actions:',
      ...claude('nomme', 'skill: product-spec', 'skill_args: "{{ticket}} {{now}}"', 'add_dirs: [docs, "{{ dossier }}"]', 'params:',
        '  - { name: ticket, required: true, pattern: "[A-Z]+-[0-9]+" }',
        '  - { name: note, type: text, default: abc, pattern: "[a-z]*" }',
        '  - { name: dossier, type: path }'),
      ...claude('plugin', 'skill: specs-reader:specs-reader'),
      ...claude('fichier', 'skill_file: skills/revue/SKILL.md', 'skill_args: fixe'),
      ...claude('classique', 'prompt: Bonjour', 'add_dirs: [docs]'),
    ], { 'skills/revue/SKILL.md': '---\nname: revue\n---\nCorps {{libre}}' });
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    const [nomme, plugin, fichier, classique] = registry.actions;
    assert.ok(nomme.runner === 'claude' && plugin.runner === 'claude' && fichier.runner === 'claude' && classique.runner === 'claude');
    assert.equal(nomme.skill, 'product-spec');
    assert.equal(nomme.skillArgs, '{{ticket}} {{now}}');
    assert.deepEqual(nomme.addDirs, [path.join(dir, 'docs'), '{{dossier}}']);
    assert.equal(nomme.prompt, undefined);
    assert.deepEqual(nomme.params, [
      { name: 'ticket', type: 'string', required: true, pattern: '[A-Z]+-[0-9]+' },
      { name: 'note', type: 'text', required: false, default: 'abc', pattern: '[a-z]*' },
      { name: 'dossier', type: 'path', required: false },
    ]);
    assert.equal(plugin.skill, 'specs-reader:specs-reader');
    assert.equal(plugin.addDirs, undefined);
    assert.equal(fichier.skillFile, path.join(dir, 'skills', 'revue', 'SKILL.md'));
    assert.equal(fichier.skill, undefined);
    assert.equal(fichier.skillArgs, 'fixe');
    assert.deepEqual(classique.addDirs, [path.join(dir, 'docs')]);
    // skill_file : signé et surveillé comme un prompt_file, compté comme déclaré.
    const skillFile = path.join(dir, 'skills', 'revue', 'SKILL.md');
    assert.equal(registry.files?.find((entry) => entry.path === skillFile)?.signature.state, 'file');
    assert.deepEqual(registry.promptRefs?.map((ref) => [ref.path, ref.valid]), [[skillFile, true]]);
  });

  it('nom de skill invalide, skill_file introuvable : erreur avec la ligne, fichier absent surveillé', () => {
    const { registry, dir } = load([
      'actions:',
      ...claude('espace', 'skill: Product Spec'),
      ...claude('chemin', 'skill: ../autre'),
      ...claude('option', 'skill: "--dangerously-skip-permissions"'),
      ...claude('double', 'skill: "a:b:c"'),
      ...claude('absent', 'skill_file: skills/absent/SKILL.md'),
      ...claude('bon', 'skill: bon_skill-2'),
    ]);
    assert.deepEqual(registry.actions.map((action) => action.id), ['bon']);
    assert.deepEqual(registry.errors.filter((issue) => issue.field === 'skill').map((issue) => issue.line), [5, 9, 13, 17]);
    assert.equal(errorFor(registry.errors, 'skill', 'Product Spec').line, 5);
    assert.equal(errorFor(registry.errors, 'skill_file', 'introuvable').line, 21);
    const absent = path.join(dir, 'skills', 'absent', 'SKILL.md');
    assert.deepEqual(registry.files?.find((entry) => entry.path === absent)?.signature, { state: 'absent' });
    assert.equal(registry.promptRefs?.find((ref) => ref.path === absent)?.valid, false);
  });

  it('exactement un de prompt, prompt_file, skill, skill_file', () => {
    const { registry } = load([
      'actions:',
      ...claude('aucun'),
      ...claude('prompt-et-skill', 'prompt: x', 'skill: a'),
      ...claude('skill-et-fichier', 'skill: a', 'skill_file: SKILL.md'),
      ...claude('fichier-et-prompt-file', 'prompt_file: p.md', 'skill_file: SKILL.md'),
      ...claude('seul', 'skill: a'),
    ], { 'SKILL.md': 'x', 'p.md': 'x' });
    assert.deepEqual(registry.actions.map((action) => action.id), ['seul']);
    const exclusive = registry.errors.filter((issue) => issue.field === 'prompt');
    assert.deepEqual(exclusive.map((issue) => issue.line), [2, 5, 10, 15]);
    for (const issue of exclusive) assert.equal(issue.message, 'déclarer exactement un de prompt, prompt_file, skill ou skill_file');
  });

  it('skill_args : seulement en mode skill, placeholders vérifiés', () => {
    const { registry } = load([
      'actions:',
      ...claude('sans-skill', 'prompt: x', 'skill_args: "a b"'),
      ...claude('inconnu', 'skill: a', 'skill_args: "{{absent}}"'),
      ...claude('vide', 'skill: a', 'skill_args: ""'),
    ]);
    assert.deepEqual(registry.actions, []);
    assert.equal(errorFor(registry.errors, 'skill_args', 'permis seulement avec skill ou skill_file').line, 6);
    assert.equal(errorFor(registry.errors, 'skill_args', '{{absent}}').line, 11);
    assert.equal(errorFor(registry.errors, 'skill_args', 'non vide').line, 16);
  });

  it('proposable_tools valide : noms MCP complets chargés, vide ou absent → aucun champ', () => {
    const { registry } = load([
      'actions:',
      ...claude('propose', 'prompt: x', 'proposable_tools:', '  - mcp__claude_ai_Atlassian_MCP__editJiraIssue', '  - mcp__serveur__outil.v2-b'),
      ...claude('vide', 'prompt: x', 'proposable_tools: []'),
      ...claude('sans', 'prompt: x'),
    ]);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    const [propose, vide, sans] = registry.actions;
    assert.ok(propose.runner === 'claude' && vide.runner === 'claude' && sans.runner === 'claude');
    assert.deepEqual(propose.proposableTools, ['mcp__claude_ai_Atlassian_MCP__editJiraIssue', 'mcp__serveur__outil.v2-b']);
    assert.equal(vide.proposableTools, undefined);
    assert.equal(sans.proposableTools, undefined);
  });

  it('proposable_tools : entrée hors grammaire, 21 entrées, doublon, mauvais type → erreur avec ligne, action ignorée', () => {
    const many = Array.from({ length: 21 }, (_, i) => `  - mcp__s__o${i}`);
    const twenty = Array.from({ length: 20 }, (_, i) => `  - mcp__s__o${i}`);
    const { registry } = load([
      'actions:',
      ...claude('bash', 'prompt: x', 'proposable_tools:', '  - "Bash(*)"'),
      ...claude('joker', 'prompt: x', 'proposable_tools:', '  - "mcp__x__*"'),
      ...claude('espace', 'prompt: x', 'proposable_tools:', '  - "mcp__x__a b"'),
      ...claude('natif', 'prompt: x', 'proposable_tools:', '  - Read'),
      ...claude('trop', 'prompt: x', 'proposable_tools:', ...many),
      ...claude('vingt', 'prompt: x', 'proposable_tools:', ...twenty),
      ...claude('doublon', 'prompt: x', 'proposable_tools:', '  - mcp__s__a', '  - mcp__s__a'),
      ...claude('scalaire', 'prompt: x', 'proposable_tools: mcp__s__a'),
      ...claude('objet', 'prompt: x', 'proposable_tools:', '  - { outil: mcp__s__a }'),
    ]);
    assert.deepEqual(registry.actions.map((action) => action.id), ['vingt']);
    const issues = registry.errors.filter((issue) => issue.field === 'proposable_tools');
    assert.equal(issues.length, 8);
    assert.equal(errorFor(registry.errors, 'proposable_tools', 'Bash(*)').line, 7);
    assert.equal(errorFor(registry.errors, 'proposable_tools', 'mcp__x__*').line, 13);
    assert.equal(errorFor(registry.errors, 'proposable_tools', 'mcp__x__a b').line, 19);
    errorFor(registry.errors, 'proposable_tools', 'Read');
    errorFor(registry.errors, 'proposable_tools', '21 entrées, 20 au plus');
    errorFor(registry.errors, 'proposable_tools', 'en double');
    errorFor(registry.errors, 'proposable_tools', 'doit être une liste');
    errorFor(registry.errors, 'proposable_tools', 'doit être un texte');
  });

  it('proposable_tools sur une action script : avertissement champ inconnu, rien de chargé', () => {
    const { registry } = load([
      'actions:',
      '  - id: s',
      '    label: s',
      '    runner: script',
      '    command: run.ps1',
      '    proposable_tools: [mcp__s__a]',
    ], { 'run.ps1': 'x' });
    assert.deepEqual(registry.errors, []);
    assert.ok(registry.warnings.some((issue) => issue.field === 'proposable_tools' && /champ inconnu/.test(issue.message)), JSON.stringify(registry.warnings));
    assert.equal('proposableTools' in registry.actions[0], false);
  });

  it('add_dirs : mélange, paramètre non path ou non déclaré, entrée vide, non-liste, racine de volume → erreurs avec ligne', () => {
    const volume = path.parse(tmpdir()).root;
    const { registry } = load([
      'actions:',
      ...claude('melange', 'prompt: x', 'params: [{ name: d, type: path }]', 'add_dirs:', '  - "{{d}}/sous"'),
      ...claude('prefixe', 'prompt: x', 'params: [{ name: d, type: path }]', 'add_dirs:', '  - "C:/base/{{d}}"'),
      ...claude('non-path', 'prompt: x', 'params: [{ name: s }]', 'add_dirs:', '  - "{{s}}"'),
      ...claude('non-declare', 'prompt: x', 'add_dirs:', '  - "{{absent}}"'),
      ...claude('reserve', 'prompt: x', 'add_dirs:', '  - "{{now}}"'),
      ...claude('vide', 'prompt: x', 'add_dirs:', '  - ""'),
      ...claude('scalaire', 'prompt: x', 'add_dirs: docs'),
      ...claude('objet', 'prompt: x', 'add_dirs:', '  - { dir: docs }'),
      ...claude('racine', 'prompt: x', 'add_dirs:', `  - ${JSON.stringify(volume)}`),
      ...claude('accolades', 'prompt: x', 'add_dirs:', '  - "docs/{{"'),
      ...claude('bon', 'prompt: x', 'params: [{ name: d, type: path }]', 'add_dirs:', '  - "{{d}}"', '  - ../voisin'),
    ]);
    assert.deepEqual(registry.actions.map((action) => action.id), ['bon']);
    const lines = registry.errors.filter((issue) => issue.field === 'add_dirs').map((issue) => issue.line);
    assert.deepEqual(lines, [8, 15, 22, 28, 34, 40, 45, 51, 57, 63]);
    assert.equal(errorFor(registry.errors, 'add_dirs', 'jamais un mélange').line, 8);
    assert.equal(errorFor(registry.errors, 'add_dirs', 'type path').line, 22);
    assert.equal(errorFor(registry.errors, 'add_dirs', '{{absent}} ne correspond à aucun paramètre').line, 28);
    assert.equal(errorFor(registry.errors, 'add_dirs', '{{now}} ne correspond à aucun paramètre').line, 34);
    assert.equal(errorFor(registry.errors, 'add_dirs', 'entrée vide').line, 40);
    assert.equal(errorFor(registry.errors, 'add_dirs', 'doit être une liste').line, 45);
    assert.equal(errorFor(registry.errors, 'add_dirs', 'racine de volume').line, 57);
  });

  it('add_dirs sur une action script : champ inconnu, ignoré', () => {
    const { registry } = load([
      'actions:',
      `  - { id: s, label: S, runner: script, command: ${JSON.stringify(process.execPath)}, add_dirs: [docs], skill: a }`,
    ]);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings.map((issue) => issue.field).sort(), ['add_dirs', 'skill']);
    assert.equal('addDirs' in registry.actions[0]!, false);
  });

  it('pattern : valide ; regex invalide, trop long, défaut hors motif, type path, non texte → erreurs avec ligne', () => {
    const { registry } = load([
      'actions:',
      ...claude('regex', 'prompt: x', 'params:', '  - name: a', '    pattern: "[a-z"'),
      ...claude('long', 'prompt: x', 'params:', '  - name: a', `    pattern: "${'a'.repeat(201)}"`),
      ...claude('defaut', 'prompt: x', 'params:', '  - name: a', '    pattern: "[0-9]+"', '    default: abc'),
      ...claude('chemin', 'prompt: x', 'params:', '  - name: a', '    type: path', '    pattern: ".*"'),
      ...claude('nombre', 'prompt: x', 'params:', '  - name: a', '    pattern: 12'),
      ...claude('partiel', 'prompt: x', 'params:', '  - name: a', '    pattern: "[0-9]+"', '    default: 12a'),
      ...claude('bon', 'prompt: x', 'params:', '  - name: a', `    pattern: "${'a'.repeat(189)}|IDT-[0-9]+"`, '    default: IDT-7',
        '  - { name: b, type: text, pattern: "\\\\p{Lu}+", default: "" }'),
    ]);
    assert.deepEqual(registry.actions.map((action) => action.id), ['bon']);
    assert.equal(errorFor(registry.errors, 'params.pattern', 'expression régulière invalide').line, 8);
    assert.equal(errorFor(registry.errors, 'params.pattern', '201 caractères, 200 au plus').line, 15);
    assert.equal(errorFor(registry.errors, 'params.default', '« abc » ne respecte pas le motif [0-9]+').line, 23);
    assert.equal(errorFor(registry.errors, 'params.pattern', 'string et text').line, 31);
    assert.equal(errorFor(registry.errors, 'params.pattern', 'texte non vide').line, 38);
    assert.equal(errorFor(registry.errors, 'params.default', '« 12a » ne respecte pas le motif').line, 46, 'la valeur entière doit correspondre');
    const bon = registry.actions[0]!;
    assert.equal(bon.params[0]!.pattern!.length, 200, '200 caractères acceptés');
    assert.equal(bon.params[1]!.pattern, '\\p{Lu}+', 'drapeau u : classes Unicode');
    assert.equal(registry.errors.length, 6);
  });

  it('from_subject (#119) : jira accepté sur string et text ; autre valeur, type path ou questions → erreurs avec ligne', () => {
    const { registry } = load([
      'actions:',
      ...claude('inconnue', 'prompt: x', 'params:', '  - name: a', '    from_subject: titre'),
      ...claude('chemin', 'prompt: x', 'params:', '  - name: a', '    type: path', '    from_subject: jira'),
      ...claude('bon', 'prompt: x', 'params:', '  - { name: cle, from_subject: jira, pattern: "IDT-[0-9]+" }',
        '  - { name: note, type: text, from_subject: jira }', '  - { name: libre }'),
    ]);
    assert.deepEqual(registry.actions.map((action) => action.id), ['bon']);
    assert.equal(errorFor(registry.errors, 'params.from_subject', 'valeur attendue : jira').line, 8);
    assert.equal(errorFor(registry.errors, 'params.from_subject', 'string et text').line, 16);
    assert.deepEqual(registry.actions[0]!.params, [
      { name: 'cle', type: 'string', required: false, pattern: 'IDT-[0-9]+', fromSubject: 'jira' },
      { name: 'note', type: 'text', required: false, fromSubject: 'jira' },
      { name: 'libre', type: 'string', required: false },
    ]);
    assert.equal(registry.errors.length, 2);
  });

  it('pattern qui sort de son groupe (revue) : « [0-9]+)|(?:.* » refusé au chargement, jamais compilé en alternative', () => {
    const escaping = '[0-9]+)|(?:.*';
    assert.throws(() => paramPatternRegExp(escaping), SyntaxError);
    assert.equal(paramPatternRegExp('[0-9]+').test('12a'), false);
    const { registry } = load(['actions:', ...claude('evade', 'prompt: x', 'params:', '  - name: a', `    pattern: ${JSON.stringify(escaping)}`)]);
    assert.deepEqual(registry.actions, []);
    assert.equal(errorFor(registry.errors, 'params.pattern', 'expression régulière invalide').line, 8);
  });

  it('add_dirs : préfixes d’appareil (\\\\?\\, \\\\.\\, //?/, //./) refusés avec leur ligne, dont le partage administratif', () => {
    const entries = ['\\\\?\\UNC\\localhost\\C$', '\\\\?\\C:\\', '\\\\.\\C:', '//?/UNC/localhost/C$', '//./C:/'];
    const { registry } = load(['actions:', ...entries.flatMap((entry, index) => claude(`a${index}`, 'prompt: x', 'add_dirs:', `  - ${JSON.stringify(entry)}`))]);
    assert.deepEqual(registry.actions, []);
    const issues = registry.errors.filter((issue) => issue.field === 'add_dirs');
    assert.equal(issues.length, entries.length);
    for (const issue of issues) assert.match(issue.message, /préfixe de chemin d’appareil/);
  });

  it('default relatif d’un paramètre path (revue) : résolu depuis le dossier du manifeste, au chargement et au lancement', () => {
    const { registry, dir } = load([
      'actions:',
      ...claude('voisin', 'prompt: x', 'params:', '  - { name: dossier, type: path, default: ../code }', '  - { name: vide, type: path, default: "" }',
        '  - { name: texte, default: ../code }', 'add_dirs: ["{{dossier}}"]'),
      ...claude('local', 'prompt: x', 'params:', '  - { name: dossier, type: path, default: code }', 'add_dirs: ["{{dossier}}"]'),
    ], { 'code/x.txt': 'x' });
    assert.deepEqual(registry.errors, []);
    const [voisin, local] = registry.actions;
    assert.deepEqual(voisin.params.map((param) => param.default), [path.resolve(dir, '../code'), '', '../code'], 'seul un path non vide est résolu');
    assert.equal(local.params[0]!.default, path.join(dir, 'code'));
    // Lancement sans --dossier : le défaut absolu passe les contrôles d'add_dirs (il échouait « chemin non absolu »).
    const resolved = resolveParams(local, {}, tmpdir());
    assert.ok('values' in resolved);
    const snapshot = snapshotAction(local, resolved.values) as ClaudeSnapshot;
    assert.deepEqual(snapshot.addDirs, [path.join(dir, 'code')]);
  });

  it('le registre de test du mode skill se charge sans erreur', () => {
    const registry = loadRegistry(path.join(import.meta.dirname, 'fixtures', 'skill', 'actions.yaml'));
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    assert.deepEqual(registry.actions.map((action) => action.id), ['skill-nomme', 'skill-fichier', 'skill-nu', 'classique']);
  });
});

describe('manifeste brief-matinal', () => {
  it("se charge seul sans erreur ni avertissement, avec la lecture d'état en lecture seule", () => {
    const registry = loadRegistry(path.join(import.meta.dirname, '..', 'providers', 'brief-matinal', 'actions.yaml'));
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    const cloud = registry.actions.find((action) => action.id === 'brief-matinal');
    assert.equal(cloud?.runner, 'cloud-trigger');
    assert.ok(cloud?.url?.startsWith('https://'));
    assert.ok(cloud?.schedule);
    const etat = registry.actions.find((action) => action.id === 'brief-etat');
    assert.equal(etat?.stateOf, 'brief-matinal');
    assert.deepEqual(etat?.allowedTools, ['ArtifactData']);
    assert.equal(etat?.model, 'haiku');
    assert.equal(etat?.timeoutMs, 120_000);
  });
});

describe('signatures, références et drift (03-04)', () => {
  const tree = (files: Record<string, string>) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-live-load-'));
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), content, 'utf8');
    }
    return dir;
  };
  const sigOf = (registry: ReturnType<typeof loadRegistry>, file: string) =>
    registry.files?.find((entry) => entry.path.toLowerCase() === file.toLowerCase())?.signature;

  it('signe racine, inclus (même introuvable), prompt_file (même introuvable) et command, avant lecture', () => {
    const dir = tree({
      'actions.yaml': 'include: [inclus.yaml, absent.yaml]\nactions:\n  - { id: a, label: A, runner: claude, prompt_file: consigne.md }\n  - { id: b, label: B, runner: claude, prompt_file: manquante.md }\n',
      'inclus.yaml': `actions:\n  - { id: s, label: S, runner: script, command: ${JSON.stringify(process.execPath)} }\n`,
      'consigne.md': 'Bonjour',
    });
    const registry = loadRegistry(path.join(dir, 'actions.yaml'));
    assert.equal(sigOf(registry, path.join(dir, 'actions.yaml'))?.state, 'file');
    assert.equal(sigOf(registry, path.join(dir, 'inclus.yaml'))?.state, 'file');
    assert.deepEqual(sigOf(registry, path.join(dir, 'absent.yaml')), { state: 'absent' });
    assert.equal(sigOf(registry, path.join(dir, 'consigne.md'))?.state, 'file');
    assert.deepEqual(sigOf(registry, path.join(dir, 'manquante.md')), { state: 'absent' });
    assert.equal(sigOf(registry, process.execPath)?.state, 'file');
    const signature = sigOf(registry, path.join(dir, 'consigne.md'));
    assert.ok(signature?.state === 'file' && signature.ino !== '' && signature.size === 7);
    assert.ok(typeof registry.statAt === 'number');
    assert.equal(registry.fileErrors, 1);
  });

  it('références : prompt_file de chaque action, valid seulement si l’action est chargée (doublon d’id compris)', () => {
    const dir = tree({
      'actions.yaml': [
        'actions:',
        '  - { id: a, label: A, runner: claude, prompt_file: ok.md }',
        '  - { id: b, label: B, runner: claude, prompt_file: casse.md }',
        '  - { id: a, label: A2, runner: claude, prompt_file: double.md }',
        '  - { id: c, label: C, runner: claude, prompt_file: absente.md }',
      ].join('\n'),
      'ok.md': 'x', 'casse.md': 'x {{inconnu}}', 'double.md': 'x',
    });
    const registry = loadRegistry(path.join(dir, 'actions.yaml'));
    const refs = Object.fromEntries((registry.promptRefs ?? []).map((ref) => [path.basename(ref.path), ref]));
    assert.equal(refs['ok.md']!.valid, true);
    assert.equal(refs['casse.md']!.valid, false);
    assert.equal(refs['double.md']!.valid, false);
    assert.equal(refs['absente.md']!.valid, false);
    assert.equal(refs['casse.md']!.source.line, 3);
  });

  it('EBUSY sur un stat ou une lecture : erreur visible, aucune exception, les autres actions restent', () => {
    const dir = tree({
      'actions.yaml': 'include: [tenu.yaml]\nactions:\n  - { id: a, label: A, runner: claude, prompt_file: p.md }\n  - { id: b, label: B, runner: claude, prompt: Bonjour }\n',
      'tenu.yaml': 'actions: []\n', 'p.md': 'x',
    });
    const busy = (target: string) => Object.assign(new Error(`EBUSY: ${target}`), { code: 'EBUSY' });
    const stat = (file: string) => {
      if (file.endsWith('tenu.yaml')) throw busy(file);
      return statSync(file, { bigint: true });
    };
    const read = (file: string) => {
      if (file.endsWith('p.md')) throw busy(file);
      return readFileSync(file, 'utf8');
    };
    const registry = loadRegistry(path.join(dir, 'actions.yaml'), { stat, read });
    assert.deepEqual(registry.actions.map((action) => action.id), ['b']);
    assert.ok(registry.errors.some((issue) => /lecture impossible de .*tenu\.yaml : EBUSY/.test(issue.message)));
    assert.ok(registry.errors.some((issue) => issue.field === 'prompt_file' && /EBUSY/.test(issue.message)));
  });

  it('drift : racine seulement, motifs et dossiers dangereux refusés sans toucher aux actions', () => {
    const dir = tree({
      'actions.yaml': [
        'include: [inclus.yaml]',
        'drift:',
        '  - { dir: consignes, glob: "**/*.md", ignore: ["_*.md"] }',
        '  - { dir: autres, glob: "../*.md" }',
        '  - { dir: autres, glob: "C:/x/*.md" }',
        '  - { dir: autres, glob: "*.md", ignore: ["/abs/*.md"] }',
        '  - { dir: "//serveur/partage", glob: "*.md" }',
        '  - { glob: "*.md" }',
        'actions:',
        '  - { id: a, label: A, runner: claude, prompt: Bonjour }',
      ].join('\n'),
      'inclus.yaml': 'drift:\n  - { dir: x, glob: "*.md" }\n',
    });
    const registry = loadRegistry(path.join(dir, 'actions.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id), ['a']);
    assert.equal(registry.drift?.length, 1);
    assert.equal(registry.drift![0]!.dir, path.join(dir, 'consignes'));
    assert.deepEqual(registry.drift![0]!.ignore, ['_*.md']);
    const fields = registry.errors.map((issue) => issue.field);
    for (const field of ['drift.1.glob', 'drift.2.glob', 'drift.3.ignore', 'drift.4.dir', 'drift.5.dir']) assert.ok(fields.includes(field), field);
    assert.ok(registry.warnings.some((issue) => issue.field === 'drift' && /hors d'actions.yaml racine/.test(issue.message)));
    const root = loadRegistry(tree({ 'actions.yaml': 'drift:\n  - { dir: "C:/", glob: "*.md" }\n' }).concat('', path.sep, 'actions.yaml'));
    assert.ok(root.errors.some((issue) => issue.field === 'drift.0.dir'));
  });
});

describe('champ fournit (ADR-0030)', () => {
  const registry = loadRegistry(fixture('todo', 'fournit.yaml'));
  const byId = (id: string) => registry.actions.find((action) => action.id === id);

  it('fournit: todo est porté par l’action claude, rien sur les autres', () => {
    assert.equal(byId('todo-ok')?.runner === 'claude' && (byId('todo-ok') as { provides?: string }).provides, 'todo');
    assert.equal('provides' in (byId('sans-fournit') as object), false);
    assert.equal('provides' in (byId('todo-defaut') as object), false);
  });

  it('une seconde action fournit: todo est écartée avec « déjà fourni par <id> en fichier:ligne », la première reste', () => {
    assert.equal(byId('todo-deuxieme'), undefined);
    const issue = registry.errors.find((item) => item.message.includes('déjà fourni par todo-ok'));
    assert.ok(issue, 'erreur de doublon');
    assert.ok(issue.message.includes('fournit.yaml:3'));
    assert.equal(issue.field, 'fournit');
    assert.equal(issue.line, 12);
  });

  it('runner non claude, valeur inconnue et paramètre requis sans défaut sont des erreurs ; l’action est écartée', () => {
    for (const id of ['todo-script', 'todo-inconnu', 'todo-parametre']) assert.equal(byId(id), undefined, id);
    const messages = registry.errors.filter((item) => item.field === 'fournit').map((item) => item.message);
    assert.ok(messages.some((m) => m.includes('action claude')));
    assert.ok(messages.some((m) => m.includes('« jira » inconnue')));
    assert.ok(messages.some((m) => m.includes('« dossier » est requis')));
    assert.equal(messages.length, 4);
  });

  it('un paramètre avec défaut reste permis', () => {
    assert.ok(byId('todo-defaut'));
  });
});
