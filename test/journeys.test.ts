// Parcours des fournisseurs (ADR-0029, issue #36) : lecture du bloc `parcours`, vérifications croisées, empreinte du
// registre vivant, préremplissage d'une étape à partir d'un sujet.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { declaredParams, expandStepParams, prefillFor, resolveJourneys } from '../src/registry/journeys.ts';
import type { ActionParam } from '../src/registry/schema.ts';
import { LiveRegistry } from '../src/registry/live.ts';
import { loadRegistry } from '../src/registry/load.ts';
import { CLI_FLAG_NAMES } from '../src/registry/schema.ts';
import type { Journey } from '../src/registry/schema.ts';

const fixtures = path.join(import.meta.dirname, 'fixtures', 'registry', 'parcours', 'actions.yaml');
let root: string;
let counter = 0;
before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-journeys-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

/** Écrit des manifestes dans un dossier neuf et charge le registre depuis `actions.yaml`. */
function load(files: Record<string, string>) {
  const dir = path.join(root, `r${++counter}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'ok.ps1'), 'exit 0', 'utf8');
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text, 'utf8');
  return loadRegistry(path.join(dir, 'actions.yaml'));
}

const ACTIONS = `actions:
  - { id: ok, label: OK, runner: script, command: ok.ps1 }
  - id: agent
    label: Agent
    runner: claude
    prompt: "Bonjour {{cle}}."
    params:
      - { name: cle }
  - { id: nuage, label: Nuage, runner: cloud-trigger, trigger_id: t }
`;

const issueTexts = (issues: { message: string }[]) => issues.map((issue) => issue.message);

describe('fixtures parcours/', () => {
  const registry = loadRegistry(fixtures);

  it('un parcours en erreur écarte ce parcours seul : actions et autres parcours restent chargés (A7)', () => {
    assert.deepEqual(registry.journeys!.map((journey) => journey.id), ['produit', 'avec-orphelin']);
    assert.deepEqual(registry.actions.map((action) => action.id), ['ok', 'simple', 'nuage']);
    assert.equal(registry.errors.length, 2);
    for (const error of registry.errors) {
      assert.match(error.file, /fournisseur\.yaml$/);
      assert.ok(error.line > 0, error.message);
    }
    assert.match(registry.errors[0].message, /« absent » n'est pas une étape/);
    assert.equal(registry.errors[0].line, 32);
    assert.match(registry.errors[1].message, /seuls jetons permis/);
  });

  it('avertissements : action introuvable, cloud-trigger, paramètre non déclaré, action en double, étape inatteignable', () => {
    const texts = issueTexts(registry.warnings);
    assert.equal(texts.length, 5);
    assert.ok(texts.some((text) => /action « qa-absente » introuvable au registre, l'étape est un jalon/.test(text)));
    assert.ok(texts.some((text) => /cloud-trigger/.test(text) && /jalon/.test(text)));
    assert.ok(texts.some((text) => /ne déclare pas le paramètre « inconnu »/.test(text)));
    assert.ok(texts.some((text) => /étape « recette » .* action « simple » déjà portée par l'étape « spec »/.test(text)));
    assert.ok(texts.some((text) => /« orphelin » .* inatteignable depuis l'entrée « debut »/.test(text)));
  });

  it('graphe : prédécesseur implicite, `apres` complet, jalons et paramètres résolus', () => {
    const produit = registry.journeys!.find((journey) => journey.id === 'produit')!;
    assert.equal(produit.provider, 'Fournisseur');
    assert.equal(produit.label, 'Sujet produit');
    const step = (id: string) => produit.steps.find((candidate) => candidate.id === id)!;
    assert.deepEqual(produit.steps.map((candidate) => candidate.id), ['discovery', 'spec', 'testabilite', 'refinement', 'livraison', 'recette', 'livre']);
    assert.deepEqual(step('discovery').after, []);
    assert.deepEqual(step('spec').after, ['discovery', 'refinement']);
    assert.deepEqual(step('testabilite').after, ['spec']);
    assert.deepEqual(step('recette').after, ['livraison']);
    assert.equal(step('discovery').action, undefined);
    assert.equal(step('spec').action, 'simple');
    assert.equal(step('spec').declaredAction, undefined);
    assert.equal(step('testabilite').action, undefined);
    assert.equal(step('testabilite').declaredAction, 'qa-absente');
    assert.deepEqual(step('testabilite').params, {});
    assert.equal(step('livraison').declaredAction, 'nuage');
    assert.deepEqual(step('recette').params, { cle: '{{sujet.jira}}' });
  });

  it('`agenticos actions` affiche les avertissements (A7)', async () => {
    const { spawnSync } = await import('node:child_process');
    const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
    const result = spawnSync(process.execPath, [cli, 'actions', '--registry', fixtures], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /2 erreur\(s\)/);
    assert.match(result.stderr, /5 avertissement\(s\)/);
    assert.match(result.stderr, /qa-absente/);
  });
});

describe('lecture du bloc parcours', () => {
  const journeyOf = (steps: string, extra = '') => `parcours:\n  - id: p\n    label: P\n${extra}    etapes:\n${steps}\n${ACTIONS}`;

  it('cycle accepté : un retour est une révision, aucune erreur ni étape inatteignable', () => {
    const registry = load({
      'actions.yaml': journeyOf('      - { id: a, label: A, apres: [c] }\n      - { id: b, label: B }\n      - { id: c, label: C }'),
    });
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    assert.deepEqual(registry.journeys![0].steps.map((step) => step.after), [['c'], ['a'], ['b']]);
  });

  it('même id de parcours dans deux manifestes : le second est ignoré, avec fichier et ligne du premier', () => {
    const registry = load({
      'actions.yaml': `include: [autre.yaml]\n${journeyOf('      - { id: a, label: Second }')}`,
      'autre.yaml': 'parcours:\n  - id: p\n    label: Premier\n    etapes:\n      - { id: a, label: Premier }\n',
    });
    assert.equal(registry.journeys!.length, 1);
    assert.equal(registry.journeys![0].label, 'Premier');
    assert.equal(registry.errors.length, 1);
    assert.match(registry.errors[0].message, /« p » déjà déclaré en .*autre\.yaml:2/);
  });

  const invalid: [string, string, RegExp][] = [
    ['étape en double', '      - { id: a, label: A }\n      - { id: a, label: B }', /« a » déjà déclarée/],
    ['`apres` vers une étape inconnue', '      - { id: a, label: A }\n      - { id: b, label: B, apres: [zz] }', /« zz » n'est pas une étape de ce parcours/],
    ['`apres` vide', '      - { id: a, label: A, apres: [] }', /1 à 20/],
    ['`apres` en double', '      - { id: a, label: A }\n      - { id: b, label: B, apres: [a, a] }', /listé deux fois/],
    ['`params` sur un jalon', '      - { id: a, label: A, params: { cle: x } }', /params sans action/],
    ['jeton inconnu', '      - { id: a, label: A, action: agent, params: { cle: "{{now}}" } }', /seuls jetons permis/],
    ['jeton mal formé', '      - { id: a, label: A, action: agent, params: { cle: "{{sujet.autre}}" } }', /seuls jetons permis/],
    ['modèle non texte', '      - { id: a, label: A, action: agent, params: { cle: 12 } }', /modèle texte attendu/],
    ['nom de paramètre invalide', '      - { id: a, label: A, action: agent, params: { "a-b": x } }', /invalide/],
    ['id d\'étape invalide', '      - { id: A_b, label: A }', /identifiant d'étape attendu/],
    ['libellé vide', '      - { id: a, label: "" }', /texte non vide/],
    ['libellé multiligne', '      - { id: a, label: "x\\ny" }', /une seule ligne/],
    ['action invalide', '      - { id: a, label: A, action: "Pas Bon" }', /identifiant d'action/],
    ['liste d\'étapes vide', '      []', /liste non vide/],
  ];
  for (const [label, steps, message] of invalid) {
    it(`${label} : erreur avec ligne, parcours écarté`, () => {
      const registry = load({ 'actions.yaml': journeyOf(steps) });
      assert.deepEqual(registry.journeys, []);
      assert.ok(registry.errors.some((error) => message.test(error.message) && error.line > 0), JSON.stringify(registry.errors));
      assert.deepEqual(registry.actions.map((action) => action.id), ['ok', 'agent', 'nuage']);
    });
  }

  it('plus de 30 étapes ou de 50 parcours : erreur', () => {
    const many = Array.from({ length: 31 }, (_, i) => `      - { id: e${i}, label: E }`).join('\n');
    assert.match(load({ 'actions.yaml': journeyOf(many) }).errors[0].message, /31 étapes déclarées, 30 au plus/);
    const journeys = Array.from({ length: 51 }, (_, i) => `  - { id: p${i}, label: P, etapes: [{ id: a, label: A }] }`).join('\n');
    const registry = load({ 'actions.yaml': `parcours:\n${journeys}\n${ACTIONS}` });
    assert.deepEqual(registry.journeys, []);
    assert.match(registry.errors[0].message, /51 parcours déclarés, 50 au plus/);
  });

  it('champs inconnus : avertissement, ignorés ; `parcours` qui n\'est pas une liste : erreur', () => {
    const registry = load({
      'actions.yaml': journeyOf('      - { id: a, label: A, couleur: bleu }', '    chef: moi\n'),
    });
    assert.deepEqual(registry.errors, []);
    assert.equal(registry.warnings.filter((warning) => /champ inconnu/.test(warning.message)).length, 2);
    const broken = load({ 'actions.yaml': `parcours: {}\n${ACTIONS}` });
    assert.match(broken.errors[0].message, /liste de parcours/);
  });

  it('étapes : action déclarée valide mais non lançable devient jalon, paramètre déclaré conservé', () => {
    const registry = load({
      'actions.yaml': journeyOf('      - { id: a, label: A, action: agent, params: { cle: "{{sujet.jira}}" } }\n      - { id: b, label: B, action: nuage }\n      - { id: c, label: C, action: fantome }'),
    });
    const steps = registry.journeys![0].steps;
    assert.deepEqual(steps.map((step) => step.action), ['agent', undefined, undefined]);
    assert.deepEqual(steps.map((step) => step.declaredAction), [undefined, 'nuage', 'fantome']);
    assert.deepEqual(steps[0].params, { cle: '{{sujet.jira}}' });
    assert.equal(registry.warnings.length, 2);
  });

  it('une action qui déclare un paramètre `sujet` est en erreur au chargement (A8)', () => {
    assert.ok((CLI_FLAG_NAMES as readonly string[]).includes('sujet'));
    const registry = load({
      'actions.yaml': 'actions:\n  - id: x\n    label: X\n    runner: claude\n    prompt: "{{sujet}}"\n    params:\n      - { name: sujet }\n',
    });
    assert.ok(registry.errors.some((error) => /sujet/.test(error.message)), JSON.stringify(registry.errors));
    assert.deepEqual(registry.actions, []);
  });
});

describe('resolveJourneys (pure)', () => {
  const journey = (id: string): Journey => ({
    id, label: id, provider: 'P', source: { file: 'f', line: 1 },
    steps: [{ id: 'a', label: 'A', after: [], params: {}, source: { file: 'f', line: 2 } }],
  });

  it('doublon et plafond de 50 parcours', () => {
    const raw = [journey('x'), journey('x'), ...Array.from({ length: 50 }, (_, i) => journey(`j${i}`))];
    const resolved = resolveJourneys(raw, []);
    assert.equal(resolved.journeys.length, 50);
    assert.equal(resolved.errors.length, 2);
    assert.match(resolved.errors[0].message, /déjà déclaré/);
    assert.match(resolved.errors[1].message, /plus de 50 parcours/);
  });
});

describe('action portée par deux étapes (D63, ADR-0032)', () => {
  const step = (id: string, after: string[], action?: string) => ({ id, label: id, after, params: {}, ...(action && { action }), source: { file: 'f', line: 1 } });
  const make = (steps: Journey['steps']): Journey => ({ id: 'p', label: 'P', provider: 'F', source: { file: 'f', line: 1 }, steps });
  const actions = [{ id: 'x', label: 'X', runner: 'script', params: [] }] as never;

  it('un avertissement par doublon, le parcours est gardé', () => {
    const { journeys, errors, warnings } = resolveJourneys([make([step('a', [], 'x'), step('b', ['a'], 'x')])], actions);
    assert.equal(errors.length, 0);
    assert.equal(journeys.length, 1);
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].message, 'étape « b » du parcours « p » : action « x » déjà portée par l\'étape « a », ses runs vont à « a »');
  });

  it('une action par étape : aucun avertissement', () => {
    const two = [{ id: 'x', label: 'X', runner: 'script', params: [] }, { id: 'y', label: 'Y', runner: 'script', params: [] }] as never;
    assert.deepEqual(resolveJourneys([make([step('a', [], 'x'), step('b', ['a'], 'y')])], two).warnings, []);
  });
});

describe('empreinte du registre vivant', () => {
  it('un parcours modifié change la version', () => {
    const dir = path.join(root, `live-${++counter}`);
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'actions.yaml');
    const old = new Date('2026-01-01T00:00:00Z');
    const write = (steps: string) => {
      writeFileSync(file, `parcours:\n  - id: p\n    label: P\n    etapes:\n${steps}\n${ACTIONS}`, 'utf8');
      utimesSync(file, old, old);
    };
    write('      - { id: a, label: A }');
    const live = new LiveRegistry(file, { now: () => Date.parse('2026-11-09T12:00:00Z') });
    const first = live.current();
    assert.equal(live.current().version, first.version);
    write('      - { id: a, label: A }\n      - { id: b, label: B }');
    const second = live.current();
    assert.notEqual(second.fingerprint, first.fingerprint);
    assert.equal(second.version, first.version + 1);
  });
});

describe('declaredParams (from_subject, #119)', () => {
  const param = (name: string, extra: Partial<ActionParam> = {}): ActionParam => ({ name, type: 'string', required: false, ...extra });

  it('jira : première clé du sujet ; sans pattern, la première tout court', () => {
    assert.deepEqual(declaredParams([param('cle', { fromSubject: 'jira' })], { jira: ['IDT-1', 'IDT-2'] }), { cle: 'IDT-1' });
  });

  it('jira : première clé qui respecte le pattern du paramètre, valeur entière comparée', () => {
    const campagne = param('campagne', { fromSubject: 'jira', pattern: '(IDT|IAM)-[0-9]+' });
    assert.deepEqual(declaredParams([campagne], { jira: ['MT-3', 'IAM-9', 'IDT-1'] }), { campagne: 'IAM-9' });
    assert.deepEqual(declaredParams([campagne], { jira: ['MT-3', 'XIDT-1'] }), {}, 'aucune clé qui convienne : rien');
  });

  it('sujet sans clé, paramètre sans from_subject ou plusieurs paramètres : seuls ceux qui déclarent la source', () => {
    assert.deepEqual(declaredParams([param('cle', { fromSubject: 'jira' })], { jira: [] }), {});
    assert.deepEqual(declaredParams([param('autre'), param('cle', { fromSubject: 'jira' }), param('bis', { fromSubject: 'jira' })], { jira: ['IDT-5'] }), { cle: 'IDT-5', bis: 'IDT-5' });
  });
});

describe('expandStepParams et prefillFor', () => {
  const subject = { title: 'Facturation, lot 2', jira: ['IDT-1', 'IDT-2'] };
  const step = { params: { besoin: 'Spécifier « {{sujet.titre}} » ({{ sujet.jira }})', cle: '{{sujet.jira}}', vide: '{{sujet.jira}}{{sujet.jira}}' } };

  it('{{sujet.jira}} = première clé ; titre inséré ; espaces permis dans les accolades (A9)', () => {
    assert.deepEqual(expandStepParams(step, subject), {
      besoin: 'Spécifier « Facturation, lot 2 » (IDT-1)', cle: 'IDT-1', vide: 'IDT-1IDT-1',
    });
  });

  it('sujet sans clé : paramètre absent du résultat, un texte non vide est gardé (A9)', () => {
    assert.deepEqual(expandStepParams(step, { title: 'T', jira: [] }), { besoin: 'Spécifier « T » ()' });
    assert.deepEqual(expandStepParams({ params: { cle: '{{sujet.jira}}', autre: '  {{sujet.jira}} ' } }, { title: 'T', jira: [] }), {});
  });

  it('prefillFor : première étape dont l\'action résolue est demandée ; null sinon', () => {
    const journeyWith = (): Journey => ({
      id: 'p', label: 'P', provider: 'F', source: { file: 'f', line: 1 },
      steps: [
        { id: 'jalon', label: 'J', declaredAction: 'agent', after: [], params: {}, source: { file: 'f', line: 1 } },
        { id: 'un', label: 'Un', action: 'agent', after: ['jalon'], params: { cle: '{{sujet.jira}}' }, source: { file: 'f', line: 2 } },
        { id: 'deux', label: 'Deux', action: 'agent', after: ['un'], params: { cle: '{{sujet.titre}}' }, source: { file: 'f', line: 3 } },
      ],
    });
    assert.deepEqual(prefillFor(journeyWith(), 'agent', subject), { stepId: 'un', params: { cle: 'IDT-1' } });
    assert.equal(prefillFor(journeyWith(), 'autre', subject), null);
  });
});
