// `agenticos fournisseur` (#11) : décision pure, puis `runProviderDecision` contre une configuration temporaire.
// AGENTICOS_CONFIG, AGENTICOS_STATE_DIR et AGENTICOS_LOCK_DIR pointent un dossier jetable ; jamais le poste réel.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, before, beforeEach, describe, it } from 'node:test';
import { resetConfigCache } from '../src/config.ts';
import type { ProviderStatus } from '../src/contract/providers.ts';
import { applyProviderDecision, FEDERATION_PREFIX, parseProviderArgs, runProviderDecision } from '../src/federation/command.ts';
import { decisionFor, parseConsent } from '../src/federation/consent-file.ts';
import type { ConsentRead } from '../src/federation/consent-file.ts';

const NOW = new Date('2026-12-08T10:00:00.000Z');
const DIR = path.resolve(tmpdir(), 'racine', 'AgentQA');
const status = (extra: Partial<ProviderStatus> = {}): ProviderStatus => ({
  name: 'AgentQA', dir: DIR, manifest: path.join(DIR, '.agenticos', 'actions.yaml'), source: 'decouvert', state: 'en-attente', actions: [], ...extra,
});
const consent = (providers: Array<{ name: string; dir: string; decision: 'accepte' | 'refuse'; at: string }> = []): ConsentRead => ({
  state: providers.length ? 'ok' : 'absent', warnings: [], file: { schemaVersion: 1, providers },
});

describe('applyProviderDecision', () => {
  it('accepter un découvert en attente écrit {name, dir, decision, at}', () => {
    const result = applyProviderDecision(consent(), status(), 'accepte', NOW);
    assert.ok(result.ok);
    assert.equal(result.changed, true);
    assert.deepEqual(result.file, { schemaVersion: 1, providers: [{ name: 'AgentQA', dir: DIR, decision: 'accepte', at: '2026-12-08T10:00:00.000Z' }] });
    assert.match(result.message, /^Fournisseur AgentQA accepté/);
  });

  it('refuser puis accepter remplace la décision, sans toucher aux autres', () => {
    const other = { name: 'Autre', dir: path.resolve(tmpdir(), 'racine', 'Autre'), decision: 'accepte' as const, at: '2026-12-01T10:00:00Z' };
    const refused = applyProviderDecision(consent([other]), status(), 'refuse', NOW);
    assert.ok(refused.ok);
    const accepted = applyProviderDecision({ state: 'ok', warnings: [], file: refused.file }, status({ state: 'refuse' }), 'accepte', new Date('2026-12-09T10:00:00.000Z'));
    assert.ok(accepted.ok && accepted.changed);
    assert.deepEqual(accepted.file.providers.map((entry) => [entry.name, entry.decision]), [['Autre', 'accepte'], ['AgentQA', 'accepte']]);
    assert.equal(accepted.file.providers[1]!.at, '2026-12-09T10:00:00.000Z');
  });

  it('même décision : changed false, fichier inchangé', () => {
    const current = consent([{ name: 'AgentQA', dir: DIR, decision: 'refuse', at: '2026-12-01T10:00:00Z' }]);
    const result = applyProviderDecision(current, status({ state: 'refuse' }), 'refuse', NOW);
    assert.ok(result.ok);
    assert.equal(result.changed, false);
    assert.equal(result.file, current.file);
  });

  it('refuse un explicite, et l’accord d’un écarté', () => {
    const explicit = applyProviderDecision(consent(), status({ source: 'explicite', state: 'charge' }), 'refuse', NOW);
    assert.ok(!explicit.ok && /configuration/.test(explicit.reason));
    const ecarte = applyProviderDecision(consent(), status({ state: 'ecarte', reason: 'même nom que C:\\x' }), 'accepte', NOW);
    assert.ok(!ecarte.ok && /écarté/.test(ecarte.reason));
  });

  it('un écarté se refuse pour le faire taire (D402)', () => {
    const result = applyProviderDecision(consent(), status({ state: 'ecarte', reason: 'même nom que C:\\x' }), 'refuse', NOW);
    assert.ok(result.ok && result.changed);
    assert.deepEqual(result.file.providers.map((entry) => [entry.name, entry.dir, entry.decision]), [['AgentQA', DIR, 'refuse']]);
    assert.match(result.message, /^Fournisseur AgentQA refusé/);
  });

  it('nom à espace ou accentué : accepté, relu sans avertissement, décision retrouvée (aller-retour)', () => {
    let current = consent();
    const targets = ['Mes agents', 'Équipe données'].map((name) => status({ name, dir: path.resolve(tmpdir(), 'racine', name) }));
    for (const target of targets) {
      const result = applyProviderDecision(current, target, 'accepte', NOW);
      assert.ok(result.ok && result.changed, JSON.stringify(result));
      current = parseConsent(JSON.stringify(result.file));
      assert.equal(current.state, 'ok');
      assert.deepEqual(current.warnings, []);
    }
    for (const target of targets) assert.equal(decisionFor(current, target.name, target.dir), 'accepte', target.name);
  });

  it('dossier que le lecteur ignorerait : refus, rien écrit', () => {
    for (const dir of [path.resolve(tmpdir(), 'racine', 'Agent\u200dQA'), path.resolve(tmpdir(), 'racine', 'Agent\u00adQA'), path.resolve(tmpdir(), 'x'.repeat(1100))]) {
      const result = applyProviderDecision(consent(), status({ dir }), 'accepte', NOW);
      assert.ok(!result.ok && /dossier/.test(result.reason), JSON.stringify(result).slice(0, 200));
    }
  });

  it('nom que le lecteur ignorerait : refus, rien écrit', () => {
    for (const name of ['a'.repeat(129), 'a\u0007b']) {
      const result = applyProviderDecision(consent(), status({ name }), 'accepte', NOW);
      assert.ok(!result.ok && /nom de fournisseur invalide/.test(result.reason), JSON.stringify(result));
    }
  });

  it('un découvert invalide, chargé ou refusé reste décidable', () => {
    for (const state of ['invalide', 'charge', 'refuse'] as const) {
      assert.ok(applyProviderDecision(consent(), status({ state }), 'refuse', NOW).ok, state);
    }
  });
});

describe('parseProviderArgs', () => {
  it('accepte un verbe et un dossier absolu', () => {
    assert.deepEqual(parseProviderArgs({ positionals: ['accepter'], dossier: DIR }), { decision: 'accepte', dir: DIR });
    assert.deepEqual(parseProviderArgs({ positionals: ['refuser'], dossier: DIR }), { decision: 'refuse', dir: DIR });
  });

  it('erreurs d’usage', () => {
    for (const input of [
      { positionals: [] }, { positionals: ['effacer'], dossier: DIR }, { positionals: ['accepter'] },
      { positionals: ['accepter'], dossier: 'relatif/AgentQA' }, { positionals: ['accepter', 'x'], dossier: DIR },
    ]) assert.ok('error' in parseProviderArgs(input), JSON.stringify(input));
  });
});

describe('runProviderDecision', () => {
  let scratch: string;
  let roots: string;
  let state: string;
  const saved: Record<string, string | undefined> = {};
  const KEYS = ['AGENTICOS_CONFIG', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR'];
  const write = (file: string, text: string): string => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
    return file;
  };
  const manifest = (id: string): string => `actions:\n  - id: ${id}\n    label: ${id}\n    runner: claude\n    prompt: "Fais ${id}."\n`;
  const quote = (value: string): string => `'${value.replaceAll("'", "''")}'`;
  const consentFile = (): string => path.join(state, 'fournisseurs.json');
  const run = async (dir: string, decision: 'accepte' | 'refuse') => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await runProviderDecision(dir, decision, { now: () => NOW, log: (line) => out.push(line), error: (line) => err.push(line) });
    return { code, out, err };
  };

  before(() => {
    for (const key of KEYS) saved[key] = process.env[key];
  });
  beforeEach(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-fed-cmd-'));
    roots = path.join(scratch, 'racine');
    state = path.join(scratch, 'state');
    mkdirSync(state, { recursive: true });
    mkdirSync(path.join(scratch, 'lock'));
    const registry = write(path.join(scratch, 'os', 'actions.yaml'), manifest('os-plomberie'));
    write(path.join(roots, 'AgentQA', '.agenticos', 'actions.yaml'), manifest('qa-a'));
    write(path.join(roots, 'AgentPO', '.agenticos', 'actions.yaml'), manifest('po-dup'));
    write(path.join(roots, 'Renomme', '.agenticos', 'actions.yaml'), `provider: AutreNom
${manifest('rn-a')}`);
    const explicit = write(path.join(scratch, 'ailleurs', 'AgentPO', '.agenticos', 'actions.yaml'), manifest('po-a'));
    process.env.AGENTICOS_CONFIG = write(path.join(scratch, 'config.yaml'),
      `registry: ${quote(registry)}\nproviders: [${quote(explicit)}]\nproviderRoots: [${quote(roots)}]\n`);
    process.env.AGENTICOS_STATE_DIR = state;
    process.env.AGENTICOS_LOCK_DIR = path.join(scratch, 'lock');
    resetConfigCache();
  });
  afterEach(() => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    resetConfigCache();
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('accepte un découvert : fichier écrit avec le dossier de la découverte, rien sur stderr', async () => {
    const result = await run(path.join(roots, 'AgentQA'), 'accepte');
    assert.equal(result.code, 0);
    assert.deepEqual(result.err, []);
    const written = JSON.parse(readFileSync(consentFile(), 'utf8'));
    assert.deepEqual(written.providers.map((entry: { name: string; decision: string }) => [entry.name, entry.decision]), [['AgentQA', 'accepte']]);
    assert.equal(written.providers[0].dir, path.join(roots, 'AgentQA'));
    // Deuxième appel identique : déjà dans cet état, fichier intact.
    const first = readFileSync(consentFile(), 'utf8');
    assert.equal((await run(path.join(roots, 'AgentQA'), 'accepte')).code, 0);
    assert.equal(readFileSync(consentFile(), 'utf8'), first);
  });

  it('le dossier et le nom écrits viennent de la découverte, jamais de l’argument', async () => {
    // Forme non normalisée : le registre garde le dossier résolu.
    const raw = `${roots}${path.sep}AgentQA${path.sep}..${path.sep}AgentQA${path.sep}`;
    assert.equal((await run(raw, 'accepte')).code, 0);
    assert.equal(JSON.parse(readFileSync(consentFile(), 'utf8')).providers[0].dir, path.join(roots, 'AgentQA'));
    // Nom du manifeste (`provider:`), différent du dossier.
    assert.equal((await run(path.join(roots, 'Renomme'), 'accepte')).code, 0);
    const written = JSON.parse(readFileSync(consentFile(), 'utf8')).providers;
    assert.deepEqual(written.map((entry: { name: string; dir: string }) => [entry.name, entry.dir]),
      [['AgentQA', path.join(roots, 'AgentQA')], ['AutreNom', path.join(roots, 'Renomme')]]);
  });

  it('casse différente du dossier (Windows) : dossier écrit tel que découvert', { skip: process.platform !== 'win32' }, async () => {
    assert.equal((await run(path.join(roots, 'AgentQA').toUpperCase(), 'accepte')).code, 0);
    assert.equal(JSON.parse(readFileSync(consentFile(), 'utf8')).providers[0].dir, path.join(roots, 'AgentQA'));
  });

  it('dossier non découvert : refus préfixé, code 2, rien écrit', async () => {
    for (const dir of [path.join(scratch, 'hors-racine'), path.join(roots, 'Inexistant'), path.join(scratch, 'ailleurs', 'AgentPO')]) {
      const result = await run(dir, 'accepte');
      assert.equal(result.code, 2, dir);
      assert.equal(result.err.length, 1);
      assert.ok(result.err[0]!.startsWith(FEDERATION_PREFIX));
    }
    assert.throws(() => readFileSync(consentFile()), /ENOENT/);
  });

  it('fournisseur écarté par l’explicite : refus, code 2', async () => {
    const result = await run(path.join(roots, 'AgentPO'), 'accepte');
    assert.equal(result.code, 2);
    assert.match(result.err[0]!, /^Fournisseur impossible : .*écarté/);
  });

  it('dossier que le lecteur ignorerait (U+200D) : refus préfixé, fichier intact, le reste décidable', async () => {
    write(path.join(roots, 'Agent\u200dQA', '.agenticos', 'actions.yaml'), manifest('zwj-a'));
    assert.equal((await run(path.join(roots, 'AgentQA'), 'accepte')).code, 0);
    const before = readFileSync(consentFile(), 'utf8');
    const refused = await run(path.join(roots, 'Agent\u200dQA'), 'accepte');
    assert.equal(refused.code, 2);
    assert.equal(refused.err.length, 1);
    assert.ok(refused.err[0]!.startsWith(FEDERATION_PREFIX), refused.err[0]);
    assert.match(refused.err[0]!, /dossier/);
    assert.equal(readFileSync(consentFile(), 'utf8'), before);
    // Le fichier reste lisible sans avertissement : une décision suivante passe.
    const next = await run(path.join(roots, 'AgentQA'), 'refuse');
    assert.deepEqual(next.err, []);
    assert.equal(next.code, 0);
  });

  it('explicite et découvert dans le même dossier : la décision vise le découvert, comme la route', async () => {
    const registry = path.join(scratch, 'os', 'actions.yaml');
    const explicit = write(path.join(roots, 'Double', '.agenticos', 'explicite.yaml'), manifest('double-a'));
    write(path.join(roots, 'Double', '.agenticos', 'actions.yaml'), manifest('double-copie'));
    write(process.env.AGENTICOS_CONFIG!, `registry: ${quote(registry)}\nproviders: [${quote(explicit)}]\nproviderRoots: [${quote(roots)}]\n`);
    resetConfigCache();
    const result = await run(path.join(roots, 'Double'), 'refuse');
    assert.deepEqual(result.err, []);
    assert.equal(result.code, 0);
    const written = JSON.parse(readFileSync(consentFile(), 'utf8'));
    assert.deepEqual(written.providers.map((entry: { name: string; decision: string }) => [entry.name, entry.decision]), [['Double', 'refuse']]);
  });

  it('copie écartée refusée (D402) : code 0, puis vue comme refusée, la règle d’accord inchangée', async () => {
    const result = await run(path.join(roots, 'AgentPO'), 'refuse');
    assert.equal(result.code, 0);
    assert.deepEqual(result.err, []);
    const written = JSON.parse(readFileSync(consentFile(), 'utf8'));
    assert.deepEqual(written.providers.map((entry: { name: string; dir: string; decision: string }) => [entry.name, entry.dir, entry.decision]),
      [['AgentPO', path.join(roots, 'AgentPO'), 'refuse']]);
    // Refusée, la copie se tait : elle n'est plus écartée, et l'accepter la ferait de nouveau écarter.
    const again = await run(path.join(roots, 'AgentPO'), 'accepte');
    assert.equal(again.code, 0);
    const third = await run(path.join(roots, 'AgentPO'), 'accepte');
    assert.equal(third.code, 2);
    assert.match(third.err[0]!, /écarté/);
  });

  it('fichier invalide jamais écrasé : code 2', async () => {
    writeFileSync(consentFile(), '{ pas du json');
    const result = await run(path.join(roots, 'AgentQA'), 'accepte');
    assert.equal(result.code, 2);
    assert.ok(result.err[0]!.startsWith(FEDERATION_PREFIX));
    assert.equal(readFileSync(consentFile(), 'utf8'), '{ pas du json');
  });

  it('entrée ignorée à la lecture : refus, fichier intact', async () => {
    const text = JSON.stringify({ schemaVersion: 1, providers: [{ name: 'x', dir: 'relatif', decision: 'accepte', at: 'hier' }] });
    writeFileSync(consentFile(), text);
    const result = await run(path.join(roots, 'AgentQA'), 'refuse');
    assert.equal(result.code, 2);
    assert.equal(readFileSync(consentFile(), 'utf8'), text);
  });
});
