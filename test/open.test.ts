// Ouvrir le fichier source d'une question (#29) : résolution bornée aux dossiers de l'action (resolveOpenable) et
// route POST /api/runs/:id/questions/:qid/open. L'ouvreur est toujours simulé : aucun fichier n'est ouvert pour de vrai.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Question } from '../src/runs/questions.ts';
import { resolveOpenable } from '../src/server/open.ts';
import { startServer } from '../src/server/serve.ts';
import type { ServerHandle } from '../src/server/serve.ts';
import { runMeta } from './fixtures/runs/setup.ts';

let root: string;
let cwd: string;
let outside: string;

const touch = (file: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, 'x');
  return file;
};

describe('resolveOpenable', () => {
  before(() => {
    root = mkdtempSync(path.join(tmpdir(), 'agenticos-open-'));
    cwd = path.join(root, 'cwd');
    outside = path.join(root, 'dehors');
    mkdirSync(cwd, { recursive: true });
    mkdirSync(outside, { recursive: true });
    touch(path.join(cwd, 'livrable.md'));
    touch(path.join(cwd, 'LIVRABLE.MD'));
    touch(path.join(cwd, 'livrable.ps1'));
    touch(path.join(cwd, 'sans-extension'));
    touch(path.join(outside, 'autre.md'));
    mkdirSync(path.join(cwd, 'dossier.md'));
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  it('fichier .md sous le cwd (relatif ou absolu) : ok, chemin réel', () => {
    const relative = resolveOpenable('livrable.md', [cwd]);
    assert.equal(relative.ok, true);
    if (relative.ok) assert.equal(relative.file.toLowerCase(), path.join(cwd, 'livrable.md').toLowerCase());
    assert.equal(resolveOpenable(path.join(cwd, 'livrable.md'), [cwd]).ok, true);
  });

  it('ancre #fragment coupée avant résolution', () => {
    assert.equal(resolveOpenable('livrable.md#section-2', [cwd]).ok, true);
  });

  it('extension comparée sans casse', () => {
    assert.equal(resolveOpenable('LIVRABLE.MD', [cwd]).ok, true);
  });

  it('.. qui sort du cwd : outside', () => {
    assert.deepEqual(resolveOpenable(path.join('..', 'dehors', 'autre.md'), [cwd]), { ok: false, reason: 'outside' });
    assert.deepEqual(resolveOpenable(path.join(outside, 'autre.md'), [cwd]), { ok: false, reason: 'outside' });
  });

  it('jonction sous le cwd qui pointe dehors : outside', (t) => {
    const link = path.join(cwd, 'lien');
    try {
      symlinkSync(outside, link, 'junction');
    } catch {
      t.skip('jonction impossible à créer');
      return;
    }
    assert.deepEqual(resolveOpenable(path.join('lien', 'autre.md'), [cwd]), { ok: false, reason: 'outside' });
  });

  it('extension hors liste (.ps1, aucune) : extension', () => {
    assert.deepEqual(resolveOpenable('livrable.ps1', [cwd]), { ok: false, reason: 'extension' });
    assert.deepEqual(resolveOpenable('sans-extension', [cwd]), { ok: false, reason: 'extension' });
  });

  it('absent : missing ; dossier : not-file', () => {
    assert.deepEqual(resolveOpenable('absent.md', [cwd]), { ok: false, reason: 'missing' });
    assert.deepEqual(resolveOpenable('dossier.md', [cwd]), { ok: false, reason: 'not-file' });
  });

  it('plusieurs racines : un fichier sous la seconde passe ; racine absente ignorée', () => {
    const file = path.join(outside, 'autre.md');
    assert.equal(resolveOpenable(file, [path.join(root, 'nulle-part'), cwd, outside]).ok, true);
  });

  it('UNC, appareil, pipe : outside sans aucun appel au système de fichiers', () => {
    const calls: string[] = [];
    const spy = {
      realpath: (file: string) => {
        calls.push(file);
        throw new Error('fs touché');
      },
      isFile: (file: string) => {
        calls.push(file);
        throw new Error('fs touché');
      },
    };
    for (const source of [
      '\\\\hote.invalide\\partage\\x.md', '//hote.invalide/partage/x.md', '\\\\?\\C:\\Windows\\x.md', '\\\\.\\pipe\\x',
      '\\\\?\\UNC\\hote.invalide\\p\\x.md', path.join(outside, 'autre.md'),
    ]) {
      assert.deepEqual(resolveOpenable(source, [cwd], spy), { ok: false, reason: 'outside' }, source);
    }
    assert.deepEqual(calls, []);
  });

  it('flux de données alterné (x.exe:s.md) : refusé', () => {
    const calls: string[] = [];
    const spy = { realpath: (file: string) => (calls.push(file), file), isFile: () => true };
    assert.deepEqual(resolveOpenable(path.join(cwd, 'x.exe:s.md'), [cwd], spy), { ok: false, reason: 'extension' });
    assert.deepEqual(resolveOpenable('livrable.md:flux', [cwd], spy), { ok: false, reason: 'extension' });
    assert.deepEqual(calls, []);
    assert.deepEqual(resolveOpenable(path.join(cwd, 'x.exe:s.md'), [cwd]), { ok: false, reason: 'extension' });
  });

  it('source vide ou trop longue : missing', () => {
    assert.deepEqual(resolveOpenable('', [cwd]), { ok: false, reason: 'missing' });
    assert.deepEqual(resolveOpenable('#seul', [cwd]), { ok: false, reason: 'missing' });
    assert.deepEqual(resolveOpenable(`${'a'.repeat(501)}.md`, [cwd]), { ok: false, reason: 'missing' });
  });
});

describe('POST /api/runs/:id/questions/:qid/open', () => {
  const ENV_NAMES = ['AGENTICOS_RUNS_DIR', 'AGENTICOS_STATE_DIR', 'AGENTICOS_LOCK_DIR'];
  const savedEnv: Record<string, string | undefined> = {};
  let runsDir: string;
  let work: string;
  let extra: string;
  let server: ServerHandle;
  let counter = 0;
  const opened: string[] = [];

  const send = (target: string, method = 'POST', headers: Record<string, string> = { 'x-agenticos': '1' }): Promise<{ status: number; json: any }> =>
    new Promise((resolve, reject) => {
      const req = request({
        host: '127.0.0.1', port: server.port, path: target, method, headers: { host: `127.0.0.1:${server.port}`, ...headers }, setHost: false,
      }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => {
          let json: unknown = null;
          try {
            json = JSON.parse(body);
          } catch {
            // Texte (garde).
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
      });
      req.on('error', reject);
      req.end();
    });

  const q = (n: number, source: string | null): Question => ({
    n, id: `q${n}`, text: `Question ${n} ?`, type: 'libre', options: [], recommended: [], reason: null, missingSource: null, source,
    theme: null, blocking: true, origin: 'block', issue: null,
  });

  const snapshot = (cwdOf: string) => ({
    id: 'agent', label: 'Agent de test', provider: 'Fixture', runner: 'claude', cwd: cwdOf, params: [], timeoutMs: 60_000,
    allowedTools: ['Read'], outputs: [], source: { file: 'test', line: 1 }, prompt: 'Analyse.',
  });

  async function writeRun(questions: Question[], cwdOf = work, patch: Record<string, unknown> = {}): Promise<string> {
    const id = `20261123-3${String(++counter).padStart(5, '0')}-agent-${String(counter).padStart(4, '0')}`;
    mkdirSync(path.join(runsDir, id));
    const stamp = new Date(Date.UTC(2026, 10, 23, 11, 0, counter)).toISOString();
    writeFileSync(path.join(runsDir, id, 'meta.json'), JSON.stringify(runMeta(id, {
      runner: 'claude', status: 'A_REPONDRE', cause: 'questions', createdAt: stamp, startedAt: stamp, endedAt: stamp, durationMs: 1_000,
      pid: null, sessionId: '0f8e2c1a-3333-4222-8333-44445555cccc', action: snapshot(cwdOf), questions, questionsError: null, ...patch,
    })));
    const deadline = Date.now() + 10_000;
    for (;;) {
      const reply = await send(`/api/runs/${id}`, 'GET', {});
      if (reply.status === 200) return id;
      if (Date.now() > deadline) throw new Error('run non indexé');
      await sleep(60);
    }
  }

  before(async () => {
    for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
    root = mkdtempSync(path.join(tmpdir(), 'agenticos-open-srv-'));
    runsDir = path.join(root, 'runs');
    work = path.join(root, 'work');
    extra = path.join(root, 'extra');
    const site = path.join(root, 'site');
    for (const dir of [runsDir, path.join(root, 'state'), work, extra, site]) mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(site, 'index.html'), '<!doctype html><title>test</title>');
    touch(path.join(work, 'doc.md'));
    touch(path.join(work, 'script.ps1'));
    touch(path.join(extra, 'annexe.md'));
    touch(path.join(root, 'secret.md'));
    const registryFile = path.join(root, 'actions.yaml');
    writeFileSync(registryFile, [
      'actions:', '  - id: agent', '    label: Agent de test', '    runner: claude', `    cwd: ${JSON.stringify(work)}`,
      '    prompt: "Analyse."', '    allowedTools: [Read]', `    add_dirs: [${JSON.stringify(extra)}, "{{dossier}}"]`, "    params: [{ name: dossier, type: path }]", '',
    ].join('\n'));
    Object.assign(process.env, {
      AGENTICOS_RUNS_DIR: runsDir, AGENTICOS_STATE_DIR: path.join(root, 'state'), AGENTICOS_LOCK_DIR: path.join(root, 'verrou'),
    });
    server = await startServer({
      port: 0, distDir: site, webDir: path.join(root, 'pas-de-web'), registryFile,
      openFile: (file) => {
        opened.push(file);
      },
    });
  });

  after(async () => {
    await server?.close();
    for (const name of ENV_NAMES) {
      if (savedEnv[name] === undefined) delete process.env[name];
      else process.env[name] = savedEnv[name];
    }
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // Windows peut tenir un fichier un instant.
    }
  });

  it('source sous le cwd : 202, l’ouvreur reçoit le chemin résolu', async () => {
    const id = await writeRun([q(1, 'doc.md#intro')]);
    const before = opened.length;
    const reply = await send(`/api/runs/${id}/questions/q1/open`);
    assert.equal(reply.status, 202, JSON.stringify(reply.json));
    assert.equal(opened.length, before + 1);
    assert.equal(opened.at(-1)?.toLowerCase(), path.join(work, 'doc.md').toLowerCase());
  });

  it('source sous un addDirs littéral du registre : 202', async () => {
    const id = await writeRun([q(1, path.join(extra, 'annexe.md'))]);
    assert.equal((await send(`/api/runs/${id}/questions/q1/open`)).status, 202);
  });

  it('refus : 403 outside / extension, 404 missing ; l’ouvreur n’est jamais appelé', async () => {
    const id = await writeRun([
      q(1, path.join('..', 'secret.md')), q(2, 'script.ps1'), q(3, 'absent.md'), q(4, null),
    ]);
    const before = opened.length;
    const outsideReply = await send(`/api/runs/${id}/questions/q1/open`);
    assert.equal(outsideReply.status, 403);
    assert.equal(outsideReply.json.reason, 'outside');
    const extensionReply = await send(`/api/runs/${id}/questions/q2/open`);
    assert.equal(extensionReply.status, 403);
    assert.equal(extensionReply.json.reason, 'extension');
    assert.equal((await send(`/api/runs/${id}/questions/q3/open`)).status, 404);
    assert.equal((await send(`/api/runs/${id}/questions/q4/open`)).status, 404);
    assert.equal((await send(`/api/runs/${id}/questions/q9/open`)).status, 404);
    assert.equal(opened.length, before);
  });

  it('run inconnu, id mal formé, action retirée du registre : 404', async () => {
    assert.equal((await send('/api/runs/20261123-999999-agent-0000/questions/q1/open')).status, 404);
    assert.equal((await send('/api/runs/legacy:x/questions/q1/open')).status, 404);
    const id = await writeRun([q(1, 'doc.md')], work, { actionId: 'retiree' });
    assert.equal((await send(`/api/runs/${id}/questions/q1/open`)).status, 404);
  });

  it('meta.json au cwd modifié : le dossier du registre fait foi', async () => {
    const id = await writeRun([q(1, 'secret.md')], root);
    const before = opened.length;
    assert.equal((await send(`/api/runs/${id}/questions/q1/open`)).status, 404);
    assert.equal(opened.length, before);
  });

  it('garde : sans X-AgenticOS ou avec un Origin étranger, 403 et rien d’ouvert', async () => {
    const id = await writeRun([q(1, 'doc.md')]);
    const before = opened.length;
    assert.equal((await send(`/api/runs/${id}/questions/q1/open`, 'POST', {})).status, 403);
    assert.equal((await send(`/api/runs/${id}/questions/q1/open`, 'POST', { 'x-agenticos': '1', origin: 'http://evil.example' })).status, 403);
    assert.equal(opened.length, before);
  });
});
