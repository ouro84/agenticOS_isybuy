#!/usr/bin/env node
// Point d'entrée du CLI agenticos.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadRegistry } from './registry/load.ts';
import type { RegistryIssue } from './registry/schema.ts';
import { launchRun } from './runs/launch.ts';
import { resolveParams } from './runs/params.ts';
import type { ParamValues } from './runs/params.ts';
import { isFinal } from './runs/status.ts';
import { isForeignHost, isRunIdShape, markOrphan, requestStop, runPath } from './runs/store.ts';
import { runWorker } from './runs/worker.ts';
import { DEFAULT_PORT, ServeError, startServer, untilSignal } from './server/serve.ts';

const USAGE = `Usage : agenticos <commande> [options]

Commandes :
  actions     Liste les actions du registre et ses erreurs
              --json               sortie JSON brute
              --registry <fichier> autre registre que actions.yaml d'AgenticOS
  run <action> [--<paramètre> <valeur>]...
              Lance l'action et attend sa fin ; au-delà de 3 runs simultanés,
              le run attend sa place en file. Codes : 0 OK, 1 échec technique
              (ou file d'attente occupée), 2 erreur d'usage, 3 verdict non OK,
              4 doublon (même action, mêmes paramètres déjà en cours : aucun run créé)
              --detach             rend la main dès le run lancé (0, même en file)
              --registry <fichier> autre registre
  show <id>   Affiche l'état et le compte rendu d'un run
  stop <id>   Demande l'arrêt d'un run (en cours ou en file) ; son worker tue le
              process et écrit ARRETE. Codes : 0 demande écrite ou déjà faite,
              1 run déjà terminé, 2 id invalide ou run introuvable
  serve       Sert le dashboard sur http://127.0.0.1:4680 (local seulement)
              --port <N>           autre port ; 0 pour un port libre
              --registry <fichier> autre registre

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

class UsageError extends Error {}

/** `run` accepte des paramètres libres : --nom valeur ou --nom=valeur. */
function parseRunArgs(args: string[]): { actionId: string; params: ParamValues; detached: boolean; registry?: string } {
  let actionId: string | undefined;
  let detached = false;
  let registry: string | undefined;
  const params: ParamValues = {};
  for (let index = 0; index < args.length; index++) {
    const token = args[index];
    if (!token.startsWith('--')) {
      if (actionId !== undefined) throw new UsageError(`argument en trop : ${token}`);
      actionId = token;
      continue;
    }
    const [name, inline] = token.slice(2).split(/=(.*)/s, 2);
    if (name === 'detach') {
      detached = true;
      continue;
    }
    const value = inline ?? args[++index];
    if (value === undefined || (inline === undefined && value.startsWith('--'))) throw new UsageError(`valeur manquante pour --${name}`);
    if (name === 'registry') registry = value;
    else if (name in params) throw new UsageError(`--${name} donné deux fois`);
    else params[name] = value;
  }
  if (actionId === undefined) throw new UsageError('action manquante : agenticos run <action>');
  return { actionId, params, detached, ...(registry !== undefined && { registry }) };
}

async function commandRun(args: string[], argv: string[]): Promise<number> {
  const { actionId, params, detached, registry: registryFile } = parseRunArgs(args);
  const registry = loadRegistry(registryFile ? path.resolve(registryFile) : DEFAULT_REGISTRY);
  const action = registry.actions.find((candidate) => candidate.id === actionId);
  if (!action) {
    console.error(`Action inconnue ou invalide : ${actionId}`);
    if (registry.errors.length > 0) {
      console.error(`\nLe registre contient ${registry.errors.length} erreur(s) :`);
      for (const issue of registry.errors) console.error(`  ${formatIssue(issue)}`);
    }
    return 2;
  }
  const resolved = resolveParams(action, params, process.cwd());
  if ('error' in resolved) {
    console.error(resolved.error);
    return 2;
  }
  return launchRun(action, resolved.values, { argv, cwd: process.cwd(), detached });
}

function commandShow(args: string[]): number {
  const [id] = args;
  if (!id) throw new UsageError('id manquant : agenticos show <id>');
  if (!existsSync(runPath(id, 'meta.json'))) {
    console.error(`Run introuvable : ${runPath(id)}`);
    return 2;
  }
  const meta = markOrphan(id);
  console.log(JSON.stringify(meta, null, 2));
  const report = runPath(id, 'report.md');
  if (existsSync(report)) console.log('\n' + readFileSync(report, 'utf8'));
  return 0;
}

/**
 * `agenticos stop <id>` : même pré-filtre d'id que le serveur, puis existence du run, markOrphan (un worker mort ne
 * reçoit pas de demande), puis requestStop. Le CLI n'écrit que stop.request ; le worker écrit ARRETE (ADR-0011).
 */
function commandStop(args: string[]): number {
  const [id, ...extra] = args;
  if (!id) throw new UsageError('id manquant : agenticos stop <id>');
  if (extra.length > 0) throw new UsageError(`argument en trop : ${extra[0]}`);
  if (!isRunIdShape(id)) {
    console.error(`Id de run invalide : ${JSON.stringify(id.length > 80 ? `${id.slice(0, 80)}…` : id)}`);
    return 2;
  }
  if (!existsSync(runPath(id, 'meta.json'))) {
    console.error(`Run introuvable : ${runPath(id)}`);
    return 2;
  }
  const meta = markOrphan(id);
  if (isFinal(meta.status)) {
    console.log(`Run déjà terminé : ${meta.status}${meta.cause ? ` — ${meta.cause}` : ''}`);
    return 1;
  }
  // Run d'une autre machine (runs/ synchronisé) : son worker ne tourne pas ici, aucun stop.request n'est écrit.
  if (isForeignHost(meta)) {
    console.error(`Run d’une autre machine (${meta.host}) : il se stoppe depuis cette machine-là.`);
    return 1;
  }
  if (requestStop(id, 'terminal') === 'exists') {
    console.log(`Arrêt déjà demandé : ${id}`);
    return 0;
  }
  console.log(`Arrêt demandé : ${id}`);
  return 0;
}

async function commandServe(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      port: { type: 'string' },
      registry: { type: 'string' },
    },
  });
  const port = values.port === undefined ? DEFAULT_PORT : Number(values.port);
  if (!/^\d{1,5}$/.test(values.port ?? String(DEFAULT_PORT)) || port > 65_535) {
    throw new UsageError(`port invalide : ${values.port}`);
  }
  let handle;
  try {
    handle = await startServer({ port, ...(values.registry !== undefined && { registryFile: path.resolve(values.registry) }) });
  } catch (error) {
    // Port pris (1) ou dashboard absent (2) : message seul, sans trace de pile.
    if (error instanceof ServeError) {
      console.error(error.message);
      return error.exitCode;
    }
    throw error;
  }
  await untilSignal(handle);
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === '-h' || command === '--help') {
    console.log(USAGE);
    return 0;
  }
  try {
    switch (command) {
      case 'actions':
        return commandActions(rest);
      case 'run':
        return await commandRun(rest, argv);
      case 'show':
        return commandShow(rest);
      case 'stop':
        return commandStop(rest);
      case 'serve':
        return await commandServe(rest);
      case '__worker':
        await runWorker(rest[0]);
        // Sortie franche après l'écriture finale : un enfant qui ne répond plus ne garde pas le worker vivant.
        process.exit(0);
      default:
        console.error(command ? `Commande inconnue : ${command}\n` : '');
        console.error(USAGE);
        return 2;
    }
  } catch (error) {
    // Erreur d'usage : parseArgs (option inconnue, valeur manquante) ou arguments de run/show/serve.
    if (error instanceof UsageError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) {
      console.error(`${(error as Error).message}\n\n${USAGE}`);
      return 2;
    }
    throw error;
  }
}

process.exitCode = await main(process.argv.slice(2));
