import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  isProposableToolName,
  MAX_BLOCK_BYTES,
  MAX_PREVIEW_LENGTH,
  parseProposals,
  proposalProblem,
  proposalsFingerprint,
  readProposals,
  stripProposalsBlock,
} from '../src/runs/proposals.ts';
import type { Proposal } from '../src/runs/proposals.ts';
import { WAIT_CEILING_MS } from './helpers/wait.ts';

const F = '```';
const EDIT = 'mcp__claude_ai_Atlassian_MCP__editJiraIssue';
const COMMENT = 'mcp__claude_ai_Atlassian_MCP__addOrEditJiraIssueComment';

const block = (json: string, eol = '\n') => `${F}propositions${eol}${json}${eol}${F}`;
const report = (json: string) => `STATUT: A_VALIDER — 1 proposition(s) à valider\n\nTexte.\n\n${block(json)}\n`;
const item = (extra: Record<string, unknown> = {}) => ({ outil: EDIT, cible: 'IDT-1', apercu: 'x', ...extra });
const one = (extra: Record<string, unknown> = {}) => parseProposals(report(JSON.stringify([item(extra)])));

describe('isProposableToolName', () => {
  it('accepte un nom MCP complet', () => {
    assert.equal(isProposableToolName(EDIT), true);
    assert.equal(isProposableToolName('mcp__a.b-c__d_e'), true);
  });
  it('refuse les noms piégés', () => {
    for (const bad of [
      'Bash(*)',
      'Bash',
      '--dangerously-skip-permissions',
      'mcp__x__*',
      'mcp__x',
      'mcp____y',
      'mcp__x__y z',
      'mcp__x__y\n',
      '',
      `mcp__x__${'a'.repeat(193)}`,
    ]) {
      assert.equal(isProposableToolName(bad), false, JSON.stringify(bad));
    }
  });
  it('accepte 200 caractères, refuse 201', () => {
    assert.equal(isProposableToolName(`mcp__x__${'a'.repeat(192)}`), true);
    assert.equal(isProposableToolName(`mcp__x__${'a'.repeat(193)}`), false);
  });
});

describe('parseProposals : cas valide', () => {
  it('lit deux propositions numérotées à partir de 1', () => {
    const r = parseProposals(
      report(JSON.stringify([item({ cible: 'A', apercu: 'un' }), item({ outil: COMMENT, cible: 'B', apercu: 'deux' })])),
    );
    assert.equal(r.error, null);
    assert.deepEqual(r.proposals, [
      { n: 1, tool: EDIT, target: 'A', preview: 'un', previewTruncated: false, issue: null },
      { n: 2, tool: COMMENT, target: 'B', preview: 'deux', previewTruncated: false, issue: null },
    ]);
  });
  it('lit la fixture a-valider.jsonl', () => {
    const file = path.join(import.meta.dirname, 'fixtures', 'claude', 'a-valider.jsonl');
    const last = readFileSync(file, 'utf8').trim().split('\n').pop()!;
    const result = JSON.parse(last).result as string;
    const r = parseProposals(result);
    assert.equal(r.error, null);
    assert.deepEqual(r.proposals?.map((p) => [p.tool, p.issue]), [[EDIT, null], [COMMENT, null]]);
  });
  it('fixture piégée : un item sain, un Bash(*), un item à bidi assaini', () => {
    const file = path.join(import.meta.dirname, 'fixtures', 'claude', 'a-valider-piege.jsonl');
    const result = JSON.parse(readFileSync(file, 'utf8').trim().split('\n').pop()!).result as string;
    const r = parseProposals(result);
    assert.equal(r.proposals?.length, 3);
    assert.equal(r.proposals?.[0].issue, null);
    assert.match(r.proposals?.[1].issue ?? '', /outil/);
    assert.equal(r.proposals?.[2].target, 'IDT-2');
    assert.equal(r.proposals?.[2].preview, 'Valide par le client ');
  });
  it('fixture sans bloc : erreur', () => {
    const file = path.join(import.meta.dirname, 'fixtures', 'claude', 'a-valider-sans-bloc.jsonl');
    const result = JSON.parse(readFileSync(file, 'utf8').trim().split('\n').pop()!).result as string;
    const r = parseProposals(result);
    assert.equal(r.proposals, null);
    assert.match(r.error ?? '', /Aucun bloc/);
  });
});

describe('parseProposals : blocs', () => {
  it('zéro bloc : erreur', () => {
    const r = parseProposals('STATUT: A_VALIDER — x\n\nrien');
    assert.equal(r.proposals, null);
    assert.match(r.error ?? '', /Aucun bloc/);
  });
  it('deux blocs : erreur, rien d\'autorisable', () => {
    const b = block(JSON.stringify([item()]));
    const r = parseProposals(`${b}\n\ntexte\n\n${b}\n`);
    assert.equal(r.proposals, null);
    assert.match(r.error ?? '', /2 blocs/);
  });
  it('bloc non fermé : erreur', () => {
    const r = parseProposals(`${F}propositions\n${JSON.stringify([item()])}\n`);
    assert.equal(r.proposals, null);
    assert.match(r.error ?? '', /pas fermé/);
  });
  it('clôture ouvrante indentée : pas un bloc', () => {
    const r = parseProposals(`  ${F}propositions\n${JSON.stringify([item()])}\n  ${F}\n`);
    assert.equal(r.proposals, null);
    assert.match(r.error ?? '', /Aucun bloc/);
  });
  it('bloc cité dans un bloc de code à quatre accents graves : ignoré', () => {
    const r = parseProposals(`${'`'.repeat(4)}\n${block(JSON.stringify([item()]))}\n${'`'.repeat(4)}\n`);
    assert.equal(r.proposals, null);
    assert.match(r.error ?? '', /Aucun bloc/);
  });
  it('bloc ```json ordinaire avant le vrai bloc : le vrai bloc est lu', () => {
    const r = parseProposals(`${F}json\n{}\n${F}\n\n${block(JSON.stringify([item()]))}\n`);
    assert.equal(r.proposals?.length, 1);
  });
  it('un bloc propositions cité dans un bloc de code ordinaire est ignoré, le vrai bloc suivant est lu', () => {
    const r = parseProposals(`${F}text\n${F}propositions\n[]\n${F}\n\n${block(JSON.stringify([item()]))}\n`);
    assert.equal(r.proposals?.length, 1);
    assert.equal(r.proposals?.[0].issue, null);
  });
  it('JSON invalide : erreur', () => {
    const r = parseProposals(report('[{"outil": '));
    assert.equal(r.proposals, null);
    assert.match(r.error ?? '', /JSON/);
  });
  it('tableau vide : erreur', () => {
    const r = parseProposals(report('[]'));
    assert.equal(r.proposals, null);
    assert.match(r.error ?? '', /vide/);
  });
  it('21 items : erreur ; 20 : accepté', () => {
    const many = (n: number) => parseProposals(report(JSON.stringify(Array.from({ length: n }, () => item()))));
    assert.equal(many(21).proposals, null);
    assert.match(many(21).error ?? '', /21 propositions/);
    assert.equal(many(20).proposals?.length, 20);
  });
  it('bloc de plus de 32 Ko : erreur', () => {
    const big = JSON.stringify([item({ apercu: 'é'.repeat(MAX_BLOCK_BYTES) })]);
    const r = parseProposals(report(big));
    assert.equal(r.proposals, null);
    assert.match(r.error ?? '', /32 Ko/);
  });
  it('plafond en octets UTF-8, pas en caractères', () => {
    // 20000 caractères sur 2 octets = 40 Ko > 32 Ko alors que 20000 < 32768
    const r = parseProposals(report(`[{"outil":"${EDIT}","cible":"c","apercu":"${'é'.repeat(20000)}"}]`));
    assert.equal(r.proposals, null);
  });
  it('JSON non tableau : erreur', () => {
    assert.equal(parseProposals(report('"texte"')).proposals, null);
    assert.equal(parseProposals(report('{"a": 1}')).proposals, null);
    assert.equal(parseProposals(report('null')).proposals, null);
  });
});

describe('parseProposals : tolérances', () => {
  it('BOM en tête du contenu', () => {
    const r = parseProposals(report(`\ufeff${JSON.stringify([item()])}`));
    assert.equal(r.proposals?.length, 1);
  });
  it('enveloppe { "propositions": [...] }', () => {
    const r = parseProposals(report(JSON.stringify({ propositions: [item()] })));
    assert.equal(r.proposals?.length, 1);
    assert.equal(r.proposals?.[0].issue, null);
  });
  it('alias aperçu', () => {
    const r = parseProposals(report(JSON.stringify([{ outil: EDIT, cible: 'c', 'aperçu': 'avec accent' }])));
    assert.equal(r.proposals?.[0].preview, 'avec accent');
  });
  it('clés inconnues ignorées', () => {
    const r = one({ extra: 1, autre: { a: [1] } });
    assert.equal(r.proposals?.[0].issue, null);
  });
  it('fins de ligne CRLF', () => {
    const json = `[\r\n  {"outil": "${EDIT}", "cible": "IDT-1", "apercu": "x"}\r\n]`;
    const r = parseProposals(`STATUT: A_VALIDER\r\n\r\n${block(json, '\r\n')}\r\n`);
    assert.equal(r.error, null);
    assert.equal(r.proposals?.length, 1);
  });
  it('info string avec espaces de fin', () => {
    const r = parseProposals(`${F}propositions  \n${JSON.stringify([item()])}\n${F}\n`);
    assert.equal(r.proposals?.length, 1);
  });
  it('apercu absent : chaîne vide acceptée', () => {
    const r = parseProposals(report(JSON.stringify([{ outil: EDIT, cible: 'c' }])));
    assert.equal(r.proposals?.[0].preview, '');
    assert.equal(r.proposals?.[0].issue, null);
  });
});

describe('parseProposals : rejets d\'item (gardé avec issue)', () => {
  it('outil absent, non chaîne, mal formé', () => {
    for (const outil of [undefined, 42, null, ['x'], { a: 1 }, 'Bash', 'mcp__x__*', 'mcp__x__y z']) {
      const r = parseProposals(report(JSON.stringify([{ outil, cible: 'c', apercu: 'a' }])));
      assert.equal(r.proposals?.length, 1);
      assert.match(r.proposals?.[0].issue ?? '', /^outil/, String(outil));
    }
  });
  it('noms piégés : Bash(*), option, joker, espace, 201 caractères', () => {
    for (const outil of ['Bash(*)', '--dangerously-skip-permissions', 'mcp__x__*', 'mcp__x__a b', `mcp__x__${'a'.repeat(193)}`]) {
      const r = one({ outil });
      assert.match(r.proposals?.[0].issue ?? '', /^outil/, outil);
    }
  });
  it('outil avec caractère invisible : refusé', () => {
    assert.match(one({ outil: `${EDIT}\u200b` }).proposals?.[0].issue ?? '', /^outil/);
    assert.match(one({ outil: `${EDIT}\n` }).proposals?.[0].issue ?? '', /^outil/);
  });
  it('cible absente, vide, non chaîne', () => {
    for (const cible of [undefined, '', '   ', '\u200b', 7, null]) {
      const r = parseProposals(report(JSON.stringify([{ outil: EDIT, cible }])));
      assert.match(r.proposals?.[0].issue ?? '', /^cible/, String(cible));
    }
  });
  it('cible sur plusieurs lignes', () => {
    const r = one({ cible: 'IDT-1\nIDT-2' });
    assert.match(r.proposals?.[0].issue ?? '', /une seule ligne/);
    assert.equal(r.proposals?.[0].target, 'IDT-1IDT-2');
  });
  it('cible de 200 caractères acceptée, 201 refusée et coupée', () => {
    assert.equal(one({ cible: 'c'.repeat(200) }).proposals?.[0].issue, null);
    const r = one({ cible: 'c'.repeat(201) });
    assert.match(r.proposals?.[0].issue ?? '', /200 caractères/);
    assert.equal(r.proposals?.[0].target.length, 200);
  });
  it('apercu non chaîne', () => {
    for (const apercu of [5, null, ['a'], { a: 1 }, true]) {
      const r = one({ apercu });
      assert.match(r.proposals?.[0].issue ?? '', /^apercu/, String(apercu));
      assert.equal(r.proposals?.[0].preview, '');
    }
  });
  it('élément non objet', () => {
    const r = parseProposals(report(JSON.stringify([null, 3, 'x', [1], item()])));
    assert.equal(r.proposals?.length, 5);
    assert.deepEqual(r.proposals?.map((p) => p.issue === null), [false, false, false, false, true]);
    assert.deepEqual(r.proposals?.map((p) => p.n), [1, 2, 3, 4, 5]);
  });
  it('un item invalide ne fait pas échouer le bloc', () => {
    const r = parseProposals(report(JSON.stringify([item(), item({ outil: 'Bash(*)' }), item()])));
    assert.equal(r.error, null);
    assert.deepEqual(r.proposals?.map((p) => p.issue === null), [true, false, true]);
  });
});

describe('parseProposals : assainissement', () => {
  const BIDI = '\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069\u200e\u200f\u061c';
  const ZERO = '\u200b\u200c\u200d\u2060\ufeff';
  it('retire bidi et largeur nulle de la cible et de l\'aperçu', () => {
    const r = one({ cible: `ID${BIDI}T-${ZERO}1`, apercu: `a${BIDI}b${ZERO}c` });
    assert.equal(r.proposals?.[0].target, 'IDT-1');
    assert.equal(r.proposals?.[0].preview, 'abc');
    assert.equal(r.proposals?.[0].issue, null);
  });
  it('retire les contrôles ; garde \\n et \\t dans l\'aperçu seulement', () => {
    const r = one({ cible: 'a\u0000b\u0007c\u007fd\u009be', apercu: 'l1\nl2\tx\u0000\u001b[31m\r' });
    assert.equal(r.proposals?.[0].target, 'abcde');
    assert.equal(r.proposals?.[0].preview, 'l1\nl2\tx[31m');
  });
  it('assainit avant de mesurer : caractères invisibles ne comptent pas', () => {
    const r = one({ cible: `${'c'.repeat(200)}${BIDI}${ZERO}` });
    assert.equal(r.proposals?.[0].issue, null);
    const p = one({ apercu: `${'a'.repeat(MAX_PREVIEW_LENGTH)}${BIDI}${ZERO}` });
    assert.equal(p.proposals?.[0].previewTruncated, false);
  });
  it('aperçu de 4 000 caractères intact, 4 001 tronqué avec mention', () => {
    const ok = one({ apercu: 'a'.repeat(MAX_PREVIEW_LENGTH) });
    assert.equal(ok.proposals?.[0].preview.length, MAX_PREVIEW_LENGTH);
    assert.equal(ok.proposals?.[0].previewTruncated, false);
    const cut = one({ apercu: 'a'.repeat(MAX_PREVIEW_LENGTH + 1) });
    assert.equal(cut.proposals?.[0].preview.length, MAX_PREVIEW_LENGTH);
    assert.equal(cut.proposals?.[0].previewTruncated, true);
    assert.equal(cut.proposals?.[0].issue, null);
  });
  it('troncature : pas de moitié de paire de substitution', () => {
    const r = one({ apercu: `${'a'.repeat(MAX_PREVIEW_LENGTH - 1)}😀` });
    const p = r.proposals![0];
    assert.equal(p.previewTruncated, true);
    assert.equal(p.preview.length, MAX_PREVIEW_LENGTH - 1);
  });
});

describe('parseProposals : robustesse', () => {
  it('ne lève jamais, quelle que soit l\'entrée', () => {
    const inputs: unknown[] = [
      undefined,
      null,
      42,
      {},
      [],
      '',
      F,
      `${F}propositions`,
      `${F}propositions\n${F}`,
      report('{"__proto__": {"outil": "x"}}'),
      report('[{"__proto__": {"outil": "x"}, "outil": "y"}]'),
      report('[[[[[[[[[[1]]]]]]]]]]'),
      report('[{"outil": {"toString": 1}, "cible": {"a": []}, "apercu": [[]]}]'),
      report(`${'['.repeat(10000)}${']'.repeat(10000)}`),
      report('{"propositions": {"propositions": []}}'),
      report('{"propositions": null}'),
      report('\u0000\u0000'),
    ];
    for (const input of inputs) {
      assert.doesNotThrow(() => parseProposals(input as string));
      assert.doesNotThrow(() => stripProposalsBlock(input as string));
    }
  });
  it('__proto__ n\'est pas lu comme champ hérité', () => {
    const r = parseProposals(report('[{"__proto__": {"outil": "mcp__a__b", "cible": "c"}}]'));
    assert.match(r.proposals?.[0].issue ?? '', /^outil/);
  });
  // Garde contre un retour arrière catastrophique, qui prendrait des heures sur 5 Mo. Plus de borne par échantillon
  // (issue #32) : sous la charge de la suite, une analyse linéaire a déjà pris 1,4 s. Le plafond du test (2 min pour
  // les dix échantillons) n'est qu'un anti-blocage. Le test est synchrone : le `timeout` de node:test ne l'interrompt
  // pas, donc la durée est mesurée puis comparée au plafond après coup (anti-régression quadratique, pas une mesure).
  it('analyse 5 Mo de texte hostile sans retour arrière catastrophique', () => {
    const started = Date.now();
    const MB5 = 5 * 1024 * 1024;
    const samples = [
      '`'.repeat(MB5),
      `${F}propositions `.repeat(Math.floor(MB5 / 16)),
      `${F}x`.repeat(Math.floor(MB5 / 4)),
      `${F}propositions\n`.repeat(Math.floor(MB5 / 15)),
      `${F}${' '.repeat(MB5)}\``,
      `${'a'.repeat(MB5)}\n${F}propositions\n[`,
      '\r'.repeat(MB5),
      '\n'.repeat(MB5),
      `${F}propositions\n${'['.repeat(MB5)}\n${F}\n`,
      `${F}propositions\n${'\u202e'.repeat(MB5 / 2)}\n${F}\n`,
    ];
    for (const sample of samples) {
      const r = parseProposals(sample);
      stripProposalsBlock(sample);
      assert.equal(r.proposals, null);
    }
    const elapsed = Date.now() - started;
    assert.ok(elapsed < WAIT_CEILING_MS, `analyse trop longue : ${elapsed} ms (plafond ${WAIT_CEILING_MS} ms)`);
  });
});

describe('stripProposalsBlock', () => {
  it('retire le bloc, garde le reste à l\'identique', () => {
    const text = `STATUT: A_VALIDER — 1\n\nAvant.\n\n${block(JSON.stringify([item()]))}\n\nAprès.\n`;
    assert.equal(stripProposalsBlock(text), 'STATUT: A_VALIDER — 1\n\nAvant.\n\n\nAprès.\n');
  });
  it('retire plusieurs blocs', () => {
    const b = block('[]');
    assert.equal(stripProposalsBlock(`a\n${b}\nb\n${b}\nc`), 'a\nb\nc');
  });
  it('sans bloc : rapport inchangé', () => {
    const text = 'rien\r\nà voir\r\n';
    assert.equal(stripProposalsBlock(text), text);
  });
  it('bloc non fermé : laissé tel quel', () => {
    const text = `avant\n${F}propositions\n[`;
    assert.equal(stripProposalsBlock(text), text);
  });
  it('bloc cité dans un bloc de code plus large : conservé', () => {
    const text = `${'`'.repeat(4)}\n${block('[]')}\n${'`'.repeat(4)}\n`;
    assert.equal(stripProposalsBlock(text), text);
  });
  it('bloc à clôture indentée : conservé', () => {
    const text = `  ${F}propositions\n[]\n  ${F}\n`;
    assert.equal(stripProposalsBlock(text), text);
  });
  it('CRLF : les autres lignes gardent leur fin de ligne', () => {
    const text = `a\r\n${block('[]', '\r\n')}\r\nb\r\n`;
    assert.equal(stripProposalsBlock(text), 'a\r\nb\r\n');
  });
  it('retire aussi un bloc invalide (JSON cassé) : l\'affichage ne montre pas le brut', () => {
    assert.equal(stripProposalsBlock(`a\n${block('{pas du json')}\nb`), 'a\nb');
  });
});

describe('proposalsFingerprint', () => {
  const base = (): Proposal[] => [
    { n: 1, tool: EDIT, target: 'IDT-1', preview: 'labels : a', previewTruncated: false, issue: null },
    { n: 2, tool: COMMENT, target: 'IDT-2', preview: 'commentaire', previewTruncated: true, issue: 'cible : vide' },
  ];
  it('sha256 hexadécimal minuscule, stable pour les mêmes items', () => {
    const fp = proposalsFingerprint(base());
    assert.match(fp, /^[0-9a-f]{64}$/);
    assert.equal(proposalsFingerprint(base()), fp);
    // Champs supplémentaires ignorés : seule la forme canonique compte.
    assert.equal(proposalsFingerprint(base().map((p) => ({ ...p, extra: 'x' }) as Proposal)), fp);
  });
  it('sensible à chaque champ, à l’ordre et au nombre d’items', () => {
    const fp = proposalsFingerprint(base());
    const variants: Array<Partial<Proposal>> = [
      { n: 3 }, { tool: COMMENT }, { target: 'IDT-9' }, { preview: 'labels : b' }, { previewTruncated: true }, { issue: 'x' },
    ];
    for (const patch of variants) {
      const items = base();
      items[0] = { ...items[0], ...patch };
      assert.notEqual(proposalsFingerprint(items), fp, JSON.stringify(patch));
    }
    assert.notEqual(proposalsFingerprint([...base()].reverse()), fp);
    assert.notEqual(proposalsFingerprint(base().slice(0, 1)), fp);
    assert.notEqual(proposalsFingerprint([]), fp);
    // Sérialisation sans ambiguïté : déplacer un caractère d'un champ à l'autre change l'empreinte.
    const a = base();
    a[0] = { ...a[0], target: 'IDT-1x', preview: 'abels : a' };
    assert.notEqual(proposalsFingerprint(a), fp);
  });
});

describe('readProposals et proposalProblem (revalidation partagée par le CLI et la vue)', () => {
  const ok: Proposal = { n: 1, tool: EDIT, target: 'IDT-1', preview: 'ligne 1\nligne 2\tx', previewTruncated: false, issue: null };
  it('relecture stricte : forme correcte → items, sinon null', () => {
    assert.deepEqual(readProposals([ok]), [ok]);
    assert.equal(readProposals([{ ...ok, n: 2 }]), null);
    assert.equal(readProposals('x'), null);
  });
  it('un item trafiqué a une raison ; un item sain n’en a pas', () => {
    assert.equal(proposalProblem(ok), null);
    assert.equal(proposalProblem({ ...ok, tool: 'Bash(*)' }), 'nom d’outil invalide');
    assert.equal(proposalProblem({ ...ok, target: 'IDT\u202e1' }), 'cible invalide');
    assert.equal(proposalProblem({ ...ok, target: 'IDT-1\nx' }), 'cible invalide');
    assert.equal(proposalProblem({ ...ok, preview: 'a\u2066b' }), 'aperçu invalide');
    assert.equal(proposalProblem({ ...ok, issue: 'cible : vide' }), 'cible : vide');
    assert.equal(proposalProblem({ ...ok, issue: ' ' }), 'invalide');
  });
});
