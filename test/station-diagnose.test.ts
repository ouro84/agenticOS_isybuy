// Diagnostic du poste, étage Node (#223, ADR-0063) : chaque contrôle sur des entrées injectées. Rien ne touche au
// Planificateur, à claude ni au serveur du poste.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { currentConfig, type LoadedConfig } from '../src/config.ts';
import type { ProviderStatus } from '../src/contract/providers.ts';
import type { ConsentRead } from '../src/federation/consent-file.ts';
import type { Registry } from '../src/registry/schema.ts';
import type { ScheduledTask } from '../src/server/schedule.ts';
import { rootFingerprint } from '../src/station/update-git.ts';
import {
  buildControl, claudeControl, configControl, diagnose, diagnosticLines, hasBlocking, loginControl,
  parseHealth, providerControls, psQuote, registryControl, serverControl, stationValuesControl, tasksControl, uniqueIds,
  type DiagnoseDeps, type HealthReading,
} from '../src/station/diagnose.ts';

const CONSENT_OK: ConsentRead = { state: 'ok', file: { version: 1, decisions: [] } as unknown as ConsentRead['file'], warnings: [] };
const SYSTEM_ROOT = 'C:\\Windows';

function provider(name: string, state: ProviderStatus['state'], dir = `C:\\izy\\${name}`, reason?: string): ProviderStatus {
  return { name, dir, manifest: `${dir}\\.izy-os\\actions.yaml`, source: 'decouvert', state, actions: [], ...(reason && { reason }) };
}

function config(issues: LoadedConfig['issues'] = []): LoadedConfig {
  return { ...currentConfig(), issues };
}

const HEAD = 'c'.repeat(40);
const ROOT = 'C:\\izy\\izy-os';
const HEALTH_OK: HealthReading = { claude: { found: true, via: 'natif' }, errors: [], startedAt: '2026-12-09T08:00:00.000Z', commit: HEAD, empreinte: rootFingerprint(ROOT) };
const CLI = 'C:\\izy\\izy-os\\src\\cli.ts';

function task(name: string, args: string, folder = '\\izy-os\\'): ScheduledTask {
  return {
    folder, name, state: 'Ready', nextRunAt: null, lastRunAt: null, lastResult: 0, triggers: [],
    actions: [{ execute: `${SYSTEM_ROOT}\\System32\\conhost.exe`, arguments: args }],
  };
}

const runArgs = (id: string, node = 'C:\\Program Files\\nodejs\\node.exe', cli = 'C:\\izy\\izy-os\\src\\cli.ts') =>
  `--headless "${node}" "${cli}" run ${id}`;

describe('psQuote', () => {
  it('entoure d’apostrophes et double les apostrophes : rien n’est développé', () => {
    assert.equal(psQuote('C:\\a b\\l\'x$y'), '\'C:\\a b\\l\'\'x$y\'');
  });

  it('double aussi les apostrophes typographiques, que PowerShell lit comme des apostrophes', () => {
    assert.equal(psQuote('C:\\d\u2019x'), '\'C:\\d\u2019\u2019x\'');
    assert.equal(psQuote('x\u2018; calc; \u201B'), '\'x\u2018\u2018; calc; \u201B\u201B\'');
  });
});

describe('configControl', () => {
  it('ok, avertissement, écart selon les problèmes de config.yaml', () => {
    assert.equal(configControl(config()).etat, 'ok');
    const warning = configControl(config([{ id: 'config:inconnue:x', level: 'warning', message: 'clé inconnue x' }]));
    assert.deepEqual([warning.etat, warning.gravite, warning.correction?.code], ['avertissement', 'facultatif', 'corriger-config']);
    const error = configControl(config([{ id: 'config:port', level: 'error', message: 'port invalide' }]));
    assert.deepEqual([error.etat, error.gravite], ['ecart', 'bloquant']);
    assert.match(error.constat, /port invalide/);
  });
});

describe('buildControl', () => {
  it('absent ou périmé : npm.cmd run build dans la racine', () => {
    assert.equal(buildControl('ok', 'C:\\r').etat, 'ok');
    for (const state of ['absent', 'perime'] as const) {
      const control = buildControl(state, 'C:\\r');
      assert.equal(control.etat, 'ecart');
      assert.deepEqual(control.correction, { code: 'lancer-build', mode: 'commande', commande: 'npm.cmd run build', dossier: 'C:\\r' });
    }
  });
});

describe('providerControls', () => {
  it('en attente : commande du CLI, dossier entre apostrophes', () => {
    const controls = providerControls([provider('AgentPO', 'en-attente', 'C:\\izy\\l\'AgentPO')], CONSENT_OK, 'C:\\izy\\izy-os\\src\\cli.ts');
    const control = controls.find((entry) => entry.id === 'fournisseur:AgentPO')!;
    assert.deepEqual([control.etat, control.gravite, control.correction?.code, control.correction?.mode], ['ecart', 'facultatif', 'accepter-fournisseur', 'commande']);
    assert.equal(control.correction?.commande, 'node \'C:\\izy\\izy-os\\src\\cli.ts\' fournisseur accepter --dossier \'C:\\izy\\l\'\'AgentPO\'');
    assert.equal(controls[0]!.etat, 'avertissement', 'aucun fournisseur chargé');
  });

  it('copies écartées regroupées par nom, refusé ignoré, invalide bloquant', () => {
    const controls = providerControls([
      provider('AgentPO', 'charge'), provider('AgentPO', 'ecarte', 'C:\\dev\\a'), provider('AgentPO', 'ecarte', 'C:\\dev\\b'),
      provider('X', 'refuse'), provider('Y', 'invalide', 'C:\\y', 'YAML invalide'),
    ], CONSENT_OK, 'cli.ts');
    assert.deepEqual(controls.map((control) => control.id), ['fournisseurs', 'fournisseur:AgentPO:copies', 'fournisseur:AgentPO', 'fournisseur:X', 'fournisseur:Y']);
    assert.match(controls[1]!.constat, /2 autre\(s\) copie\(s\).*C:\\dev\\a \| C:\\dev\\b/);
    assert.equal(controls[3]!.etat, 'ignore');
    assert.deepEqual([controls[4]!.etat, controls[4]!.gravite, controls[4]!.correction?.code], ['ecart', 'bloquant', 'corriger-manifeste']);
    assert.match(controls[0]!.constat, /1 charge, 2 ecarte, 1 refuse, 1 invalide/);
  });

  it('fournisseurs.json illisible : écart bloquant', () => {
    const controls = providerControls([], { ...CONSENT_OK, state: 'invalid', error: 'JSON invalide' }, 'cli.ts');
    assert.deepEqual([controls[0]!.id, controls[0]!.etat, controls[0]!.correction?.code], ['fournisseurs', 'ecart', 'corriger-fournisseurs-json']);
  });
});

describe('stationValuesControl et registryControl', () => {
  const errors = [
    { file: 'a.yaml', line: 1, field: 'poste.AgentPO.codeIsybuy', message: 'valeur non réglée' },
    { file: 'a.yaml', line: 1, field: 'actions[0].command', message: 'fichier introuvable' },
  ];
  it('valeurs de poste : seulement les erreurs poste.*', () => {
    const control = stationValuesControl(errors);
    assert.deepEqual([control.etat, control.gravite, control.correction?.code], ['ecart', 'bloquant', 'regler-valeur-poste']);
    assert.match(control.constat, /poste\.AgentPO\.codeIsybuy/);
    assert.doesNotMatch(control.constat, /fichier introuvable/);
    assert.equal(stationValuesControl([errors[1]!]).etat, 'ok');
  });
  it('registre : les autres erreurs, écart facultatif', () => {
    const control = registryControl({ errors, warnings: [], actions: [] });
    assert.deepEqual([control.etat, control.gravite], ['ecart', 'facultatif']);
    assert.match(control.constat, /fichier introuvable/);
    assert.doesNotMatch(control.constat, /codeIsybuy/);
  });

  // #227, passe 1 : une valeur de poste pas encore en place donne une erreur par champ et par action qui la cite, portée
  // par le champ substitué (args, add_dirs…). Elle relève de valeurs-poste, comptée une fois par valeur.
  const substitution = (field: string, line: number, name: string) => ({
    file: 'actions.yaml', line, field, kind: 'poste' as const,
    message: `{{poste.${name}}} : défaut du manifeste pour poste.AgentPO.${name} introuvable : C:\\izy\\${name} ; régler poste.AgentPO.${name} dans config.yaml`,
  });
  const pending = [
    substitution('args', 10, 'grapheProd'), substitution('add_dirs', 10, 'grapheProd'), substitution('args', 40, 'grapheProd'),
    substitution('add_dirs', 70, 'specs'),
    { file: 'a.yaml', line: 1, field: 'actions[0].command', message: 'fichier introuvable' },
  ];
  it('valeurs de poste pas en place : comptées par valeur, écart facultatif, hors du registre', () => {
    const control = stationValuesControl(pending);
    assert.deepEqual([control.etat, control.gravite, control.correction?.code], ['ecart', 'facultatif', 'regler-valeur-poste']);
    assert.match(control.constat, /^2 valeur\(s\) de poste/);
    assert.equal(control.constat.match(/grapheProd introuvable/g)?.length, 1);
    assert.match(control.constat, /specs introuvable/);
    assert.doesNotMatch(control.constat, /fichier introuvable|^args :|add_dirs :/);
    const registry = registryControl({ errors: pending, warnings: [], actions: [] });
    assert.match(registry.constat, /1 erreur\(s\) : actions\[0\]\.command : fichier introuvable$/);
  });
  it('même nom de valeur chez deux fournisseurs : deux lignes', () => {
    const other = { ...substitution('args', 5, 'specs'), file: 'autre/actions.yaml' };
    assert.match(stationValuesControl([...pending, other]).constat, /^3 valeur\(s\) de poste/);
  });

  it('une erreur de déclaration du bloc poste: reste bloquante', () => {
    const control = stationValuesControl([...pending, errors[0]!]);
    assert.equal(control.gravite, 'bloquant');
    assert.match(control.constat, /poste\.AgentPO\.codeIsybuy/);
  });
});

describe('tasksControl', () => {
  const actions = [{ id: 'connue' }] as Registry['actions'];
  const exists = (file: string) => !file.includes('ancien');

  it('action inconnue et fichier de la commande introuvable', () => {
    const control = tasksControl({ tasks: [
      task('connue', runArgs('connue')),
      task('fantome', runArgs('fantome')),
      task('deplacee', runArgs('connue', 'C:\\ancien\\node.exe')),
    ] }, actions, [], SYSTEM_ROOT, exists);
    assert.deepEqual([control.etat, control.gravite, control.correction?.code], ['ecart', 'facultatif', 'reparer-tache']);
    assert.match(control.constat, /2 tâche\(s\) cassée\(s\)/);
    assert.match(control.constat, /fantome/);
    assert.match(control.constat, /C:\\ancien\\node\.exe/);
  });

  it('tout va bien ; Planificateur illisible : avertissement', () => {
    assert.equal(tasksControl({ tasks: [task('connue', runArgs('connue'))] }, actions, [], SYSTEM_ROOT, exists).etat, 'ok');
    assert.equal(tasksControl({ error: 'accès refusé' }, actions, [], SYSTEM_ROOT, exists).etat, 'avertissement');
  });
});

describe('serverControl', () => {
  it('serveur muet : démarrer la tâche du dossier configuré', () => {
    assert.equal(serverControl(HEALTH_OK, 4680, '\\izy-os\\', HEAD, CLI, ROOT).etat, 'ok');
    const control = serverControl(null, 4700, '\\iZy\\', HEAD, CLI, ROOT);
    assert.equal(control.etat, 'ecart');
    assert.equal(control.correction?.commande, 'Start-ScheduledTask -TaskPath \'\\iZy\\\' -TaskName \'serveur\'');
    assert.match(control.constat, /127\.0\.0\.1:4700/);
  });

  it('commit servi différent du clone, ou inconnu (serveur d’avant #50) : redémarrage par la commande gardée (D507)', () => {
    const control = serverControl({ ...HEALTH_OK, commit: 'd'.repeat(40) }, 4680, '\\izy-os\\', HEAD, CLI, ROOT);
    assert.equal(control.etat, 'ecart');
    assert.equal(control.gravite, 'bloquant');
    assert.deepEqual(control.correction, { code: 'redemarrer-serveur', mode: 'commande', commande: `node '${CLI}' mise-a-jour redemarrer --attendre 30` });
    assert.match(control.constat, /dddddddddddd/);
    assert.equal(serverControl({ ...HEALTH_OK, commit: null }, 4680, '\\izy-os\\', HEAD, CLI, ROOT).correction?.code, 'redemarrer-serveur');
    assert.equal(serverControl({ ...HEALTH_OK, commit: null }, 4680, '\\izy-os\\', null, CLI, ROOT).etat, 'ok', 'clone illisible : rien à comparer');
  });

  it('serveur d’un autre clone (diagnostic lancé d’un worktree de dev) : commit non comparé, dit ; racine à la casse près', () => {
    const other = serverControl({ ...HEALTH_OK, commit: 'd'.repeat(40), empreinte: 'f'.repeat(16) }, 4680, '\\izy-os\\', HEAD, CLI, ROOT);
    assert.equal(other.etat, 'ok');
    assert.match(other.constat, /autre clone/);
    const sameCase = serverControl({ ...HEALTH_OK, commit: 'd'.repeat(40), empreinte: rootFingerprint('c:\\IZY\\izy-os\\') }, 4680, '\\izy-os\\', HEAD, CLI, ROOT);
    assert.equal(sameCase.correction?.code, 'redemarrer-serveur');
  });
});

describe('claudeControl', () => {
  const lookup = (path: string | null, via: 'npm' | 'natif' | null) => () => ({ path, via, tried: ['npm', 'natif', 'path'] as const }) as never;

  it('serveur qui répond : sa réponse fait foi, la recherche locale n’est pas faite', () => {
    let called = false;
    const local = () => { called = true; return { path: null, via: null, tried: [] }; };
    assert.equal(claudeControl({ health: HEALTH_OK, appDesktop: true, lookup: local, virtualCopy: true }).etat, 'ok');
    const missing = claudeControl({ health: { ...HEALTH_OK, claude: { found: false, via: null } }, appDesktop: false, lookup: local, virtualCopy: false });
    assert.equal(missing.correction?.code, 'installer-claude');
    assert.equal(called, false);
  });

  it('sans serveur : recherche du runner ; copie npm vue depuis l’app : à vérifier hors de l’app', () => {
    assert.equal(claudeControl({ health: null, appDesktop: false, lookup: lookup(null, null), virtualCopy: false }).correction?.code, 'installer-claude');
    assert.equal(claudeControl({ health: null, appDesktop: false, lookup: lookup('C:\\a\\claude.exe', 'npm'), virtualCopy: true }).etat, 'ok');
    assert.equal(claudeControl({ health: null, appDesktop: true, lookup: lookup('C:\\u\\.local\\bin\\claude.exe', 'natif'), virtualCopy: true }).etat, 'ok');
    const virtual = claudeControl({ health: null, appDesktop: true, lookup: lookup('C:\\a\\claude.exe', 'npm'), virtualCopy: true });
    assert.deepEqual([virtual.etat, virtual.correction?.code, virtual.correction?.mode], ['avertissement', 'verifier-claude-hors-app', 'terminal']);
  });
});

describe('loginControl', () => {
  const NOW = Date.parse('2026-12-09T10:00:00.000Z');

  it('serveur : erreur login en écart, avertissement en avertissement, rien en ok', () => {
    const error = loginControl({ health: { ...HEALTH_OK, errors: [{ id: 'login', message: 'expiré' }] }, appDesktop: false, claudeFound: true, now: NOW });
    assert.deepEqual([error.etat, error.correction], ['ecart', { code: 'login-claude', mode: 'terminal', commande: 'claude auth login' }]);
    const warning = loginControl({ health: { ...HEALTH_OK, errors: [{ id: 'login', message: 'expire bientôt', level: 'warning' }] }, appDesktop: false, claudeFound: true, now: NOW });
    assert.equal(warning.etat, 'avertissement');
    assert.equal(loginControl({ health: HEALTH_OK, appDesktop: true, claudeFound: true, now: NOW }).etat, 'ok');
  });

  it('serveur démarré il y a moins de deux minutes, sans alerte : rien n’est prouvé, relancer', () => {
    const fresh = loginControl({ health: HEALTH_OK, appDesktop: false, claudeFound: true, now: Date.parse(HEALTH_OK.startedAt!) + 30_000 });
    assert.deepEqual([fresh.etat, fresh.correction?.code], ['avertissement', 'relancer-diagnostic']);
    assert.equal(loginControl({ health: { ...HEALTH_OK, startedAt: null }, appDesktop: false, claudeFound: true, now: NOW }).etat, 'avertissement');
  });

  it('serveur qui dit l’heure de son verdict (#227) : sans verdict, relancer ; avec, ok daté', () => {
    const none = loginControl({ health: { ...HEALTH_OK, claude: { ...HEALTH_OK.claude, loginCheckedAt: null } }, appDesktop: false, claudeFound: true, now: NOW });
    assert.deepEqual([none.etat, none.gravite, none.correction?.code], ['avertissement', 'bloquant', 'relancer-diagnostic']);
    assert.match(none.constat, /pas encore vérifié/);
    const checked = loginControl({ health: { ...HEALTH_OK, startedAt: '2026-12-09T09:59:30.000Z', claude: { ...HEALTH_OK.claude, loginCheckedAt: '2026-12-09T09:59:50.000Z' } }, appDesktop: false, claudeFound: true, now: NOW });
    assert.equal(checked.etat, 'ok', 'un verdict lu suffit, même juste après le démarrage');
    assert.match(checked.constat, /vérifié par le serveur/);
  });

  it('sans serveur : jamais claude lancé par le diagnostic, login à vérifier', () => {
    const app = loginControl({ health: null, appDesktop: true, claudeFound: true, now: NOW });
    assert.deepEqual([app.etat, app.correction?.code, app.correction?.mode], ['avertissement', 'verifier-login-hors-app', 'terminal']);
    const outside = loginControl({ health: null, appDesktop: false, claudeFound: true, now: NOW });
    assert.deepEqual([outside.etat, outside.correction?.code, outside.correction?.mode], ['avertissement', 'verifier-login', 'commande']);
    assert.equal(loginControl({ health: null, appDesktop: false, claudeFound: false, now: NOW }).etat, 'ignore');
  });
});

describe('parseHealth', () => {
  it('forme attendue seulement', () => {
    assert.equal(parseHealth(null), null);
    assert.equal(parseHealth({ claude: { found: 'oui' }, errors: [] }), null);
    assert.equal(parseHealth({ claude: { found: true }, errors: {} }), null);
    const health = parseHealth({ claude: { found: true, via: 'npm', path: 'C:\\x' }, errors: [{ id: 'login', message: 'm', level: 'warning' }, 3], startedAt: 'hier' });
    assert.deepEqual(health, { claude: { found: true, via: 'npm' }, errors: [{ id: 'login', message: 'm', level: 'warning' }], startedAt: 'hier', commit: null, empreinte: null });
    assert.equal(parseHealth({ claude: { found: true }, errors: [], commit: 'e'.repeat(40) })?.commit, 'e'.repeat(40));
    assert.equal(parseHealth({ claude: { found: true, loginCheckedAt: null }, errors: [] })?.claude.loginCheckedAt, null);
    assert.equal(parseHealth({ claude: { found: true, loginCheckedAt: '2026-12-09T09:59:50.000Z' }, errors: [] })?.claude.loginCheckedAt, '2026-12-09T09:59:50.000Z');
    assert.equal(parseHealth({ claude: { found: true, loginCheckedAt: 'hier' }, errors: [] })?.claude.loginCheckedAt, null);
    assert.equal(parseHealth({ claude: { found: true, loginCheckedAt: '2026-12-09T09:59:50Z (texte)' }, errors: [] })?.claude.loginCheckedAt, null);
    assert.equal(parseHealth({ claude: { found: true, loginCheckedAt: '2026-12-09T10:59:50+01:00' }, errors: [] })?.claude.loginCheckedAt, '2026-12-09T09:59:50.000Z', 'normalisé, jamais repris tel quel');
    assert.equal(parseHealth({ claude: { found: true }, errors: [], commit: 'pas un commit' })?.commit, null);
    assert.equal(parseHealth({ claude: { found: true }, errors: [], empreinte: '0123456789abcdef' })?.empreinte, '0123456789abcdef');
    assert.equal(parseHealth({ claude: { found: true }, errors: [], empreinte: 3 })?.empreinte, null);
    assert.equal(parseHealth({ claude: { found: true }, errors: [], empreinte: 'C:\\izy' })?.empreinte, null);
  });
});

describe('uniqueIds et hasBlocking', () => {
  it('suffixe les ids répétés ; seul un écart bloquant compte', () => {
    const base = { etat: 'ok' as const, gravite: 'bloquant' as const, constat: '' };
    assert.deepEqual(uniqueIds([{ ...base, id: 'a' }, { ...base, id: 'a' }, { ...base, id: 'b' }]).map((c) => c.id), ['a', 'a#2', 'b']);
    assert.equal(hasBlocking([{ ...base, id: 'a', etat: 'ecart', gravite: 'facultatif' }, { ...base, id: 'b', etat: 'avertissement' }]), false);
    assert.equal(hasBlocking([{ ...base, id: 'a', etat: 'ecart' }]), true);
  });
});

describe('diagnose', () => {
  function deps(overrides: Partial<DiagnoseDeps> = {}): DiagnoseDeps {
    const registry: Registry = {
      actions: [], warnings: [],
      errors: [{ file: 'x.yaml', line: 1, field: 'poste.AgentPO.specs', message: 'non réglée' }],
      providers: [provider('AgentPO', 'charge', 'C:\\izy\\AgentPO'), provider('Autre', 'en-attente')],
    };
    return {
      root: 'C:\\izy\\iZy OS', appDesktop: false, virtualClaude: false,
      env: { CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-tres-secret' }, config: config(),
      registry: () => registry, consent: () => CONSENT_OK, dashboard: () => 'ok',
      tasks: async () => { throw new Error('Planificateur indisponible'); },
      health: async () => ({ ...HEALTH_OK, empreinte: rootFingerprint('C:\\izy\\iZy OS') }), head: async () => HEAD,
      claude: () => { throw new Error('recherche locale inutile'); },
      exists: () => true, now: () => Date.parse('2026-12-09T10:00:00.000Z'),
      ...overrides,
    };
  }

  it('ordre, contexte, ids uniques, aucun secret', async () => {
    const result = await diagnose(deps());
    assert.equal(result.format, 1);
    assert.deepEqual(result.contexte, { port: 4680, scheduleFolder: '\\izy-os\\', fournisseurs: [{ nom: 'AgentPO', dossier: 'C:\\izy\\AgentPO' }] });
    assert.deepEqual(result.controles.map((control) => control.id), [
      'config', 'build', 'fournisseurs', 'fournisseur:AgentPO', 'fournisseur:Autre', 'valeurs-poste', 'registre', 'taches',
      'serveur', 'claude', 'login',
    ]);
    assert.equal(result.controles.find((control) => control.id === 'taches')!.etat, 'avertissement');
    assert.equal(result.controles.find((control) => control.id === 'valeurs-poste')!.etat, 'ecart');
    assert.equal(hasBlocking(result.controles), true);
    assert.doesNotMatch(JSON.stringify(result), /tres-secret/);
    assert.ok(diagnosticLines(result).every((line) => !line.includes('tres-secret')));
  });

  it('serveur muet hors de l’app : recherche du runner, login à vérifier', async () => {
    const result = await diagnose(deps({
      health: async () => null,
      claude: () => ({ path: 'C:\\u\\.local\\bin\\claude.exe', via: 'natif', tried: ['npm', 'natif'] }),
    }));
    const byId = new Map(result.controles.map((control) => [control.id, control]));
    assert.equal(byId.get('serveur')!.correction?.code, 'demarrer-serveur');
    assert.equal(byId.get('claude')!.etat, 'ok');
    assert.equal(byId.get('login')!.correction?.code, 'verifier-login');
  });

  it('serveur qui sert un autre commit que le clone : redemarrer-serveur, commande sur le CLI de la racine', async () => {
    const result = await diagnose(deps({ head: async () => 'f'.repeat(40) }));
    const server = result.controles.find((control) => control.id === 'serveur')!;
    assert.equal(server.correction?.code, 'redemarrer-serveur');
    assert.equal(server.correction?.commande, `node 'C:\\izy\\iZy OS\\src\\cli.ts' mise-a-jour redemarrer --attendre 30`);
  });
});
