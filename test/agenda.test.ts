// Analyseurs de l'agenda (#48, ADR-0055) : extraction d'un bloc JSON clôturé (feed-block.ts), bloc ```agenda,
// agenda.json relu. Donnée non fiable : une réunion fautive est écartée seule, un lien refusé est retiré seul.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractFencedJson, instantOf, isCalendarDate, oneLine } from '../src/runs/feed-block.ts';
import {
  agendaFileContent, extractAgenda, MAX_AGENDA_BLOCK_BYTES, MAX_AGENDA_MEETINGS, MAX_MEETING_TITLE, parseAgendaFile,
} from '../src/runs/agenda.ts';

const F = '```';
const block = (data: unknown, name = 'agenda'): string => `${F}${name}\n${typeof data === 'string' ? data : JSON.stringify(data)}\n${F}`;
const report = (body: string): string => `STATUT: OK — lu\n\nTexte.\n\n${body}\n`;
const meeting = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  debut: '2026-12-04T10:00:00+01:00', fin: '2026-12-04T11:00:00+01:00', titre: 'Suivi avancement QA',
  lien: 'https://teams.microsoft.com/l/meetup-join/exemple', action: null, ...over,
});
const data = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ jours: ['2026-12-04', '2026-12-05'], tronque: false, reunions: [meeting()], ...over });

describe('extractFencedJson', () => {
  it('objet JSON d’un bloc clôturé ; BOM et fins de ligne CRLF tolérés', () => {
    const r = extractFencedJson(`avant\n${F}x\n﻿{"a":1}\r\n${F}\napres`, 'x', 1024);
    assert.deepEqual(r, { ok: true, data: { a: 1 } });
    assert.deepEqual(extractFencedJson(`${F}x\r\n{"a":2}\r\n${F}\r\n`, 'x', 1024), { ok: true, data: { a: 2 } });
  });

  it('bloc absent : absent true ; deux blocs, non fermé, JSON invalide, tableau, trop gros : erreur sans absent', () => {
    const none = extractFencedJson('rien', 'x', 1024);
    assert.equal(none.ok, false);
    assert.equal(!none.ok && none.absent, true);
    const two = extractFencedJson(`${block({}, 'x')}\n${block({}, 'x')}`, 'x', 1024);
    assert.equal(two.ok, false);
    assert.match(!two.ok ? two.error : '', /2 blocs/);
    assert.equal(!two.ok && two.absent, undefined);
    const open = extractFencedJson(`${F}x\n{}\n`, 'x', 1024);
    assert.match(!open.ok ? open.error : '', /pas fermé/);
    const bad = extractFencedJson(block('{ pas du json', 'x'), 'x', 1024);
    assert.match(!bad.ok ? bad.error : '', /JSON valide/);
    const arr = extractFencedJson(block('[1]', 'x'), 'x', 1024);
    assert.match(!arr.ok ? arr.error : '', /objet JSON/);
    const big = extractFencedJson(block(`{"a":"${'x'.repeat(2000)}"}`, 'x'), 'x', 1024);
    assert.match(!big.ok ? big.error : '', /dépasse 1 Ko/);
  });

  it('un bloc indenté ou d’un autre nom n’est pas pris ; texte non chaîne : erreur, jamais d’exception', () => {
    assert.equal((extractFencedJson(`  ${F}x\n{}\n${F}`, 'x', 1024) as { absent?: true }).absent, true);
    assert.equal((extractFencedJson(block({}, 'y'), 'x', 1024) as { absent?: true }).absent, true);
    assert.equal(extractFencedJson(42 as never, 'x', 1024).ok, false);
  });
});

describe('oneLine, isCalendarDate, instantOf', () => {
  it('oneLine : une ligne, invisibles retirés, coupé ; null si vide ou pas une chaîne', () => {
    assert.equal(oneLine('a\nb\r\nc  d', 50), 'a b c d');
    assert.equal(oneLine('x‮y​z', 50), 'xyz');
    assert.equal(oneLine('x'.repeat(300), 120)!.length, 120);
    assert.equal(oneLine('   ', 10), null);
    assert.equal(oneLine(12, 10), null);
    assert.equal(oneLine(undefined, 10), null);
  });

  it('isCalendarDate : date réelle de 10 caractères seulement', () => {
    assert.equal(isCalendarDate('2026-12-04'), true);
    assert.equal(isCalendarDate('2028-02-29'), true);
    assert.equal(isCalendarDate('2026-02-29'), false);
    assert.equal(isCalendarDate('2026-13-01'), false);
    assert.equal(isCalendarDate('2026-12-04\n'), false);
    assert.equal(isCalendarDate('2026-1-4'), false);
    assert.equal(isCalendarDate(20261204), false);
  });

  it('instantOf : fuseau obligatoire, date réelle ; null sinon', () => {
    assert.equal(instantOf('2026-12-04T10:00:00Z'), Date.parse('2026-12-04T10:00:00Z'));
    assert.equal(instantOf('2026-12-04T10:00:00+01:00'), Date.parse('2026-12-04T09:00:00Z'));
    assert.equal(instantOf('2026-12-04T10:00+01:00'), Date.parse('2026-12-04T09:00:00Z'));
    assert.equal(instantOf('2026-12-04T10:00:00.250Z'), Date.parse('2026-12-04T10:00:00.250Z'));
    assert.equal(instantOf('2026-12-04T10:00:00'), null);
    assert.equal(instantOf('2026-12-04'), null);
    assert.equal(instantOf('2026-02-30T10:00:00Z'), null);
    assert.equal(instantOf('2026-12-04T25:00:00Z'), null);
    assert.equal(instantOf(`2026-12-04T10:00:00Z${' '.repeat(40)}`), null);
    assert.equal(instantOf(null), null);
  });
});

describe('extractAgenda', () => {
  it('lit un bloc valide : clés françaises en entrée, anglaises en sortie, instants en UTC', () => {
    const r = extractAgenda(report(block(data())));
    assert.equal(r.error, null);
    assert.deepEqual(r.agenda, {
      days: ['2026-12-04', '2026-12-05'], truncated: false,
      meetings: [{
        start: '2026-12-04T09:00:00.000Z', end: '2026-12-04T10:00:00.000Z', title: 'Suivi avancement QA',
        url: 'https://teams.microsoft.com/l/meetup-join/exemple', actionId: null,
      }],
    });
  });

  it('sans bloc : absent ; deux blocs, non fermé, JSON invalide, trop gros : erreur', () => {
    const none = extractAgenda('STATUT: PANNE — agenda muet');
    assert.equal(none.agenda, null);
    assert.equal(none.absent, true);
    const two = extractAgenda(report(`${block(data())}\n\n${block(data())}`));
    assert.equal(two.agenda, null);
    assert.match(two.error!, /2 blocs/);
    assert.equal(two.absent, undefined);
    const open = extractAgenda(`STATUT: OK — x\n\n${F}agenda\n${JSON.stringify(data())}\n`);
    assert.equal(open.agenda, null);
    assert.match(open.error!, /pas fermé/);
    const bad = extractAgenda(report(block('{"jours": [')));
    assert.equal(bad.agenda, null);
    assert.match(bad.error!, /JSON valide/);
    const big = extractAgenda(report(block(data({ reunions: [meeting({ titre: 'x'.repeat(MAX_AGENDA_BLOCK_BYTES) })] }))));
    assert.equal(big.agenda, null);
    assert.match(big.error!, /128 Ko/);
  });

  it('jours invalides : absents, vides, plus de 3, date fausse, non-tableau → erreur ; doublons fusionnés et triés', () => {
    for (const jours of [undefined, [], ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], ['2026-02-30'], ['2026-12-04T00:00:00Z'], 'x', [4]]) {
      const r = extractAgenda(report(block(data({ jours }))));
      assert.equal(r.agenda, null, JSON.stringify(jours));
      assert.match(r.error!, /^jours/);
    }
    const ok = extractAgenda(report(block(data({ jours: ['2026-12-05', '2026-12-04', '2026-12-05'] }))));
    assert.deepEqual(ok.agenda?.days, ['2026-12-04', '2026-12-05']);
  });

  it('tronque : booléen, null ou absent ; autre type → erreur', () => {
    assert.equal(extractAgenda(report(block(data({ tronque: true })))).agenda?.truncated, true);
    assert.equal(extractAgenda(report(block(data({ tronque: null })))).agenda?.truncated, false);
    assert.equal(extractAgenda(report(block(data({ tronque: undefined })))).agenda?.truncated, false);
    const bad = extractAgenda(report(block(data({ tronque: 'oui' }))));
    assert.equal(bad.agenda, null);
    assert.match(bad.error!, /tronque/);
  });

  it('reunions : pas un tableau → erreur ; liste vide exploitable ; aucune exploitable → erreur', () => {
    const notArray = extractAgenda(report(block(data({ reunions: {} }))));
    assert.equal(notArray.agenda, null);
    assert.match(notArray.error!, /reunions/);
    assert.deepEqual(extractAgenda(report(block(data({ reunions: [] })))).agenda?.meetings, []);
    const none = extractAgenda(report(block(data({ reunions: [meeting({ titre: '' }), 'texte', null] }))));
    assert.equal(none.agenda, null);
    assert.match(none.error!, /Aucune réunion exploitable/);
  });

  it('réunion sans fuseau, fin avant début (ou égale), plus de 24 h, sans titre : écartée seule', () => {
    const bad = [
      meeting({ debut: '2026-12-04T10:00:00', fin: '2026-12-04T11:00:00' }),
      meeting({ debut: '2026-12-04T11:00:00+01:00', fin: '2026-12-04T10:00:00+01:00' }),
      meeting({ debut: '2026-12-04T10:00:00+01:00', fin: '2026-12-04T10:00:00+01:00' }),
      meeting({ debut: '2026-12-04T10:00:00Z', fin: '2026-12-05T10:00:01Z' }),
      meeting({ titre: 12 }),
      meeting({ debut: undefined }),
    ];
    const r = extractAgenda(report(block(data({ reunions: [...bad, meeting({ titre: 'Seule valide' })] }))));
    assert.deepEqual(r.agenda?.meetings.map((m) => m.title), ['Seule valide']);
  });

  it('exactement 24 h : gardée', () => {
    const r = extractAgenda(report(block(data({ reunions: [meeting({ debut: '2026-12-04T10:00:00Z', fin: '2026-12-05T10:00:00Z' })] }))));
    assert.equal(r.agenda?.meetings.length, 1);
  });

  it('lien http (non https), identifiants, javascript:, espace : lien retiré, réunion gardée', () => {
    for (const lien of ['http://teams.example.com/x', 'https://u:p@teams.example.com/x', 'javascript:alert(1)', 'https://teams.example.com/a b', 42, null, '']) {
      const r = extractAgenda(report(block(data({ reunions: [meeting({ lien })] }))));
      assert.equal(r.agenda?.meetings.length, 1, String(lien));
      assert.equal(r.agenda?.meetings[0]!.url, null, String(lien));
    }
    assert.equal(extractAgenda(report(block(data({ reunions: [meeting({ lien: '  https://ok.example.com/x  ' })] })))).agenda?.meetings[0]!.url, 'https://ok.example.com/x');
  });

  it('action : id au motif gardé ; majuscules, espace, trop long, pas une chaîne → null', () => {
    const actions = ['prepa-qa', 'Prepa', 'a b', 'a'.repeat(65), 12, '', '../x'];
    const reunions = actions.map((action, i) => meeting({ titre: `R${i}`, action }));
    const r = extractAgenda(report(block(data({ reunions }))));
    assert.deepEqual(r.agenda?.meetings.map((m) => m.actionId), ['prepa-qa', null, null, null, null, null, null]);
  });

  it('titre : une ligne, invisibles retirés, 120 caractères au plus', () => {
    const r = extractAgenda(report(block(data({ reunions: [meeting({ titre: `Titre‮ sur\nplusieurs lignes​ ${'x'.repeat(200)}` })] }))));
    const title = r.agenda!.meetings[0]!.title;
    assert.ok(title.length <= MAX_MEETING_TITLE);
    assert.ok(!/[\n‮​]/.test(title));
    assert.ok(title.startsWith('Titre sur'));
  });

  it('doublons (même début et même titre) retirés ; tri par début puis fin', () => {
    const reunions = [
      meeting({ titre: 'Tard', debut: '2026-12-04T15:00:00Z', fin: '2026-12-04T16:00:00Z' }),
      meeting({ titre: 'B', debut: '2026-12-04T09:00:00Z', fin: '2026-12-04T11:00:00Z' }),
      meeting({ titre: 'A', debut: '2026-12-04T09:00:00Z', fin: '2026-12-04T10:00:00Z' }),
      meeting({ titre: 'A', debut: '2026-12-04T10:00:00+01:00', fin: '2026-12-04T10:30:00Z' }),
      meeting({ titre: 'Tôt', debut: '2026-12-03T08:00:00Z', fin: '2026-12-03T08:30:00Z' }),
    ];
    const r = extractAgenda(report(block(data({ jours: ['2026-12-03', '2026-12-04'], reunions }))));
    assert.deepEqual(r.agenda?.meetings.map((m) => m.title), ['Tôt', 'A', 'B', 'Tard']);
    // Le premier doublon est gardé : celui qui finit à 10:00Z.
    assert.equal(r.agenda?.meetings[1]!.end, '2026-12-04T10:00:00.000Z');
  });

  it('60 réunions acceptées ; au-delà, les 60 premières sont gardées et l’agenda est tronqué', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => meeting({ titre: `r${i}` }));
    assert.equal(MAX_AGENDA_MEETINGS, 60);
    const ok = extractAgenda(report(block(data({ reunions: many(60) }))));
    assert.equal(ok.agenda?.meetings.length, 60);
    assert.equal(ok.agenda?.truncated, false);
    const over = extractAgenda(report(block(data({ reunions: many(61) }))));
    assert.equal(over.agenda?.meetings.length, 60);
    assert.equal(over.agenda?.truncated, true);
    assert.ok(!over.agenda!.meetings.some((m) => m.title === 'r60'));
  });

  it('clés héritées du prototype ignorées', () => {
    const polluted = JSON.parse('{"jours":["2026-12-04"],"reunions":[{"__proto__":{"titre":"x"},"debut":"2026-12-04T10:00:00Z","fin":"2026-12-04T11:00:00Z"}]}');
    assert.equal(extractAgenda(report(block(JSON.stringify(polluted)))).agenda, null);
  });
});

describe('parseAgendaFile', () => {
  const file = (over: Record<string, unknown> = {}) => ({
    schemaVersion: 1, days: ['2026-12-04'], truncated: false,
    meetings: [{ start: '2026-12-04T09:00:00.000Z', end: '2026-12-04T10:00:00.000Z', title: 'Suivi', url: 'https://x.example.com/j', actionId: 'prepa' }],
    ...over,
  });

  it('relit un fichier valide', () => {
    assert.deepEqual(parseAgendaFile(file()), {
      days: ['2026-12-04'], truncated: false,
      meetings: [{ start: '2026-12-04T09:00:00.000Z', end: '2026-12-04T10:00:00.000Z', title: 'Suivi', url: 'https://x.example.com/j', actionId: 'prepa' }],
    });
  });

  it('aller-retour : agendaFileContent d’un agenda extrait se relit à l’identique', () => {
    const agenda = extractAgenda(report(block(data({ tronque: true })))).agenda!;
    const content = agendaFileContent(agenda);
    assert.equal(content.schemaVersion, 1);
    assert.deepEqual(parseAgendaFile(JSON.parse(JSON.stringify(content))), agenda);
  });

  it('schemaVersion faux ou absent, pas un objet, jours faux, truncated non booléen, meetings non tableau → null', () => {
    assert.equal(parseAgendaFile(file({ schemaVersion: 2 })), null);
    assert.equal(parseAgendaFile(file({ schemaVersion: '1' })), null);
    assert.equal(parseAgendaFile(file({ schemaVersion: undefined })), null);
    for (const raw of [null, undefined, 'x', 3, [], [file()]]) assert.equal(parseAgendaFile(raw), null);
    assert.equal(parseAgendaFile(file({ days: [] })), null);
    assert.equal(parseAgendaFile(file({ days: ['2026-02-30'] })), null);
    assert.equal(parseAgendaFile(file({ truncated: 'oui' })), null);
    assert.equal(parseAgendaFile(file({ meetings: 'x' })), null);
  });

  it('revalide chaque réunion : lien http retiré seul, réunion sans fuseau écartée, plafond 60 → tronqué', () => {
    const base = file().meetings[0]!;
    const parsed = parseAgendaFile(file({ meetings: [{ ...base, url: 'http://x.example.com' }, { ...base, title: 'Sans fuseau', start: '2026-12-04T09:00:00', end: '2026-12-04T10:00:00' }] }));
    assert.equal(parsed?.meetings.length, 1);
    assert.equal(parsed?.meetings[0]!.url, null);
    const many = Array.from({ length: 61 }, (_, i) => ({ ...base, title: `r${i}` }));
    const over = parseAgendaFile(file({ meetings: many }));
    assert.equal(over?.meetings.length, 60);
    assert.equal(over?.truncated, true);
  });
});
