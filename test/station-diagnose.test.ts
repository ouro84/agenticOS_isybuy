// Diagnostic du poste, étage Node (#223, ADR-0063) : chaque contrôle sur des entrées injectées. Rien ne touche au
// Planificateur, à claude ni au serveur du poste.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { currentConfig, type LoadedConfig } from '../src/config.ts';
import type { ProviderStatus } from '../src/contract/providers.ts';
import type { ConsentRead } from '../src/federation/consent-file.ts';
import type { Registry } from '../src/registry/schema.ts';
import type { ScheduledTask } from '../src/server/schedule.ts';
import {
  buildControl, claudeControl, configControl, diagnose, diagnosticLines, hasBlocking, loginControl, oauthTokenControl,
  parseHealth, providerControls, psQuote, registryControl, serverControl, stationValuesControl, tasksControl, uniqueIds,
  type DiagnoseDeps, type HealthReading,
} from '../src/station/diagnose.ts';

const CONSENT_OK: ConsentRead = { state: 'ok', file: { version: 1, decisions: [] } as unknown as ConsentRead['file'], warnings: [] };
const SYSTEM_ROOT = 'C:\\Windows';

function provider(name: string, state: ProviderStatus['state'], dir = `C:\\izy\\${name}`, reason?: string): ProviderStatus {
  return { name, dir, manifest: `${dir}\\.agenticos\\actions.yaml`, source: 'decouvert', state, actions: [], ...(reason && { reason }) };
}

function config(issues: LoadedConfig['issues'] = []): LoadedConfig {
  return { ...currentConfig(), issues };
}

const HEALTH_OK: HealthReading = { claude: { found: true, via: 'natif' }, errors: [], startedAt: '2026-12-09T08:00:00.000Z' };

function task(name: string, args: string, folder = '\\AgenticOS\\'): ScheduledTask {
  return {
    folder, name, state: 'Ready', nextRunAt: null, lastRunAt: null, lastResult: 0, triggers: [],
    actions: [{ execute: `${SYSTEM_ROOT}\\System32\\conhost.exe`, arguments: args }],
  };
}

const runArgs = (id: string, node = 'C:\\Program Files\\nodejs\\node.exe', cli = 'C:\\izy\\AgenticOS\\src\\cli.ts') =>
  `--headless "${node}" "${cli}" run ${id}`;

describe('psQuote', () => {
  it('entoure d’apostrophes et double les apostrophes : rien n’est développé', () => {
    assert.equal(psQuote('C:\\a b\\l\'x$y'), '\'C:\\a b\\l\'\'x$y\'');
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
    const controls = providerControls([provider('AgentPO', 'en-attente', 'C:\\izy\\l\'AgentPO')], CONSENT_OK, 'C:\\izy\\AgenticOS\\src\\cli.ts');
    const control = controls.find((entry) => entry.id === 'fournisseur:AgentPO')!;
    assert.deepEqual([control.etat, control.gravite, control.correction?.code, control.correction?.mode], ['ecart', 'facultatif', 'accepter-fournisseur', 'commande']);
    assert.equal(control.correction?.commande, 'node \'C:\\izy\\AgenticOS\\src\\cli.ts\' fournisseur accepter --dossier \'C:\\izy\\l\'\'AgentPO\'');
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
    assert.equal(serverControl(HEALTH_OK, 4680, '\\AgenticOS\\').etat, 'ok');
    const control = serverControl(null, 4700, '\\iZy\\');
    assert.equal(control.etat, 'ecart');
    assert.equal(control.correction?.commande, 'Start-ScheduledTask -TaskPath \'\\iZy\\\' -TaskName \'serveur\'');
    assert.match(control.constat, /127\.0\.0\.1:4700/);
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
  const never = () => { throw new Error('sonde lancée'); };

  it('serveur : erreur login en écart, avertissement en avertissement, rien en ok', async () => {
    const error = await loginControl({ health: { ...HEALTH_OK, errors: [{ id: 'login', message: 'expiré' }] }, appDesktop: false, claudeFound: true, probe: never, now: 0 });
    assert.deepEqual([error.etat, error.correction], ['ecart', { code: 'login-claude', mode: 'terminal', commande: 'claude auth login' }]);
    const warning = await loginControl({ health: { ...HEALTH_OK, errors: [{ id: 'login', message: 'expire bientôt', level: 'warning' }] }, appDesktop: false, claudeFound: true, probe: never, now: 0 });
    assert.equal(warning.etat, 'avertissement');
    assert.equal((await loginControl({ health: HEALTH_OK, appDesktop: true, claudeFound: true, probe: never, now: 0 })).etat, 'ok');
  });

  it('depuis l’app sans serveur : jamais de sonde, à vérifier dans un terminal', async () => {
    const control = await loginControl({ health: null, appDesktop: true, claudeFound: true, probe: never, now: 0 });
    assert.deepEqual([control.etat, control.correction?.code, control.correction?.mode], ['avertissement', 'verifier-login-hors-app', 'terminal']);
  });

  it('hors de l’app sans serveur : la sonde décide ; claude introuvable : ignoré', async () => {
    const out = await loginControl({ health: null, appDesktop: false, claudeFound: true, now: 0,
      probe: async () => ({ kind: 'status', status: { loggedIn: false, authMethod: null, loginExpiresAt: null } }) });
    assert.deepEqual([out.etat, out.correction?.code], ['ecart', 'login-claude']);
    const fine = await loginControl({ health: null, appDesktop: false, claudeFound: true, now: 0,
      probe: async () => ({ kind: 'status', status: { loggedIn: true, authMethod: 'claude.ai', loginExpiresAt: null } }) });
    assert.equal(fine.etat, 'ok');
    assert.equal((await loginControl({ health: null, appDesktop: false, claudeFound: false, probe: never, now: 0 })).etat, 'ignore');
  });
});

describe('oauthTokenControl', () => {
  it('signale la présence sans jamais recopier la valeur', () => {
    assert.equal(oauthTokenControl({}).etat, 'ok');
    const control = oauthTokenControl({ CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-secret' });
    assert.equal(control.etat, 'avertissement');
    assert.doesNotMatch(JSON.stringify(control), /secret/);
  });
});

describe('parseHealth', () => {
  it('forme attendue seulement', () => {
    assert.equal(parseHealth(null), null);
    assert.equal(parseHealth({ claude: { found: 'oui' }, errors: [] }), null);
    assert.equal(parseHealth({ claude: { found: true }, errors: {} }), null);
    const health = parseHealth({ claude: { found: true, via: 'npm', path: 'C:\\x' }, errors: [{ id: 'login', message: 'm', level: 'warning' }, 3], startedAt: 'hier' });
    assert.deepEqual(health, { claude: { found: true, via: 'npm' }, errors: [{ id: 'login', message: 'm', level: 'warning' }], startedAt: 'hier' });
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
      root: 'C:\\izy\\AgenticOS', appDesktop: false, virtualClaude: false,
      env: { CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-tres-secret' }, config: config(),
      registry: () => registry, consent: () => CONSENT_OK, dashboard: () => 'ok',
      tasks: async () => { throw new Error('Planificateur indisponible'); },
      health: async () => HEALTH_OK,
      claude: () => { throw new Error('recherche locale inutile'); },
      probe: async () => { throw new Error('sonde inutile'); },
      exists: () => true, now: () => 0,
      ...overrides,
    };
  }

  it('ordre, contexte, ids uniques, aucun secret', async () => {
    const result = await diagnose(deps());
    assert.equal(result.format, 1);
    assert.deepEqual(result.contexte, { port: 4680, scheduleFolder: '\\AgenticOS\\', fournisseurs: [{ nom: 'AgentPO', dossier: 'C:\\izy\\AgentPO' }] });
    assert.deepEqual(result.controles.map((control) => control.id), [
      'config', 'build', 'fournisseurs', 'fournisseur:AgentPO', 'fournisseur:Autre', 'valeurs-poste', 'registre', 'taches',
      'serveur', 'claude', 'login', 'jeton-oauth',
    ]);
    assert.equal(result.controles.find((control) => control.id === 'taches')!.etat, 'avertissement');
    assert.equal(result.controles.find((control) => control.id === 'valeurs-poste')!.etat, 'ecart');
    assert.equal(hasBlocking(result.controles), true);
    assert.doesNotMatch(JSON.stringify(result), /tres-secret/);
    assert.ok(diagnosticLines(result).every((line) => !line.includes('tres-secret')));
  });

  it('serveur muet hors de l’app : recherche du runner et sonde du login', async () => {
    const result = await diagnose(deps({
      health: async () => null,
      claude: () => ({ path: 'C:\\u\\.local\\bin\\claude.exe', via: 'natif', tried: ['npm', 'natif'] }),
      probe: async () => ({ kind: 'status', status: { loggedIn: true, authMethod: 'claude.ai', loginExpiresAt: null } }),
    }));
    const byId = new Map(result.controles.map((control) => [control.id, control]));
    assert.equal(byId.get('serveur')!.correction?.code, 'demarrer-serveur');
    assert.equal(byId.get('claude')!.etat, 'ok');
    assert.equal(byId.get('login')!.etat, 'ok');
  });
});
