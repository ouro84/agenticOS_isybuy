import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { LegacyEntry } from '../src/providers/agentpo-journal.ts';
import { createApp } from '../src/server/app.ts';
import { RunIndex } from '../src/server/index.ts';
import { MarksStore } from '../src/server/marks.ts';
import { MAX_BODY_BYTES, normalizeText, parseRunQuery, readBody, SearchIndex } from '../src/server/search.ts';
import type { BodyReader, BodySource, RunFilters, SearchCandidate } from '../src/server/search.ts';
import type { RunSummary } from '../src/server/view.ts';
import { runMeta } from './fixtures/runs/setup.ts';
import { waitUntil } from './helpers/wait.ts';

const roots: string[] = [];
after(() => {
  for (const root of roots) {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // EBUSY et consorts ignorés.
    }
  }
});

// Hors OneDrive, et jamais le state/ de la racine.
const temp = (prefix: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  roots.push(dir);
  return dir;
};
process.env.AGENTICOS_STATE_DIR = temp('agenticos-state-');

const parse = (query: string) => parseRunQuery(new URL(`http://127.0.0.1/api/runs?${query}`));
const filtersOf = (query: string): RunFilters => {
  const parsed = parse(query);
  assert.ok(parsed.ok, `${query} : ${'error' in parsed ? parsed.error : ''}`);
  return parsed.filters;
};
const rejected = (query: string) => {
  const parsed = parse(query);
  assert.equal(parsed.ok, false, query);
};

describe('parseRunQuery (AC-4)', () => {
  it('sans paramètre : rien de filtré, limit 200 ; paramètre vide = absent', () => {
    assert.deepEqual(filtersOf(''), { q: null, action: null, status: null, from: null, to: null, limit: 200 });
    assert.deepEqual(filtersOf('q=&action=&status=&from=&to=&limit='), { q: null, action: null, status: null, from: null, to: null, limit: 200 });
    assert.deepEqual(filtersOf('status=,'), filtersOf(''));
  });

  it('q : trim, vide = absent, 200 caractères au plus', () => {
    assert.equal(filtersOf('q=%20%20hygi%C3%A8ne%20').q, 'hygiène');
    assert.equal(filtersOf('q=%20%20%20').q, null);
    assert.equal(filtersOf(`q=${'x'.repeat(200)}`).q?.length, 200);
    assert.equal(filtersOf(`q=%20${'x'.repeat(200)}%20`).q?.length, 200);
    rejected(`q=${'x'.repeat(201)}`);
  });

  it('status : liste ou paramètre répété, valeurs ADR-0005 seulement', () => {
    assert.deepEqual(filtersOf('status=OK,PARTIEL').status, ['OK', 'PARTIEL']);
    assert.deepEqual(filtersOf('status=OK&status=PARTIEL').status, ['OK', 'PARTIEL']);
    assert.deepEqual(filtersOf('status=OK,%20PANNE,OK').status, ['OK', 'PANNE']);
    assert.deepEqual(filtersOf('status=EN_COURS').status, ['EN_COURS']);
    for (const value of ['FAUX', 'ok', 'OK,FAUX', 'A-VALIDER']) rejected(`status=${value}`);
  });

  it('action : valeur libre, vide = absent', () => {
    assert.equal(filtersOf('action=audit-hygiene').action, 'audit-hygiene');
    assert.equal(filtersOf('action=').action, null);
  });

  it('dates AAAA-MM-JJ en heure locale, from à 00:00, to à 23:59:59.999', () => {
    const filters = filtersOf('from=2026-10-13&to=2026-10-13');
    assert.equal(filters.from, new Date(2026, 9, 13).getTime());
    assert.equal(filters.to, new Date(2026, 9, 13, 23, 59, 59, 999).getTime());
    assert.equal(filtersOf('from=2024-02-29').from, new Date(2024, 1, 29).getTime());
  });

  it('dates ISO avec heure : locale sans fuseau, Z et décalage, millisecondes', () => {
    assert.equal(filtersOf('from=2026-10-15T10:00').from, new Date(2026, 9, 15, 10, 0).getTime());
    assert.equal(filtersOf('from=2026-10-15T10:00:30').from, new Date(2026, 9, 15, 10, 0, 30).getTime());
    assert.equal(filtersOf('from=2026-10-15T10:00:00Z').from, Date.UTC(2026, 9, 15, 10));
    assert.equal(filtersOf('from=2026-10-15T10:00:00.5Z').from, Date.UTC(2026, 9, 15, 10, 0, 0, 500));
    assert.equal(filtersOf('from=2026-10-15T10:00:00%2B02:00').from, Date.UTC(2026, 9, 15, 8));
    assert.equal(filtersOf('from=2026-10-15T10:00:00-01:30').from, Date.UTC(2026, 9, 15, 11, 30));
  });

  it('dates invalides : regex stricte puis composantes', () => {
    for (const value of ['2026-02-30', '2026-02-29', '1', '2026', '2026-1-05', '2026-13-01', '2026-00-10', '2026-10-32', '2026-10-15T25:00',
      '2026-10-15T10:60', '2026-10-15T10:00:61', '2026-10-15 10:00', '2026-10-15T10', '2026-10-15T10:00:00%2B02:60', '2026-10-15T10:00:00.1234Z',
      'hier', '2026-10-15Z', '%2B2026-10-15']) {
      rejected(`from=${value}`);
      rejected(`to=${value}`);
    }
  });

  it('from > to : refusé ; from = to : accepté', () => {
    rejected('from=2026-10-15&to=2026-10-14');
    rejected('from=2026-10-15T10:00Z&to=2026-10-15T09:59Z');
    assert.ok(parse('from=2026-10-15T10:00Z&to=2026-10-15T10:00Z').ok);
  });

  it('limit : entier de 1 à 1000', () => {
    assert.equal(filtersOf('limit=1').limit, 1);
    assert.equal(filtersOf('limit=1000').limit, 1000);
    assert.equal(filtersOf('limit=0100').limit, 100);
    for (const value of ['0', '-1', '1e3', 'abc', '1001', '9999', '01000', '1.5', '%2010']) rejected(`limit=${value}`);
  });
});

describe('normalizeText', () => {
  it('sans casse ni accents, dans les deux sens', () => {
    assert.equal(normalizeText('Hygiène ÉLÉMENTAIRE'), 'hygiene elementaire');
    assert.ok(normalizeText('audit hygiene').includes(normalizeText('HYGIÈNE')));
    assert.ok(normalizeText('Audit Hygiène').includes(normalizeText('hygiene')));
  });
});

// --- SearchIndex ---

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function settle(times = 5): Promise<void> {
  for (let i = 0; i < times; i++) await tick();
}

function summary(id: string, patch: Partial<RunSummary> = {}): RunSummary {
  return {
    id, legacy: false, actionId: 'essai', label: 'Essai', provider: 'Fixture', runner: 'script', status: 'OK', cause: null,
    createdAt: '2026-10-14T08:00:00.000Z', startedAt: '2026-10-14T08:00:00.000Z', endedAt: '2026-10-14T08:01:00.000Z',
    durationMs: 60_000, costUsd: null, sessionId: null, parentRunId: null, readAt: null, hasTranscript: false, outputsCount: 0,
    ...patch,
  };
}

/** Run avec un report.md réel (la version vient de son stat). */
function runCandidate(dir: string, id: string, report: string, patch: Partial<RunSummary> = {}): SearchCandidate {
  const file = path.join(dir, `${id}.md`);
  writeFileSync(file, report);
  return { summary: summary(id, patch), source: { kind: 'run', id, file } };
}

/** Lecteur tenu en suspens : chaque lecture attend que le test la libère. */
function heldReader() {
  const calls: { source: BodySource; resolve: (text: string) => void; reject: (error: Error) => void }[] = [];
  const reader: BodyReader = (source) => new Promise((resolve, reject) => calls.push({ source, resolve, reject }));
  return { reader, calls };
}

const NO_FILTER: Omit<RunFilters, 'limit'> = { q: null, action: null, status: null, from: null, to: null };
const search = (index: SearchIndex, q: string, candidates: SearchCandidate[]) => index.query({ ...NO_FILTER, q }, candidates);

describe('SearchIndex (AC-4)', () => {
  it('pending pendant le chargement ; trouvable sur label, actionId et cause avant le corps', async () => {
    const dir = temp('agenticos-search-');
    const held = heldReader();
    const index = new SearchIndex({ reader: held.reader });
    const candidates = [
      runCandidate(dir, 'a', 'corps alpha', { label: 'Audit hygiène', cause: 'Mot clé absent' }),
      runCandidate(dir, 'b', 'corps beta'),
      { summary: summary('c', { status: 'EN_COURS' }), source: null },
    ];
    const first = search(index, 'hygiene', candidates);
    assert.deepEqual(first.matches.map((run) => run.id), ['a']);
    assert.deepEqual(first.indexed, { reports: 0, pending: 2 });
    assert.deepEqual(search(index, 'MOT CLE', candidates).matches.map((run) => run.id), ['a']);
    assert.deepEqual(search(index, 'beta', candidates).matches, [], 'corps non chargé');

    await settle();
    assert.equal(held.calls.length, 1, 'un seul fichier en vol');
    held.calls[0].resolve('---\nstatut: OK\n---\n\ncorps alpha');
    await settle();
    assert.equal(held.calls.length, 2);
    assert.deepEqual(search(index, 'beta', candidates).indexed, { reports: 1, pending: 1 });
    held.calls[1].resolve('corps beta');
    await settle();
    const done = search(index, 'beta', candidates);
    assert.deepEqual(done.matches.map((run) => run.id), ['b']);
    assert.deepEqual(done.indexed, { reports: 2, pending: 0 });
    assert.deepEqual(search(index, 'statut', candidates).matches, [], 'frontmatter hors du haystack');
  });

  it('jeton de version : une lecture périmée est jetée et relue ; jamais trouvé sur l’ancien corps', async () => {
    const dir = temp('agenticos-search-');
    const held = heldReader();
    const index = new SearchIndex({ reader: held.reader });
    let candidates = [runCandidate(dir, 'a', 'ancien')];
    index.reconcile(candidates);
    await settle();
    candidates = [runCandidate(dir, 'a', 'nouveau corps plus long')];
    index.reconcile(candidates);
    held.calls[0].resolve('ancien');
    await settle();
    assert.equal(held.calls.length, 2, 'relu à la nouvelle version');
    assert.deepEqual(search(index, 'ancien', candidates).matches, []);
    held.calls[1].resolve('nouveau corps plus long');
    await settle();
    assert.deepEqual(search(index, 'nouveau', candidates).matches.map((run) => run.id), ['a']);

    // Modifié sans événement ni réconciliation : la requête voit la nouvelle version et n'utilise pas l'ancien corps.
    writeFileSync(path.join(dir, 'a.md'), 'troisième version, encore plus longue');
    const stale = search(index, 'nouveau', candidates);
    assert.deepEqual(stale.matches, []);
    assert.equal(stale.indexed.pending, 1);
  });

  it('un run retiré pendant sa lecture n’est jamais réinséré', async () => {
    const dir = temp('agenticos-search-');
    const held = heldReader();
    const index = new SearchIndex({ reader: held.reader });
    const candidates = [runCandidate(dir, 'a', 'retire')];
    index.reconcile(candidates);
    await settle();
    index.reconcile([]);
    held.calls[0].resolve('retire');
    await settle();
    // Revenu à la même version : rien n'a été gardé, il faut le relire.
    assert.equal(search(index, 'retire', candidates).indexed.pending, 1);
    assert.deepEqual(search(index, 'retire', candidates).matches, []);
  });

  it('lecture en échec : traitée (pas pending), erreur search:<id>, retentée si la version change', async () => {
    const dir = temp('agenticos-search-');
    const held = heldReader();
    const index = new SearchIndex({ reader: held.reader });
    let candidates = [runCandidate(dir, 'a', 'x')];
    index.reconcile(candidates);
    await settle();
    held.calls[0].reject(Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' }));
    await settle();
    assert.deepEqual(index.reconcile(candidates).indexed, { reports: 0, pending: 0 });
    assert.ok(index.errors().some((error) => error.id === 'search:a' && /EBUSY/.test(error.message)));
    candidates = [runCandidate(dir, 'a', 'version suivante')];
    assert.equal(index.reconcile(candidates).indexed.pending, 1);
    await settle();
    held.calls[1].resolve('version suivante');
    await settle();
    assert.deepEqual(index.errors(), []);
    // report.md absent : échec immédiat, sans lecture.
    const missing: SearchCandidate = { summary: summary('m'), source: { kind: 'run', id: 'm', file: path.join(dir, 'absent.md') } };
    assert.equal(index.reconcile([...candidates, missing]).indexed.pending, 0);
    assert.equal(held.calls.length, 2);
    assert.ok(index.errors().some((error) => error.id === 'search:m'));
  });

  it('corps tronqué à 512 Ko avant normalisation', async () => {
    const dir = temp('agenticos-search-');
    const index = new SearchIndex({ reader: async () => `debutunique ${'a'.repeat(MAX_BODY_BYTES)} finunique` });
    const candidates = [runCandidate(dir, 'a', 'x')];
    index.reconcile(candidates);
    await settle();
    assert.deepEqual(search(index, 'debutunique', candidates).matches.map((run) => run.id), ['a']);
    assert.deepEqual(search(index, 'finunique', candidates).matches, []);
  });

  it('lecteur par défaut : .md sans BOM, .log brut sans clôture, accents ; rapport hors dossier jamais lu', async () => {
    const root = temp('agenticos-search-');
    const journalDir = path.join(root, 'routines');
    mkdirSync(journalDir);
    mkdirSync(path.join(root, 'ailleurs'));
    writeFileSync(path.join(journalDir, 'r.md'), '﻿STATUT: OK\n\nAudit hygiène complet');
    writeFileSync(path.join(journalDir, 'g.log'), 'mise a jour\n```\nbloc\n```\n');
    writeFileSync(path.join(root, 'ailleurs', 'x.md'), 'secretdehors');
    const legacy = (id: string, reportPath: string): SearchCandidate => {
      const entry = {
        id, legacy: true, provider: 'AgentPO', routine: 'hygiene', rawStatus: 'OK', actionId: 'audit-hygiene', actionKnown: true,
        status: 'OK', cause: null, startedAt: '2026-10-13T12:00:00.000Z', endedAt: '2026-10-13T12:01:00.000Z', durationMs: 60_000, reportPath,
      } satisfies LegacyEntry;
      return { summary: summary(id, { legacy: true, label: 'Routine' }), source: { kind: 'legacy', id, entry, journalDir } };
    };
    const reads: BodySource[] = [];
    const index = new SearchIndex({ reader: (source) => {
      reads.push(source);
      return readBody(source);
    } });
    const candidates = [
      legacy('legacy:md', path.join(journalDir, 'r.md')),
      legacy('legacy:log', path.join(journalDir, 'g.log')),
      legacy('legacy:evil', path.join(root, 'ailleurs', 'x.md')),
      legacy('legacy:txt', path.join(journalDir, 'r.txt')),
      runCandidate(root, 'run', '---\nstatut: OK\n---\n\nHygiene du corps'),
    ];
    assert.equal(index.reconcile(candidates).indexed.pending, 3);
    await waitUntil(() => index.reconcile(candidates).indexed.pending === 0, { what: 'corps indexés', stepMs: 10 });
    assert.deepEqual(index.reconcile(candidates).indexed, { reports: 3, pending: 0 });
    assert.deepEqual(search(index, 'HYGIENE', candidates).matches.map((run) => run.id).sort(), ['legacy:md', 'run']);
    assert.deepEqual(search(index, 'hygiène', candidates).matches.map((run) => run.id).sort(), ['legacy:md', 'run']);
    assert.deepEqual(search(index, 'mise a jour\n```', candidates).matches.map((run) => run.id), ['legacy:log']);
    assert.deepEqual(search(index, '````', candidates).matches, [], 'pas de clôture ajoutée');
    assert.deepEqual(search(index, 'secretdehors', candidates).matches, []);
    assert.ok(!reads.some((source) => source.id === 'legacy:evil' || source.id === 'legacy:txt'), 'jamais lu');
    const errors = index.errors().map((error) => error.id).sort();
    assert.deepEqual(errors, ['search:legacy:evil', 'search:legacy:txt']);
  });

  it('filtres combinés (ET) : action, statut, période inclusive', () => {
    const index = new SearchIndex({ reader: async () => '' });
    const at = (iso: string) => ({ startedAt: iso, createdAt: iso });
    const candidates: SearchCandidate[] = [
      { summary: summary('a', { actionId: 'x', status: 'OK', ...at('2026-10-13T00:00:00.000Z') }), source: null },
      { summary: summary('b', { actionId: 'x', status: 'PANNE', ...at('2026-10-13T23:59:59.999Z') }), source: null },
      { summary: summary('c', { actionId: 'y', status: 'PANNE', ...at('2026-10-14T00:00:00.000Z') }), source: null },
      { summary: summary('d', { actionId: 'x', status: 'PARTIEL', startedAt: null, createdAt: '2026-10-12T23:59:59.999Z' }), source: null },
    ];
    const ids = (filters: Partial<Omit<RunFilters, 'limit'>>) => index.query({ ...NO_FILTER, ...filters }, candidates).matches.map((run) => run.id);
    assert.deepEqual(ids({ action: 'x' }), ['a', 'b', 'd']);
    assert.deepEqual(ids({ action: 'x', status: ['PANNE', 'PARTIEL'] }), ['b', 'd']);
    assert.deepEqual(ids({ from: Date.parse('2026-10-13T00:00:00.000Z'), to: Date.parse('2026-10-13T23:59:59.999Z') }), ['a', 'b']);
    assert.deepEqual(ids({ to: Date.parse('2026-10-12T23:59:59.999Z') }), ['d'], 'createdAt quand startedAt manque');
    assert.deepEqual(ids({ action: 'inconnue' }), []);
  });

  it('paramètre principal (#79) : un run en cours, sans CR, se trouve par la valeur de son paramètre, sans casse ni accents', () => {
    const index = new SearchIndex({ reader: async () => '' });
    const preview = (value: string, name = 'ticket') => ({ name, value, truncated: false, others: 0 });
    const candidates: SearchCandidate[] = [
      { summary: summary('a', { status: 'EN_COURS', paramPreview: preview('IDT-4521') }), source: null },
      { summary: summary('b', { status: 'EN_COURS', paramPreview: preview('Évolution très « spéciale »', 'texte') }), source: null },
      { summary: summary('c', { status: 'EN_COURS' }), source: null },
      { summary: summary('d', { status: 'EN_COURS', paramPreview: null }), source: null },
    ];
    const ids = (q: string) => search(index, q, candidates).matches.map((run) => run.id);
    assert.deepEqual(ids('idt-4521'), ['a']);
    assert.deepEqual(ids('IDT-45'), ['a']);
    assert.deepEqual(ids('evolution tres'), ['b']);
    assert.deepEqual(ids('ÉVOLUTION'), ['b']);
    assert.deepEqual(ids('ticket'), [], 'le nom du paramètre ne se cherche pas, seulement sa valeur');
    assert.deepEqual(ids('IDT-9999'), []);
  });

  it('sans paramPreview (absent ou null), la recherche se comporte comme avant : label, actionId, cause, corps', () => {
    const index = new SearchIndex({ reader: async () => '' });
    const candidates: SearchCandidate[] = [
      { summary: summary('a', { label: 'Audit hygiène', actionId: 'audit-hygiene', cause: 'Mot clé absent' }), source: null },
      { summary: summary('b', { paramPreview: null }), source: null },
    ];
    const ids = (q: string) => search(index, q, candidates).matches.map((run) => run.id);
    assert.deepEqual(ids('hygiene'), ['a']);
    assert.deepEqual(ids('mot cle'), ['a']);
    assert.deepEqual(ids('essai'), ['b']);
    assert.deepEqual(ids('introuvable'), []);
  });
});

describe('recherche — charge (AC-4)', () => {
  // Plus de borne sur la médiane (issue #32) : elle dépendait de la charge de la machine. Le test garde l'indexation
  // complète et les résultats exacts sur 200 CR de 100 Ko ; la médiane reste mesurée, en diagnostic seulement.
  it('200 CR de 100 Ko : indexation complète, recherche exacte, médiane mesurée', { timeout: 120_000 }, async (t) => {
    const root = temp('agenticos-charge-');
    const runs = path.join(root, 'runs');
    mkdirSync(runs);
    const words = ['audit', 'hygiene', 'sprint', 'graphe', 'reporting', 'ticket', 'jira', 'statut', 'livraison', 'recette'];
    const line = Array.from({ length: 2_000 }, (_, i) => words[(i * 7) % words.length]).join(' ');
    for (let n = 0; n < 200; n++) {
      const id = `20261001-${String(100000 + n)}-charge-${String(n).padStart(4, '0')}`;
      mkdirSync(path.join(runs, id));
      let body = `---\nstatut: OK\n---\n\n# CR ${n}\n`;
      while (Buffer.byteLength(body) < 100 * 1024) body += `${line} ${n}\n`;
      writeFileSync(path.join(runs, id, 'report.md'), body);
      writeFileSync(path.join(runs, id, 'meta.json'), JSON.stringify(runMeta(id, {
        status: 'OK', createdAt: '2026-10-01T08:00:00.000Z', startedAt: '2026-10-01T08:00:00.000Z', endedAt: '2026-10-01T08:01:00.000Z',
      })));
    }
    process.env.AGENTICOS_RUNS_DIR = runs;
    const index = new RunIndex({ watch: false });
    index.start();
    const marks = new MarksStore({ index, dir: path.join(root, 'state') });
    marks.start();
    const searchIndex = new SearchIndex();
    const app = createApp({ index, marks, search: searchIndex, distDir: root, getPort: () => 1 });
    searchIndex.start(index);
    try {
      const get = async (query: string) => {
        const response = await app.request(`/api/runs?${query}`, { headers: { host: '127.0.0.1:1' } });
        assert.equal(response.status, 200);
        return response.json() as Promise<{ total: number; indexed: { reports: number; pending: number } }>;
      };
      // Plafond anti-blocage élargi : lire 20 Mo de CR sous charge peut dépasser les 30 s par défaut.
      const indexed = await waitUntil(async () => {
        const current = (await get('q=x')).indexed;
        return current.pending === 0 ? current : undefined;
      }, { what: '200 CR indexés', ceilingMs: 100_000 });
      assert.deepEqual(indexed, { reports: 200, pending: 0 });
      assert.equal((await get('q=recette')).total, 200);
      // Mots fréquents du corps en tête : le balayage ne peut pas sauter de texte.
      const NOT_FOUND = `q=${encodeURIComponent('recette livraison introuvable')}`;
      await get(NOT_FOUND);
      const times: number[] = [];
      for (let i = 0; i < 5; i++) {
        const start = performance.now();
        const result = await get(NOT_FOUND);
        times.push(performance.now() - start);
        assert.equal(result.total, 0);
      }
      times.sort((a, b) => a - b);
      t.diagnostic(`médiane ${times[2].toFixed(1)} ms sur 200 CR de 100 Ko (${times.map((time) => time.toFixed(1)).join(', ')})`);
    } finally {
      searchIndex.stop();
      index.stop();
    }
  });
});
