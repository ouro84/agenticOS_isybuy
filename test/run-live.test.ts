/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Écran Run (portage « Le QG d'iZy ») : lecture pure des étapes et du détail d'un run (web/src/runLive.ts) — familles
// d'outils, dernière action, instruments, axe de l'enregistreur, jauges, verdict du CR. Aucun DOM, aucune horloge.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Step } from '../web/src/api.ts';
import type { LiveItem } from '../web/src/liveSteps.ts';
import {
  axisPct,
  deadlineScale,
  digestSteps,
  formatAge,
  formatChrono,
  modelOf,
  paramsOf,
  prettyTool,
  readReport,
  recorderAxis,
  shortArg,
  signCells,
  tickStep,
  timeoutOf,
  toolFamily,
  BOOT_SLOW_MS,
  bootOf,
  bootPending,
  formatBoot,
} from '../web/src/runLive.ts';

const at = (s: number): string => new Date(Date.UTC(2026, 10, 20, 10, 0, s)).toISOString();
const item = (step: Partial<Step> & Pick<Step, 'kind'>, o: number): LiveItem => ({ step: { o, i: 0, at: at(o), ...step } as Step, fresh: false });

describe('démarrage de claude (ADR-0033)', () => {
  it('en cours tant qu’aucune étape n’est arrivée, ni init ni action ; jamais pour un run en file', () => {
    assert.equal(bootPending(digestSteps([]), false), true);
    assert.equal(bootPending(digestSteps([]), true), false, 'en file : la file le dit déjà');
    assert.equal(bootPending(digestSteps([item({ kind: 'init' }, 0)]), false), false);
    assert.equal(bootPending(digestSteps([item({ kind: 'line', text: 'préparation' }, 0)]), false), false, 'préparation en cours : elle a ses lignes');
  });

  it('durée lue dans meta.bootMs, en secondes ou minutes ; seuil de lenteur à 30 s', () => {
    assert.equal(bootOf({ bootMs: 4_200 }), 4_200);
    for (const bad of [null, {}, { bootMs: -1 }, { bootMs: 'vite' }, { bootMs: Number.NaN }]) assert.equal(bootOf(bad as Record<string, unknown> | null), null);
    assert.equal(formatBoot(4_200), `4,2${' '}s`);
    assert.equal(formatBoot(431_000), `7${' '}min${' '}11${' '}s`);
    assert.equal(BOOT_SLOW_MS, 30_000);
  });
});

describe('familles et noms d’outils', () => {
  it('range les outils par famille', () => {
    assert.equal(toolFamily('mcp__claude_ai_Atlassian__getJiraIssue').key, 'jira');
    assert.equal(toolFamily('Bash').label, 'Commande');
    assert.equal(toolFamily('PowerShell').key, 'cmd');
    assert.equal(toolFamily('Read').key, 'read');
    assert.equal(toolFamily('Grep').key, 'explo');
    assert.equal(toolFamily('Edit').key, 'write');
    assert.equal(toolFamily('Task').key, 'agent');
    assert.equal(toolFamily('ToolSearch').key, 'equip');
    assert.equal(toolFamily('ArtifactData').key, 'artifact');
    assert.equal(toolFamily(undefined).key, 'other');
  });

  it('raccourcit un outil MCP et tait un serveur opaque', () => {
    assert.deepEqual(prettyTool('mcp__claude_ai_Atlassian__getJiraIssue'), { short: 'getJiraIssue', source: 'Atlassian' });
    assert.deepEqual(prettyTool('mcp__6f8dc0cf-3253-423b-9405-393f793c0005__notion-search'), { short: 'notion-search', source: null });
    assert.deepEqual(prettyTool('Read'), { short: 'Read', source: null });
  });

  it('réduit les chemins longs à leurs deux derniers segments', () => {
    assert.equal(shortArg('C:\\Users\\Arnaud\\Projets\\AgentPO\\journal\\x.md'), '…/journal/x.md');
    assert.equal(shortArg('select:mcp__claude_ai_Atlassian__getJiraIssue'), 'select:getJiraIssue');
    assert.equal(shortArg(undefined), '');
  });
});

describe('lecture des étapes', () => {
  const items: LiveItem[] = [
    item({ kind: 'init', model: 'claude-haiku-5-5' }, 1),
    item({ kind: 'tool', name: 'ToolSearch', toolUseId: 'a' }, 2),
    item({ kind: 'result', ok: true, toolUseId: 'a' }, 3),
    item({ kind: 'text', text: 'Je lis le ticket.' }, 4),
    item({ kind: 'tool', name: 'mcp__claude_ai_Atlassian__getJiraIssue', toolUseId: 'b' }, 5),
    item({ kind: 'tool', name: 'mcp__claude_ai_Atlassian__searchJira', toolUseId: 'c' }, 6),
    item({ kind: 'result', ok: true, toolUseId: 'b' }, 7),
  ];

  it('compte les étapes, les rapports et les familles', () => {
    const digest = digestSteps(items, 3);
    assert.equal(digest.steps, 4 + 3);
    assert.equal(digest.says, 1);
    assert.equal(digest.tools, 3);
    assert.deepEqual(
      digest.families.map(({ family, count }) => [family.key, count]),
      [
        ['jira', 2],
        ['equip', 1],
      ],
    );
    assert.equal(digest.start?.model, 'claude-haiku-5-5');
  });

  it('prend la dernière action, l’appel en attente et le dernier signe', () => {
    const digest = digestSteps(items);
    assert.equal(digest.last?.step.toolUseId, 'c');
    assert.equal(digest.waitingKey, '6:0');
    assert.equal(digest.lastSignAt, at(7));
    // Les résultats rattachés à leur appel ne font pas de ligne.
    assert.equal(digest.rows.filter(({ step }) => step.kind === 'result').length, 0);
    assert.equal(digest.results.get('b')?.ok, true);
  });

  it('ne signale aucune attente quand un message suit l’appel', () => {
    const digest = digestSteps([item({ kind: 'tool', name: 'Read', toolUseId: 'x' }, 1), item({ kind: 'text', text: 'ok' }, 2)]);
    assert.equal(digest.waitingKey, '');
    assert.equal(digest.last?.step.kind, 'text');
  });

  it('rend un résumé vide sans étape', () => {
    const digest = digestSteps([]);
    assert.equal(digest.last, null);
    assert.equal(digest.lastSignAt, null);
    assert.equal(digest.steps, 0);
  });
});

describe('durées et jauges', () => {
  it('écrit le chrono et l’âge', () => {
    assert.equal(formatChrono(252_000), '04:12');
    assert.equal(formatChrono(3_727_000), '1:02:07');
    assert.equal(formatAge(5_000), 'il y a\u00a05\u00a0s');
    assert.equal(formatAge(125_000), 'il y a\u00a02\u00a0min\u00a005');
  });

  it('allume une case par 30 s, dix au plus', () => {
    assert.equal(signCells(0), 1);
    assert.equal(signCells(31_000), 2);
    assert.equal(signCells(600_000), 10);
  });

  it('garde une case par minute jusqu’à une heure', () => {
    assert.deepEqual(deadlineScale(45 * 60_000), { cells: 45, stepMs: 60_000, unit: 'une case par minute' });
    assert.equal(deadlineScale(120 * 60_000).stepMs, 5 * 60_000);
  });
});

describe('axe de l’enregistreur', () => {
  const start = Date.UTC(2026, 10, 20, 10, 0, 30);

  it('couvre au moins quatre minutes, gradué à la minute', () => {
    const axis = recorderAxis(start, start + 60_000, false);
    assert.equal(axis.end, start + 4 * 60_000 + 20_000);
    assert.equal(axis.ticks.length, 4);
    assert.equal(axisPct(start, axis), 0);
    assert.equal(axisPct(axis.end + 1, axis), 100);
  });

  it('arrondit la fin à la minute en direct', () => {
    const axis = recorderAxis(start, start + 10 * 60_000, true);
    assert.equal(axis.end % 60_000, 0);
  });

  it('espace les graduations d’un long run', () => {
    assert.equal(tickStep(10 * 60_000), 60_000);
    assert.equal(tickStep(50 * 60_000), 5 * 60_000);
  });
});

describe('détail du run', () => {
  const meta = { params: { cle: 'IDT-15968', vide: '' }, action: { timeoutMs: 2_700_000, model: 'haiku' } };

  it('lit délai, modèle et paramètres', () => {
    assert.equal(timeoutOf(meta), 2_700_000);
    assert.equal(modelOf(meta), 'haiku');
    assert.deepEqual(paramsOf(meta), [{ name: 'cle', value: 'IDT-15968' }]);
    assert.equal(timeoutOf(null), null);
    assert.equal(modelOf({ action: { model: 3 } }), null);
  });

  it('sépare la ligne STATUT du compte rendu', () => {
    const head = readReport('STATUT: OK\n1. Dernier run : hier\n2. Statut : ok\n');
    assert.equal(head.verdict, 'OK');
    assert.equal(head.points, 2);
    assert.ok(head.body.startsWith('1. Dernier run'));
  });

  it('ligne RESUME démesurée sous STATUT : lue en temps borné, laissée telle quelle (revue #9)', () => {
    const long = `RESUME: a${' '.repeat(80_000)}x`;
    const started = performance.now();
    const head = readReport(`STATUT: OK\n${long}\n\nCorps.`);
    assert.ok(performance.now() - started < 250, `${Math.round(performance.now() - started)} ms`);
    assert.ok(head.body.startsWith(long));
  });

  it('ligne RESUME sous STATUT (ADR-0048) : le préfixe tombe, la phrase ouvre le compte rendu', () => {
    const head = readReport('STATUT: OK\nRESUME: Six doublons trouvés.\n\n# Rapport\n\n1. Point\n');
    assert.equal(head.verdict, 'OK');
    assert.ok(head.body.startsWith('Six doublons trouvés.\n\n# Rapport'), head.body);
    assert.equal(head.points, 1);
    // Plus bas dans le rapport, une ligne RESUME reste telle quelle.
    assert.match(readReport('STATUT: OK\nTexte.\nRESUME: x').body, /RESUME: x/);
    // Sans ligne STATUT, rien ne bouge.
    assert.equal(readReport('RESUME: x\nTexte.').body, 'RESUME: x\nTexte.');
  });

  it('laisse un compte rendu sans ligne STATUT intact', () => {
    const head = readReport('# Titre\n\nTexte.');
    assert.equal(head.verdict, null);
    assert.equal(head.body, '# Titre\n\nTexte.');
    assert.equal(readReport('STATUT: BIDULE\nx').verdict, null);
  });
});
