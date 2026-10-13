#!/usr/bin/env node
// Point d'entrée du CLI agenticos.

import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadRegistry } from './registry/load.ts';
import type { RegistryIssue } from './registry/schema.ts';

const USAGE = `Usage : agenticos <commande> [options]

Commandes :
  actions     Liste les actions du registre et ses erreurs
              --json               sortie JSON brute
              --registry <fichier> autre registre que actions.yaml d'AgenticOS

Options :
  -h, --help  Affiche cette aide`;

/** actions.yaml à la racine d'AgenticOS, déduit de l'emplacement du code et non du dossier courant. */
const DEFAULT_REGISTRY = path.resolve(import.meta.dirname, '..', 'actions.yaml');

function formatIssue(issue: RegistryIssue): string {
  const location = issue.line > 0 ? `${issue.file}:${issue.line}` : issue.file;
  return `${location}${issue.field ? ` ${issue.field}` : ''} — ${issue.message}`;
}

function commandActions(args: string[]): number {
  const { values } = parseArgs({
    args,
    options: {
      json: { type: 'boolean', default: false },
      registry: { type: 'string' },
    },
  });
  const registry = loadRegistry(values.registry ? path.resolve(values.registry) : DEFAULT_REGISTRY);

  if (values.json) {
    process.stdout.write(JSON.stringify(registry, null, 2) + '\n');
    return registry.errors.length > 0 ? 1 : 0;
  }

  const rows = registry.actions.map((action) => [action.id, action.label, action.runner, action.provider]);
  const header = ['ID', 'LIBELLÉ', 'RUNNER', 'FOURNISSEUR'];
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => row[column].length)));
  const line = (cells: string[]) => cells.map((cell, column) => cell.padEnd(widths[column])).join('  ').trimEnd();
  console.log(line(header));
  for (const row of rows) console.log(line(row));
  if (rows.length === 0) console.log('(aucune action)');

  if (registry.errors.length > 0) {
    console.error(`\n${registry.errors.length} erreur(s) :`);
    for (const issue of registry.errors) console.error(`  ${formatIssue(issue)}`);
  }
  if (registry.warnings.length > 0) {
    console.error(`\n${registry.warnings.length} avertissement(s) :`);
    for (const issue of registry.warnings) console.error(`  ${formatIssue(issue)}`);
  }
  return registry.errors.length > 0 ? 1 : 0;
}

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  if (command === '-h' || command === '--help') {
    console.log(USAGE);
    return 0;
  }
  try {
    switch (command) {
      case 'actions':
        return commandActions(rest);
      default:
        console.error(command ? `Commande inconnue : ${command}\n` : '');
        console.error(USAGE);
        return 2;
    }
  } catch (error) {
    // Erreur d'usage levée par parseArgs (option inconnue, valeur manquante).
    if ((error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) {
      console.error(`${(error as Error).message}\n\n${USAGE}`);
      return 2;
    }
    throw error;
  }
}

process.exitCode = main(process.argv.slice(2));
