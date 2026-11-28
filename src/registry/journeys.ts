// Parcours des fournisseurs (ADR-0029) : bloc `parcours` d'un manifeste, vérifications croisées après chargement du
// registre entier, préremplissage des paramètres d'une étape à partir d'un sujet.
//
// Ce qui se vérifie dans le bloc est une erreur qui écarte CE parcours (R4) ; ce qui dépend d'un autre manifeste (action
// présente, paramètres de l'action) n'est qu'un avertissement : l'étape devient jalon, l'entrée de `params` est ignorée.

import { isMap, isScalar, isSeq } from 'yaml';
import type { Pair, YAMLMap } from 'yaml';
import type { ParamValues } from '../runs/params.ts';
import { ID_PATTERN, PARAM_NAME_PATTERN, SUBJECT_ID_PATTERN, SUBJECT_TOKEN_PATTERN, paramPatternRegExp } from './schema.ts';
import type { Action, ActionParam, Journey, JourneyStep, RegistryIssue } from './schema.ts';

export interface JourneyManifestInfo { file: string; provider: string; lineOf: (node: unknown, fallback?: number) => number }
type Sink = { errors: RegistryIssue[]; warnings: RegistryIssue[] };

/** Bornes (ADR-0029). */
export const MAX_JOURNEYS = 50;
export const MAX_JOURNEY_STEPS = 30;
export const MAX_STEP_AFTER = 20;
export const MAX_STEP_PARAMS = 20;
export const MAX_LABEL = 120;
export const MAX_PARAM_TEMPLATE = 500;

const JOURNEY_KEYS = new Set(['id', 'label', 'etapes']);
const STEP_KEYS = new Set(['id', 'label', 'action', 'apres', 'params']);
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
/** Contrôle sauf \n et \t, permis dans un modèle de paramètre. */
const TEMPLATE_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/;
const TOKEN_HELP = 'seuls jetons permis : {{sujet.titre}} et {{sujet.jira}}';

const keyOf = (pair: Pair): string => (isScalar(pair.key) ? String(pair.key.value) : String(pair.key));
const scalarText = (node: unknown): string | null => (isScalar(node) && typeof node.value === 'string' ? node.value : null);

/** Lit un bloc `parcours` ; pousse erreurs et avertissements ; rend les parcours sans erreur (after calculé, actions non résolues). */
export function readJourneys(node: unknown, manifest: JourneyManifestInfo, sink: Sink): Journey[] {
  const { file, lineOf } = manifest;
  if (!isSeq(node)) {
    sink.errors.push({ file, line: lineOf(node), field: 'parcours', message: 'doit être une liste de parcours' });
    return [];
  }
  if (node.items.length > MAX_JOURNEYS) {
    sink.errors.push({ file, line: lineOf(node), field: 'parcours', message: `${node.items.length} parcours déclarés, ${MAX_JOURNEYS} au plus` });
    return [];
  }
  const journeys: Journey[] = [];
  node.items.forEach((item, index) => {
    const journey = readJourney(item, index, manifest, sink);
    if (journey) journeys.push(journey);
  });
  return journeys;
}

function readJourney(item: unknown, index: number, manifest: JourneyManifestInfo, sink: Sink): Journey | null {
  const { file, lineOf } = manifest;
  const at = lineOf(item);
  let ok = true;
  const field = `parcours.${index}`;
  const fail = (key: string, message: string, node?: unknown) => {
    ok = false;
    sink.errors.push({ file, line: node === undefined ? at : lineOf(node, at), field: key ? `${field}.${key}` : field, message });
  };
  if (!isMap(item)) {
    fail('', 'chaque parcours doit être un objet { id, label, etapes }');
    return null;
  }
  for (const pair of item.items) {
    const key = keyOf(pair);
    if (!JOURNEY_KEYS.has(key)) sink.warnings.push({ file, line: lineOf(pair.key, at), field: `${field}.${key}`, message: 'champ inconnu, ignoré' });
  }
  const idNode = item.get('id', true);
  const id = scalarText(idNode);
  if (id === null || !SUBJECT_ID_PATTERN.test(id)) fail('id', 'identifiant attendu : minuscules, chiffres et tirets, 64 au plus, sans tiret en tête', idNode);
  const label = readLabel(item.get('label', true), (message, node) => fail('label', message, node ?? item), item);
  const stepsNode = item.get('etapes', true);
  let steps: JourneyStep[] = [];
  if (stepsNode === undefined) fail('etapes', 'liste d\'étapes attendue');
  else steps = readSteps(stepsNode, field, manifest, sink, () => { ok = false; });
  if (!ok || id === null || label === null) return null;
  return { id, label, provider: manifest.provider, steps, source: { file, line: at } };
}

/** Libellé : texte d'une ligne, 1 à 120 caractères. */
function readLabel(node: unknown, fail: (message: string, node?: unknown) => void, parent: unknown): string | null {
  const text = scalarText(node);
  const trimmed = text?.trim() ?? '';
  if (text === null || trimmed === '') {
    fail('texte non vide attendu', node ?? parent);
    return null;
  }
  if (Array.from(trimmed).length > MAX_LABEL) {
    fail(`${MAX_LABEL} caractères au plus attendus`, node);
    return null;
  }
  if (CONTROL.test(trimmed)) {
    fail('une seule ligne, sans caractère de contrôle, attendue', node);
    return null;
  }
  return trimmed;
}

function readSteps(node: unknown, journeyField: string, manifest: JourneyManifestInfo, sink: Sink, broken: () => void): JourneyStep[] {
  const { file, lineOf } = manifest;
  const fail = (key: string, message: string, at: number) => {
    broken();
    sink.errors.push({ file, line: at, field: `${journeyField}.${key}`, message });
  };
  if (!isSeq(node) || node.items.length === 0) {
    fail('etapes', 'liste non vide d\'étapes attendue', lineOf(node));
    return [];
  }
  if (node.items.length > MAX_JOURNEY_STEPS) {
    fail('etapes', `${node.items.length} étapes déclarées, ${MAX_JOURNEY_STEPS} au plus`, lineOf(node));
    return [];
  }
  const raw: { step: Omit<JourneyStep, 'after'>; apres: string[] | null; applesAt: number }[] = [];
  const seen = new Map<string, number>();
  node.items.forEach((item, index) => {
    const at = lineOf(item);
    const field = `etapes.${index}`;
    const stepFail = (key: string, message: string, target?: unknown) => fail(key ? `${field}.${key}` : field, message, target === undefined ? at : lineOf(target, at));
    if (!isMap(item)) {
      stepFail('', 'chaque étape doit être un objet { id, label, action, apres, params }');
      return;
    }
    for (const pair of item.items) {
      const key = keyOf(pair);
      if (!STEP_KEYS.has(key)) sink.warnings.push({ file, line: lineOf(pair.key, at), field: `${journeyField}.${field}.${key}`, message: 'champ inconnu, ignoré' });
    }
    const idNode = item.get('id', true);
    const id = scalarText(idNode);
    if (id === null || !SUBJECT_ID_PATTERN.test(id)) {
      stepFail('id', 'identifiant d\'étape attendu : minuscules, chiffres et tirets, 64 au plus, sans tiret en tête', idNode);
    } else if (seen.has(id)) {
      stepFail('id', `étape « ${id} » déjà déclarée ligne ${seen.get(id)}`, idNode);
    } else {
      seen.set(id, lineOf(idNode, at));
    }
    const label = readLabel(item.get('label', true), (message, target) => stepFail('label', message, target ?? item), item);

    let action: string | undefined;
    const actionNode = item.get('action', true);
    if (actionNode !== undefined) {
      const text = scalarText(actionNode);
      if (text === null || !ID_PATTERN.test(text)) stepFail('action', 'identifiant d\'action attendu (minuscules, chiffres, tirets)', actionNode);
      else action = text;
    }

    let apres: string[] | null = null;
    const apresNode = item.get('apres', true);
    if (apresNode !== undefined) {
      if (!isSeq(apresNode) || apresNode.items.length < 1 || apresNode.items.length > MAX_STEP_AFTER) {
        stepFail('apres', `liste de 1 à ${MAX_STEP_AFTER} identifiants d'étape attendue`, apresNode);
      } else {
        const list: string[] = [];
        for (const entry of apresNode.items) {
          const text = scalarText(entry);
          if (text === null || !SUBJECT_ID_PATTERN.test(text)) stepFail('apres', 'identifiant d\'étape attendu', entry);
          else if (list.includes(text)) stepFail('apres', `« ${text} » listé deux fois`, entry);
          else list.push(text);
        }
        apres = list;
      }
    }

    const params: Record<string, string> = {};
    const paramsNode = item.get('params', true);
    if (paramsNode !== undefined) {
      if (action === undefined) stepFail('params', 'params sans action : un jalon ne prérempli rien', paramsNode);
      else readParams(paramsNode, stepFail, params);
    }
    if (id === null || label === null || !SUBJECT_ID_PATTERN.test(id)) return;
    raw.push({
      step: { id, label, ...(action !== undefined && { action, declaredAction: action }), params, source: { file, line: at } },
      apres, applesAt: at,
    });
  });
  // Références `apres` : étapes connues du même parcours.
  const ids = new Set(seen.keys());
  for (const entry of raw) {
    for (const ref of entry.apres ?? []) {
      if (!ids.has(ref)) fail(`etapes.${entry.step.id}.apres`, `étape « ${entry.step.id} » : « ${ref} » n'est pas une étape de ce parcours`, entry.applesAt);
    }
  }
  return raw.map(({ step, apres }, index) => ({
    ...step,
    after: apres ?? (index === 0 ? [] : [raw[index - 1].step.id]),
  }));
}

/** `params` d'une étape : table nom → modèle ; erreurs poussées par `fail`. */
function readParams(node: unknown, fail: (key: string, message: string, target?: unknown) => void, out: Record<string, string>): void {
  if (!isMap(node)) {
    fail('params', 'doit être une table nom de paramètre → modèle', node);
    return;
  }
  const map = node as YAMLMap;
  if (map.items.length > MAX_STEP_PARAMS) {
    fail('params', `${map.items.length} paramètres, ${MAX_STEP_PARAMS} au plus`, node);
    return;
  }
  for (const pair of map.items) {
    const name = keyOf(pair);
    if (!PARAM_NAME_PATTERN.test(name)) {
      fail('params', `nom de paramètre « ${name.slice(0, 40)} » invalide`, pair.key);
      continue;
    }
    const value = scalarText(pair.value);
    if (value === null) {
      fail(`params.${name}`, 'modèle texte attendu', pair.value);
    } else if (value.length > MAX_PARAM_TEMPLATE) {
      fail(`params.${name}`, `modèle de ${value.length} caractères, ${MAX_PARAM_TEMPLATE} au plus`, pair.value);
    } else if (TEMPLATE_CONTROL.test(value)) {
      fail(`params.${name}`, 'caractère de contrôle refusé (hors saut de ligne et tabulation)', pair.value);
    } else {
      const rest = value.replace(SUBJECT_TOKEN_PATTERN, '');
      if (rest.includes('{{') || rest.includes('}}')) fail(`params.${name}`, TOKEN_HELP, pair.value);
      else out[name] = value;
    }
  }
}

/**
 * Après chargement complet : doublons d'id entre manifestes, résolution des actions, paramètres déclarés, atteignabilité.
 * Pure. Un doublon de parcours est une erreur (le second est ignoré) ; le reste n'est qu'avertissement.
 */
export function resolveJourneys(raw: Journey[], actions: readonly Action[]): { journeys: Journey[]; errors: RegistryIssue[]; warnings: RegistryIssue[] } {
  const errors: RegistryIssue[] = [];
  const warnings: RegistryIssue[] = [];
  const byId = new Map(actions.map((action) => [action.id, action]));
  const declared = new Map<string, Journey>();
  const journeys: Journey[] = [];
  for (const journey of raw) {
    const first = declared.get(journey.id);
    if (first) {
      errors.push({ ...journey.source, field: 'parcours', message: `parcours « ${journey.id} » déjà déclaré en ${first.source.file}:${first.source.line}, celui-ci est ignoré` });
      continue;
    }
    if (declared.size >= MAX_JOURNEYS) {
      errors.push({ ...journey.source, field: 'parcours', message: `plus de ${MAX_JOURNEYS} parcours dans le registre : « ${journey.id} » est ignoré` });
      continue;
    }
    declared.set(journey.id, journey);
    const steps = journey.steps.map((step): JourneyStep => resolveStep(journey, step, byId, warnings));
    // Une action portée par deux étapes : ses runs vont à la première (D63, ADR-0032).
    const carriers = new Map<string, string>();
    for (const step of steps) {
      if (step.action === undefined) continue;
      const first = carriers.get(step.action);
      if (first === undefined) carriers.set(step.action, step.id);
      else warnings.push({ ...step.source, field: `parcours.${journey.id}.${step.id}`, message: `étape « ${step.id} » du parcours « ${journey.id} » : action « ${step.action} » déjà portée par l'étape « ${first} », ses runs vont à « ${first} »` });
    }
    for (const id of unreachable(steps)) {
      const step = steps.find((candidate) => candidate.id === id)!;
      warnings.push({ ...step.source, field: `parcours.${journey.id}.${id}`, message: `étape « ${id} » du parcours « ${journey.id} » : inatteignable depuis l'entrée « ${steps[0].id} »` });
    }
    journeys.push({ ...journey, steps });
  }
  return { journeys, errors, warnings };
}

function resolveStep(journey: Journey, step: JourneyStep, byId: Map<string, Action>, warnings: RegistryIssue[]): JourneyStep {
  const { action: _action, declaredAction: _declared, ...base } = step;
  const declaredId = step.declaredAction ?? step.action;
  if (declaredId === undefined) return { ...base, params: {} };
  const where = { ...step.source, field: `parcours.${journey.id}.${step.id}` };
  const target = byId.get(declaredId);
  if (target === undefined) {
    warnings.push({ ...where, message: `étape « ${step.id} » du parcours « ${journey.id} » : action « ${declaredId} » introuvable au registre, l'étape est un jalon` });
    return { ...base, declaredAction: declaredId, params: {} };
  }
  if (target.runner === 'cloud-trigger') {
    warnings.push({ ...where, message: `étape « ${step.id} » du parcours « ${journey.id} » : action « ${declaredId} » de runner cloud-trigger (non lançable par un run), l'étape est un jalon` });
    return { ...base, declaredAction: declaredId, params: {} };
  }
  const declaredParams = new Set(target.params.map((param) => param.name));
  const params: Record<string, string> = {};
  for (const [name, template] of Object.entries(step.params)) {
    if (declaredParams.has(name)) params[name] = template;
    else warnings.push({ ...where, message: `étape « ${step.id} » du parcours « ${journey.id} » : « ${declaredId} » ne déclare pas le paramètre « ${name} », entrée ignorée` });
  }
  return { ...base, action: declaredId, params };
}

/** Ids des étapes que l'entrée (première étape) n'atteint pas, dans l'ordre de la liste. */
function unreachable(steps: readonly JourneyStep[]): string[] {
  if (steps.length === 0) return [];
  const successors = new Map<string, string[]>();
  for (const step of steps) {
    for (const previous of step.after) successors.set(previous, [...(successors.get(previous) ?? []), step.id]);
  }
  const reached = new Set<string>([steps[0].id]);
  const queue = [steps[0].id];
  while (queue.length > 0) {
    for (const next of successors.get(queue.shift()!) ?? []) {
      if (!reached.has(next)) {
        reached.add(next);
        queue.push(next);
      }
    }
  }
  return steps.filter((step) => !reached.has(step.id)).map((step) => step.id);
}

type SubjectLike = { title: string; jira: readonly string[] };

/** Valeurs de préremplissage d'une étape pour un sujet ; entrées vides retirées. Pure. */
export function expandStepParams(step: Pick<JourneyStep, 'params'>, subject: SubjectLike): ParamValues {
  const values: ParamValues = {};
  for (const [name, template] of Object.entries(step.params)) {
    const value = template.replace(SUBJECT_TOKEN_PATTERN, (_match, token: string) => (token === 'titre' ? subject.title : (subject.jira[0] ?? '')));
    if (value.trim() !== '') values[name] = value;
  }
  return values;
}

/**
 * Valeurs que le manifeste de l'action fait proposer par le sujet (`from_subject`, #119) ; indépendantes du parcours.
 * `jira` : première clé du sujet qui respecte le `pattern` du paramètre (sans pattern, la première) ; aucune clé qui
 * convienne : le paramètre est absent du résultat. Pure.
 */
export function declaredParams(params: readonly ActionParam[], subject: Pick<SubjectLike, 'jira'>): ParamValues {
  const values: ParamValues = {};
  for (const param of params) {
    if (param.fromSubject !== 'jira') continue;
    const accepts = param.pattern === undefined ? null : paramPatternRegExp(param.pattern);
    const key = subject.jira.find((candidate) => accepts === null || accepts.test(candidate));
    if (key !== undefined) values[param.name] = key;
  }
  return values;
}

/** Première étape (ordre de la liste) dont l'action résolue est `actionId`, avec ses valeurs ; null sinon. Pure. */
export function prefillFor(journey: Journey, actionId: string, subject: SubjectLike): { stepId: string; params: ParamValues } | null {
  const step = journey.steps.find((candidate) => candidate.action === actionId);
  return step ? { stepId: step.id, params: expandStepParams(step, subject) } : null;
}
