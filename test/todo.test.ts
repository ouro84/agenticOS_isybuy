// Analyseur de la to-do Notion (#37, ADR-0030) : bloc ```todo, todo.json, clé Jira, identifiant de page Notion.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractTodo, jiraKeyOf, MAX_TODO_BLOCK_BYTES, MAX_TODO_ITEMS, notionPageId, parseTodoFile, todoFileContent,
} from '../src/runs/todo.ts';

const F = '```';
const block = (data: unknown): string => `${F}todo\n${typeof data === 'string' ? data : JSON.stringify(data)}\n${F}`;
const report = (body: string): string => `STATUT: OK — lu\n\nTexte.\n\n${body}\n`;
const item = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  titre: 'Préparer la revue', url: 'https://www.notion.so/Revue-0123456789abcdef0123456789abcdef', statut: 'En cours', horizon: 'Now',
  jira: 'https://exemple.atlassian.net/browse/IDT-1234', ...over,
});

describe('extractTodo', () => {
  it('lit un bloc valide : clés françaises en entrée, anglaises en sortie', () => {
    const r = extractTodo(report(block({ tronque: false, items: [item()] })));
    assert.equal(r.error, null);
    assert.deepEqual(r.list, {
      truncated: false,
      items: [{
        title: 'Préparer la revue', url: 'https://www.notion.so/Revue-0123456789abcdef0123456789abcdef', status: 'En cours', horizon: 'Now',
        jiraUrl: 'https://exemple.atlassian.net/browse/IDT-1234', jiraKey: 'IDT-1234',
      }],
    });
  });

  it('liste vide : exploitable ; tronque true reporté', () => {
    assert.deepEqual(extractTodo(report(block({ tronque: false, items: [] }))).list, { truncated: false, items: [] });
    assert.equal(extractTodo(report(block({ tronque: true, items: [item()] }))).list?.truncated, true);
  });

  it('sans bloc : absent, pas une erreur d’analyse', () => {
    const r = extractTodo('STATUT: PANNE — Notion ne répond pas');
    assert.equal(r.list, null);
    assert.equal(r.absent, true);
  });

  it('horizon inconnu ou absent donne null ; statut et jira absents donnent null', () => {
    const r = extractTodo(report(block({ items: [item({ horizon: 'Someday', statut: undefined, jira: null }), item({ url: 'https://n.so/b', horizon: undefined })] })));
    assert.equal(r.list?.items[0].horizon, null);
    assert.equal(r.list?.items[0].status, null);
    assert.equal(r.list?.items[0].jiraUrl, null);
    assert.equal(r.list?.items[0].jiraKey, null);
    assert.equal(r.list?.items[1].horizon, null);
  });

  it('URL jira sans clé reconnue : jiraUrl gardée, jiraKey null', () => {
    const r = extractTodo(report(block({ items: [item({ jira: 'https://exemple.atlassian.net/jira/dashboards/12' })] })));
    assert.equal(r.list?.items[0].jiraUrl, 'https://exemple.atlassian.net/jira/dashboards/12');
    assert.equal(r.list?.items[0].jiraKey, null);
  });

  it('doublons d’URL retirés (premier gardé)', () => {
    const r = extractTodo(report(block({ items: [item({ titre: 'A' }), item({ titre: 'B' }), item({ titre: 'C', url: 'https://n.so/c' })] })));
    assert.deepEqual(r.list?.items.map((i) => i.title), ['A', 'C']);
  });

  it('item sans titre, ou URL refusée (javascript:, identifiants, ftp:) : retiré ; aucun exploitable : erreur', () => {
    const bad = [item({ titre: '' }), item({ url: 'javascript:alert(1)' }), item({ url: 'https://u:p@n.so/x' }), item({ url: 'ftp://n.so/x' }), 'texte', null, item({ titre: 12 })];
    const r = extractTodo(report(block({ items: [...bad, item({ url: 'https://n.so/ok' })] })));
    assert.deepEqual(r.list?.items.map((i) => i.url), ['https://n.so/ok']);
    const none = extractTodo(report(block({ items: bad })));
    assert.equal(none.list, null);
    assert.match(none.error!, /Aucun item exploitable/);
  });

  it('titre : une ligne, invisibles retirés, 120 caractères au plus', () => {
    const r = extractTodo(report(block({ items: [item({ titre: `Titre‮ sur\nplusieurs lignes​ ${'x'.repeat(200)}` })] })));
    const title = r.list!.items[0].title;
    assert.ok(title.length <= 120);
    assert.ok(!/[\n‮​]/.test(title));
    assert.ok(title.startsWith('Titre sur'));
  });

  it('100 items acceptés ; au-delà, les 100 premiers sont gardés et la liste est tronquée', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => item({ titre: `t${i}`, url: `https://n.so/p${i}` }));
    assert.equal(MAX_TODO_ITEMS, 100);
    const exact = extractTodo(report(block({ items: many(100) })));
    assert.equal(exact.list?.items.length, 100);
    assert.equal(exact.list?.truncated, false);
    const r = extractTodo(report(block({ tronque: false, items: many(250) })));
    assert.equal(r.error, null);
    assert.equal(r.list?.items.length, 100);
    assert.equal(r.list?.truncated, true);
    assert.deepEqual([r.list?.items[0]?.title, r.list?.items[99]?.title], ['t0', 't99']);
  });

  it('titre : césure U+00AD, caractère tag et autres Cf retirés, comme le titre d’un sujet', () => {
    const dirty = `Fact\u00ADure \u{E0041}\u{E0042}client\u200B\u2066x`;
    const r = extractTodo(report(block({ items: [item({ titre: dirty })] })));
    assert.equal(r.list?.items[0]?.title, 'Facture clientx');
    assert.equal(/[\p{Cc}\p{Cf}]/u.test(r.list!.items[0]!.title), false);
    // Un titre fait seulement de caractères invisibles n'est pas un item.
    assert.equal(extractTodo(report(block({ items: [item({ titre: '\u00AD\u{E0041}' })] }))).list, null);
  });

  it('deux blocs : aucune to-do lue', () => {
    const r = extractTodo(report(`${block({ items: [item()] })}\n\n${block({ items: [item()] })}`));
    assert.equal(r.list, null);
    assert.match(r.error!, /un seul est accepté/);
  });

  it('bloc hors colonne 0 ou dans un bloc de code ordinaire : ignoré', () => {
    assert.equal(extractTodo(report(`  ${F}todo\n{"items":[]}\n  ${F}`)).absent, true);
    assert.equal(extractTodo(report(`${F}md\n${block({ items: [item()] })}\n${F}`)).absent, true);
  });

  it('bloc non fermé, JSON invalide, racine non objet, tronque non booléen, items non tableau : erreurs sans exception', () => {
    assert.match(extractTodo(`${F}todo\n{"items":[]}`).error!, /pas fermé/);
    assert.match(extractTodo(report(block('{ "items": '))).error!, /JSON valide/);
    assert.match(extractTodo(report(block('[1]'))).error!, /objet JSON/);
    assert.match(extractTodo(report(block({ tronque: 'oui', items: [] }))).error!, /tronque/);
    assert.match(extractTodo(report(block({ items: {} }))).error!, /tableau/);
    assert.equal(extractTodo(undefined as unknown as string).list, null);
  });

  it('clés du prototype ignorées, jamais lues', () => {
    const r = extractTodo(report(block('{"items":[{"__proto__":{"titre":"x"},"titre":"A","url":"https://n.so/a","constructor":1}]}')));
    assert.equal(r.list?.items.length, 1);
    assert.equal(({} as Record<string, unknown>).titre, undefined);
  });

  it('bloc de plus de 256 Ko refusé', () => {
    const r = extractTodo(report(block(`{"items":[],"x":"${'a'.repeat(MAX_TODO_BLOCK_BYTES)}"}`)));
    assert.equal(r.list, null);
    assert.match(r.error!, /256 Ko/);
  });
});

describe('parseTodoFile', () => {
  const file = (over: Record<string, unknown> = {}) => ({
    schemaVersion: 1, truncated: false,
    items: [{ title: 'A', url: 'https://n.so/a', status: 'x', horizon: 'Next', jiraUrl: 'https://j.example/browse/AB-1', jiraKey: 'ZZ-9' }],
    ...over,
  });

  it('relit un fichier écrit par todoFileContent (aller-retour) et recalcule la clé Jira', () => {
    const list = extractTodo(report(block({ tronque: true, items: [item()] }))).list!;
    const back = parseTodoFile(JSON.parse(JSON.stringify(todoFileContent(list))));
    assert.deepEqual(back.list, list);
    assert.equal(parseTodoFile(file()).list?.items[0].jiraKey, 'AB-1', 'la clé du fichier n’est pas crue');
  });

  it('revalide : URL refusée, horizon inconnu, titre long, doublons', () => {
    const r = parseTodoFile(file({
      items: [
        { title: 'x'.repeat(300), url: 'https://n.so/a', horizon: 'Soon' },
        { title: 'dup', url: 'https://n.so/a' },
        { title: 'mal', url: 'javascript:1' },
      ],
    }));
    assert.equal(r.list?.items.length, 1);
    assert.equal(r.list?.items[0].title.length, 120);
    assert.equal(r.list?.items[0].horizon, null);
  });

  it('refuse une racine fautive, une version inconnue, trop d’items', () => {
    assert.ok(parseTodoFile(null).error);
    assert.ok(parseTodoFile([]).error);
    assert.ok(parseTodoFile(file({ schemaVersion: 2 })).error);
    assert.ok(parseTodoFile(file({ items: 'non' })).error);
    assert.ok(parseTodoFile(file({ truncated: 'oui' })).error);
  });

  it('plus de 100 items : les 100 premiers, tronquée', () => {
    const many = Array.from({ length: 101 }, (_, i) => ({ title: `t${i}`, url: `https://n.so/${i}` }));
    const r = parseTodoFile(file({ items: many }));
    assert.equal(r.error, null);
    assert.equal(r.list?.items.length, 100);
    assert.equal(r.list?.truncated, true);
  });
});

describe('jiraKeyOf et notionPageId', () => {
  it('clé Jira tirée du chemin', () => {
    assert.equal(jiraKeyOf('https://x.atlassian.net/browse/IDT-1234'), 'IDT-1234');
    assert.equal(jiraKeyOf('https://x.atlassian.net/browse/idt-1'), null);
    assert.equal(jiraKeyOf('https://x.atlassian.net/browse/IDT-0'), null);
    assert.equal(jiraKeyOf('https://x.atlassian.net/jira'), null);
    assert.equal(jiraKeyOf('pas une url'), null);
  });

  it('identifiant de page Notion : 32 hexadécimaux en fin de chemin, tirets retirés, minuscules', () => {
    assert.equal(notionPageId('https://www.notion.so/ws/Titre-0123456789ABCDEF0123456789abcdef'), '0123456789abcdef0123456789abcdef');
    assert.equal(notionPageId('https://www.notion.so/01234567-89ab-cdef-0123-456789abcdef?pvs=4'), '0123456789abcdef0123456789abcdef');
    assert.equal(notionPageId('https://www.notion.so/Titre-sans-id'), null);
    assert.equal(notionPageId('https://www.notion.so/'), null);
    assert.equal(notionPageId('x'), null);
  });

  it('paramètre p préféré au chemin (vue peek d’une base) ; p invalide : retour au chemin', () => {
    const base = 'https://www.notion.so/ws/Base-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    assert.equal(notionPageId(`${base}?v=1&p=0123456789ABCDEF0123456789abcdef&pm=s`), '0123456789abcdef0123456789abcdef');
    assert.equal(notionPageId(`${base}?p=01234567-89ab-cdef-0123-456789abcdef`), '0123456789abcdef0123456789abcdef');
    assert.equal(notionPageId(`${base}?p=pas-un-id`), 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.equal(notionPageId('https://www.notion.so/ws/Titre?p=0123456789abcdef0123456789abcdef'), '0123456789abcdef0123456789abcdef');
  });
});
