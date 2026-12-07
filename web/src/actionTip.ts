// Infobulle d'action (ADR-0040, #120) : composition du contenu en trois parties, Départ, Déroulé, Arrivée, et placement
// à l'écran. Fonctions pures, testables sans DOM. Le texte du fournisseur (`details`) vient en tête de sa partie ; ce que
// l'OS déduit du manifeste suit. Tout texte venu du registre reste du texte brut : le composant le rend en nœud texte.

import type { ActionsJourney, ActionSummary } from './api.ts';
import { prettyTool } from './runLive.ts';

export type ActionTipKey = 'depart' | 'deroule' | 'arrivee';

/** Ligne déduite du manifeste : une phrase, et éventuellement des noms à écrire en police mono (paramètres, globs, skill). */
export interface ActionTipLine {
  text: string;
  /** Noms techniques, rendus en mono à la suite du texte, séparés par des virgules. */
  codes?: string[];
  /** Précision écrite après les noms, en plus discret (« après Discovery · avant Recette »). */
  note?: string;
}

export interface ActionTipPart {
  key: ActionTipKey;
  title: string;
  /** Texte du fournisseur (`details`) ; null sans lui. */
  provided: string | null;
  derived: ActionTipLine[];
}

const TITLES: Record<ActionTipKey, string> = { depart: 'Départ', deroule: 'Déroulé', arrivee: 'Arrivée' };

/** Longueur maximale d'une valeur par défaut citée dans l'infobulle, en points de code (« … » compris). */
export const TIP_DEFAULT_MAX = 60;

const clip = (value: string, max: number): string => {
  const chars = Array.from(value);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : value;
};

/** « requis », « facultatif », « défaut « x » » : ce qu'il faut savoir d'un paramètre avant de lancer. */
export function paramNote(param: ActionSummary['params'][number]): string {
  if (param.default !== undefined && param.default !== '') return `défaut « ${clip(param.default, TIP_DEFAULT_MAX)} »`;
  return param.required ? 'requis' : 'facultatif';
}

function departLines(action: ActionSummary): ActionTipLine[] {
  const lines: ActionTipLine[] = [];
  if (action.questionsOnly === true) lines.push({ text: 'Lancée seulement par « Envoyer à… », depuis le compte rendu d’un run.' });
  for (const param of action.params) lines.push({ text: 'Paramètre', codes: [param.name], note: paramNote(param) });
  return lines;
}

/** Libellés des étapes suivantes d'une étape : celles du même parcours dont `after` la nomme. */
export function nextSteps(journey: ActionsJourney, stepId: string): string[] {
  return journey.steps.filter((step) => (step.after ?? []).includes(stepId)).map((step) => step.label);
}

/** Libellés des étapes précédentes (`after`) ; un id inconnu du parcours est écrit tel quel. */
export function previousSteps(journey: ActionsJourney, stepId: string): string[] {
  const step = journey.steps.find((candidate) => candidate.id === stepId);
  return (step?.after ?? []).map((id) => journey.steps.find((candidate) => candidate.id === id)?.label ?? id);
}

function placeNote(journey: ActionsJourney, stepId: string): string {
  const before = previousSteps(journey, stepId);
  const after = nextSteps(journey, stepId);
  const parts = [
    before.length > 0 ? `après ${before.join(', ')}` : 'en tête du parcours',
    after.length > 0 ? `avant ${after.join(', ')}` : 'dernière étape',
  ];
  return parts.join(' · ');
}

function derouleLines(action: ActionSummary, journeys: readonly ActionsJourney[]): ActionTipLine[] {
  const lines: ActionTipLine[] = [];
  for (const journey of journeys) {
    for (const step of journey.steps) {
      if (step.actionId !== action.id) continue;
      lines.push({ text: `Étape « ${step.label} » du parcours ${journey.label}`, note: placeNote(journey, step.id) });
    }
  }
  if (action.skill) lines.push({ text: 'Skill', codes: [action.skill] });
  if (action.agent) lines.push({ text: 'Fiche d’agent', codes: [action.agent] });
  return lines;
}

/** Nom lisible d'un outil proposable : « getJiraIssue (Atlassian) ». */
export function toolLabel(tool: string): string {
  const { short, source } = prettyTool(tool);
  return source ? `${short} (${source})` : short;
}

function arriveeLines(action: ActionSummary): ActionTipLine[] {
  const lines: ActionTipLine[] = [];
  const outputs = action.outputs ?? [];
  if (outputs.length > 0) lines.push({ text: outputs.length > 1 ? 'Fichiers produits' : 'Fichier produit', codes: [...outputs] });
  const tools = action.proposableTools ?? [];
  if (tools.length > 0) {
    lines.push({ text: 'Peut proposer, à valider avant écriture', codes: tools.map(toolLabel) });
  }
  return lines;
}

/**
 * Parties de l'infobulle d'une action, dans l'ordre Départ, Déroulé, Arrivée. Une partie sans texte du fournisseur ni
 * ligne déduite est omise ; une action sans rien à dire donne une liste vide (pas d'infobulle).
 */
export function actionTipParts(action: ActionSummary, journeys: readonly ActionsJourney[]): ActionTipPart[] {
  const details = action.details ?? null;
  const derived: Record<ActionTipKey, ActionTipLine[]> = {
    depart: departLines(action),
    deroule: derouleLines(action, journeys),
    arrivee: arriveeLines(action),
  };
  const parts: ActionTipPart[] = [];
  for (const key of ['depart', 'deroule', 'arrivee'] as const) {
    const raw = details?.[key];
    const provided = typeof raw === 'string' && raw.trim() !== '' ? raw : null;
    if (provided === null && derived[key].length === 0) continue;
    parts.push({ key, title: TITLES[key], provided, derived: derived[key] });
  }
  return parts;
}

/**
 * Tête de l'infobulle : la description entière (ADR-0034 §2), coupée à deux lignes sur l'écran Actions. Elle remplace le
 * `title` natif de la ligne ; null sans description.
 */
export function actionTipLead(action: ActionSummary): string | null {
  const text = action.description ?? null;
  return typeof text === 'string' && text.trim() !== '' ? text : null;
}

/**
 * Première phrase d'un texte, et la suite (null sans suite). La phrase s'arrête au premier « . », « ! », « ? » ou « … »
 * suivi d'un blanc et d'une majuscule, d'un chiffre ou d'un guillemet ouvrant : « etc. et » ne coupe pas.
 */
export function splitFirstSentence(text: string): { first: string; rest: string | null } {
  const trimmed = text.trim();
  const match = /[.!?…](?=\s+[«"A-ZÀ-ÖØ-Þ0-9])/u.exec(trimmed);
  if (!match) return { first: trimmed, rest: null };
  const cut = match.index + match[0].length;
  const rest = trimmed.slice(cut).trim();
  return { first: trimmed.slice(0, cut), rest: rest === '' ? null : rest };
}

/** « Ce que fait cette action » (#131) : la phrase visible, la suite et les parties que « Plus » déplie. */
export interface ActionWhat {
  /** Première phrase, toujours visible ; null quand l'action n'a ni description ni texte du fournisseur. */
  first: string | null;
  /** Suite du même texte, dépliée par « Plus » ; null sans suite. */
  rest: string | null;
  /** Départ, Déroulé, Arrivée, sans le texte déjà repris en tête. */
  parts: ActionTipPart[];
}

/**
 * Texte de tête de la fiche : la description quand le fournisseur en donne une, sinon son texte « Déroulé » (ce que fait
 * l'action), sinon « Arrivée », sinon « Départ ». La partie reprise en tête perd son texte du fournisseur dans le dépliant
 * (pas de doublon) ; elle disparaît si rien d'autre ne la remplit.
 */
export function actionWhat(action: ActionSummary, journeys: readonly ActionsJourney[]): ActionWhat {
  const parts = actionTipParts(action, journeys);
  const lead = actionTipLead(action);
  if (lead !== null) return { ...splitFirstSentence(lead), parts };
  for (const key of ['deroule', 'arrivee', 'depart'] as const) {
    const part = parts.find((candidate) => candidate.key === key && candidate.provided !== null);
    if (!part || part.provided === null) continue;
    const rest = parts
      .map((candidate) => (candidate === part ? { ...candidate, provided: null } : candidate))
      .filter((candidate) => candidate.provided !== null || candidate.derived.length > 0);
    return { ...splitFirstSentence(part.provided), parts: rest };
  }
  return { first: null, rest: null, parts };
}

/** Une action a-t-elle de quoi remplir une infobulle (description ou une partie) ? */
export function hasActionTip(lead: string | null, parts: readonly ActionTipPart[]): boolean {
  return lead !== null || parts.length > 0;
}

/**
 * Action à montrer dans l'infobulle d'une étape de la frise d'un sujet : le résumé de son action quand l'étape en porte
 * une et qu'elle est encore au registre ; rien pour un jalon ou une action sortie du registre.
 */
export function tipActionOf(
  entry: { kind: string; action?: { id: string } | null },
  byId: ReadonlyMap<string, ActionSummary>,
): ActionSummary | undefined {
  return entry.kind === 'action' && entry.action ? byId.get(entry.action.id) : undefined;
}

export interface TipRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TipPlacement {
  left: number;
  top: number;
  /** Sous l'ancre, ou au-dessus quand la place manque dessous. */
  side: 'below' | 'above';
}

/** Écart entre l'ancre et l'infobulle, et marge gardée au bord de la fenêtre, en pixels. */
export const TIP_GAP = 8;
export const TIP_MARGIN = 8;

/**
 * Place l'infobulle (position fixe) : sous l'ancre, alignée sur son bord gauche ; au-dessus quand elle ne tient pas
 * dessous et tient mieux dessus ; ramenée dans la fenêtre à gauche, à droite, en haut et en bas.
 */
export function tipPlacement(anchor: TipRect, tip: { width: number; height: number }, viewport: { width: number; height: number }): TipPlacement {
  const below = anchor.top + anchor.height + TIP_GAP;
  const above = anchor.top - TIP_GAP - tip.height;
  const roomBelow = viewport.height - TIP_MARGIN - below;
  const roomAbove = anchor.top - TIP_GAP - TIP_MARGIN;
  const side: TipPlacement['side'] = tip.height > roomBelow && roomAbove > roomBelow ? 'above' : 'below';
  const maxTop = Math.max(TIP_MARGIN, viewport.height - TIP_MARGIN - tip.height);
  const top = Math.min(Math.max(side === 'below' ? below : above, TIP_MARGIN), maxTop);
  const maxLeft = Math.max(TIP_MARGIN, viewport.width - TIP_MARGIN - tip.width);
  const left = Math.min(Math.max(anchor.left, TIP_MARGIN), maxLeft);
  return { left: Math.round(left), top: Math.round(top), side };
}
