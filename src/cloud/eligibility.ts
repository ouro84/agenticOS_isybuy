// Éligibilité d'une action au déport cloud (#7, ADR-0056, R191). Pure : le chargeur l'applique à une action `cloud: true`,
// le paquet et l'import la revérifient sur le registre courant.

import type { Action, ClaudeAction } from '../registry/schema.ts';

/** Outil d'un connecteur claude.ai : `mcp__claude_ai_<Connecteur>__<outil>`. */
export const CLOUD_TOOL_PATTERN = /^mcp__claude_ai_([A-Za-z][A-Za-z0-9_]{0,40}?)__([A-Za-z0-9][A-Za-z0-9_-]{0,80})$/;

/** Connecteur et outil d'une règle d'`allowedTools`, ou null si ce n'est pas un outil de connecteur claude.ai. */
export function cloudToolOf(rule: string): { connector: string; tool: string } | null {
  const match = CLOUD_TOOL_PATTERN.exec(rule.trim());
  return match ? { connector: match[1], tool: match[2] } : null;
}

/** Connecteurs de l'action et leurs outils permis, dans l'ordre déclaré. */
export function cloudConnectorsOf(action: ClaudeAction): Array<{ connector: string; tools: string[] }> {
  const byName = new Map<string, string[]>();
  for (const rule of action.allowedTools) {
    const tool = cloudToolOf(rule);
    if (!tool) continue;
    const tools = byName.get(tool.connector) ?? [];
    if (!tools.includes(tool.tool)) tools.push(tool.tool);
    byName.set(tool.connector, tools);
  }
  return [...byName].map(([connector, tools]) => ({ connector, tools }));
}

/**
 * Ce qui empêche une action de tourner dans le cloud, ou null (R191) : runner claude, `mcp: claudeai`, outils de
 * connecteurs claude.ai seulement, ni `prepare`, `add_dirs`, `outputs`, `declenche`, `proposable_tools`, fiche d'agent,
 * contexte de sujet (pièces jointes locales), ni paramètre obligatoire sans défaut. Un skill du fournisseur (`skill_file`,
 * ou `skill` nommant un dossier de `<cwd>/.claude/skills/`) voyage dans le paquet ; un skill de plugin est refusé.
 */
export function cloudProblem(action: Action): string | null {
  if (action.runner !== 'claude') return `runner ${action.runner} : seul le runner claude tourne dans le cloud`;
  if (action.provides === 'depots') return 'fournit: depots : le rapatriement tourne sur le poste, il lit la page de dépôt';
  if (action.provides === 'releves') return 'fournit: releves : la mesure appelle Python sur le poste (ADR-0057)';
  if (action.mcp !== 'claudeai') return 'mcp: claudeai attendu : le cloud ne lit que par les connecteurs claude.ai';
  if (action.skill !== undefined && action.skill.includes(':')) return 'skill de plugin : le cloud ne connaît pas les plugins du poste';
  if (action.prepare !== undefined) return 'prepare : une préparation tourne sur le poste';
  if ((action.addDirs?.length ?? 0) > 0) return 'add_dirs : le cloud ne lit pas les dossiers du poste';
  if (action.outputs.length > 0 || (action.outputRoots?.length ?? 0) > 0) return 'outputs : le cloud ne rend que son compte rendu';
  if (action.declenche !== undefined) return 'declenche : une sonde ne tourne pas dans le cloud';
  if ((action.proposableTools?.length ?? 0) > 0) return 'proposable_tools : un run cloud ne propose aucune écriture';
  if (action.agent !== undefined) return "agent : la fiche d'agent reste sur le poste";
  if (action.subjectContext === true) return 'contexte_sujet : les pièces jointes du sujet restent sur le poste';
  if (action.corrections !== undefined) return 'corrections : le fichier des corrections reste sur le poste';
  const needy = action.params.find((param) => param.required && param.default === undefined);
  if (needy) return `paramètre obligatoire « ${needy.name} » : une routine part sans personne pour le remplir`;
  if (action.allowedTools.length === 0) return 'aucun outil de connecteur dans allowedTools';
  const foreign = action.allowedTools.find((rule) => cloudToolOf(rule) === null);
  if (foreign !== undefined) return `outil « ${foreign.slice(0, 80)} » : seuls les outils de connecteurs claude.ai (mcp__claude_ai_…) tournent dans le cloud`;
  return null;
}
