// Santé des connecteurs claude.ai (#34, D12) : lecture du dernier compte rendu de l'action `sante-connecteurs`.
// Le CR est une donnée NON FIABLE (ADR-0015) : bloc borné, JSON validé champ par champ, message tronqué, nettoyé
// et privé de tout chemin absolu. Aucun contenu métier n'est renvoyé. Pur : l'appelant (app.ts) fournit le dernier run.

import { cut, isRecord, own, sanitize, scanFencedBlocks } from '../runs/proposals.ts';

export const CONNECTORS_ACTION_ID = 'sante-connecteurs';

export interface ConnectorRun {
  id: string;
  status: string;
  finishedAt: string | null;
  report: string | null;
  /** Noms des outils dont l'appel a été refusé par les permissions du run (sans leurs arguments). */
  permissionDenials?: string[];
}
export interface ConnectorHealthError { id: string; message: string; fix: string; at: string; level?: 'error' | 'warning' }

export const MAX_CONNECTORS_BLOCK_BYTES = 8 * 1024;
export const MAX_CONNECTOR_ERROR = 200;
/** Au-delà, la sonde quotidienne n'a plus tourné : le verdict est ancien. */
export const STALE_AFTER_MS = 36 * 3_600_000;

/** Nom d'un connecteur dans le bloc : clé sûre, 8 au plus. Les noms viennent du bloc, pas d'une liste en dur. */
const CONNECTOR_KEY = /^[a-z0-9-]{1,30}$/;
const MAX_CONNECTORS = 8;
/** Outil MCP refusé, tel qu'un message peut le citer. */
const TOOL_NAME = /^mcp__[A-Za-z0-9_-]+$/;
const LABELS: Readonly<Record<string, string>> = { notion: 'Notion', jira: 'Jira', outlook: 'Outlook' };
const labelOf = (name: string): string => (Object.hasOwn(LABELS, name) ? LABELS[name] : name);

const FIX_RECONNECT = "Reconnecter le connecteur dans claude.ai (Paramètres > Connecteurs), puis relancer l'action sante-connecteurs.";
const FIX_ALL_KO = "Tous les connecteurs sont coupés : lancer « claude auth login » hors de l'app desktop, puis reconnecter les connecteurs dans claude.ai (Paramètres > Connecteurs).";
const FIX_RUN = "Lancer l'action sante-connecteurs, ou installer la tâche : scripts\\Install-RoutineTask.ps1 -TaskName sante-connecteurs -Action sante-connecteurs -At 07:30.";

const FIX_PROBE = "Ouvrir le dernier run de sante-connecteurs, puis le relancer ; si l'échec persiste, vérifier « claude auth status » et les connecteurs dans claude.ai.";

interface Verdict { ok: boolean; error: string | null }

/** Chemins absolus (Windows, UNC, POSIX) remplacés : un message d'outil ne doit pas en faire fuiter. */
const ABSOLUTE_PATH = /(?:[A-Za-z]:[\\/]|\\\\|\/(?:Users|home|tmp|var|etc|mnt)\/)[^\s"'<>|]*/g;

function cleanMessage(raw: string): string {
  const text = sanitize(raw, false).replace(ABSOLUTE_PATH, '<chemin>').trim();
  return cut(text, MAX_CONNECTOR_ERROR);
}

/** Les verdicts du bloc ```connecteurs (nom, verdict), ou `null` si le bloc manque ou est invalide sous quelque forme que ce soit. */
function parseBlock(report: string): Array<[string, Verdict]> | null {
  const { blocks, lines } = scanFencedBlocks(report, 'connecteurs');
  if (blocks.length !== 1 || blocks[0].close < 0) return null;
  const body = lines.slice(blocks[0].open + 1, blocks[0].close).join('\n');
  if (Buffer.byteLength(body, 'utf8') > MAX_CONNECTORS_BLOCK_BYTES) return null;
  let json: unknown;
  try { json = JSON.parse(body); } catch { return null; }
  if (!isRecord(json)) return null;
  const keys = Object.keys(json);
  if (keys.length < 1 || keys.length > MAX_CONNECTORS || !keys.every((name) => CONNECTOR_KEY.test(name))) return null;
  const result: Array<[string, Verdict]> = [];
  for (const name of keys) {
    const item = own(json, name);
    if (!isRecord(item)) return null;
    const itemKeys = Object.keys(item);
    if (itemKeys.length !== 2 || !itemKeys.includes('ok') || !itemKeys.includes('error')) return null;
    const ok = own(item, 'ok');
    const error = own(item, 'error');
    if (typeof ok !== 'boolean') return null;
    if (error !== null && typeof error !== 'string') return null;
    result.push([name, { ok, error: error === null ? null : cleanMessage(error) }]);
  }
  return result;
}

export function connectorHealthErrors(latest: ConnectorRun | null, now: number): ConnectorHealthError[] {
  if (latest === null) {
    return [{
      id: 'connecteurs:jamais', level: 'warning', at: new Date(now).toISOString(),
      message: 'Sonde des connecteurs jamais passée : on ignore si Notion, Jira et Outlook répondent.',
      fix: FIX_RUN,
    }];
  }
  const out: ConnectorHealthError[] = [];
  const at = latest.finishedAt ?? new Date(now).toISOString();
  const finished = latest.finishedAt === null ? Number.NaN : Date.parse(latest.finishedAt);
  if (Number.isFinite(finished) && now - finished > STALE_AFTER_MS) {
    out.push({
      id: 'connecteurs:ancienne', level: 'warning', at,
      message: `Sonde des connecteurs ancienne : dernier passage il y a plus de 36 h (${latest.finishedAt}).`,
      fix: FIX_RUN,
    });
  }
  // Un run PANNE lit quand même son bloc : trois connecteurs KO doivent sortir en FIX_ALL_KO, pas en « sonde en échec ».
  const verdicts = latest.report === null ? null : parseBlock(latest.report);
  if (verdicts === null) {
    out.push({
      id: 'connecteurs:sonde', level: 'error', at,
      message: latest.status === 'PANNE'
        ? 'Sonde des connecteurs en échec : le dernier run a fini en PANNE.'
        : 'Sonde des connecteurs en échec : le dernier compte rendu ne porte pas de bloc « connecteurs » lisible.',
      fix: FIX_PROBE,
    });
    return out;
  }
  const denied = (latest.permissionDenials ?? []).filter((name) => TOOL_NAME.test(name));
  if ((latest.permissionDenials ?? []).length > 0) {
    out.push({
      id: 'connecteurs:sonde', level: 'error', at,
      message: `Sonde des connecteurs bloquée : permission refusée à ${denied.length > 0 ? denied.slice(0, 3).join(', ') : 'un outil'}.`,
      fix: FIX_PROBE,
    });
  } else if (
    (latest.status === 'OK' && verdicts.some(([, verdict]) => !verdict.ok))
    || ((latest.status === 'PARTIEL' || latest.status === 'PANNE') && verdicts.every(([, verdict]) => verdict.ok))
  ) {
    out.push({
      id: 'connecteurs:sonde', level: 'error', at,
      message: `Sonde des connecteurs incohérente : le statut du run (${latest.status}) ne correspond pas aux verdicts du bloc.`,
      fix: FIX_PROBE,
    });
  }
  const down = verdicts.filter(([, verdict]) => !verdict.ok);
  for (const [name, verdict] of down) {
    out.push({
      id: `connecteur:${name}`, level: 'error', at,
      message: `Connecteur ${labelOf(name)} coupé${verdict.error ? ` : ${verdict.error}` : '.'}`,
      fix: down.length === verdicts.length ? FIX_ALL_KO : FIX_RECONNECT,
    });
  }
  return out;
}
