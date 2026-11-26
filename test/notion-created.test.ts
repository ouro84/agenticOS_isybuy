// Pages créées par une suite autorisée, lues dans le RÉSULTAT de l'outil de création du transcript (#38, S1, ADR-0037).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createdPageUrls, createdPagesOfRun, NOTION_CREATE_TOOL } from '../src/server/notion-created.ts';
import type { TailResult } from '../src/server/tail.ts';

const A = `https://www.notion.so/Facture-${'a'.repeat(32)}`;
const B = `https://www.notion.so/Autre-${'b'.repeat(32)}`;
const MODEL = `https://www.notion.so/Modele-${'d'.repeat(32)}`;

const use = (id: string, name: string) => ({ stream: 'claude', event: { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input: {} }] } } });
const result = (id: string, content: unknown, isError = false) => ({
  stream: 'claude', event: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, ...(isError && { is_error: true }) }] } },
});
const reader = (events: unknown[]) => {
  const lines = events.map((event, n) => ({ text: typeof event === 'string' ? event : JSON.stringify(event), o: n * 10 }));
  return (offset: number): TailResult => ({ lines: offset === 0 ? lines : [], offset: lines.length * 10, reset: false, more: false, skipped: 0 });
};

describe('createdPageUrls', () => {
  it('lit l\'URL dans le résultat texte de l\'outil de création', () => {
    const urls = createdPageUrls(reader([use('t1', NOTION_CREATE_TOOL), result('t1', JSON.stringify({ pages: [{ id: 'x', url: A }] }))]));
    assert.deepEqual(urls, [A]);
  });
  it('résultat en liste de blocs texte', () => {
    const urls = createdPageUrls(reader([use('t1', NOTION_CREATE_TOOL), result('t1', [{ type: 'text', text: `Page : ${A}` }])]));
    assert.deepEqual(urls, [A]);
  });
  it('ignore le résultat d\'un autre outil (même citant une URL Notion)', () => {
    const urls = createdPageUrls(reader([use('t1', 'mcp__claude_ai_Notion__notion-fetch'), result('t1', MODEL), use('t2', 'Bash'), result('t2', B)]));
    assert.deepEqual(urls, []);
  });
  it('ignore un résultat en erreur et un résultat sans appel connu', () => {
    const urls = createdPageUrls(reader([use('t1', NOTION_CREATE_TOOL), result('t1', A, true), result('inconnu', B)]));
    assert.deepEqual(urls, []);
  });
  it('le texte de l\'agent (assistant) n\'est jamais lu, ni une URL notion.site', () => {
    const urls = createdPageUrls(reader([
      { stream: 'claude', event: { type: 'assistant', message: { content: [{ type: 'text', text: `Créée : ${MODEL}` }] } } },
      use('t1', NOTION_CREATE_TOOL), result('t1', `https://equipe.notion.site/x-${'c'.repeat(32)}`),
    ]));
    assert.deepEqual(urls, []);
  });
  it('plusieurs créations : une URL par page, dans l\'ordre', () => {
    const urls = createdPageUrls(reader([use('t1', NOTION_CREATE_TOOL), result('t1', A), use('t2', NOTION_CREATE_TOOL), result('t2', `${B} ${A}`)]));
    assert.deepEqual(urls, [A, B]);
  });
  it('lignes illisibles ou lecture en erreur : liste vide, jamais d\'exception', () => {
    assert.deepEqual(createdPageUrls(reader(['pas du json', '{"stream":"claude"}', 'null'])), []);
    assert.deepEqual(createdPageUrls(() => ({ lines: [], offset: 0, reset: false, more: false, skipped: 0, error: 'EIO' })), []);
    assert.deepEqual(createdPageUrls(() => { throw new Error('boom'); }), []);
  });
});

describe('createdPagesOfRun', () => {
  let root: string;
  const saved = process.env.AGENTICOS_RUNS_DIR;
  before(() => {
    root = mkdtempSync(path.join(tmpdir(), 'agenticos-notion-created-'));
    process.env.AGENTICOS_RUNS_DIR = root;
  });
  after(() => {
    if (saved === undefined) delete process.env.AGENTICOS_RUNS_DIR;
    else process.env.AGENTICOS_RUNS_DIR = saved;
    rmSync(root, { recursive: true, force: true });
  });
  it('lit transcript.jsonl du run ; run sans transcript : vide', () => {
    mkdirSync(path.join(root, 'r1'));
    writeFileSync(path.join(root, 'r1', 'transcript.jsonl'), [use('t1', NOTION_CREATE_TOOL), result('t1', A)].map((line) => JSON.stringify(line)).join('\n') + '\n');
    assert.deepEqual(createdPagesOfRun('r1'), [A]);
    assert.deepEqual(createdPagesOfRun('absent'), []);
  });
});
