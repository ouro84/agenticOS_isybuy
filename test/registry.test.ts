import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { parseDuration } from '../src/registry/duration.ts';
import { loadRegistry } from '../src/registry/load.ts';
import type { RegistryIssue } from '../src/registry/schema.ts';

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
