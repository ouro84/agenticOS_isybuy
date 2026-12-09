// Chargement fédéré du registre (#11, D387 à D400) : liste explicite chargée sans accord, découverts chargés seulement
// après accord, doublons de nom écartés, accords relus par `state/fournisseurs.json`. Manifestes écrits dans un mkdtemp ;
// la configuration réelle du poste n'est jamais lue (IZY_OS_CONFIG et IZY_OS_STATE_DIR temporaires).

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { resetConfigCache } from '../src/config.ts';
import { readConsent, writeConsent } from '../src/federation/consent-file.ts';
import type { ConsentRead, ProviderDecision } from '../src/federation/consent-file.ts';
import type { FederationInput } from '../src/federation/federate.ts';
import { loadPosteRegistry, posteFederation } from '../src/federation/poste.ts';
import { LiveRegistry } from '../src/registry/live.ts';
import { loadRegistry } from '../src/registry/load.ts';
import type { ProviderStatus } from '../src/contract/providers.ts';

let base: string;
before(() => {
  base = mkdtempSync(path.join(tmpdir(), 'izy-os-federation-'));
});
after(() => rmSync(base, { recursive: true, force: true }));

let count = 0;
function write(file: string, content: string): string {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

/** Action claude minimale, avec outils et add_dirs pour le résumé. */
const action = (id: string, extra = ''): string =>
  `  - id: ${id}\n    label: Action ${id}\n    runner: claude\n    prompt: "Fais ${id}."\n${extra}`;
const manifest = (ids: string[], head = ''): string => `${head}actions:\n${ids.map((id) => action(id)).join('')}`;

interface Poste {
  /** Manifeste racine (plomberie de l'OS). */
  root: string;
  /** Racine de découverte. */
  roots: string;
  /** Dossier hors des racines, pour les explicites. */
  elsewhere: string;
  consentFile: string;
}
function poste(): Poste {
  const dir = path.join(base, `p${++count}`);
  return {
    root: write(path.join(dir, 'os', 'actions.yaml'), manifest(['os-plomberie'])),
    roots: path.join(dir, 'racine'),
    elsewhere: path.join(dir, 'ailleurs'),
    consentFile: path.join(dir, 'state', 'fournisseurs.json'),
  };
}
/** Écrit `<dossier>/<nom>/.izy-os/actions.yaml` ; rend le chemin du manifeste. */
const provider = (dir: string, name: string, content: string): string => write(path.join(dir, name, '.izy-os', 'actions.yaml'), content);

const ok = (providers: Array<Omit<ProviderDecision, 'at'>> = []): ConsentRead => ({
  state: 'ok', warnings: [], file: { schemaVersion: 1, providers: providers.map((entry) => ({ ...entry, at: '2026-12-01T10:00:00Z' })) },
});
const federation = (p: Poste, explicit: string[] = [], consent: ConsentRead = ok()): FederationInput => ({ explicit, roots: [p.roots], consent, consentFile: p.consentFile });
const statusOf = (providers: ProviderStatus[] | undefined, dir: string): ProviderStatus => {
  const found = providers?.find((entry) => entry.dir === dir);
  assert.ok(found, `fournisseur ${dir} attendu, reçu ${JSON.stringify(providers, null, 2)}`);
  return found;
};
const ids = (registry: { actions: { id: string }[] }) => registry.actions.map((entry) => entry.id);

describe('loadRegistry avec federation', () => {
  it('explicite chargé sans accord', () => {
    const p = poste();
    const file = provider(p.elsewhere, 'AgentPO', manifest(['po-a', 'po-b']));
    const registry = loadRegistry(p.root, { federation: federation(p, [file]) });
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(ids(registry), ['os-plomberie', 'po-a', 'po-b']);
    const status = statusOf(registry.providers, path.join(p.elsewhere, 'AgentPO'));
    assert.equal(status.state, 'charge');
    assert.equal(status.source, 'explicite');
    assert.equal(status.name, 'AgentPO');
    assert.equal(status.manifest, file);
    assert.equal(registry.actions[1]!.provider, 'AgentPO');
  });

  it('découvert sans décision : en attente, aucune action chargée ; actions, outils et add_dirs listés', () => {
    const p = poste();
    const extra = '    allowedTools: [Read, Grep]\n    proposable_tools: [mcp__notion__notion-create-pages]\n    add_dirs: [docs]\n';
    provider(p.roots, 'AgentQA', `actions:\n${action('qa-a', extra)}${action('qa-b')}`);
    const registry = loadRegistry(p.root, { federation: federation(p) });
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(ids(registry), ['os-plomberie']);
    const status = statusOf(registry.providers, path.join(p.roots, 'AgentQA'));
    assert.equal(status.state, 'en-attente');
    assert.equal(status.source, 'decouvert');
    assert.equal(status.name, 'AgentQA');
    assert.deepEqual(status.actions.map((entry) => entry.id), ['qa-a', 'qa-b']);
    assert.equal(status.actions[0]!.label, 'Action qa-a');
    assert.deepEqual(status.actions[0]!.allowedTools, ['Read', 'Grep']);
    assert.deepEqual(status.actions[0]!.proposableTools, ['mcp__notion__notion-create-pages']);
    assert.deepEqual(status.actions[0]!.addDirs, [path.join(p.roots, 'AgentQA', '.izy-os', 'docs')]);
    assert.deepEqual(status.actions[1]!.proposableTools, []);
    assert.deepEqual(status.actions[1]!.addDirs, []);
  });

  it('découvert accepté : chargé après les explicites', () => {
    const p = poste();
    provider(p.roots, 'AgentQA', manifest(['qa-a']));
    const explicit = provider(p.elsewhere, 'AgentPO', manifest(['po-a']));
    const registry = loadRegistry(p.root, { federation: federation(p, [explicit], ok([{ name: 'AgentQA', dir: path.join(p.roots, 'AgentQA'), decision: 'accepte' }])) });
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(ids(registry), ['os-plomberie', 'po-a', 'qa-a']);
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'AgentQA')).state, 'charge');
    assert.deepEqual(registry.providers!.map((entry) => entry.source), ['explicite', 'decouvert']);
  });

  it('découvert refusé : état refuse, rien chargé', () => {
    const p = poste();
    provider(p.roots, 'Copie', manifest(['copie-a']));
    const registry = loadRegistry(p.root, { federation: federation(p, [], ok([{ name: 'Copie', dir: path.join(p.roots, 'Copie'), decision: 'refuse' }])) });
    assert.deepEqual(ids(registry), ['os-plomberie']);
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'Copie')).state, 'refuse');
    assert.deepEqual(registry.errors, []);
  });

  it('chemin explicite redécouvert : ignoré en silence', () => {
    const p = poste();
    const file = provider(p.roots, 'AgentPO', manifest(['po-a']));
    const same = process.platform === 'win32' ? file.toUpperCase() : file;
    const registry = loadRegistry(p.root, { federation: federation(p, [same]) });
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    assert.deepEqual(ids(registry), ['os-plomberie', 'po-a']);
    assert.equal(registry.providers!.length, 1);
    assert.equal(registry.providers![0]!.source, 'explicite');
  });

  it('même nom depuis un autre dossier : écarté, l’explicite gagne', () => {
    const p = poste();
    const explicit = provider(p.elsewhere, 'AgentPO', manifest(['po-a']));
    provider(p.roots, 'AgentPO', manifest(['po-copie']));
    const accepted = ok([{ name: 'AgentPO', dir: path.join(p.roots, 'AgentPO'), decision: 'accepte' }]);
    const registry = loadRegistry(p.root, { federation: federation(p, [explicit], accepted) });
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(ids(registry), ['os-plomberie', 'po-a']);
    const loser = statusOf(registry.providers, path.join(p.roots, 'AgentPO'));
    assert.equal(loser.state, 'ecarte');
    assert.ok(loser.reason?.includes(path.join(p.elsewhere, 'AgentPO')), loser.reason);
  });

  it('entre deux découverts du même nom, le premier dossier gagne', () => {
    const p = poste();
    provider(p.roots, 'b-copie', manifest(['b-a'], 'provider: Partage\n'));
    provider(p.roots, 'A-orig', manifest(['a-a'], 'provider: Partage\n'));
    const accepted = ok([
      { name: 'Partage', dir: path.join(p.roots, 'A-orig'), decision: 'accepte' },
      { name: 'Partage', dir: path.join(p.roots, 'b-copie'), decision: 'accepte' },
    ]);
    const registry = loadRegistry(p.root, { federation: federation(p, [], accepted) });
    assert.deepEqual(ids(registry), ['os-plomberie', 'a-a']);
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'A-orig')).state, 'charge');
    const loser = statusOf(registry.providers, path.join(p.roots, 'b-copie'));
    assert.equal(loser.state, 'ecarte');
    assert.ok(loser.reason?.includes(path.join(p.roots, 'A-orig')), loser.reason);
  });

  it('copie refusée : n’écarte pas l’autre dossier du même nom', () => {
    const p = poste();
    provider(p.roots, 'A-copie', manifest(['copie-a'], 'provider: Partage\n'));
    provider(p.roots, 'B-vrai', manifest(['vrai-a'], 'provider: Partage\n'));
    provider(p.roots, 'C-autre', manifest(['autre-a'], 'provider: Partage\n'));
    const decisions = ok([
      { name: 'Partage', dir: path.join(p.roots, 'A-copie'), decision: 'refuse' },
      { name: 'Partage', dir: path.join(p.roots, 'B-vrai'), decision: 'accepte' },
    ]);
    const registry = loadRegistry(p.root, { federation: federation(p, [], decisions) });
    assert.deepEqual(ids(registry), ['os-plomberie', 'vrai-a']);
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'A-copie')).state, 'refuse');
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'B-vrai')).state, 'charge');
    const loser = statusOf(registry.providers, path.join(p.roots, 'C-autre'));
    assert.equal(loser.state, 'ecarte');
    assert.ok(loser.reason?.includes(path.join(p.roots, 'B-vrai')), loser.reason);

    const undecided = loadRegistry(p.root, { federation: federation(p, [], ok([{ name: 'Partage', dir: path.join(p.roots, 'A-copie'), decision: 'refuse' }])) });
    assert.deepEqual(ids(undecided), ['os-plomberie']);
    assert.equal(statusOf(undecided.providers, path.join(p.roots, 'B-vrai')).state, 'en-attente');
    assert.equal(statusOf(undecided.providers, path.join(p.roots, 'C-autre')).state, 'ecarte');
  });

  it('copie sans décision avant un accepté du même nom : l’accepté charge, la copie est écartée', () => {
    const p = poste();
    provider(p.roots, 'Agent-PO-wt', manifest(['po-b'], 'provider: AgentPO\n'));
    provider(p.roots, 'AgentPO', manifest(['po-a'], 'provider: AgentPO\n'));
    const accepted = ok([{ name: 'AgentPO', dir: path.join(p.roots, 'AgentPO'), decision: 'accepte' }]);
    const registry = loadRegistry(p.root, { federation: federation(p, [], accepted) });
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(ids(registry), ['os-plomberie', 'po-a']);
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'AgentPO')).state, 'charge');
    const loser = statusOf(registry.providers, path.join(p.roots, 'Agent-PO-wt'));
    assert.equal(loser.state, 'ecarte');
    assert.ok(loser.reason?.includes(path.join(p.roots, 'AgentPO')), loser.reason);
  });

  it('accepté plus loin dans l’ordre qu’un en attente et un refusé : l’accepté charge, les dossiers gardent leur ordre', () => {
    const p = poste();
    provider(p.roots, 'A-refuse', manifest(['r-a'], 'provider: Partage\n'));
    provider(p.roots, 'B-attente', manifest(['b-a'], 'provider: Partage\n'));
    provider(p.roots, 'C-accepte', manifest(['c-a'], 'provider: Partage\n'));
    provider(p.roots, 'D-attente', manifest(['d-a'], 'provider: Partage\n'));
    const decisions = ok([
      { name: 'Partage', dir: path.join(p.roots, 'A-refuse'), decision: 'refuse' },
      { name: 'Partage', dir: path.join(p.roots, 'C-accepte'), decision: 'accepte' },
    ]);
    const registry = loadRegistry(p.root, { federation: federation(p, [], decisions) });
    assert.deepEqual(ids(registry), ['os-plomberie', 'c-a']);
    assert.deepEqual(registry.providers?.map((entry) => [path.basename(entry.dir), entry.state]), [
      ['A-refuse', 'refuse'], ['B-attente', 'ecarte'], ['C-accepte', 'charge'], ['D-attente', 'ecarte'],
    ]);
    assert.ok(statusOf(registry.providers, path.join(p.roots, 'B-attente')).reason?.includes(path.join(p.roots, 'C-accepte')));
  });

  it('accords invalides : aucun accepté, un refusé redevient en attente sans masquer l’explicite du même nom', () => {
    const p = poste();
    const explicit = provider(p.elsewhere, 'AgentPO', manifest(['po-a']));
    provider(p.roots, 'A-copie', manifest(['copie-a'], 'provider: AgentPO\n'));
    provider(p.roots, 'B-qa', manifest(['qa-a'], 'provider: AgentQA\n'));
    provider(p.roots, 'C-qa', manifest(['qa-b'], 'provider: AgentQA\n'));
    const invalid: ConsentRead = { state: 'invalid', warnings: [], error: 'fournisseurs.json : JSON illisible', file: { schemaVersion: 1, providers: [] } };
    const registry = loadRegistry(p.root, { federation: federation(p, [explicit], invalid) });
    assert.deepEqual(ids(registry), ['os-plomberie', 'po-a']);
    assert.equal(statusOf(registry.providers, path.join(p.elsewhere, 'AgentPO')).state, 'charge');
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'A-copie')).state, 'ecarte');
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'B-qa')).state, 'en-attente');
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'C-qa')).state, 'ecarte');
  });

  it('accord périmé si le nom change', () => {
    const p = poste();
    provider(p.roots, 'AgentQA', manifest(['qa-a'], 'provider: Renomme\n'));
    const registry = loadRegistry(p.root, { federation: federation(p, [], ok([{ name: 'AgentQA', dir: path.join(p.roots, 'AgentQA'), decision: 'accepte' }])) });
    assert.deepEqual(ids(registry), ['os-plomberie']);
    const status = statusOf(registry.providers, path.join(p.roots, 'AgentQA'));
    assert.equal(status.state, 'en-attente');
    assert.equal(status.name, 'Renomme');
  });

  it('explicite introuvable : erreur, le reste charge', () => {
    const p = poste();
    const missing = path.join(p.elsewhere, 'Parti', '.izy-os', 'actions.yaml');
    const present = provider(p.elsewhere, 'AgentPO', manifest(['po-a']));
    const registry = loadRegistry(p.root, { federation: federation(p, [missing, present]) });
    assert.equal(registry.rootBroken, false);
    assert.deepEqual(ids(registry), ['os-plomberie', 'po-a']);
    const error = registry.errors.find((issue) => issue.field === 'providers');
    assert.ok(error, JSON.stringify(registry.errors));
    assert.equal(error.file, '<config>');
    assert.equal(error.line, 0);
    assert.ok(error.message.includes(missing));
    const status = statusOf(registry.providers, path.join(p.elsewhere, 'Parti'));
    assert.equal(status.state, 'absent');
    assert.equal(status.name, 'Parti');
  });

  it('explicite en YAML invalide : erreur, état invalide', () => {
    const p = poste();
    const broken = provider(p.elsewhere, 'Casse', 'actions: [\n');
    const registry = loadRegistry(p.root, { federation: federation(p, [broken]) });
    assert.equal(registry.rootBroken, false);
    assert.ok(registry.errors.some((issue) => issue.file === broken && /YAML invalide/.test(issue.message)), JSON.stringify(registry.errors));
    const status = statusOf(registry.providers, path.join(p.elsewhere, 'Casse'));
    assert.equal(status.state, 'invalide');
    assert.ok(status.reason);
  });

  it('découvert invalide : en attente avec son erreur, sans erreur de registre ; refusé, il reste refusé', () => {
    const p = poste();
    provider(p.roots, 'Casse', 'actions: [\n');
    provider(p.roots, 'Sain', manifest(['sain-a']));
    const pending = loadRegistry(p.root, { federation: federation(p, [], ok([{ name: 'Sain', dir: path.join(p.roots, 'Sain'), decision: 'accepte' }])) });
    assert.deepEqual(pending.errors, []);
    assert.deepEqual(ids(pending), ['os-plomberie', 'sain-a']);
    const status = statusOf(pending.providers, path.join(p.roots, 'Casse'));
    assert.equal(status.state, 'en-attente');
    assert.match(status.reason ?? '', /YAML invalide/);
    assert.deepEqual(status.actions, []);

    const refused = loadRegistry(p.root, { federation: federation(p, [], ok([{ name: 'Casse', dir: path.join(p.roots, 'Casse'), decision: 'refuse' }])) });
    assert.deepEqual(refused.errors, []);
    const refusedStatus = statusOf(refused.providers, path.join(p.roots, 'Casse'));
    assert.equal(refusedStatus.state, 'refuse');
    assert.match(refusedStatus.reason ?? '', /YAML invalide/);
  });

  it('découvert accepté puis cassé : invalide, ses erreurs au registre', () => {
    const p = poste();
    provider(p.roots, 'Casse', 'actions: [\n');
    const accepted = loadRegistry(p.root, { federation: federation(p, [], ok([{ name: 'Casse', dir: path.join(p.roots, 'Casse'), decision: 'accepte' }])) });
    assert.ok(accepted.errors.some((issue) => /YAML invalide/.test(issue.message)));
    assert.equal(accepted.rootBroken, false);
    const status = statusOf(accepted.providers, path.join(p.roots, 'Casse'));
    assert.equal(status.state, 'invalide');
    assert.match(status.reason ?? '', /YAML invalide/);
  });

  it('découvert en attente : aucun stat ni lecture hors de son manifeste', () => {
    const p = poste();
    const file = provider(p.roots, 'Curieux', [
      'include:',
      "  - '\\\\hote\\partage\\x.yaml'",
      '  - autre.yaml',
      'drift:',
      '  - { dir: ../consignes, glob: "*.md" }',
      'actions:',
      action('cur-a', '    prompt_file: consigne.md\n').replace('    prompt: "Fais cur-a."\n', ''),
      '  - id: cur-b',
      '    label: Script',
      '    runner: script',
      '    command: outil.ps1',
      '',
    ].join('\n'));
    const touched: string[] = [];
    const stat = (target: string) => {
      touched.push(target);
      return statSync(target, { bigint: true });
    };
    const read = (target: string) => {
      touched.push(target);
      return readFileSync(target, 'utf8');
    };
    const registry = loadRegistry(p.root, { stat, read, federation: federation(p) });
    const dir = path.join(p.roots, 'Curieux');
    const outside = touched.filter((target) => target.toLowerCase().startsWith(dir.toLowerCase()) && target !== file);
    assert.deepEqual(outside, []);
    assert.ok(!touched.some((target) => target.includes('hote')), JSON.stringify(touched));
    assert.ok(touched.includes(file));
    const status = statusOf(registry.providers, dir);
    assert.equal(status.state, 'en-attente');
    assert.equal(status.includesNotRead, true);
    assert.deepEqual(status.actions.map((entry) => entry.id), ['cur-a', 'cur-b']);
    assert.deepEqual(registry.drift, []);
  });

  it('découvert en attente qui s’inclut lui-même : résumé sans suivre l’include', () => {
    const p = poste();
    const file = provider(p.roots, 'Boucle', `include:\n  - actions.yaml\n  - b.yaml\n${manifest(['boucle-a'])}`);
    write(path.join(p.roots, 'Boucle', '.izy-os', 'b.yaml'), 'include:\n  - actions.yaml\n');
    const reads: string[] = [];
    const registry = loadRegistry(p.root, { read: (target) => (reads.push(target), readFileSync(target, 'utf8')), federation: federation(p) });
    assert.deepEqual(reads.filter((target) => target.includes('Boucle')), [file]);
    const status = statusOf(registry.providers, path.join(p.roots, 'Boucle'));
    assert.equal(status.state, 'en-attente');
    assert.equal(status.includesNotRead, true);
    assert.deepEqual(status.actions.map((entry) => entry.id), ['boucle-a']);
    assert.deepEqual(registry.errors, []);
  });

  it('découvert en attente trop gros : en attente, raison donnée, rien lu', () => {
    const p = poste();
    const file = provider(p.roots, 'Gros', `${manifest(['gros-a'])}# ${'x'.repeat(256 * 1024)}\n`);
    const reads: string[] = [];
    const registry = loadRegistry(p.root, { read: (target) => (reads.push(target), readFileSync(target, 'utf8')), federation: federation(p) });
    assert.ok(!reads.includes(file));
    const status = statusOf(registry.providers, path.join(p.roots, 'Gros'));
    assert.equal(status.state, 'en-attente');
    assert.match(status.reason ?? '', /256 Ko/);
    assert.deepEqual(status.actions, []);
  });

  it('accords lus après la signature de leur fichier', () => {
    const p = poste();
    const order: string[] = [];
    const input: FederationInput = {
      explicit: [], roots: [p.roots], consentFile: p.consentFile,
      get consent() {
        order.push('lecture des accords');
        return ok();
      },
    };
    const stat = (target: string) => {
      if (target === p.consentFile) order.push('signature des accords');
      return statSync(target, { bigint: true });
    };
    loadRegistry(p.root, { stat, federation: input });
    assert.deepEqual(order.slice(0, 2), ['signature des accords', 'lecture des accords']);
  });

  it('découvert accepté illisible (EBUSY) : invalide avec son erreur, pas oublié', () => {
    const p = poste();
    const file = provider(p.roots, 'AgentQA', manifest(['qa-a']));
    const stat = (target: string) => {
      if (target === file) throw Object.assign(new Error('occupé'), { code: 'EBUSY' });
      return statSync(target, { bigint: true });
    };
    const registry = loadRegistry(p.root, { stat, federation: federation(p, [], ok([{ name: 'AgentQA', dir: path.join(p.roots, 'AgentQA'), decision: 'accepte' }])) });
    const status = statusOf(registry.providers, path.join(p.roots, 'AgentQA'));
    assert.equal(status.state, 'invalide');
    assert.match(status.reason ?? '', /EBUSY/);
    assert.ok(registry.errors.some((issue) => issue.field === 'providers' && /EBUSY/.test(issue.message)), JSON.stringify(registry.errors));
    assert.equal(registry.rootBroken, false);
  });

  it('fichier d’accords invalide : aucun découvert chargé, erreur fournisseurs ; les explicites chargent', () => {
    const p = poste();
    provider(p.roots, 'AgentQA', manifest(['qa-a']));
    const explicit = provider(p.elsewhere, 'AgentPO', manifest(['po-a']));
    const invalid: ConsentRead = { state: 'invalid', warnings: [], error: 'fournisseurs.json : JSON illisible', file: { schemaVersion: 1, providers: [] } };
    const registry = loadRegistry(p.root, { federation: federation(p, [explicit], invalid) });
    assert.deepEqual(ids(registry), ['os-plomberie', 'po-a']);
    const error = registry.errors.find((issue) => issue.field === 'fournisseurs');
    assert.ok(error, JSON.stringify(registry.errors));
    assert.equal(error.file, p.consentFile);
    assert.match(error.message, /JSON illisible/);
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'AgentQA')).state, 'en-attente');
  });

  it('avertissements du fichier d’accords repris en avertissements fournisseurs', () => {
    const p = poste();
    const consent: ConsentRead = { ...ok(), warnings: ['fournisseurs.json : entrée 0 ignorée (décision inconnue)'] };
    const registry = loadRegistry(p.root, { federation: federation(p, [], consent) });
    assert.ok(registry.warnings.some((issue) => issue.field === 'fournisseurs' && /entrée 0/.test(issue.message)));
  });

  it('id en double entre explicite et découvert accepté : la première déclaration gagne', () => {
    const p = poste();
    const explicit = provider(p.elsewhere, 'AgentPO', manifest(['commun']));
    provider(p.roots, 'AgentQA', manifest(['commun', 'qa-a']));
    const registry = loadRegistry(p.root, { federation: federation(p, [explicit], ok([{ name: 'AgentQA', dir: path.join(p.roots, 'AgentQA'), decision: 'accepte' }])) });
    assert.deepEqual(ids(registry), ['os-plomberie', 'commun', 'qa-a']);
    assert.equal(registry.actions[1]!.provider, 'AgentPO');
    assert.ok(registry.errors.some((issue) => issue.field === 'id' && issue.message.includes('« commun » déjà déclaré')));
  });

  it('le fichier d’accords absent et les manifestes absents des enfants sont surveillés', () => {
    const p = poste();
    mkdirSync(path.join(p.roots, 'SansManifeste'), { recursive: true });
    const registry = loadRegistry(p.root, { federation: federation(p) });
    const watched = registry.files!.map((file) => file.path);
    assert.ok(watched.includes(p.consentFile), JSON.stringify(watched));
    assert.ok(watched.includes(path.join(p.roots, 'SansManifeste', '.izy-os', 'actions.yaml')), JSON.stringify(watched));
    assert.deepEqual(registry.providerRoots?.map((dir) => dir.path), [p.roots]);
  });

  it('sans federation, le résultat est identique à aujourd’hui', () => {
    const fixture = path.join(import.meta.dirname, 'fixtures', 'registry', 'valid', 'actions.yaml');
    const registry = loadRegistry(fixture);
    assert.equal('providers' in registry, false);
    assert.equal('providerRoots' in registry, false);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(ids(registry), ['audit', 'graphe', 'brief', 'lire-specs']);
  });

  it('drift d’un explicite pris en compte, résolu depuis son manifeste', () => {
    const p = poste();
    const file = provider(p.elsewhere, 'AgentPO', `drift:\n  - { dir: ../consignes, glob: "*.md" }\n${manifest(['po-a'])}`);
    const registry = loadRegistry(p.root, { federation: federation(p, [file]) });
    assert.deepEqual(registry.warnings, []);
    assert.deepEqual(registry.drift?.map((entry) => entry.dir), [path.join(p.elsewhere, 'AgentPO', 'consignes')]);
  });

  it('drift d’un découvert en attente ignoré', () => {
    const p = poste();
    provider(p.roots, 'AgentQA', `drift:\n  - { dir: ../consignes, glob: "*.md" }\n${manifest(['qa-a'])}`);
    const registry = loadRegistry(p.root, { federation: federation(p) });
    assert.deepEqual(registry.drift, []);
    assert.deepEqual(registry.warnings, []);
  });

  it('drift d’un include toujours ignoré', () => {
    const p = poste();
    write(path.join(p.elsewhere, 'AgentPO', '.izy-os', 'inclus.yaml'), 'drift:\n  - { dir: x, glob: "*.md" }\n');
    const file = provider(p.elsewhere, 'AgentPO', `include:\n  - inclus.yaml\n${manifest(['po-a'])}`);
    const registry = loadRegistry(p.root, { federation: federation(p, [file]) });
    assert.deepEqual(registry.drift, []);
    assert.ok(registry.warnings.some((issue) => issue.field === 'drift' && /hors d'actions.yaml racine/.test(issue.message)));
  });
});

describe('loadPosteRegistry', () => {
  const saved: Record<string, string | undefined> = {};
  const KEYS = ['IZY_OS_CONFIG', 'IZY_OS_STATE_DIR'];
  before(() => {
    for (const key of KEYS) saved[key] = process.env[key];
  });
  after(() => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    resetConfigCache();
  });

  /** Configuration de test : registre racine, liste explicite, racine de découverte ; état dans un dossier temporaire. */
  function configure(p: Poste, explicit: string[], extra: string[] = []): void {
    const quote = (value: string) => `'${value.replaceAll('\'', '\'\'')}'`;
    const file = write(path.join(path.dirname(p.consentFile), '..', 'config.yaml'), [
      `registry: ${quote(p.root)}`,
      `providers: [${explicit.map(quote).join(', ')}]`,
      `providerRoots: [${quote(p.roots)}]`,
      ...extra,
      '',
    ].join('\n'));
    process.env.IZY_OS_CONFIG = file;
    process.env.IZY_OS_STATE_DIR = path.dirname(p.consentFile);
    resetConfigCache();
  }

  it('posteFederation charge les explicites sans accord', () => {
    const p = poste();
    const explicit = provider(p.elsewhere, 'AgentPO', manifest(['po-a']));
    provider(p.roots, 'AgentQA', manifest(['qa-a']));
    configure(p, [explicit]);
    const input = posteFederation();
    assert.deepEqual(input.explicit, [explicit]);
    assert.deepEqual(input.roots, [p.roots]);
    // Lus au premier accès, après la construction : un accord écrit entre-temps est vu.
    mkdirSync(path.dirname(p.consentFile), { recursive: true });
    writeConsent({ schemaVersion: 1, providers: [] }, p.consentFile);
    assert.equal(input.consent.state, 'ok');
    assert.equal(input.consent, input.consent);
    assert.equal(input.consentFile, p.consentFile);
    const registry = loadPosteRegistry(p.root);
    assert.deepEqual(ids(registry), ['os-plomberie', 'po-a']);
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'AgentQA')).state, 'en-attente');
  });

  it('valeurs de poste de la configuration (#221) : substituées dans le registre du poste, pas dans un autre', () => {
    const p = poste();
    const code = path.join(p.elsewhere, 'code');
    mkdirSync(code, { recursive: true });
    const body = `poste:\n  code: { type: dossier }\nactions:\n${action('po-a', "    add_dirs: ['{{poste.code}}']\n")}`;
    const explicit = provider(p.elsewhere, 'AgentPO', body);
    configure(p, [explicit], ['poste:', '  AgentPO:', `    code: '${code.replaceAll('\'', '\'\'')}'`]);
    const registry = loadPosteRegistry(p.root);
    assert.deepEqual(registry.errors, []);
    const loaded = registry.actions.find((entry) => entry.id === 'po-a');
    assert.deepEqual(loaded?.runner === 'claude' && loaded.addDirs, [code]);
    // Un registre passé explicitement ne reçoit aucune valeur de la configuration.
    const isolated = loadPosteRegistry(explicit);
    assert.deepEqual(ids(isolated), []);
    assert.match(isolated.errors.map((issue) => issue.message).join('\n'), /valeur non réglée ; écrire poste\.AgentPO\.code/);
  });

  it('valeurs de l’OS (#51, D491) : runsDir et subjectsDir de la configuration, pour le seul registre du poste', () => {
    const p = poste();
    const runs = path.join(p.elsewhere, 'donnees', 'runs');
    const sujets = path.join(p.elsewhere, 'donnees', 'sujets');
    mkdirSync(runs, { recursive: true });
    mkdirSync(sujets, { recursive: true });
    const body = `actions:\n${action('po-a', "    add_dirs: ['{{os.runs}}', '{{os.sujets}}']\n")}`;
    const explicit = provider(p.elsewhere, 'AgentPO', body);
    const quote = (value: string) => `'${value.replaceAll('\'', '\'\'')}'`;
    configure(p, [explicit], [`runsDir: ${quote(runs)}`, `subjectsDir: ${quote(sujets)}`]);
    const savedRuns = process.env.IZY_OS_RUNS_DIR;
    const savedSubjects = process.env.IZY_OS_SUBJECTS_DIR;
    delete process.env.IZY_OS_RUNS_DIR;
    delete process.env.IZY_OS_SUBJECTS_DIR;
    try {
      const registry = loadPosteRegistry(p.root);
      assert.deepEqual(registry.errors, []);
      const loaded = registry.actions.find((entry) => entry.id === 'po-a');
      assert.deepEqual(loaded?.runner === 'claude' && loaded.addDirs, [runs, sujets]);
      // Un registre passé explicitement ne reçoit pas les dossiers de l'OS.
      assert.match(loadPosteRegistry(explicit).errors.map((issue) => issue.message).join('\n'), /\{\{os\.runs\}\} : valeur de l'OS indisponible/);
    } finally {
      if (savedRuns === undefined) delete process.env.IZY_OS_RUNS_DIR; else process.env.IZY_OS_RUNS_DIR = savedRuns;
      if (savedSubjects === undefined) delete process.env.IZY_OS_SUBJECTS_DIR; else process.env.IZY_OS_SUBJECTS_DIR = savedSubjects;
    }
  });

  it('un autre manifeste que le registre du poste reste isolé', () => {
    const p = poste();
    const explicit = provider(p.elsewhere, 'AgentPO', manifest(['po-a']));
    configure(p, [explicit]);
    const other = write(path.join(p.elsewhere, 'fixture', 'actions.yaml'), manifest(['seul']));
    const registry = loadPosteRegistry(other);
    assert.deepEqual(ids(registry), ['seul']);
    assert.equal('providers' in registry, false);
  });
});

describe('LiveRegistry fédéré', () => {
  it('un fournisseur nouveau sous une racine, puis son accord, relisent le registre et changent la version', () => {
    const p = poste();
    mkdirSync(p.roots, { recursive: true });
    // Accords relus à chaque chargement, comme posteFederation.
    const live = new LiveRegistry(p.root, {
      load: (file, options) => loadRegistry(file, { ...options, federation: { explicit: [], roots: [p.roots], consent: readConsent(p.consentFile), consentFile: p.consentFile } }),
    });
    const first = live.current();
    assert.deepEqual(first.registry.providers, []);

    provider(p.roots, 'AgentQA', manifest(['qa-a']));
    const discovered = live.current();
    assert.ok(discovered.version > first.version);
    assert.equal(statusOf(discovered.registry.providers, path.join(p.roots, 'AgentQA')).state, 'en-attente');

    mkdirSync(path.dirname(p.consentFile), { recursive: true });
    writeConsent({ schemaVersion: 1, providers: [{ name: 'AgentQA', dir: path.join(p.roots, 'AgentQA'), decision: 'accepte', at: '2026-12-01T10:00:00Z' }] }, p.consentFile);
    const accepted = live.current();
    assert.ok(accepted.version > discovered.version);
    assert.deepEqual(ids(accepted.registry), ['os-plomberie', 'qa-a']);
  });
});
