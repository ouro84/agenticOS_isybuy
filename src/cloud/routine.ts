// Corps d'une routine claude.ai (#7, ADR-0056, R194, D355) : iZy OS le prépare, Arnaud le crée ou le met à jour depuis
// une session Claude après l'avoir lu. iZy OS n'écrit jamais dans claude.ai.

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { cloudConnectorsOf, cloudProblem } from './eligibility.ts';
import { cloudDrivePathOf, currentConfig, type UserConfig } from '../config.ts';
import type { Action, ClaudeAction } from '../registry/schema.ts';
import { withResolvedModel } from '../runs/launch.ts';
import { stateDir, writeJsonAtomic } from '../runs/store.ts';
import { AGENTICOS_ROOT } from '../config.ts';

/** Préfixe du nom d'une routine d'iZy OS : la routine se retrouve par son nom (D363). */
export const ROUTINE_PREFIX = 'iZy OS · ';
/** Connecteur qui télécharge le paquet : toujours attaché, avec son seul outil de lecture de fichier. */
export const PACK_CONNECTOR = 'Microsoft_365';
export const PACK_TOOL = 'read_resource';
/** Outils de base d'une routine : schémas, dépôt, script de vérification. */
const BASE_TOOLS = ['ToolSearch', 'ArtifactData', 'Bash', 'Read', 'Write'];
/** Champ d'horaire cron : chiffres, `*`, `,`, `-`, `/` ; cinq champs. */
const CRON_FIELD = /^[0-9*,/-]{1,20}$/;

/** Horaire cron validé (cinq champs, motif fermé), ou null. */
export function cronProblem(horaire: string): string | null {
  const fields = horaire.trim().split(/\s+/);
  if (fields.length !== 5) return 'cinq champs attendus : minute heure jour mois jour-de-semaine';
  if (!fields.every((field) => CRON_FIELD.test(field))) return 'chiffres, *, virgule, tiret et barre oblique seulement';
  return null;
}

export function routineName(actionId: string): string {
  return `${ROUTINE_PREFIX}${actionId}`;
}

export function routinePath(actionId: string, dir: string = stateDir()): string {
  return path.join(dir, 'cloud', `${actionId}.routine.json`);
}

export function routinePromptPath(): string {
  return path.join(AGENTICOS_ROOT, 'prompts', 'cloud-routine.md');
}

export interface RoutineBody {
  name: string;
  cron_expression: string;
  enabled: true;
  job_config: {
    ccr: {
      environment_id: string;
      session_context: { model: string; allowed_tools: string[] };
      events: Array<{ data: { uuid: string; session_id: ''; type: 'user'; parent_tool_use_id: null; message: { content: string; role: 'user' } } }>;
    };
  };
  mcp_connections: Array<{ connector_uuid: string; name: string; url: string; permitted_tools: string[] }>;
}

/**
 * Corps de `RemoteTrigger create` ou `update` d'une action éligible. Lève si l'action n'est pas éligible, si la
 * configuration n'a pas la page de dépôt, le chemin OneDrive, l'environnement cloud ou un connecteur de l'action, ou si
 * l'horaire est invalide. claude.ai refuse une routine sans environment_id (constaté le 4 décembre 2026).
 */
export function buildRoutine(action: Action, horaire: string, values: UserConfig = currentConfig().values, env: NodeJS.ProcessEnv = process.env, template?: string): RoutineBody {
  const problem = cloudProblem(action);
  if (problem !== null) throw new Error(`« ${action.id} » inéligible au cloud : ${problem}`);
  const cron = cronProblem(horaire);
  if (cron !== null) throw new Error(`horaire « ${horaire.slice(0, 60)} » refusé : ${cron}`);
  if (values.cloudDropPage === null) throw new Error('cloudDropPage absente de la configuration : créer la page de dépôt d’abord');
  if (values.cloudEnvironmentId === null) throw new Error('cloudEnvironmentId absent de la configuration : claude.ai exige l’environnement des routines (env_…)');
  const environmentId = values.cloudEnvironmentId;
  const drive = cloudDrivePathOf(values, env);
  if (drive === null) throw new Error('dossier d’état hors OneDrive : poser cloudDrivePath dans la configuration');
  const claude = action as ClaudeAction;

  const connectors = cloudConnectorsOf(claude);
  const pack = connectors.find((entry) => entry.connector === PACK_CONNECTOR);
  if (pack) {
    if (!pack.tools.includes(PACK_TOOL)) pack.tools.push(PACK_TOOL);
  } else {
    connectors.unshift({ connector: PACK_CONNECTOR, tools: [PACK_TOOL] });
  }
  const mcp = connectors.map(({ connector, tools }) => {
    const known = values.cloudConnectors[connector];
    if (!known) throw new Error(`connecteur « ${connector} » absent de cloudConnectors dans la configuration`);
    return { connector_uuid: known.uuid, name: connector, url: known.url, permitted_tools: tools };
  });

  const alias = (withResolvedModel(claude, null) as ClaudeAction).model ?? 'sonnet';
  const model = alias in values.cloudModelIds ? values.cloudModelIds[alias as keyof UserConfig['cloudModelIds']] : alias;
  if (!/^claude-[a-z0-9.-]{3,60}$/.test(model)) throw new Error(`modèle « ${String(model).slice(0, 40)} » sans identifiant cloud (cloudModelIds)`);

  const tools = cloudConnectorsOf(claude).flatMap(({ connector, tools: names }) => names.map((tool) => ({ local: `mcp__claude_ai_${connector}__${tool}`, cloud: `mcp__${connector}__${tool}` })));
  const text = template ?? readTemplate();
  const content = text
    .replaceAll('{{action}}', claude.id)
    .replaceAll('{{paquet}}', `${drive}/cloud/${claude.id}.json`)
    .replaceAll('{{page}}', values.cloudDropPage)
    .replaceAll('{{outils}}', tools.length === 0 ? '   (aucun outil de connecteur)' : tools.map((tool) => `   - ${tool.local} → ${tool.cloud}`).join('\n'));
  if (/\{\{[a-z]+\}\}/.test(content)) throw new Error('gabarit de routine : jeton inconnu restant');

  return {
    name: routineName(claude.id),
    cron_expression: `CRON_TZ=Europe/Paris ${horaire.trim().split(/\s+/).join(' ')}`,
    enabled: true,
    job_config: {
      ccr: {
        environment_id: environmentId,
        session_context: {
          model,
          allowed_tools: [...BASE_TOOLS, ...mcp.flatMap((entry) => entry.permitted_tools.map((tool) => `mcp__${entry.name}__${tool}`))],
        },
        events: [{ data: { uuid: randomUUID(), session_id: '', type: 'user', parent_tool_use_id: null, message: { content, role: 'user' } } }],
      },
    },
    mcp_connections: mcp,
  };
}

function readTemplate(): string {
  const file = routinePromptPath();
  if (!existsSync(file)) throw new Error('gabarit prompts/cloud-routine.md introuvable');
  return readFileSync(file, 'utf8').replace(/^﻿/, '').trimEnd();
}

/** Écrit le corps préparé dans `state/cloud/<action>.routine.json` ; rend le chemin. */
export function writeRoutine(action: Action, horaire: string, dir: string = stateDir()): string {
  const body = buildRoutine(action, horaire);
  mkdirSync(path.join(dir, 'cloud'), { recursive: true });
  const file = routinePath(action.id, dir);
  writeJsonAtomic(file, body);
  return file;
}
