/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Écran d'un run épuré (#131) : lecture pure de web/src/runDetailModel.ts et web/src/codeFold.ts — dernière action en
// clair, fil « Ce que dit Claude », bouton principal de la barre de gestes, tampon d'une décision prise, titre lisible
// d'une proposition, jauge du délai, repli des longs blocs de code. Aucun DOM, aucune horloge.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RunDecision, RunDetail, Step } from '../web/src/api.ts';
import type { LiveItem } from '../web/src/liveSteps.ts';
import { digestSteps } from '../web/src/runLive.ts';
import {
  answerableHere,
  deadlineProgress,
  decisionStamp,
  errorCount,
  feedOf,
  formatDay,
  lastActionText,
  pendingProposals,
  plainAction,
  primaryGesture,
  proposalTitle,
  replayable,
  stampLabel,
  targetIsOpaque,
  techSummary,
  toolParts,
} from '../web/src/runDetailModel.ts';
import type { GestureInput } from '../web/src/runDetailModel.ts';
import { CODE_FOLD_LINES, codeBlockInfo, codeFoldLabel } from '../web/src/codeFold.ts';

const AT = '2026-12-04T20:30:04.122Z';
let offset = 0;
const step = (over: Partial<Step>): Step => ({ kind: 'tool', o: (offset += 10), i: 0, at: AT, ...over });
const items = (steps: Step[]): LiveItem[] => steps.map((s) => ({ step: s, fresh: false }));

describe('dernière action en clair', () => {
  it('découpe les noms MCP, bruts ou affichés', () => {
    assert.deepEqual(toolParts('mcp__claude_ai_Atlassian__getJiraIssue'), { server: 'claude_ai_Atlassian', tool: 'getJiraIssue' });
    assert.deepEqual(toolParts('claude_ai_Notion/notion-fetch'), { server: 'claude_ai_Notion', tool: 'notion-fetch' });
    assert.deepEqual(toolParts('Read'), { server: null, tool: 'Read' });
  });

  it('dit Jira et Notion en phrases de PO', () => {
    assert.equal(plainAction({ name: 'claude_ai_Atlassian/getJiraIssue', summary: 'IDT-15798' }), 'Lit le ticket IDT-15798 dans Jira');
    assert.equal(plainAction({ name: 'mcp__claude_ai_Atlassian__searchJiraIssuesUsingJql', summary: 'project = IDT' }), 'Cherche des tickets dans Jira');
    assert.equal(plainAction({ name: 'claude_ai_Notion/notion-fetch', summary: 'https://notion.so/x' }), 'Lit une page Notion');
    assert.equal(plainAction({ name: 'mcp__6f8dc0cf-3253-423b-9405-393f793c0005__notion-search', summary: 'règles' }), 'Cherche dans Notion');
  });

  it('dit les outils natifs par le fichier ou le script', () => {
    assert.equal(plainAction({ name: 'Read', summary: '…\\Temp\\claude\\scratchpad\\specs-reader\\IDT-15798.files.json' }), 'Lit le fichier IDT-15798.files.json');
    assert.equal(plainAction({ name: 'Write', summary: 'journal/sorties/specs-reader/IDT-15798-recap.md' }), 'Écrit le fichier IDT-15798-recap.md');
    assert.equal(plainAction({ name: 'Bash', summary: 'node "C:/x/scripts/recap.mjs" --cle IDT-1' }), 'Lance le script recap.mjs');
    assert.equal(plainAction({ name: 'Bash', summary: 'ls -la' }), 'Lance une commande');
    assert.equal(plainAction({ name: 'ToolSearch', summary: 'select:ArtifactData' }), 'Prépare ses outils');
    assert.equal(plainAction({ name: 'Glob', summary: '**/*.md' }), 'Cherche dans les fichiers');
  });

  it('tait un serveur opaque et nomme un serveur lisible', () => {
    assert.equal(plainAction({ name: 'mcp__0a1b2c3d-1111-2222-3333-444455556666__doThing' }), 'Appelle l’outil doThing');
    assert.equal(plainAction({ name: 'mcp__github__create_issue' }), 'Appelle l’outil create_issue (github)');
  });

  it('rend les mots de l’agent pour un message, une phrase pour un refus', () => {
    assert.deepEqual(lastActionText(step({ kind: 'text', text: '  Je relis le ticket.  ' })), { kind: 'say', text: 'Je relis le ticket.' });
    assert.deepEqual(lastActionText(step({ kind: 'denied', name: 'Bash' })), { kind: 'act', text: 'Permission refusée : lance une commande' });
  });
});

describe('fil « Ce que dit Claude »', () => {
  const say = step({ kind: 'text', text: 'Je relis IDT-15798.' });
  const nested = step({ kind: 'text', text: 'message de sous-agent', parentToolUseId: 'toolu_agent' });
  const read = step({ name: 'Read', summary: 'a/SKILL.md', toolUseId: 'toolu_ok' });
  const readOk = step({ kind: 'result', ok: true, toolUseId: 'toolu_ok' });
  const denied = step({ kind: 'denied', name: 'Bash', summary: 'This command requires approval', toolUseId: 'toolu_ko' });
  const bash = step({ name: 'Bash', summary: 'diff -q a b', toolUseId: 'toolu_ko' });
  const bashKo = step({ kind: 'result', ok: false, toolUseId: 'toolu_ko' });
  const failed = step({ name: 'claude_ai_Atlassian/getJiraIssue', summary: 'IDT-1', toolUseId: 'toolu_err' });
  const failedKo = step({ kind: 'result', ok: false, toolUseId: 'toolu_err' });
  const lone = step({ kind: 'denied', name: 'Write', summary: 'x' });
  const digest = digestSteps(items([say, nested, read, readOk, denied, bash, bashKo, failed, failedKo, lone]));
  const feed = feedOf(digest);

  it('garde les messages de l’agent principal et les appels en erreur, dans l’ordre', () => {
    assert.deepEqual(
      feed.map((item) => [item.kind, item.label ?? '', item.text]),
      [
        ['say', '', 'Je relis IDT-15798.'],
        ['error', 'Permission refusée', 'Lance une commande'],
        ['error', 'Appel en erreur', 'Lit le ticket IDT-1 dans Jira'],
        ['error', 'Permission refusée', 'Écrit un fichier'],
      ],
    );
    assert.equal(errorCount(feed), 3);
  });

  it('pointe « Approfondir » sur l’appel, pas sur le refus qui le double', () => {
    const error = feed[1];
    assert.equal(error?.targetKey, `${bash.o}:${bash.i}`);
  });
});

describe('barre de gestes : bouton principal', () => {
  const base: GestureInput = { status: 'OK', pendingProposals: 0, answerable: false, canReplay: true, unread: false };

  it('Valider pour un A_VALIDER qui attend, avec le nombre', () => {
    assert.deepEqual(primaryGesture({ ...base, status: 'A_VALIDER', pendingProposals: 2 }), { kind: 'validate', count: 2 });
  });
  it('Répondre pour un A_REPONDRE qui attend', () => {
    assert.deepEqual(primaryGesture({ ...base, status: 'A_REPONDRE', answerable: true }), { kind: 'answer' });
  });
  it('Rejouer pour un run incomplet ou en panne', () => {
    for (const status of ['PARTIEL', 'PANNE', 'ECHEC', 'TIMEOUT', 'ARRETE'] as const) {
      assert.deepEqual(primaryGesture({ ...base, status }), { kind: 'replay' }, status);
    }
  });
  it('Marquer lu puis Terminé pour un OK ou une décision prise', () => {
    assert.deepEqual(primaryGesture({ ...base, unread: true }), { kind: 'read' });
    assert.deepEqual(primaryGesture(base), { kind: 'done' });
    assert.deepEqual(primaryGesture({ ...base, status: 'A_VALIDER', pendingProposals: 0 }), { kind: 'done' });
    assert.deepEqual(primaryGesture({ ...base, status: 'A_REPONDRE', answerable: false, unread: true }), { kind: 'read' });
  });
  it('un run en panne qui ne se rejoue pas retombe sur Terminé', () => {
    assert.deepEqual(primaryGesture({ ...base, status: 'PANNE', canReplay: false }), { kind: 'done' });
  });

  const proposals = { items: [{ grantable: true }, { grantable: true }, { grantable: false }], error: null };
  const run = (over: Partial<RunDetail>): RunDetail => ({ proposals, decision: null, authorizable: { ok: true }, ...over }) as unknown as RunDetail;

  it('compte les propositions encore à décider', () => {
    assert.equal(pendingProposals(run({})), 2);
    assert.equal(pendingProposals(run({ decision: { outcome: 'refused', at: AT } })), 0);
    assert.equal(pendingProposals(run({ authorizable: { ok: false, code: 'already-authorized', reason: 'x' } as never })), 0);
    // Suite autorisée finie en état technique : l'autorisation rouvre, les propositions redeviennent à décider.
    const reopened: RunDecision = { outcome: 'authorized', at: AT, runId: 'r', allowed: [1], refused: [], tools: [] };
    assert.equal(pendingProposals(run({ decision: reopened })), 2);
    assert.equal(pendingProposals(run({ proposals: { ...proposals, error: 'illisible' } as never })), 0);
  });

  it('lit Répondre et Rejouer sur le détail', () => {
    assert.equal(answerableHere({ status: 'A_REPONDRE', questions: { answerable: { ok: true } } } as never), true);
    assert.equal(answerableHere({ status: 'A_REPONDRE', questions: { answerable: { ok: false, code: 'refused', reason: 'x' } } } as never), false);
    assert.equal(replayable({ runner: 'claude', target: null }), true);
    assert.equal(replayable({ runner: 'cloud-trigger', target: null }), false);
    assert.equal(replayable({ runner: 'claude', target: {} } as never), false);
  });
});

describe('tampon d’une décision prise', () => {
  const run = (over: Partial<RunDetail>): RunDetail =>
    ({ id: 'r1', status: 'A_VALIDER', decision: null, authorizable: null, marks: { readAt: null }, questions: null, target: null, ...over }) as unknown as RunDetail;

  it('Validé quand une suite autorisée existe', () => {
    const stamp = decisionStamp(run({ decision: { outcome: 'authorized', at: AT, runId: 'r2', allowed: [1, 2], refused: [], tools: [] } }));
    assert.deepEqual(stamp, { word: 'Validé', at: AT, tone: 'OK' });
    assert.equal(stampLabel(stamp!), `Validé le\u00a0${formatDay(AT)}`);
  });
  it('rien quand la suite autorisée a échoué et rouvre la décision', () => {
    const decision: RunDecision = { outcome: 'authorized', at: AT, runId: 'r2', allowed: [1], refused: [], tools: [] };
    assert.equal(decisionStamp(run({ decision, authorizable: { ok: true } })), null);
  });
  it('Refusé pour un A_VALIDER, Classé pour un A_REPONDRE', () => {
    assert.equal(decisionStamp(run({ decision: { outcome: 'refused', at: AT } }))?.word, 'Refusé');
    assert.equal(decisionStamp(run({ status: 'A_REPONDRE', decision: { outcome: 'refused', at: AT } }))?.word, 'Classé');
  });
  it('Répondu quand les réponses sont parties, ou faites par iZy OS', () => {
    const sent = run({ status: 'A_REPONDRE', questions: { draft: { sentAt: AT }, answerable: { ok: false, code: 'already-answered', reason: 'x' } } as never });
    assert.deepEqual(decisionStamp(sent), { word: 'Répondu', at: AT, tone: 'OK' });
    const auto = run({ status: 'A_REPONDRE', questions: { draft: null, answerable: { ok: false, code: 'already-answered', reason: 'x' } } as never });
    assert.equal(stampLabel(decisionStamp(auto)!), 'Répondu');
  });
  it('Validé pour une révision acceptée (marque de la racine)', () => {
    assert.equal(decisionStamp(run({ marks: { readAt: null, decision: { outcome: 'accepted', at: AT } } }))?.word, 'Validé');
  });
  it('rien tant que rien n’est décidé, ni pour un autre statut', () => {
    assert.equal(decisionStamp(run({})), null);
    assert.equal(decisionStamp(run({ status: 'OK', decision: { outcome: 'refused', at: AT } })), null);
  });
  it('écrit le jour court', () => {
    assert.match(formatDay('2026-12-04T12:00:00Z'), /^4 déc\.$/);
    assert.equal(formatDay(null), '');
  });
});

describe('titre lisible d’une proposition', () => {
  it('prend le début de l’aperçu quand la cible est un identifiant', () => {
    const item = { target: 'collection://42cdd216-ce37-8109-b6e2-000bcbceb8b6', preview: 'Règle : Point de vente présélectionné quand il est seul | Domaine : présélection' };
    assert.equal(proposalTitle(item), 'Point de vente présélectionné quand il est seul');
    assert.equal(targetIsOpaque(item.target), true);
  });
  it('garde une cible lisible', () => {
    assert.equal(proposalTitle({ target: 'IDT-15798 · Spécifications', preview: 'x' }), 'IDT-15798 · Spécifications');
  });
  it('coupe un aperçu trop long, retombe sur la cible sans aperçu', () => {
    const long = proposalTitle({ target: 'https://x.y/z', preview: 'a'.repeat(300) });
    assert.equal(long.length, 140);
    assert.ok(long.endsWith('…'));
    assert.equal(proposalTitle({ target: 'https://x.y/z', preview: '' }), 'https://x.y/z');
    assert.equal(proposalTitle({ target: '', preview: '' }), '(cible absente)');
  });
});

describe('barre du run et détails', () => {
  it('jauge du délai : minutes écoulées, total, part bornée', () => {
    assert.deepEqual(deadlineProgress(12 * 60_000 + 4_000, 45 * 60_000), { minutes: 12, total: 45, pct: (724_000 / 2_700_000) * 100 });
    assert.equal(deadlineProgress(60 * 60_000, 45 * 60_000).pct, 100);
  });
  it('résume le repli en direct et à la fin', () => {
    assert.equal(techSummary({ live: true, steps: 24, tools: 31, errors: 1, duration: null, cost: null }), '24\u00a0étapes · 31\u00a0appels d’outils, dont 1 en erreur · fiche, transcript');
    assert.equal(techSummary({ live: false, steps: 61, tools: 40, errors: 0, duration: '3 min 58 s', cost: '2,11 $' }), '3 min 58 s · 2,11 $ · 61\u00a0étapes · runner, session, métadonnées, transcript');
  });
});

describe('bloc de code replié du CR', () => {
  const pre = (text: string, language?: string) => ({
    type: 'element',
    tagName: 'pre',
    children: [{ type: 'element', tagName: 'code', properties: { className: language ? [`language-${language}`] : [] }, children: [{ type: 'text', value: text }] }],
  });

  it('compte les lignes sans le saut final et lit le langage', () => {
    assert.deepEqual(codeBlockInfo(pre('a\nb\nc\n', 'json')), { lines: 3, language: 'json' });
    assert.deepEqual(codeBlockInfo(pre('x')), { lines: 1, language: null });
    assert.equal(codeBlockInfo({ tagName: 'p', children: [] }), null);
  });
  it('replie au-delà de six lignes, avec un libellé lisible', () => {
    const info = codeBlockInfo(pre(`${Array.from({ length: 14 }, (_, n) => `l${n}`).join('\n')}\n`, 'json'))!;
    assert.ok(info.lines > CODE_FOLD_LINES);
    assert.equal(codeFoldLabel(info), 'Bloc de code, 14 lignes (json)');
  });
});
