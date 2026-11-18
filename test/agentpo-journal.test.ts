import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { dedupe, legacyReport, loadJournal, parseJournal, resolveLegacyReport } from '../src/providers/agentpo-journal.ts';
import type { LegacyEntry, LegacyJournalConfig } from '../src/providers/agentpo-journal.ts';

const fixtures = path.join(import.meta.dirname, 'fixtures', 'journal');
const REAL_DIR = 'C:\\Users\\Arnaud\\OneDrive - iSYBUY\\Documents\\Claude\\Projets\\AgentPO\\journal\\routines';

const config: LegacyJournalConfig = {
  provider: 'AgentPO',
  file: 'inutilisé',
  format: 'agentpo-execution-log',
  actions: { hygiene: 'audit-hygiene', reporting: 'collecte-reporting', sprint: 'fin-de-sprint', graphe: 'rafraichissement-graphe' },
  statuses: { OK: 'OK', PARTIEL: 'PARTIEL', PANNE: 'PANNE', 'PANNE-MOTCLE': 'PANNE', INCONNU: 'INCONNU', ECHEC: 'ECHEC', 'A-COMPLETER': 'PARTIEL' },
};

/** Heure locale du journal -> ISO, comme le fait l'adaptateur : le test passe quel que soit le fuseau de la machine. */
const local = (at: string) => new Date(at).toISOString();
const NOW = new Date('2026-10-15T12:00:00').getTime();

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** Copie la fixture dans un dossier temporaire en réécrivant le préfixe des rapports vers ce dossier. */
function setup(): { root: string; dir: string; text: string; file: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'agenticos-journal-'));
  roots.push(root);
  const dir = path.join(root, 'routines');
  mkdirSync(dir);
  const text = readFileSync(path.join(fixtures, '_execution.log'), 'utf8').replaceAll(REAL_DIR, dir);
  const file = path.join(dir, '_execution.log');
  writeFileSync(file, text);
  for (const name of ['hygiene-2026-10-13-1419.md', 'graphe-2026-10-13-1617.log']) {
    copyFileSync(path.join(fixtures, name), path.join(dir, name));
  }
  return { root, dir, text, file };
}

const byId = (entries: LegacyEntry[], id: string) => {
  const found = entries.find((entry) => entry.id === id);
  assert.ok(found, `entrée ${id} absente parmi :\n${entries.map((entry) => entry.id).join('\n')}`);
  return found;
};

const ECHEC_PULL = "git pull code=1 : fatal: could not read Password for 'https://x-token-auth@bitbucket.org': terminal prompts disabled";
const ECHEC_UPDATE = "update_graph code=1 : fatal: Authentication failed for 'https://bitbucket.org/ibatsolution/ibatsolution.git/'";
const A_COMPLETER = '2 document(s) modifié(s), graphe à compléter, lancer /graphify --update';

interface EndRow {
  line: number;
  at: string;
  routine: string;
  raw: string;
  status: string;
  cause: string | null;
  seconds: number | null;
  report: string | null;
  /** Heure du DEBUT apparié, sinon `at − durée` (ou `at`). */
  start?: string;
}

// Lignes de fin du journal réel (numéro de ligne dans le fichier, 1 = première).
const END_ROWS: EndRow[] = [
  { line: 1, at: '2026-09-30T10:01:03', routine: 'hygiene', raw: 'OK', status: 'OK', cause: null, seconds: 44, report: 'hygiene-2026-09-30-1000.md' },
  { line: 2, at: '2026-09-30T12:46:10', routine: 'reporting', raw: 'OK', status: 'OK', cause: null, seconds: 68, report: 'reporting-2026-09-30-1245.md' },
  { line: 3, at: '2026-10-02T11:24:07', routine: 'graphe', raw: 'ECHEC', status: 'ECHEC', cause: ECHEC_PULL, seconds: null, report: null },
  { line: 4, at: '2026-10-02T12:02:09', routine: 'graphe', raw: 'ECHEC', status: 'ECHEC', cause: ECHEC_UPDATE, seconds: 4, report: null },
  { line: 5, at: '2026-10-02T12:08:35', routine: 'graphe', raw: 'OK', status: 'OK', cause: null, seconds: 338, report: null },
  { line: 6, at: '2026-10-05T12:57:20', routine: 'sprint', raw: 'PANNE', status: 'PANNE', cause: null, seconds: 72, report: 'sprint-2026-10-05-1256.md' },
  { line: 7, at: '2026-10-07T09:55:00', routine: 'hygiene', raw: 'PANNE-MOTCLE', status: 'PANNE', cause: null, seconds: 265, report: 'hygiene-2026-10-07-0950.md' },
  { line: 8, at: '2026-10-07T14:16:37', routine: 'reporting', raw: 'INCONNU', status: 'INCONNU', cause: null, seconds: 15, report: 'reporting-2026-10-07-1416.md' },
  { line: 9, at: '2026-10-08T10:36:22', routine: 'sprint', raw: 'PARTIEL', status: 'PARTIEL', cause: null, seconds: 286, report: 'sprint-2026-10-08-1031.md' },
  { line: 10, at: '2026-10-09T09:03:39', routine: 'graphe', raw: 'OK', status: 'OK', cause: null, seconds: 20, report: null },
  { line: 13, at: '2026-10-09T09:27:10', routine: 'graphe', raw: 'OK', status: 'OK', cause: null, seconds: 242, report: 'graphe-2026-10-09-0923.log', start: '2026-10-09T09:23:08' },
  { line: 15, at: '2026-10-09T09:44:04', routine: 'graphe', raw: 'OK', status: 'OK', cause: null, seconds: 287, report: 'graphe-2026-10-09-0939.log', start: '2026-10-09T09:39:18' },
  { line: 16, at: '2026-10-13T12:45:39', routine: 'hygiene', raw: 'PANNE', status: 'PANNE', cause: null, seconds: 38, report: 'hygiene-2026-10-13-1245.md' },
  { line: 17, at: '2026-10-13T14:31:13', routine: 'hygiene', raw: 'OK', status: 'OK', cause: null, seconds: 683, report: 'hygiene-2026-10-13-1419.md' },
  { line: 19, at: '2026-10-13T16:21:06', routine: 'graphe', raw: 'OK', status: 'OK', cause: null, seconds: 202, report: 'graphe-2026-10-13-1617.log', start: '2026-10-13T16:17:44' },
  { line: 22, at: '2026-10-14T16:50:59', routine: 'graphe', raw: 'A-COMPLETER', status: 'PARTIEL', cause: A_COMPLETER, seconds: 85, report: 'graphe-2026-10-14-1649.log', start: '2026-10-14T16:49:35' },
];

// Lignes DEBUT : orphelines (ECHEC) ou appariées à la fin dont l'id est donné.
const OPEN_ROWS = [
  { line: 11, at: '2026-10-09T09:22:54', report: 'graphe-2026-10-09-0922.log', orphan: true },
  { line: 12, at: '2026-10-09T09:23:08', report: 'graphe-2026-10-09-0923.log', endId: 'legacy:2026-10-09T09:27:10|graphe|OK' },
  { line: 14, at: '2026-10-09T09:39:18', report: 'graphe-2026-10-09-0939.log', endId: 'legacy:2026-10-09T09:44:04|graphe|OK' },
  { line: 18, at: '2026-10-13T16:17:44', report: 'graphe-2026-10-13-1617.log', endId: 'legacy:2026-10-13T16:21:06|graphe|OK' },
  { line: 20, at: '2026-10-14T16:47:41', report: 'graphe-2026-10-14-1647.log', orphan: true },
  { line: 21, at: '2026-10-14T16:49:35', report: 'graphe-2026-10-14-1649.log', endId: 'legacy:2026-10-14T16:50:59|graphe|A-COMPLETER' },
];

describe('parseJournal sur la fixture (journal réel, BOM et CRLF)', () => {
  const { dir, text } = setup();
  const { entries, skipped } = parseJournal(text, config, NOW);

  it('la fixture garde ses octets : BOM, CRLF, 22 lignes', () => {
    const raw = readFileSync(path.join(fixtures, '_execution.log'));
    assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.equal(raw.toString('utf8').split('\r\n').length, 23); // 22 lignes + morceau vide final
    assert.equal(skipped, 0);
  });

  for (const row of END_ROWS) {
    it(`ligne ${row.line} : ${row.routine} ${row.raw} ${row.at}`, () => {
      const entry = byId(entries, `legacy:${row.at}|${row.routine}|${row.raw}`);
      assert.equal(entry.legacy, true);
      assert.equal(entry.provider, 'AgentPO');
      assert.equal(entry.status, row.status);
      assert.equal(entry.cause, row.cause);
      assert.equal(entry.rawStatus, row.raw);
      assert.equal(entry.actionKnown, true);
      assert.equal(entry.actionId, config.actions[row.routine]);
      assert.equal(entry.endedAt, local(row.at));
      assert.equal(entry.durationMs, row.seconds === null ? null : row.seconds * 1000);
      const start = row.start ?? (row.seconds === null ? row.at : null);
      assert.equal(entry.startedAt, start ? local(start) : new Date(new Date(row.at).getTime() - (row.seconds as number) * 1000).toISOString());
      assert.equal(entry.reportPath, row.report === null ? null : path.join(dir, row.report));
    });
  }

  for (const row of OPEN_ROWS) {
    it(`ligne ${row.line} : DEBUT ${row.at}${row.orphan ? ' (orphelin)' : ''}`, () => {
      if (row.orphan) {
        const entry = byId(entries, `legacy:${row.at}|graphe|DEBUT`);
        assert.equal(entry.status, 'ECHEC');
        assert.equal(entry.cause, 'pas de fin dans le journal');
        assert.equal(entry.startedAt, local(row.at));
        assert.equal(entry.endedAt, null);
        assert.equal(entry.durationMs, null);
        assert.equal(entry.reportPath, path.join(dir, row.report));
      } else {
        const entry = byId(entries, row.endId as string);
        assert.equal(entry.startedAt, local(row.at));
        assert.equal(entry.reportPath, path.join(dir, row.report));
      }
    });
  }

  it('18 entrées : 16 lignes de fin et 2 DEBUT orphelins', () => {
    assert.equal(entries.length, 18);
    assert.equal(END_ROWS.length + OPEN_ROWS.filter((row) => row.orphan).length, 18);
    assert.equal(new Set(entries.map((entry) => entry.id)).size, 18);
  });

  it('chaque entrée issue d\'une ligne avec chemin a un reportPath complet, espaces compris', () => {
    for (const entry of entries) {
      if (entry.reportPath !== null) assert.ok(entry.reportPath.startsWith(dir + path.sep), entry.reportPath);
    }
    assert.equal(entries.filter((entry) => entry.reportPath === null).length, 4); // lignes 3, 4, 5, 10
  });

  it('même résultat sur la fixture convertie en LF', () => {
    const lf = parseJournal(text.replaceAll('\r\n', '\n'), config, NOW);
    assert.deepEqual(lf, { entries, skipped });
  });

  it('17 entrées après dédoublonnage contre le run AgenticOS du 13 octobre', () => {
    const run = {
      actionId: 'rafraichissement-graphe',
      createdAt: local('2026-10-13T16:17:41'),
      startedAt: local('2026-10-13T16:17:41'),
      endedAt: local('2026-10-13T16:21:06'),
    };
    const kept = dedupe(entries, [run], NOW);
    assert.equal(kept.length, 17);
    assert.equal(kept.some((entry) => entry.id === 'legacy:2026-10-13T16:21:06|graphe|OK'), false);
    // Même fenêtre, autre action : rien n'est masqué.
    assert.equal(dedupe(entries, [{ ...run, actionId: 'audit-hygiene' }], NOW).length, 18);
    assert.equal(dedupe(entries, [], NOW).length, 18);
  });
});

describe('parseJournal sur lignes synthétiques', () => {
  const parse = (text: string, now = NOW) => parseJournal(text, config, now);

  it('ECHEC sans code ni message : la cause est l\'étape', () => {
    const { entries } = parse('2026-10-15T10:00:00 hygiene ECHEC claude.cmd introuvable\n');
    assert.equal(entries.length, 1);
    assert.equal(entries[0].status, 'ECHEC');
    assert.equal(entries[0].cause, 'claude.cmd introuvable');
    assert.equal(entries[0].durationMs, null);
  });

  it('un \\d+s dans le message n\'est jamais une durée', () => {
    const { entries } = parse('2026-10-15T10:00:00 graphe A-COMPLETER : relancer dans 30s\n');
    assert.equal(entries[0].durationMs, null);
    assert.equal(entries[0].cause, 'relancer dans 30s');
    assert.equal(entries[0].startedAt, local('2026-10-15T10:00:00'));
  });

  it('un \\d+s dans l\'étape ECHEC après la durée reste dans la tête, pas dans le message', () => {
    const { entries } = parse('2026-10-15T10:00:00 graphe ECHEC update_graph code=1 4s : boom 99s\n');
    assert.equal(entries[0].durationMs, 4000);
    assert.equal(entries[0].cause, 'update_graph code=1 : boom 99s');
  });

  it('BOM en tête d\'une ligne du milieu', () => {
    const { entries, skipped } = parse(
      '\uFEFF2026-10-15T10:00:00 graphe OK 5s\n\uFEFF2026-10-15T10:05:00 graphe OK 6s\n2026-10-15T10:10:00 graphe OK 7s\n',
    );
    assert.equal(skipped, 0);
    assert.equal(entries.length, 3);
  });

  it('ligne non conforme : ignorée et comptée dans skipped', () => {
    const { entries, skipped } = parse('pas une ligne\n2026-10-15T10:00:00 graphe OK 5s\n2026-13-45T99:00:00 graphe OK 5s\n\n');
    assert.equal(entries.length, 1);
    assert.equal(skipped, 2);
  });

  it('la dernière ligne sans \\n final est ignorée', () => {
    const { entries } = parse('2026-10-15T10:00:00 graphe OK 5s\n2026-10-15T10:05:00 graphe OK 6s');
    assert.equal(entries.length, 1);
    assert.deepEqual(parse(''), { entries: [], skipped: 0 });
  });

  it('DEBUT récent sans fin : EN_COURS ; plus de 24 h : ECHEC', () => {
    const text = '2026-10-15T11:00:00 graphe DEBUT C:\\x\\routines\\graphe-2026-10-15-1100.log\n';
    const recent = parse(text, new Date('2026-10-15T12:00:00').getTime()).entries[0];
    assert.equal(recent.status, 'EN_COURS');
    assert.equal(recent.endedAt, null);
    assert.equal(recent.cause, null);
    assert.equal(recent.reportPath, 'C:\\x\\routines\\graphe-2026-10-15-1100.log');
    const old = parse(text, new Date('2026-10-16T12:00:00').getTime()).entries[0];
    assert.equal(old.status, 'ECHEC');
    assert.equal(old.cause, 'pas de fin dans le journal');
  });

  it('DEBUT et fin d\'une même routine ne se croisent pas avec une autre routine', () => {
    const { entries } = parse(
      '2026-10-15T10:00:00 hygiene DEBUT C:\\x\\a.md\n2026-10-15T10:01:00 graphe DEBUT C:\\x\\b.log\n2026-10-15T10:05:00 graphe OK 240s\n2026-10-15T10:06:00 hygiene OK 360s C:\\x\\a.md\n',
    );
    assert.equal(entries.length, 2);
    assert.equal(byId(entries, 'legacy:2026-10-15T10:05:00|graphe|OK').startedAt, local('2026-10-15T10:01:00'));
    assert.equal(byId(entries, 'legacy:2026-10-15T10:06:00|hygiene|OK').startedAt, local('2026-10-15T10:00:00'));
  });

  it('ligne d\'étape (socle du 18 novembre 2026) : ignorée, le run se ferme sur sa vraie fin', () => {
    const withSteps = { ...config, steps: ['calcul', 'extraction'] };
    const text = [
      '2026-11-18T13:26:13 sprint DEBUT C:\\x\\routines\\sprint-2026-11-18-1326.md',
      '2026-11-18T13:26:42 sprint calcul faits OK 0s C:\\x\\routines\\extraits\\sprint-2026-11-18-1326\\_faits.json',
      '2026-11-18T13:28:07 sprint OK 114s C:\\x\\routines\\sprint-2026-11-18-1326.md',
      '2026-11-18T14:00:00 reporting DEBUT C:\\x\\routines\\reporting-2026-11-18-1400.md',
      '2026-11-18T14:00:05 reporting extraction reutilisee C:\\x\\routines\\extraits\\reporting-2026-11-18-1245',
      '2026-11-18T14:00:09 reporting calcul faits ECHEC : python introuvable',
      '2026-11-18T14:02:00 reporting OK 115s C:\\x\\routines\\reporting-2026-11-18-1400.md',
      '',
    ].join('\n');
    const { entries, skipped } = parseJournal(text, withSteps, NOW);
    assert.equal(skipped, 0);
    assert.deepEqual(entries.map((entry) => [entry.routine, entry.status]), [['sprint', 'OK'], ['reporting', 'OK']]);
    assert.equal(entries[0].startedAt, local('2026-11-18T13:26:13'));
    assert.equal(entries[0].reportPath, 'C:\\x\\routines\\sprint-2026-11-18-1326.md');
    // Sans `steps`, l'ancienne lecture : la ligne d'étape ferme le run en INCONNU (le défaut corrigé).
    assert.equal(parseJournal(text, config, NOW).entries.find((entry) => entry.routine === 'sprint')?.status, 'INCONNU');
  });

  it('INTERROMPU et QUOTA : états du socle, la cause garde le détail', () => {
    const withNew = { ...config, statuses: { ...config.statuses, INTERROMPU: 'ECHEC', QUOTA: 'ECHEC' } };
    const { entries } = parseJournal(
      [
        '2026-11-18T09:00:00 hygiene DEBUT C:\\x\\routines\\hygiene-a.md',
        '2026-11-18T12:00:00 hygiene INTERROMPU processus disparu sans ligne de fin (debut 2026-11-18T09:00:00, constate au lancement suivant) C:\\x\\routines\\hygiene-a.md',
        '2026-11-18T12:45:00 reporting DEBUT C:\\x\\routines\\reporting-b.md',
        '2026-11-18T12:47:00 reporting QUOTA reprise=15:05 120s C:\\x\\routines\\reporting-b.md',
        '',
      ].join('\n'),
      withNew,
      NOW,
    );
    const interrupted = byId(entries, 'legacy:2026-11-18T12:00:00|hygiene|INTERROMPU');
    assert.equal(interrupted.status, 'ECHEC');
    assert.equal(interrupted.startedAt, local('2026-11-18T09:00:00'));
    assert.match(interrupted.cause ?? '', /^processus disparu/);
    const quota = byId(entries, 'legacy:2026-11-18T12:47:00|reporting|QUOTA');
    assert.equal(quota.status, 'ECHEC');
    assert.equal(quota.cause, 'reprise=15:05');
    assert.equal(quota.durationMs, 120_000);
  });

  it('routine et état inconnus de la configuration', () => {
    const { entries } = parse('2026-10-15T10:00:00 inedit BIZARRE 3s\n2026-10-15T10:01:00 graphe 5s : x\n');
    const unknown = byId(entries, 'legacy:2026-10-15T10:00:00|inedit|BIZARRE');
    assert.equal(unknown.status, 'INCONNU');
    assert.equal(unknown.cause, 'état hérité « BIZARRE »');
    assert.equal(unknown.actionId, 'inedit');
    assert.equal(unknown.actionKnown, false);
    const empty = byId(entries, 'legacy:2026-10-15T10:01:00|graphe|');
    assert.equal(empty.status, 'INCONNU');
    assert.equal(empty.durationMs, 5000);
  });
});

describe('dedupe', () => {
  const entry = (startedAt: string, endedAt: string | null): LegacyEntry => ({
    id: `legacy:${startedAt}`, legacy: true, provider: 'AgentPO', routine: 'graphe', rawStatus: 'DEBUT', actionId: 'a', actionKnown: true,
    status: 'EN_COURS', cause: null, startedAt: local(startedAt), endedAt: endedAt && local(endedAt), durationMs: null, reportPath: null,
  });
  const run = (from: string, to: string | null) => ({ actionId: 'a', createdAt: local(from), startedAt: local(from), endedAt: to && local(to) });

  it('l\'intervalle d\'une entrée sans fin est [startedAt, now]', () => {
    const open = entry('2026-10-15T11:00:00', null);
    assert.equal(dedupe([open], [run('2026-10-15T11:30:00', '2026-10-15T11:40:00')], NOW).length, 0);
    assert.equal(dedupe([open], [run('2026-10-15T09:00:00', '2026-10-15T09:30:00')], NOW).length, 1);
  });

  it('marge de 60 s', () => {
    const closed = entry('2026-10-15T10:00:00', '2026-10-15T10:05:00');
    assert.equal(dedupe([closed], [run('2026-10-15T10:05:50', '2026-10-15T10:06:00')], NOW).length, 0);
    assert.equal(dedupe([closed], [run('2026-10-15T10:07:00', '2026-10-15T10:08:00')], NOW).length, 1);
  });

  it('un run sans startedAt utilise createdAt ; un run EN_COURS court jusqu\'à now', () => {
    const closed = entry('2026-10-15T11:30:00', '2026-10-15T11:31:00');
    const created = { actionId: 'a', createdAt: local('2026-10-15T11:00:00'), startedAt: null, endedAt: null };
    assert.equal(dedupe([closed], [created], NOW).length, 0);
  });
});

describe('loadJournal', () => {
  it('lit le fichier et rend les entrées', () => {
    const { file } = setup();
    const result = loadJournal({ ...config, file }, NOW);
    assert.equal(result.error, undefined);
    assert.equal(result.entries.length, 18);
  });

  it('un journal absent donne une erreur et aucune entrée, sans lever', () => {
    const { root } = setup();
    const result = loadJournal({ ...config, file: path.join(root, 'absent.log') }, NOW);
    assert.deepEqual(result.entries, []);
    assert.equal(result.skipped, 0);
    assert.match(result.error ?? '', /illisible/);
  });
});

describe('legacyReport', () => {
  const { root, dir, text } = setup();
  const { entries } = parseJournal(text, config, NOW);
  const withPath = (reportPath: string | null): LegacyEntry => ({ ...entries[0], reportPath });

  it('rapport .md : BOM retiré, corps intact', () => {
    const report = legacyReport(byId(entries, 'legacy:2026-10-13T14:31:13|hygiene|OK'), dir);
    assert.ok('body' in report);
    assert.deepEqual(report.frontmatter, {});
    assert.ok(report.body.startsWith('STATUT: OK'));
    assert.match(report.body, /\| Point \| Etat \|/);
  });

  it('rapport .log : dans une clôture plus longue que les backticks du contenu', () => {
    const report = legacyReport(byId(entries, 'legacy:2026-10-13T16:21:06|graphe|OK'), dir);
    assert.ok('body' in report);
    assert.ok(report.body.startsWith('````\n'), report.body);
    assert.ok(report.body.endsWith('\n````\n'), report.body);
    assert.ok(report.body.includes('\n```\nbloc de code dans le log\n```\n'));
  });

  it('préfixe trompeur routines-evil : refusé, même existant', () => {
    mkdirSync(path.join(root, 'routines-evil'));
    const evil = path.join(root, 'routines-evil', 'x.md');
    writeFileSync(evil, 'secret');
    assert.deepEqual(legacyReport(withPath(evil), dir), { error: 'hors du dossier du journal' });
  });

  it('chemin avec .. qui sort du dossier : refusé', () => {
    assert.deepEqual(legacyReport(withPath(path.join(dir, '..', 'secret.md')), dir), { error: 'hors du dossier du journal' });
  });

  it('extension autre que .md et .log : refusée', () => {
    writeFileSync(path.join(dir, 'note.txt'), 'x');
    assert.deepEqual(legacyReport(withPath(path.join(dir, 'note.txt')), dir), { error: 'hors du dossier du journal' });
  });

  it('rapport absent sous le dossier : absent ; sans chemin : absent', () => {
    assert.deepEqual(legacyReport(withPath(path.join(dir, 'disparu.md')), dir), { error: 'absent' });
    assert.deepEqual(legacyReport(withPath(null), dir), { error: 'absent' });
  });

  it('dossier du journal absent : absent, sans lever', () => {
    assert.deepEqual(legacyReport(withPath(path.join(dir, 'hygiene-2026-10-13-1419.md')), path.join(root, 'nulle-part')), {
      error: 'hors du dossier du journal',
    });
  });
});

describe('resolveLegacyReport (confinement partagé avec la recherche)', () => {
  const { root, dir, text } = setup();
  const { entries } = parseJournal(text, config, NOW);
  const withPath = (reportPath: string | null): LegacyEntry => ({ ...entries[0], reportPath });

  it('rend le fichier réel, son extension et sa version, sans le lire', () => {
    const resolved = resolveLegacyReport(byId(entries, 'legacy:2026-10-13T16:21:06|graphe|OK'), dir);
    assert.ok('file' in resolved);
    assert.equal(resolved.extension, '.log');
    assert.equal(path.basename(resolved.file), 'graphe-2026-10-13-1617.log');
    assert.ok(resolved.size > 0 && resolved.mtimeMs > 0);
  });

  it('mêmes refus que legacyReport : hors dossier, extension, absent', () => {
    mkdirSync(path.join(root, 'ailleurs'));
    writeFileSync(path.join(root, 'ailleurs', 'x.md'), 'secret');
    assert.deepEqual(resolveLegacyReport(withPath(path.join(root, 'ailleurs', 'x.md')), dir), { error: 'hors du dossier du journal' });
    assert.deepEqual(resolveLegacyReport(withPath(path.join(dir, 'note.txt')), dir), { error: 'hors du dossier du journal' });
    assert.deepEqual(resolveLegacyReport(withPath(path.join(dir, 'disparu.md')), dir), { error: 'absent' });
    assert.deepEqual(resolveLegacyReport(withPath(null), dir), { error: 'absent' });
  });
});
