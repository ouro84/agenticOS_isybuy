// Clé de manifeste `declenche` (sonde d'événements, #46, ADR-0052) et rôle `fournit: brouillon` : chargement du registre,
// chaque refus, instantané, suite. Aucun claude, aucun fichier du poste.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import { triggerTemplateProblem } from '../src/registry/schema.ts';
import type { ClaudeAction, RegistryIssue } from '../src/registry/schema.ts';
import { renderTemplate } from '../src/runs/declenche.ts';
import { snapshotAction } from '../src/runs/params.ts';

const load = (lines: string[]) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-declenche-'));
  const file = path.join(dir, 'actions.yaml');
  writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  return loadRegistry(file);
};
const action = (id: string, runner: string, ...rest: string[]) => [`  - id: ${id}`, `    label: ${id}`, `    runner: ${runner}`, ...rest.map((line) => `    ${line}`)];
const errorFor = (errors: RegistryIssue[], fragment: string): RegistryIssue => {
  const found = errors.find((issue) => issue.message.includes(fragment));
  assert.ok(found, `erreur attendue « ${fragment} », reçu :\n${JSON.stringify(errors, null, 2)}`);
  assert.ok(found.line > 0, 'une ligne est attendue');
  return found;
};

/** Cible avec un paramètre obligatoire `ticket` et un facultatif `note`. */
const target = (id = 'cible') => action(id, 'claude', 'prompt: "Traite {{ticket}} {{note}}"', 'params:',
  '  - { name: ticket, type: string, required: true }', '  - { name: note, type: string }');
const sonde = (declenche: string[], id = 'sonde-jira') => action(id, 'claude', 'prompt: Relève.', 'declenche:', ...declenche.map((line) => `  ${line}`));
const okRule = ['- evenement: recette', '  action: cible', '  params: { ticket: "{{ref}}" }'];

describe('declenche : chargement', () => {
  it('table valide : posée sur l\'action, instantané et rendu des gabarits', () => {
    const registry = load(['actions:', ...target(), ...sonde([...okRule, '- evenement: question-po', '  action: cible', '  params: { ticket: "{{ref}}", note: "{{cible}} / {{ ref }}" }'])]);
    assert.deepEqual(registry.errors, []);
    const probe = registry.actions.find((a) => a.id === 'sonde-jira') as ClaudeAction;
    assert.deepEqual(probe.declenche, [
      { evenement: 'recette', action: 'cible', params: { ticket: '{{ref}}' } },
      { evenement: 'question-po', action: 'cible', params: { ticket: '{{ref}}', note: '{{cible}} / {{ ref }}' } },
    ]);
    const snap = snapshotAction(probe, {}) as ClaudeAction;
    assert.deepEqual(snap.declenche, probe.declenche);
    assert.equal(renderTemplate('{{cible}} / {{ ref }}', { ref: 'IDT-1', cible: 'v1' }), 'v1 / IDT-1');
    assert.equal(renderTemplate('{{cible}}', { ref: 'IDT-1', cible: null }), null);
    assert.equal(renderTemplate('{{ref}}', { ref: 'IDT-1', cible: null }), 'IDT-1');
  });

  it('une action sans declenche : aucune clé nouvelle dans l\'action ni dans l\'instantané', () => {
    const registry = load(['actions:', ...target()]);
    assert.deepEqual(registry.errors, []);
    const plain = registry.actions[0] as ClaudeAction;
    assert.equal(Object.hasOwn(plain, 'declenche'), false);
    assert.equal(Object.hasOwn(snapshotAction(plain, { ticket: 'x' }), 'declenche'), false);
  });

  it('declenche sur une action script : clé inconnue, avertissement', () => {
    const registry = load(['actions:', ...action('s', 'script', 'command: x.ps1', 'declenche:', '  - { evenement: a, action: b }')]);
    assert.ok(registry.warnings.some((warning) => warning.field === 'declenche' && /inconnu/.test(warning.message)));
  });

  it('refuse : liste vide, valeur qui n\'est pas une liste, plus de 20 lignes', () => {
    errorFor(load(['actions:', ...target(), ...action('s1', 'claude', 'prompt: x', 'declenche: []')]).errors, 'liste non vide');
    errorFor(load(['actions:', ...target(), ...action('s2', 'claude', 'prompt: x', 'declenche: texte')]).errors, 'liste non vide');
    const many = Array.from({ length: 21 }, (_, n) => [`- evenement: e${n}`, '  action: cible', '  params: { ticket: "{{ref}}" }']).flat();
    const registry = load(['actions:', ...target(), ...sonde(many)]);
    errorFor(registry.errors, '21 lignes, 20 au plus');
    assert.equal(registry.actions.some((a) => a.id === 'sonde-jira'), false);
  });

  it('20 lignes : accepté', () => {
    const rules = Array.from({ length: 20 }, (_, n) => [`- evenement: e${n}`, '  action: cible', '  params: { ticket: "{{ref}}" }']).flat();
    const registry = load(['actions:', ...target(), ...sonde(rules)]);
    assert.deepEqual(registry.errors, []);
    assert.equal((registry.actions.find((a) => a.id === 'sonde-jira') as ClaudeAction).declenche?.length, 20);
  });

  it('refuse un evenement hors motif et un doublon', () => {
    for (const bad of ['Recette', '-recette', 'a'.repeat(41), 'a b', 'recette:x']) {
      const registry = load(['actions:', ...target(), ...sonde([`- evenement: "${bad}"`, '  action: cible', '  params: { ticket: "{{ref}}" }'])]);
      errorFor(registry.errors, 'evenement : minuscules');
      assert.equal(registry.actions.some((a) => a.id === 'sonde-jira'), false, bad);
    }
    const dup = load(['actions:', ...target(), ...sonde([...okRule, ...okRule])]);
    errorFor(dup.errors, 'en double');
  });

  it('refuse une cible inconnue, la sonde elle-même et une cloud-trigger', () => {
    errorFor(load(['actions:', ...target(), ...sonde(['- { evenement: recette, action: absente }'])]).errors, 'absente du registre');
    errorFor(load(['actions:', ...target(), ...sonde(['- { evenement: recette, action: sonde-jira }'])]).errors, 'la sonde elle-même');
    const cloud = load(['actions:', ...action('nuage', 'cloud-trigger', 'trigger_id: trig_1'), ...sonde(['- { evenement: recette, action: nuage }'])]);
    errorFor(cloud.errors, 'cloud-trigger');
    assert.equal(cloud.actions.some((a) => a.id === 'sonde-jira'), false);
  });

  it('refuse un gabarit qui connaît autre chose que {{ref}} et {{cible}}', () => {
    for (const bad of ['{{autre}}', '{{ref}} {{now}}', '{{ref', 'x }} y']) {
      const registry = load(['actions:', ...target(), ...sonde(['- evenement: recette', '  action: cible', `  params: { ticket: "{{ref}}", note: "${bad}" }`])]);
      errorFor(registry.errors, 'seuls jetons permis');
    }
    assert.equal(triggerTemplateProblem('{{ref}} puis {{cible}}'), null);
    assert.match(triggerTemplateProblem('ligne\nsuivante') ?? '', /une ligne/);
    assert.match(triggerTemplateProblem('x'.repeat(501)) ?? '', /501/);
  });

  it('refuse un paramètre inconnu de la cible et un obligatoire non couvert', () => {
    errorFor(load(['actions:', ...target(), ...sonde(['- evenement: recette', '  action: cible', '  params: { ticket: "{{ref}}", fantome: "x" }'])]).errors, 'inconnu de « cible »');
    errorFor(load(['actions:', ...target(), ...sonde(['- { evenement: recette, action: cible }'])]).errors, 'obligatoire « ticket »');
    errorFor(load(['actions:', ...target(), ...sonde(['- evenement: recette', '  action: cible', '  params: { note: "{{ref}}" }'])]).errors, 'obligatoire « ticket »');
  });

  it('refuse une cible qui déclare elle-même declenche : pas de sondes en chaîne', () => {
    const chain = load(['actions:', ...target(), ...sonde(okRule, 'sonde-a'), ...sonde(['- evenement: recette', '  action: sonde-a'], 'sonde-b')]);
    errorFor(chain.errors, 'pas de sondes en chaîne');
    assert.deepEqual(chain.actions.map((a) => a.id), ['cible', 'sonde-a'], 'la sonde fautive est retirée, l\'autre reste');
  });

  it('refuse une cible dont un paramètre est de type questions (le CLI la refuse au départ), donné ou non', () => {
    const revise = action('revise', 'claude', 'prompt: "R {{retours}}"', 'params:', '  - { name: retours, type: questions, required: true }');
    const given = load(['actions:', ...revise, ...sonde(['- evenement: recette', '  action: revise', '  params: { retours: "{{ref}}" }'])]);
    errorFor(given.errors, 'reçoit les questions d\'un autre run');
    assert.equal(given.actions.some((a) => a.id === 'sonde-jira'), false);
    const mixed = action('revise2', 'claude', 'prompt: "R {{ticket}} {{retours}}"', 'params:', '  - { name: ticket, type: string, default: IDT-0 }', '  - { name: retours, type: questions, required: true }');
    const bare = load(['actions:', ...mixed, ...sonde(['- evenement: recette', '  action: revise2', '  params: { ticket: "{{ref}}" }'])]);
    errorFor(bare.errors, 'reçoit les questions d\'un autre run');
  });

  it('refuse un gabarit qui alimente un paramètre de type path', () => {
    const chemin = action('chemin', 'claude', 'prompt: "Lire {{dossier}}"', 'params:', '  - { name: dossier, type: path, required: true }');
    const registry = load(['actions:', ...chemin, ...sonde(['- evenement: recette', '  action: chemin', '  params: { dossier: "{{ref}}" }'])]);
    errorFor(registry.errors, 'de type path');
    assert.equal(registry.actions.some((a) => a.id === 'sonde-jira'), false);
    const ok = load(['actions:', ...chemin, ...sonde(['- { evenement: recette, action: chemin }'])]);
    errorFor(ok.errors, 'obligatoire « dossier »');
  });

  it('une sonde retirée ne laisse aucun state_of pendant (sondes avant lectures d\'état)', () => {
    const lecteur = action('lecteur', 'claude', 'prompt: x', 'state_of: nuage');
    const fautive = action('sonde-jira', 'claude', 'prompt: Relève.', 'state_of: nuage', 'declenche:', '  - { evenement: recette, action: absente }');
    const registry = load(['actions:', ...action('nuage', 'cloud-trigger', 'trigger_id: trig_1'), ...lecteur, ...fautive]);
    errorFor(registry.errors, 'absente du registre');
    assert.deepEqual(registry.actions.map((a) => a.id), ['nuage', 'lecteur']);
    assert.equal(registry.warnings.some((w) => /plusieurs actions lisent/.test(w.message)), false, 'la sonde retirée ne compte plus comme lecteur');
    const sane = load(['actions:', ...action('nuage', 'cloud-trigger', 'trigger_id: trig_1'), ...lecteur, ...action('sonde-jira', 'claude', 'prompt: x', 'state_of: nuage')]);
    assert.equal(sane.warnings.some((w) => /plusieurs actions lisent/.test(w.message)), true, 'témoin : sans retrait, deux lecteurs');
  });

  it('un obligatoire avec défaut n\'a pas à être couvert ; une cible sans paramètre se déclenche sans params', () => {
    const withDefault = action('defaut', 'claude', 'prompt: "x {{ticket}}"', 'params:', '  - { name: ticket, type: string, default: IDT-0 }');
    assert.deepEqual(load(['actions:', ...withDefault, ...sonde(['- { evenement: recette, action: defaut }'])]).errors, []);
    const none = action('simple', 'claude', 'prompt: x');
    assert.deepEqual(load(['actions:', ...none, ...sonde(['- { evenement: recette, action: simple }'])]).errors, []);
  });

  it('refuse une clé inconnue dans une ligne, une ligne qui n\'est pas un objet, des params qui ne sont pas un objet', () => {
    errorFor(load(['actions:', ...target(), ...sonde(['- { evenement: recette, action: cible, extra: 1 }'])]).errors, 'clé inconnue');
    errorFor(load(['actions:', ...target(), ...sonde(['- recette'])]).errors, 'chaque ligne doit être un objet');
    errorFor(load(['actions:', ...target(), ...sonde(['- { evenement: recette, action: cible, params: texte }'])]).errors, 'objet { nom: gabarit }');
  });

  it('l\'id d\'une sonde respecte le motif de source d\'ADR-0050 (40 caractères, pas de tiret en tête)', () => {
    const long = 'a'.repeat(41);
    const registry = load(['actions:', ...target(), ...sonde(okRule, long)]);
    errorFor(registry.errors, 'id d\'une sonde');
    assert.equal(registry.actions.some((a) => a.id === long), false);
    errorFor(load(['actions:', ...target(), ...sonde(okRule, '-sonde')]).errors, "id d'une sonde");
    assert.deepEqual(load(['actions:', ...target(), ...sonde(okRule, 'a'.repeat(40))]).errors, []);
  });

  it('une sonde retirée entraîne celle qui la visait', () => {
    const registry = load(['actions:', ...target(), ...sonde(['- { evenement: recette, action: absente }'], 'sonde-a'),
      ...sonde(['- { evenement: recette, action: sonde-a }'], 'sonde-b')]);
    errorFor(registry.errors, 'absente du registre');
    assert.deepEqual(registry.actions.map((a) => a.id), ['cible']);
  });
});

describe('fournit: brouillon', () => {
  it('accepté avec des paramètres obligatoires ; plusieurs actions peuvent le fournir', () => {
    const registry = load([
      'actions:',
      ...action('reponse', 'claude', 'prompt: "R {{ticket}}"', 'fournit: brouillon', 'params:', '  - { name: ticket, type: string, required: true }'),
      ...action('autre', 'claude', 'prompt: x', 'fournit: brouillon'),
    ]);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.actions.map((a) => a.runner === 'claude' && a.provides), ['brouillon', 'brouillon']);
  });

  it('refusé sur une action script', () => {
    const registry = load(['actions:', ...action('s', 'script', 'command: x.ps1', 'fournit: brouillon')]);
    errorFor(registry.errors, 'claude');
    assert.equal(registry.actions.length, 0);
  });
});

describe('declenche : garde contre l\'écriture (D322)', () => {
  const T = 'mcp__claude_ai_Atlassian_MCP__editJiraIssue';
  it('une cible qui déclare proposable_tools est refusée et la sonde retirée', () => {
    const ecrivain = action('cible', 'claude', 'prompt: "Traite {{ticket}}"', `proposable_tools: [${T}]`, 'params:', '  - { name: ticket, type: string, required: true }');
    const registry = load(['actions:', ...ecrivain, ...sonde(okRule)]);
    const issue = errorFor(registry.errors, 'déclare proposable_tools');
    assert.equal(issue.field, 'declenche');
    assert.equal(issue.message, 'declenche « recette » : « cible » déclare proposable_tools : une cible de sonde n\'écrit rien');
    assert.deepEqual(registry.actions.map((a) => a.id), ['cible']);
  });

  it('témoin : sans proposable_tools la sonde est chargée', () => {
    const registry = load(['actions:', ...target(), ...sonde(okRule)]);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.actions.map((a) => a.id), ['cible', 'sonde-jira']);
  });
});

describe('echeance (D323)', () => {
  const withEcheance = (name: string, ...params: string[]) => load(['actions:', ...action('rituel', 'claude', 'prompt: "R {{date}}"', `echeance: ${name}`, 'params:', ...params)]);
  it('un paramètre string déclaré : posé sur l\'action, absent de l\'instantané sans la clé', () => {
    const registry = withEcheance('date', '  - { name: date, type: string }');
    assert.deepEqual(registry.errors, []);
    assert.equal((registry.actions[0] as ClaudeAction).echeance, 'date');
    const plain = load(['actions:', ...action('p', 'claude', 'prompt: x')]);
    assert.equal(Object.hasOwn(plain.actions[0], 'echeance'), false);
    assert.equal(Object.hasOwn(snapshotAction(plain.actions[0], {}), 'echeance'), false);
    // Avec la clé : elle reste hors de l'instantané, donc hors de meta.json (ADR-0054, revue du 3 décembre 2026).
    assert.equal(Object.hasOwn(snapshotAction(registry.actions[0], { date: '2026-12-08' }), 'echeance'), false);
    assert.equal((registry.actions[0] as ClaudeAction).echeance, 'date', 'le registre garde la clé');
  });

  it('accepté aussi sur une action script', () => {
    const registry = load(['actions:', ...action('s', 'script', 'command: x.ps1', 'echeance: date', 'params:', '  - { name: date, type: string }')]);
    assert.equal(registry.errors.some((e) => e.field === 'echeance'), false);
  });

  it('paramètre inconnu : erreur, action non chargée, ligne donnée', () => {
    const registry = withEcheance('autre', '  - { name: date, type: string }');
    assert.equal(errorFor(registry.errors, 'autre').field, 'echeance');
    assert.equal(registry.actions.length, 0);
  });

  it('paramètre d\'un autre type que string : erreur', () => {
    for (const type of ['text', 'path']) {
      const registry = withEcheance('date', `  - { name: date, type: ${type} }`);
      assert.equal(errorFor(registry.errors, 'string').field, 'echeance', type);
      assert.equal(registry.actions.length, 0, type);
    }
  });

  it('sans params : erreur', () => {
    const registry = load(['actions:', ...action('rituel', 'claude', 'prompt: x', 'echeance: date')]);
    assert.equal(errorFor(registry.errors, 'date').field, 'echeance');
    assert.equal(registry.actions.length, 0);
  });
});
