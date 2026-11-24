import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { displayToolName, maskSecrets, projectEvent, projectLine, summarizeInput, truncate } from '../src/server/steps.ts';
import type { Step } from '../src/server/steps.ts';
import { WAIT_CEILING_MS } from './helpers/wait.ts';

const fixtures = path.join(import.meta.dirname, 'fixtures', 'transcripts');
const CWD = 'C:\\Users\\demo\\Projets\\Agent';
const T = '2026-10-15T05:36:45.718Z';
const ctx = { cwd: CWD };

const claude = (event: unknown) => ({ t: T, stream: 'claude', event });
const assistant = (content: unknown[], extra: Record<string, unknown> = {}) => claude({ type: 'assistant', message: { role: 'assistant', content }, parent_tool_use_id: null, ...extra });
const toolUse = (name: string, input: unknown, id = 'toolu_1') => ({ type: 'tool_use', id, name, input });
const project = (raw: unknown, o = 0) => projectEvent(raw, o, ctx);
const one = (raw: unknown): Step => {
  const steps = project(raw);
  assert.equal(steps.length, 1, JSON.stringify(steps));
  return steps[0]!;
};
const stepBytes = (step: Step) => Buffer.byteLength(JSON.stringify(step), 'utf8');
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const codePoints = (text: string) => Array.from(text).length;

function projectFile(file: string, cwd: string | null) {
  const content = readFileSync(file);
  const steps: Step[] = [];
  let skipped = 0;
  let o = 0;
  for (const line of content.toString('utf8').split('\n')) {
    if (line === '') {
      o += 1;
      continue;
    }
    const result = projectLine(line, o, { cwd });
    steps.push(...result.steps);
    if (result.skipped) skipped += 1;
    o += Buffer.byteLength(line) + 1;
  }
  return { steps, skipped };
}

describe('projection : liste blanche', () => {
  it('system/init → init { model }', () => {
    assert.deepEqual(one(claude({ type: 'system', subtype: 'init', model: 'claude-test', cwd: 'x', tools: ['Bash'] })), { kind: 'init', model: 'claude-test', o: 0, i: 0, at: T });
  });

  it('assistant/tool_use → tool { name, summary, toolUseId }', () => {
    assert.deepEqual(one(assistant([toolUse('Glob', { pattern: '**/*.md' }, 'toolu_9')])), {
      kind: 'tool', name: 'Glob', summary: '**/*.md', toolUseId: 'toolu_9', o: 0, i: 0, at: T,
    });
  });

  it('bloc text non vide → text ; vide ou blanc → rien', () => {
    assert.deepEqual(one(assistant([{ type: 'text', text: '  Je regarde les fichiers.  ' }])), { kind: 'text', text: 'Je regarde les fichiers.', o: 0, i: 0, at: T });
    assert.deepEqual(project(assistant([{ type: 'text', text: '  \n ' }, { type: 'text', text: '' }])), []);
  });

  it('user/tool_result → result { ok, bytes } sans le contenu', () => {
    const secret = 'contenu-client-confidentiel';
    const steps = project(claude({
      type: 'user',
      message: { role: 'user', content: [
        { type: 'tool_result', tool_use_id: 'toolu_a', content: `${secret} é` },
        { type: 'tool_result', tool_use_id: 'toolu_b', content: [{ type: 'text', text: secret }], is_error: true },
        { type: 'tool_result', tool_use_id: 'toolu_c', content: 'ok', is_error: false },
      ] },
      parent_tool_use_id: null,
    }), 120);
    assert.deepEqual(steps, [
      { kind: 'result', ok: true, bytes: Buffer.byteLength(`${secret} é`), toolUseId: 'toolu_a', o: 120, i: 0, at: T },
      { kind: 'result', ok: false, bytes: Buffer.byteLength(JSON.stringify([{ type: 'text', text: secret }])), toolUseId: 'toolu_b', o: 120, i: 1, at: T },
      { kind: 'result', ok: true, bytes: 2, toolUseId: 'toolu_c', o: 120, i: 2, at: T },
    ]);
    assert.ok(!JSON.stringify(steps).includes(secret));
  });

  it('ne lit jamais tool_use_result', () => {
    const event: Record<string, unknown> = {
      type: 'user',
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_a', content: 'x' }] },
    };
    Object.defineProperty(event, 'tool_use_result', { enumerable: true, get: () => assert.fail('tool_use_result lu') });
    assert.equal(one(claude(event)).kind, 'result');
  });

  it('system/permission_denied → denied { name, summary }', () => {
    assert.deepEqual(one(claude({
      type: 'system', subtype: 'permission_denied', tool_name: 'mcp__srv__write_thing', tool_use_id: 'toolu_d',
      message: 'Permission refusée :\n  commande non autorisée',
    })), { kind: 'denied', name: 'srv/write_thing', summary: 'Permission refusée : commande non autorisée', toolUseId: 'toolu_d', o: 0, i: 0, at: T });
  });

  it('result → end { status brut }', () => {
    assert.deepEqual(one(claude({ type: 'result', subtype: 'error_max_turns', is_error: true, result: null })), { kind: 'end', status: 'error_max_turns', ok: false, o: 0, i: 0, at: T });
    assert.deepEqual(one(claude({ type: 'result', subtype: 'success', is_error: false, result: 'STATUT: OK' })), { kind: 'end', status: 'success', ok: true, o: 0, i: 0, at: T });
  });

  it('lignes stdout, stderr et system → line { stream, text }', () => {
    for (const stream of ['stdout', 'stderr', 'system'] as const) {
      assert.deepEqual(one({ t: T, stream, line: 'Été — ok' }), { kind: 'line', stream, text: 'Été — ok', o: 0, i: 0, at: T });
    }
  });

  it('ignore tout le reste', () => {
    const ignored = [
      claude({ type: 'system', subtype: 'hook_started', hook_name: 'SessionStart:startup' }),
      claude({ type: 'system', subtype: 'hook_response', output: 'x'.repeat(5000) }),
      claude({ type: 'system', subtype: 'thinking_tokens', estimated_tokens: 12 }),
      claude({ type: 'system', subtype: 'commands_changed', commands: [{ name: 'a' }] }),
      claude({ type: 'rate_limit_event', rate_limit_info: {} }),
      claude({ type: 'stream_event', event: {} }),
      claude({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'texte complet d’un skill' }] } }),
      claude({ type: 'user', message: { role: 'user', content: 'texte libre' } }),
      assistant([{ type: 'thinking', thinking: 'je réfléchis', signature: 'sig' }, { type: 'redacted_thinking', data: 'x' }, { type: 'image' }]),
      claude('pas un objet'),
      claude(null),
      { t: T, stream: 'inconnu', line: 'x' },
      { t: T },
      'chaîne',
      null,
      42,
    ];
    for (const raw of ignored) assert.deepEqual(project(raw), [], JSON.stringify(raw));
  });

  it('étapes d’une même ligne : même o, i croissant', () => {
    const steps = project(assistant([
      { type: 'thinking', thinking: '…' },
      { type: 'text', text: 'Je lance deux outils.' },
      toolUse('Read', { file_path: `${CWD}\\a.md` }, 'toolu_1'),
      toolUse('Read', { file_path: `${CWD}\\b.md` }, 'toolu_2'),
    ]), 777);
    assert.deepEqual(steps.map((step) => [step.kind, step.o, step.i]), [['text', 777, 0], ['tool', 777, 1], ['tool', 777, 2]]);
  });

  it('parentToolUseId vient de parent_tool_use_id (sous-agent)', () => {
    const tool = one(assistant([toolUse('Bash', { command: 'ls' }, 'toolu_child')], { parent_tool_use_id: 'toolu_parent' }));
    assert.equal(tool.parentToolUseId, 'toolu_parent');
    const result = one(claude({ type: 'user', parent_tool_use_id: 'toolu_parent', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_child', content: '' }] } }));
    assert.equal(result.parentToolUseId, 'toolu_parent');
    assert.equal(result.toolUseId, 'toolu_child');
    assert.ok(!('parentToolUseId' in one(assistant([toolUse('Bash', { command: 'ls' })]))));
  });
});

describe('projection : résumés neutres', () => {
  it('outil MCP : <serveur>/<outil>', () => {
    assert.equal(displayToolName('mcp__claude_ai_Example__searchThings'), 'claude_ai_Example/searchThings');
    assert.equal(displayToolName('mcp__plugin_x_chrome-devtools__click'), 'plugin_x_chrome-devtools/click');
    assert.equal(displayToolName('mcp__bizarre'), 'mcp__bizarre');
    assert.equal(displayToolName('Bash'), 'Bash');
  });

  it('première clé présente dans l’ordre générique', () => {
    assert.equal(summarizeInput({ description: 'd', command: 'git status' }, null), 'git status');
    assert.equal(summarizeInput({ cloudId: 'c', jql: 'project = DEMO', fields: ['summary'] }, null), 'project = DEMO');
    assert.equal(summarizeInput({ cloudId: 'c', issueIdOrKey: 'DEMO-12' }, null), 'DEMO-12');
    assert.equal(summarizeInput({ skill: 'demo-skill', args: 'x' }, null), 'demo-skill');
    assert.equal(summarizeInput({ query: 'select:a,b', max_results: 3 }, null), 'select:a,b');
    assert.equal(summarizeInput({ url: 'https://example.invalid/x' }, null), 'https://example.invalid/x');
    assert.equal(summarizeInput({ prompt: 'Analyse\nle dépôt' }, null), 'Analyse le dépôt');
    assert.equal(summarizeInput({ command: '   ', description: 'repli' }, null), 'repli');
  });

  it('sans clé connue : début du JSON privé des contenus', () => {
    const summary = summarizeInput({ content: 'SECRET-CONTENT', new_string: 'SECRET-NEW', old_string: 'SECRET-OLD', data: 'SECRET-DATA', body: 'SECRET-BODY', text: 'SECRET-TEXT', mode: 'append', count: 3 }, null);
    assert.equal(summary, '{"mode":"append","count":3}');
    const long = summarizeInput({ values: 'v'.repeat(500) }, null);
    assert.equal(codePoints(long), 120);
    assert.ok(long.endsWith('…'));
    assert.equal(summarizeInput('pas un objet', null), '');
  });

  it('Write : le chemin, jamais le contenu', () => {
    const step = one(assistant([toolUse('Write', { file_path: `${CWD}\\docs\\cr.md`, content: 'CONTENU-CLIENT '.repeat(200) })]));
    assert.equal(step.summary, 'docs\\cr.md');
    assert.ok(!JSON.stringify(step).includes('CONTENU-CLIENT'));
  });

  it('chemin relatif au cwd (casse et séparateurs indifférents), sinon tronqué par le début', () => {
    assert.equal(summarizeInput({ file_path: 'c:/users/demo/projets/agent/src/a.ts' }, CWD), 'src/a.ts');
    assert.equal(summarizeInput({ file_path: CWD }, CWD), '.');
    assert.equal(summarizeInput({ path: `${CWD}2\\x.md` }, CWD), `${CWD}2\\x.md`);
    const outside = `C:\\Users\\demo\\AppData\\Local\\Temp\\${'dossier-très-long\\'.repeat(8)}rapport-final.md`;
    const summary = summarizeInput({ file_path: outside }, CWD);
    assert.equal(codePoints(summary), 120);
    assert.ok(summary.startsWith('…'));
    assert.ok(summary.endsWith('rapport-final.md'));
    assert.equal(summarizeInput({ file_path: `${CWD}\\a.md` }, null), `${CWD}\\a.md`);
  });

  it('commande multiligne compactée à 120 caractères', () => {
    const command = 'Get-ChildItem -Path .\\docs\n  | Select-Object -First 5\r\n\tWrite-Output "é"\n'.repeat(10);
    const summary = summarizeInput({ command }, null);
    assert.ok(!/[\n\r\t]/.test(summary));
    assert.ok(!summary.includes('  '));
    assert.equal(codePoints(summary), 120);
    assert.ok(summary.startsWith('Get-ChildItem -Path .\\docs | Select-Object -First 5 Write-Output "é"'));
  });
});

describe('projection : masquage des secrets', () => {
  const cases: Array<[string, string, string]> = [
    ['Bearer', 'curl -H "X: Bearer abcDEF123.xyz" https://example.invalid', 'abcDEF123'],
    ['Authorization', 'curl -H "Authorization: Basic dXNlcjpwYXNz" https://example.invalid', 'dXNlcjpwYXNz'],
    ['Authorization sans schéma', 'Authorization: s3cr3tvalue', 's3cr3tvalue'],
    ['token=', 'deploy --token=tok_ABC123 --verbose', 'tok_ABC123'],
    ['GITHUB_TOKEN=', '$env:GITHUB_TOKEN="ghp_FAKE0000"; git push', 'ghp_FAKE0000'],
    ['password:', 'password: hunter2!', 'hunter2!'],
    ['passwd=', 'mysql --passwd=Zz9yy8', 'Zz9yy8'],
    ['pwd=', 'connect pwd=QwErTy', 'QwErTy'],
    ['secret=', "secret='s3cr3t avec espace'", 's3cr3t avec espace'],
    ['api_key=', 'API_KEY=AKfake123', 'AKfake123'],
    ['api-key:', 'x-api-key: kkk999', 'kkk999'],
    ['apikey=', 'url?apikey=zzz111&x=1', 'zzz111'],
    ['client_secret=', 'client_secret=cs_live_FAKE', 'cs_live_FAKE'],
    ['JSON', '{"api_key":"jsonFAKE42","n":1}', 'jsonFAKE42'],
    ['-Password', 'New-LocalUser -Name demo -Password "P@ss w0rd" -Force', 'P@ss w0rd'],
    ['ConvertTo-SecureString', "$p = ConvertTo-SecureString 'Sup3rS3cret' -AsPlainText -Force", 'Sup3rS3cret'],
    ['URL user:pass@', 'git clone https://bob:pa55word@git.example.invalid/repo.git', 'pa55word'],
    ['curl -u user:pass', 'curl -u admin:Hunt3rTwo https://example.invalid/api', 'Hunt3rTwo'],
    ['curl --user user:pass', 'curl --user admin:Hunt3rThree https://example.invalid/api', 'Hunt3rThree'],
    ['--token X (espace)', 'deploy --token tok_SPACE123 --verbose', 'tok_SPACE123'],
    ['--password X (espace)', 'deploy --password "mot de passe long"', 'mot de passe long'],
    ['mysql -pX', 'mysql -h db -u root -pS3cretPw mabase', 'S3cretPw'],
    ['URL jeton seul avant @', 'git clone https://ghp_ONLYTOKEN123@github.example.invalid/o/r.git', 'ghp_ONLYTOKEN123'],
  ];
  for (const [label, input, secret] of cases) {
    it(label, () => {
      const masked = maskSecrets(input);
      assert.ok(!masked.includes(secret), masked);
      assert.ok(masked.includes('••••'), masked);
      const summary = one(assistant([toolUse('Bash', { command: input })])).summary!;
      assert.ok(!summary.includes(secret), summary);
    });
  }

  it('masque avant de tronquer (secret à cheval sur la limite)', () => {
    const command = `${'a'.repeat(100)} --token=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789`;
    const summary = summarizeInput({ command }, null);
    assert.ok(!summary.includes('ABCDEFGHIJ'), summary);
  });

  it('masque aussi le texte de l’agent et les lignes de script', () => {
    assert.ok(!one(assistant([{ type: 'text', text: 'Le jeton : Bearer eyJFAKE.abc' }])).text!.includes('eyJFAKE'));
    assert.ok(!one({ t: T, stream: 'stdout', line: 'password=hunter2' }).text!.includes('hunter2'));
  });

  it('laisse intact un texte ordinaire', () => {
    const text = 'Les tokens restants : 1200 ; le mot de passe est à changer.';
    assert.equal(maskSecrets(text), text);
  });

  it('étape text d’un sous-agent : parentToolUseId propagé ; clés volumineuses exclues du résumé', () => {
    const step = one(assistant([{ type: 'text', text: 'bonjour' }], { parent_tool_use_id: 'toolu_parent' }));
    assert.equal(step.parentToolUseId, 'toolu_parent');
    const summary = summarizeInput({ edits: [{ old: 'SECRETEDIT' }], todos: ['SECRETTODO'], new_source: 'SECRETSRC', n: 1 }, null);
    assert.ok(!summary.includes('SECRET'), summary);
  });

  it('laisse intacts mysql -p seul et un drapeau qui suit --token', () => {
    assert.equal(maskSecrets('mysql -p mabase'), 'mysql -p mabase');
    assert.ok(maskSecrets('run --token --verbose').includes('--verbose'));
  });

  it('secrets du préfixe toujours masqués dans un très long texte', () => {
    const command = `curl -H "Authorization: Bearer SECRETPREFIX1" --token=SECRETPREFIX2 ${'z'.repeat(300_000)}`;
    const summary = summarizeInput({ command }, null);
    assert.ok(!summary.includes('SECRETPREFIX'), summary);
    const step = one(assistant([{ type: 'text', text: `password=SECRETPREFIX3 ${'y '.repeat(200_000)}` }]));
    assert.ok(!step.text!.includes('SECRETPREFIX'), step.text);
    const line = one({ t: T, stream: 'stdout', line: `secret=SECRETPREFIX4 ${'w'.repeat(300_000)}` });
    assert.ok(!line.text!.includes('SECRETPREFIX'), line.text);
  });

  // Garde contre un retour arrière catastrophique des regex (issue #32) : plus de borne de 50 ms, qui dépendait de la
  // charge ; un temps quadratique sur 200-400 Ko dépasse de loin le plafond anti-blocage. Test synchrone : le `timeout`
  // de node:test ne l'interrompt pas, la durée totale est donc comparée au plafond après coup.
  it('entrées pathologiques : projetées et tronquées, sans retour arrière catastrophique', (t) => {
    const suiteStarted = Date.now();
    const inputs: Array<[string, string]> = [
      ['x- répété (200 Ko)', 'x-'.repeat(100_000)],
      ['blob base64url (400 Ko)', Buffer.alloc(300_000, 'abcdefghij-_').toString('base64url').slice(0, 400_000).padEnd(400_000, 'A')],
    ];
    for (const [label, text] of inputs) {
      const started = performance.now();
      const summary = summarizeInput({ command: text }, null);
      const assistantStep = one(assistant([{ type: 'text', text }]));
      const lineStep = one({ t: T, stream: 'stdout', line: text });
      t.diagnostic(`${label} : ${(performance.now() - started).toFixed(1)} ms (3 projections, mesure sans borne)`);
      for (const projected of [summary, assistantStep.text ?? '', lineStep.text ?? '']) {
        assert.ok(projected.length < text.length, `${label} : sortie tronquée (${projected.length} caractères)`);
      }
    }
    const elapsed = Date.now() - suiteStarted;
    assert.ok(elapsed < WAIT_CEILING_MS, `projections trop longues : ${elapsed} ms (plafond ${WAIT_CEILING_MS} ms)`);
  });
});

describe('projection : troncatures et borne de 1 Ko', () => {
  it('troncature par points de code, sans demi-paire', () => {
    assert.equal(truncate('abc', 3), 'abc');
    assert.equal(truncate('abcd', 3), 'ab…');
    const emoji = '😀'.repeat(10);
    const cut = truncate(emoji, 5);
    assert.equal(cut, '😀😀😀😀…');
    assert.ok(!LONE_SURROGATE.test(cut));
  });

  it('text et line tronqués à 500 caractères', () => {
    const text = one(assistant([{ type: 'text', text: 'a'.repeat(800) }])).text!;
    assert.equal(codePoints(text), 500);
    assert.ok(text.endsWith('…'));
    const line = one({ t: T, stream: 'stderr', line: 'b'.repeat(800) }).text!;
    assert.equal(codePoints(line), 500);
  });

  it('se resserre jusqu’à 1 Ko sérialisé (emoji, accents, caractères échappés)', () => {
    for (const text of ['😀'.repeat(600), 'é'.repeat(900), '\u0001'.repeat(600), '"'.repeat(700)]) {
      const step = one(assistant([{ type: 'text', text }]));
      assert.ok(stepBytes(step) <= 1024, `${stepBytes(step)} octets`);
      assert.ok(stepBytes(step) > 900, 'la troncature reste proche de la borne');
      assert.ok(!LONE_SURROGATE.test(step.text!));
    }
    const tool = one(assistant([toolUse('😀'.repeat(400), { command: '😀'.repeat(400) }, '😀'.repeat(400))], { parent_tool_use_id: '😀'.repeat(400) }));
    assert.ok(stepBytes(tool) <= 1024, `${stepBytes(tool)} octets`);
  });

  it('ligne illisible : skipped, jamais d’exception', () => {
    assert.deepEqual(projectLine('{"t":"x","stream":"clau', 5, ctx), { steps: [], skipped: true });
    assert.deepEqual(projectLine('[1,2]', 5, ctx), { steps: [], skipped: true });
    assert.deepEqual(projectLine('   ', 5, ctx), { steps: [], skipped: false });
    assert.deepEqual(projectLine(JSON.stringify({ t: T, stream: 'stdout', line: 'ok' }), 5, ctx), { steps: [{ kind: 'line', stream: 'stdout', text: 'ok', o: 5, i: 0, at: T }], skipped: false });
  });
});

describe('projection : fixtures', () => {
  it('audit-60.jsonl : chaque type attendu, ≤ 1 Ko par étape, < 30 Ko au total, ni contenu ni secret', () => {
    const { steps, skipped } = projectFile(path.join(fixtures, 'audit-60.jsonl'), CWD);
    assert.equal(skipped, 0);
    const kinds = new Set(steps.map((step) => step.kind));
    for (const kind of ['init', 'tool', 'result', 'text', 'denied', 'end'] as const) assert.ok(kinds.has(kind), `étape ${kind} attendue`);
    for (const step of steps) assert.ok(stepBytes(step) <= 1024, `${step.kind} ${stepBytes(step)} octets`);
    const total = Buffer.byteLength(JSON.stringify(steps));
    assert.ok(total < 30 * 1024, `${total} octets`);

    const tools = steps.filter((step) => step.kind === 'tool');
    assert.equal(tools.length, 17);
    for (const tool of tools) assert.ok(codePoints(tool.summary ?? '') <= 120, tool.summary);
    assert.ok(tools.some((tool) => tool.name === 'claude_ai_Atlassian_Rovo/getJiraIssue' && tool.summary === 'DEMO-100'));
    assert.ok(tools.some((tool) => tool.name === 'Read' && tool.summary === 'docs\\notes-0.md'));
    const write = tools.find((tool) => tool.name === 'Write')!;
    assert.ok(write.summary!.startsWith('…') && write.summary!.endsWith('rapport-final-du-jour.md'));
    assert.equal(steps.filter((step) => step.kind === 'result' && step.ok === false).length, 4);
    assert.deepEqual(steps.filter((step) => step.kind === 'denied').map((step) => step.name), ['Bash', 'PowerShell', 'Write']);
    assert.equal(steps.find((step) => step.kind === 'end')!.status, 'success');
    assert.equal(steps.find((step) => step.kind === 'init')!.model, 'claude-opus-5-5');

    const serialized = JSON.stringify(steps);
    // Le remplissage d'anonymisation remplace contenus d'outils, de Write et de résultats : il ne doit jamais sortir d'un résumé d'outil.
    for (const tool of tools) assert.ok(!tool.summary!.includes('Lorem'), tool.summary);
    for (const result of steps.filter((step) => step.kind === 'result')) assert.deepEqual(Object.keys(result).sort(), ['at', 'bytes', 'i', 'kind', 'o', 'ok', 'toolUseId']);
    assert.ok(!serialized.includes('FAKE0TOKEN'), 'jeton masqué');
    assert.ok(!serialized.includes('FAKE0KEY'), 'clé masquée');
    // Les offsets désignent bien le début de la ligne source.
    const bytes = readFileSync(path.join(fixtures, 'audit-60.jsonl'));
    for (const step of steps) assert.ok(step.o === 0 || bytes[step.o - 1] === 0x0a);
  });

  it('script.jsonl : lignes accentuées, ligne de 2 000 caractères tronquée', () => {
    const { steps, skipped } = projectFile(path.join(fixtures, 'script.jsonl'), null);
    assert.equal(skipped, 0);
    assert.ok(steps.every((step) => step.kind === 'line'));
    assert.deepEqual(steps.map((step) => step.stream), ['system', 'stdout', 'stdout', 'stderr', 'stdout', 'stdout', 'system']);
    assert.equal(steps[1]!.text, 'étape 1 — Été déjà là, à côté');
    assert.equal(steps[2]!.text, 'étape 2 — œuvre, naïveté, Noël 😀');
    assert.equal(steps[5]!.text, '');
    const long = steps[4]!;
    assert.ok(codePoints(long.text!) <= 500);
    assert.ok(long.text!.startsWith('é'.repeat(400)));
    assert.ok(long.text!.endsWith('…'));
    for (const step of steps) assert.ok(stepBytes(step) <= 1024);
  });
});
