// Chargement fédéré du registre (#11, D387 à D400) : liste explicite chargée sans accord, découverts chargés seulement
// après accord, doublons de nom écartés, accords relus par `state/fournisseurs.json`. Manifestes écrits dans un mkdtemp ;
// la configuration réelle du poste n'est jamais lue (AGENTICOS_CONFIG et AGENTICOS_STATE_DIR temporaires).

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
  base = mkdtempSync(path.join(tmpdir(), 'agenticos-federation-'));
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
/** Écrit `<dossier>/<nom>/.agenticos/actions.yaml` ; rend le chemin du manifeste. */
const provider = (dir: string, name: string, content: string): string => write(path.join(dir, name, '.agenticos', 'actions.yaml'), content);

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
    assert.deepEqual(status.actions[0]!.addDirs, [path.join(p.roots, 'AgentQA', '.agenticos', 'docs')]);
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
    const missing = path.join(p.elsewhere, 'Parti', '.agenticos', 'actions.yaml');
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

  it('découvert invalide : en attente avec son erreur, sans erreur de registre ; accepté, ses erreurs apparaissent', () => {
    const p = poste();
    provider(p.roots, 'Casse', 'actions: [\n');
    provider(p.roots, 'Sain', manifest(['sain-a']));
    const pending = loadRegistry(p.root, { federation: federation(p, [], ok([{ name: 'Sain', dir: path.join(p.roots, 'Sain'), decision: 'accepte' }])) });
    assert.deepEqual(pending.errors, []);
    assert.deepEqual(ids(pending), ['os-plomberie', 'sain-a']);
    const status = statusOf(pending.providers, path.join(p.roots, 'Casse'));
    assert.equal(status.state, 'invalide');
    assert.match(status.reason ?? '', /YAML invalide/);
    assert.deepEqual(status.actions, []);

    const accepted = loadRegistry(p.root, { federation: federation(p, [], ok([{ name: 'Casse', dir: path.join(p.roots, 'Casse'), decision: 'accepte' }])) });
    assert.ok(accepted.errors.some((issue) => /YAML invalide/.test(issue.message)));
    assert.equal(accepted.rootBroken, false);
    assert.equal(statusOf(accepted.providers, path.join(p.roots, 'Casse')).state, 'invalide');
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
    assert.ok(watched.includes(path.join(p.roots, 'SansManifeste', '.agenticos', 'actions.yaml')), JSON.stringify(watched));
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
    write(path.join(p.elsewhere, 'AgentPO', '.agenticos', 'inclus.yaml'), 'drift:\n  - { dir: x, glob: "*.md" }\n');
    const file = provider(p.elsewhere, 'AgentPO', `include:\n  - inclus.yaml\n${manifest(['po-a'])}`);
    const registry = loadRegistry(p.root, { federation: federation(p, [file]) });
    assert.deepEqual(registry.drift, []);
    assert.ok(registry.warnings.some((issue) => issue.field === 'drift' && /hors d'actions.yaml racine/.test(issue.message)));
  });
});

describe('loadPosteRegistry', () => {
  const saved: Record<string, string | undefined> = {};
  const KEYS = ['AGENTICOS_CONFIG', 'AGENTICOS_STATE_DIR'];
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
  function configure(p: Poste, explicit: string[]): void {
    const quote = (value: string) => `'${value.replaceAll('\'', '\'\'')}'`;
    const file = write(path.join(path.dirname(p.consentFile), '..', 'config.yaml'), [
      `registry: ${quote(p.root)}`,
      `providers: [${explicit.map(quote).join(', ')}]`,
      `providerRoots: [${quote(p.roots)}]`,
      '',
    ].join('\n'));
    process.env.AGENTICOS_CONFIG = file;
    process.env.AGENTICOS_STATE_DIR = path.dirname(p.consentFile);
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
    assert.equal(input.consent.state, 'absent');
    assert.equal(input.consentFile, p.consentFile);
    const registry = loadPosteRegistry(p.root);
    assert.deepEqual(ids(registry), ['os-plomberie', 'po-a']);
    assert.equal(statusOf(registry.providers, path.join(p.roots, 'AgentQA')).state, 'en-attente');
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
