// Jeu de runs de démonstration pour le lot M3 « Décider » : crée dans <dossier> un runs/, un state/, un work/, une config
// claude factice et un actions.yaml, puis affiche la commande qui lance un serveur de vérification (port libre).
// Usage : node test/fixtures/scripts/demo-m3.mjs <dossier-vide-ou-inexistant>
// Runs créés (tous de l'action `agent`, runner claude, session présente donc Continuer et Autoriser possibles) :
//   démo-1  A_VALIDER, trois propositions dont une piégée (Bash(*), non accordable), l'écriture T1 tentée et refusée ;
//   démo-2  A_VALIDER refusé (marks.json), lu : sorti de la boîte ; « Annuler le refus » le ramène ;
//   démo-3  A_VALIDER autorisé : sa suite démo-4 (OK) porte `authorization` et un transcript avec deux appels accordés ;
//   démo-5  A_VALIDER dont l'unique proposition est invalide (jamais cochable) ;
//   démo-6  A_VALIDER dont le bloc propositions est illisible (proposalsError) ;
//   démo-7  OK sans proposition (témoin).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const target = process.argv[2];
if (!target) {
  console.error('Usage : node test/fixtures/scripts/demo-m3.mjs <dossier>');
  process.exit(2);
}
const root = path.resolve(target);
const dirs = { runs: path.join(root, 'runs'), state: path.join(root, 'state'), work: path.join(root, 'work'), config: path.join(root, 'config') };
for (const dir of [dirs.runs, dirs.state, dirs.work, path.join(dirs.config, 'projects', 'C--work')]) mkdirSync(dir, { recursive: true });

const SID = '0f8e2c1a-3333-4222-8333-44445555dddd';
const T1 = 'mcp__claude_ai_Atlassian_MCP__editJiraIssue';
const T2 = 'mcp__claude_ai_Atlassian_MCP__addOrEditJiraIssueComment';
const T3 = 'mcp__claude_ai_Atlassian_MCP__transitionJiraIssue';
writeFileSync(path.join(dirs.config, 'projects', 'C--work', `${SID}.jsonl`), '{}\n');
const registry = path.join(root, 'actions.yaml');
writeFileSync(registry, [
  'actions:',
  '  - id: agent',
  '    label: Agent de démonstration',
  '    runner: claude',
  `    cwd: ${JSON.stringify(dirs.work)}`,
  '    prompt: "Analyse."',
  '    allowedTools: [Read]',
  `    proposable_tools: [${T1}, ${T2}, ${T3}]`,
  '',
].join('\n'));

const snapshot = (tools) => ({
  id: 'agent', label: 'Agent de démonstration', provider: 'Démo', runner: 'claude', cwd: dirs.work, params: [], timeoutMs: 60_000,
  allowedTools: ['Read'], outputs: [], source: { file: 'demo', line: 1 }, prompt: 'Analyse.', proposableTools: tools,
});
const proposal = (n, tool, patch = {}) => ({ n, tool, target: `IDT-${n}`, preview: `aperçu ${n}`, previewTruncated: false, issue: null, ...patch });

function run(id, minute, patch, report, extra = {}) {
  const at = new Date(Date.now() - (60 - minute) * 60_000).toISOString();
  const dir = path.join(dirs.runs, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({
    schemaVersion: 1, id, actionId: 'agent', provider: 'Démo', runner: 'claude', params: {}, action: snapshot([T1, T2]),
    invocation: { argv: ['run', 'agent'], cwd: dirs.work, detached: true }, status: 'A_VALIDER', cause: 'à valider', createdAt: at,
    startedAt: at, endedAt: at, durationMs: 42_000, exitCode: 3, pid: null, childPid: null, costUsd: 0.12, sessionId: SID,
    parentRunId: null, permissionDenials: null, outputs: null, proposals: null, proposalsError: null, authorization: null, ...patch,
  }, null, 2));
  if (report !== undefined) writeFileSync(path.join(dir, 'report.md'), report);
  for (const [name, content] of Object.entries(extra)) writeFileSync(path.join(dir, name), content);
}

const reportOf = (title, proposals) => [
  '---', 'action: agent', 'statut: A_VALIDER', '---', `# ${title}`, '', 'Le travail est fait, sauf les écritures ci-dessous.', '',
  '```propositions', JSON.stringify(proposals.map((item) => ({ outil: item.tool, cible: item.target, apercu: item.preview }))), '```', '',
].join('\n');

const three = [
  proposal(1, T1, { target: 'IDT-1', preview: 'labels : ajouter « dor »' }),
  proposal(2, 'Bash(*)', { target: 'poste', preview: 'rm -rf ~', issue: 'nom d’outil non autorisé (seuls les outils MCP complets sont proposables)' }),
  proposal(3, T2, { target: 'IDT-2', preview: 'Validé par le client\n(commentaire de deux lignes)' }),
];
run('20261117-090001-agent-d001', 1, { proposals: three, permissionDenials: [{ tool_name: T1, tool_use_id: 'tu1', tool_input: { issueIdOrKey: 'IDT-1' } }] }, reportOf('Démo 1 : trois propositions, une piégée', three));

const one = [proposal(1, T1)];
run('20261117-090002-agent-d002', 2, { proposals: one }, reportOf('Démo 2 : refusé', one), {
  'marks.json': JSON.stringify({ readAt: new Date().toISOString(), decision: { outcome: 'refused', at: new Date().toISOString() } }),
});

run('20261117-090003-agent-d003', 3, { proposals: one }, reportOf('Démo 3 : autorisé', one));
const at = new Date().toISOString();
const claude = (event) => JSON.stringify({ t: at, stream: 'claude', event });
const use = (id, input) => claude({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: T1, input }] } });
run('20261117-090004-agent-d004', 4, {
  status: 'OK', cause: null, exitCode: 0, parentRunId: '20261117-090003-agent-d003', rootRunId: '20261117-090003-agent-d003',
  action: snapshot([]), proposals: null, authorization: { allowed: [1], refused: [], tools: [T1], at },
}, '---\naction: agent\nstatut: OK\n---\n# Démo 4 : suite autorisée\n\nÉcriture faite.\n', {
  'transcript.jsonl': [use('t1', { issueIdOrKey: 'IDT-1' }), use('t2', { jql: 'token=abc123 AND x' })].map((line) => `${line}\n`).join(''),
});

const invalid = [proposal(1, 'Bash(*)', { issue: 'nom d’outil non autorisé' })];
run('20261117-090005-agent-d005', 5, { proposals: invalid }, reportOf('Démo 5 : proposition invalide', invalid));
run('20261117-090006-agent-d006', 6, { proposals: null, proposalsError: 'Plusieurs blocs propositions : rien n’est autorisable.' }, '---\naction: agent\nstatut: A_VALIDER\n---\n# Démo 6\n\nBloc illisible.\n');
run('20261117-090007-agent-d007', 7, { status: 'OK', cause: null, exitCode: 0 }, '---\naction: agent\nstatut: OK\n---\n# Démo 7\n\nRien à décider.\n');

const fake = path.join(import.meta.dirname, '..', 'fake-claude.mjs');
console.log('Jeu de démonstration prêt dans', root);
console.log('\nServeur de vérification (PowerShell, depuis la racine d’AgenticOS ; jamais le vrai claude ni le port 4680) :');
console.log(`  $env:AGENTICOS_RUNS_DIR='${dirs.runs}'; $env:AGENTICOS_STATE_DIR='${dirs.state}'; $env:AGENTICOS_LOCK_DIR='${path.join(root, 'verrou')}'`);
console.log(`  $env:CLAUDE_CONFIG_DIR='${dirs.config}'; $env:AGENTICOS_CLAUDE='${fake}'; $env:FAKE_CLAUDE_SESSION_ID='${SID}'`);
console.log(`  node src/cli.ts serve --port 0 --registry '${registry}'`);
