// Toast Windows de fin de run (R25, ADR-0017) : décision pure, lancement injecté, script fixe en -DryRun, et
// invariant « aucun test n'affiche un vrai toast ». Aucun test ici n'ouvre de notification.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { ScriptAction } from '../src/registry/schema.ts';
import { DEFAULT_PORT } from '../src/paths.ts';
import { createRun, finishRun, readMeta, runPath } from '../src/runs/store.ts';
import { awaitToasts, boundedText, disabledReason, launchToast, notifyRunEnd, planToast, runDetailUrl, TOAST_STATUSES } from '../src/runs/toast.ts';
import type { ToastPlan } from '../src/runs/toast.ts';
import { runWorker } from '../src/runs/worker.ts';

process.env.AGENTICOS_RUNS_DIR = mkdtempSync(path.join(tmpdir(), 'agenticos-toast-runs-'));
process.env.AGENTICOS_LOCK_DIR = mkdtempSync(path.join(tmpdir(), 'agenticos-toast-lock-'));

const ID = '20261117-101010-brief-etat-ab12';
const input = { id: ID, status: 'PANNE' as const, cause: 'service injoignable', label: 'Brief état' };
// Environnement de vérification manuelle : désactivation automatique levée.
const forced = { AGENTICOS_TOAST_FORCE: '1', SystemRoot: 'C:\\Windows' };

const action: ScriptAction = {
  id: 'essai', label: 'Essai', runner: 'script', provider: 'Test', cwd: tmpdir(), params: [], timeoutMs: 60_000,
  allowedTools: [], outputs: [], command: process.execPath, args: ['-e', 'process.exit(3)'], source: { file: 'test', line: 1 },
};
const invocation = { argv: ['run', 'essai'], cwd: tmpdir(), detached: true };

const transcript = (id: string) => (existsSync(runPath(id, 'transcript.jsonl')) ? readFileSync(runPath(id, 'transcript.jsonl'), 'utf8') : '');

describe('launchToast', () => {
  // Le serveur et les workers tournent sous la tâche planifiée (conhost --headless) : un powershell `detached` y sort avec 0
  // sans exécuter le script (constaté le 27 novembre 2026), alors que le transcript annonce « toast Windows lancé ».
  it('ne détache pas le processus ; stdout et stderr vont dans toast.log, le chemin jamais en argument', () => {
    mkdirSync(path.dirname(runPath(ID, 'toast.log')), { recursive: true });
    const calls: { options: Record<string, unknown> }[] = [];
    let unref = 0;
    const fake = ((_exe: string, _args: readonly string[], options: Record<string, unknown>) => {
      calls.push({ options });
      // Le faux enfant finit aussitôt : rien ne reste « en cours » pour les autres tests du fichier.
      return { pid: 4242, on: (event: string, handler: () => void) => { if (event === 'exit') handler(); }, unref: () => { unref += 1; } };
    }) as unknown as typeof spawn;
    const decision = planToast(input, { env: forced, platform: 'win32', root: 'C:\\dev\\agenticos' });
    assert.ok('plan' in decision);

    const pid = launchToast(decision.plan, ID, fake);

    assert.equal(pid, 4242);
    assert.equal(calls.length, 1);
    const { options } = calls[0]!;
    assert.ok(options.detached !== true, '`detached: true` empêche le script de tourner sous conhost --headless');
    assert.equal(options.windowsHide, true);
    assert.equal((options.stdio as unknown[])[0], 'ignore');
    assert.equal(typeof (options.stdio as unknown[])[1], 'number');
    assert.equal((options.env as NodeJS.ProcessEnv).AGENTICOS_TOAST_RUN_ID, ID);
    assert.equal(unref, 0, 'l\'enfant reste référencé : le worker en attend la fin (awaitToasts) et sa boucle doit rester vivante');
  });
});

describe('awaitToasts', () => {
  // Sans `detached`, le toast meurt avec le worker (objet job de Node) : cli.ts sort aussitôt après runWorker, donc le
  // worker doit attendre la fin du powershell, plafonnée.
  const fakeChild = () => {
    const handlers: Record<string, () => void> = {};
    return {
      child: { pid: 7, on: (event: string, handler: () => void) => { handlers[event] = handler; }, unref: () => undefined },
      end: () => handlers.exit?.(),
    };
  };
  const launchWith = (child: unknown) => {
    mkdirSync(path.dirname(runPath(ID, 'toast.log')), { recursive: true });
    const decision = planToast(input, { env: forced, platform: 'win32' });
    assert.ok('plan' in decision);
    launchToast(decision.plan, ID, (() => child) as unknown as typeof spawn);
  };
  const settled = async (promise: Promise<void>, ms: number) => Promise.race([promise.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);

  it('rien en cours : rend aussitôt', async () => {
    assert.equal(await settled(awaitToasts(5_000), 200), true);
  });

  it('attend la fin du processus du toast, puis rend', async () => {
    const { child, end } = fakeChild();
    launchWith(child);
    const waiting = awaitToasts(5_000);
    assert.equal(await settled(waiting, 150), false, 'le worker ne doit pas sortir avant la fin du toast');
    end();
    assert.equal(await settled(waiting, 1_000), true);
  });

  it('un toast qui ne finit pas ne retient pas le worker au-delà du plafond', async () => {
    const { child, end } = fakeChild();
    launchWith(child);
    assert.equal(await settled(awaitToasts(100), 1_000), true);
    end(); // ne rien laisser en cours : les tests de worker suivants n'attendraient pas rien
  });
});

describe('disabledReason', () => {
  it('actif sous Windows sans variable', () => assert.equal(disabledReason({}, 'win32'), null));
  it('refuse hors Windows', () => assert.match(disabledReason({}, 'linux')!, /Windows/));
  it('AGENTICOS_NO_TOAST=1 coupe, même forcé', () => {
    assert.match(disabledReason({ AGENTICOS_NO_TOAST: '1' }, 'win32')!, /NO_TOAST/);
    assert.match(disabledReason({ AGENTICOS_NO_TOAST: '1', AGENTICOS_TOAST_FORCE: '1' }, 'win32')!, /NO_TOAST/);
  });
  it('faux claude ou dossier de test : coupé automatiquement', () => {
    assert.match(disabledReason({ AGENTICOS_CLAUDE: 'C:\\x\\fake.mjs' }, 'win32')!, /AGENTICOS_CLAUDE/);
    assert.match(disabledReason({ AGENTICOS_RUNS_DIR: 'C:\\tmp\\runs' }, 'win32')!, /AGENTICOS_RUNS_DIR/);
  });
  it('AGENTICOS_TOAST_FORCE=1 lève la désactivation automatique', () => {
    assert.equal(disabledReason({ AGENTICOS_CLAUDE: 'x', AGENTICOS_RUNS_DIR: 'y', AGENTICOS_TOAST_FORCE: '1' }, 'win32'), null);
  });
});

describe('statuts de toast', () => {
  it('A_REPONDRE donne un toast', () => assert.ok(TOAST_STATUSES.includes('A_REPONDRE')));
});

describe('planToast', () => {
  it('OK sans résumé et ARRETE ne produisent pas de toast ; chaque autre statut final en produit un', () => {
    assert.ok('skip' in planToast({ ...input, status: 'ARRETE' }, { env: forced, platform: 'win32' }));
    assert.ok('skip' in planToast({ ...input, status: 'OK' }, { env: forced, platform: 'win32' }));
    assert.ok('skip' in planToast({ ...input, status: 'EN_COURS' }, { env: forced, platform: 'win32' }));
    for (const status of TOAST_STATUSES) assert.ok('plan' in planToast({ ...input, status }, { env: forced, platform: 'win32' }), status);
  });

  it('la ligne de commande est constante : seul le chemin du script, absolu, en dépend', () => {
    const decision = planToast(input, { env: forced, platform: 'win32', root: 'C:\\dev\\agenticos' });
    assert.ok('plan' in decision);
    const { plan } = decision;
    assert.equal(plan.command, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    assert.deepEqual(plan.args, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 'C:\\dev\\agenticos\\scripts\\Show-Toast.ps1']);
  });

  it('un libellé et une cause hostiles n’entrent jamais dans les arguments, seulement dans l’environnement, bornés', () => {
    const hostile = '"; Remove-Item -Recurse C:\\ ; "\n' + 'x'.repeat(500);
    const decision = planToast({ ...input, label: hostile, cause: hostile + ' token=abcdef123' }, { env: forced, platform: 'win32' });
    assert.ok('plan' in decision);
    const { plan } = decision;
    assert.ok(plan.args.every((arg) => !arg.includes('Remove-Item')));
    assert.ok(plan.env.AGENTICOS_TOAST_LABEL.includes('Remove-Item'));
    assert.ok(Array.from(plan.env.AGENTICOS_TOAST_LABEL).length <= 80);
    assert.ok(Array.from(plan.env.AGENTICOS_TOAST_CAUSE).length <= 200);
    assert.ok(!/[\u0000-\u001f]/.test(plan.env.AGENTICOS_TOAST_LABEL));
    assert.equal(plan.env.AGENTICOS_TOAST_RUN_ID, ID);
    assert.equal(plan.env.AGENTICOS_TOAST_STATUS, 'PANNE');
    assert.equal(plan.env.AGENTICOS_TOAST_PORT, String(DEFAULT_PORT));
  });

  it('masque un secret reconnaissable dans la cause', () => {
    const decision = planToast({ ...input, cause: 'échec avec token=abcdef123456' }, { env: forced, platform: 'win32' });
    assert.ok('plan' in decision);
    assert.ok(!decision.plan.env.AGENTICOS_TOAST_CAUSE.includes('abcdef123456'));
  });

  it('refuse un identifiant qui n’a pas la forme d’un id de run, désactivé par l’environnement', () => {
    for (const id of ['..\\evil', 'legacy:x|y', '20261117-101010-Brief-ab12', `${ID}"`, '']) {
      assert.ok('skip' in planToast({ ...input, id }, { env: forced, platform: 'win32' }), id);
    }
    assert.ok('skip' in planToast(input, { env: {}, platform: 'linux' }));
    assert.ok('skip' in planToast(input, { env: { ...forced, AGENTICOS_NO_TOAST: '1' }, platform: 'win32' }));
    assert.ok('skip' in planToast(input, { env: { AGENTICOS_CLAUDE: 'x' }, platform: 'win32' }));
  });

  it('AGENTICOS_TOAST_AUTO seulement pour un geste automatique', () => {
    const auto = planToast({ ...input, auto: true }, { env: forced, platform: 'win32' });
    const plain = planToast(input, { env: forced, platform: 'win32' });
    assert.ok('plan' in auto && 'plan' in plain);
    assert.equal(auto.plan.env.AGENTICOS_TOAST_AUTO, '1');
    assert.equal(Object.hasOwn(plain.plan.env, 'AGENTICOS_TOAST_AUTO'), false);
  });

  it('OK avec résumé (ADR-0048) : un toast, le résumé dans AGENTICOS_TOAST_RESUME', () => {
    const decision = planToast({ ...input, status: 'OK', cause: null, resume: '38 tickets audités, 6 doublons probables.' }, { env: forced, platform: 'win32' });
    assert.ok('plan' in decision);
    assert.equal(decision.plan.env.AGENTICOS_TOAST_STATUS, 'OK');
    assert.equal(decision.plan.env.AGENTICOS_TOAST_RESUME, '38 tickets audités, 6 doublons probables.');
    for (const resume of [null, undefined, '', '   ']) {
      assert.ok('skip' in planToast({ ...input, status: 'OK', resume }, { env: forced, platform: 'win32' }), String(resume));
    }
  });

  it('résumé hors OK : ajouté à l’environnement ; absent sans résumé ; jamais dans les arguments', () => {
    const withResume = planToast({ ...input, resume: 'Deux sources sur trois lues.' }, { env: forced, platform: 'win32' });
    const without = planToast(input, { env: forced, platform: 'win32' });
    assert.ok('plan' in withResume && 'plan' in without);
    assert.equal(withResume.plan.env.AGENTICOS_TOAST_RESUME, 'Deux sources sur trois lues.');
    assert.equal(Object.hasOwn(without.plan.env, 'AGENTICOS_TOAST_RESUME'), false);
    assert.ok(withResume.plan.args.every((arg) => !arg.includes('sources')));
  });

  it('résumé piégé : la garde le refuse, le toast OK n’a pas lieu et un toast hors OK part sans lui', () => {
    for (const resume of ['voir <script>x</script>', 'STATUT: OK', 'lien https://evil.example', '**gras**']) {
      assert.ok('skip' in planToast({ ...input, status: 'OK', resume }, { env: forced, platform: 'win32' }), resume);
      const other = planToast({ ...input, resume }, { env: forced, platform: 'win32' });
      assert.ok('plan' in other);
      assert.equal(Object.hasOwn(other.plan.env, 'AGENTICOS_TOAST_RESUME'), false, resume);
    }
    const long = planToast({ ...input, status: 'OK', resume: `${'mot '.repeat(80)}fin\u0007` }, { env: forced, platform: 'win32' });
    assert.ok('plan' in long);
    assert.ok(Array.from(long.plan.env.AGENTICOS_TOAST_RESUME).length <= 160);
    assert.ok(!/[\u0000-\u001f]/.test(long.plan.env.AGENTICOS_TOAST_RESUME));
  });

  it('boundedText : coupe en points de code, sans moitié de paire', () => {
    const text = boundedText('😀'.repeat(300), 10);
    assert.equal(Array.from(text).length, 10);
    assert.equal(boundedText(null, 10), '');
  });

  it('runDetailUrl suit la route /runs/:id du dashboard', () => {
    assert.equal(runDetailUrl(ID), `http://127.0.0.1:${DEFAULT_PORT}/runs/${ID}`);
  });
});

describe('notifyRunEnd', () => {
  const finished = (status: Parameters<typeof finishRun>[1]['status'], cause: string | null = 'raison', resume?: string) => {
    const { id } = createRun(action, {}, invocation);
    finishRun(id, { status, cause }, 'CR', resume === undefined ? {} : { resume });
    return id;
  };
  const spy = () => {
    const calls: Array<{ plan: ToastPlan; id: string }> = [];
    return { calls, launch: (plan: ToastPlan, id: string) => (calls.push({ plan, id }), 4242) };
  };

  it('lance une fois le script pour un run PARTIEL et trace dans le transcript, statut inchangé', () => {
    const id = finished('PARTIEL');
    const { calls, launch } = spy();
    notifyRunEnd(id, { env: forced, platform: 'win32', launch });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].id, id);
    assert.equal(calls[0].plan.env.AGENTICOS_TOAST_LABEL, 'Essai');
    assert.equal(calls[0].plan.env.AGENTICOS_TOAST_CAUSE, 'raison');
    assert.match(transcript(id), /toast Windows lancé \(pid 4242\)/);
    assert.equal(readMeta(id).status, 'PARTIEL');
  });

  it('ne lance rien pour un run OK', () => {
    const id = finished('OK', null);
    const { calls, launch } = spy();
    notifyRunEnd(id, { env: forced, platform: 'win32', launch });
    assert.equal(calls.length, 0);
  });

  it('un run OK qui porte un résumé fait un toast (ADR-0048)', () => {
    const id = finished('OK', null, 'Trois fichiers exportés.');
    const { calls, launch } = spy();
    notifyRunEnd(id, { env: forced, platform: 'win32', launch });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].plan.env.AGENTICOS_TOAST_STATUS, 'OK');
    assert.equal(calls[0].plan.env.AGENTICOS_TOAST_RESUME, 'Trois fichiers exportés.');
    assert.match(transcript(id), /toast Windows lancé/);
  });

  it('lu d’office (ADR-0061) : maintenance de l’OS et sonde en OK se taisent, même avec un résumé ; hors OK, le toast reste', () => {
    const run = (variant: ScriptAction, status: 'OK' | 'PARTIEL') => {
      const { id } = createRun(variant, {}, invocation);
      finishRun(id, { status, cause: status === 'OK' ? null : 'raison' }, 'CR', { resume: 'Rien à signaler.' });
      return id;
    };
    const os = { ...action, provider: 'AgenticOS' };
    const sonde = { ...action, declenche: [{ evenement: 'recette', action: 'cible', params: {} }] } as unknown as ScriptAction;
    for (const id of [run(os, 'OK'), run(sonde, 'OK')]) {
      const { calls, launch } = spy();
      notifyRunEnd(id, { env: forced, platform: 'win32', launch });
      assert.equal(calls.length, 0, id);
    }
    for (const id of [run(os, 'PARTIEL'), run(sonde, 'PARTIEL')]) {
      const { calls, launch } = spy();
      notifyRunEnd(id, { env: forced, platform: 'win32', launch });
      assert.equal(calls.length, 1, id);
    }
  });

  it('un run hors OK passe son résumé au toast', () => {
    const id = finished('PARTIEL', 'une source manque', 'Deux sources sur trois lues.');
    const { calls, launch } = spy();
    notifyRunEnd(id, { env: forced, platform: 'win32', launch });
    assert.equal(calls[0].plan.env.AGENTICOS_TOAST_RESUME, 'Deux sources sur trois lues.');
  });

  it('un lanceur qui lève est avalé et tracé, le statut reste', () => {
    const id = finished('ECHEC');
    assert.doesNotThrow(() => notifyRunEnd(id, {
      env: forced, platform: 'win32', launch: () => { throw new Error('powershell.exe introuvable'); },
    }));
    assert.match(transcript(id), /toast Windows en échec : powershell\.exe introuvable/);
    assert.equal(readMeta(id).status, 'ECHEC');
  });

  it('un run inconnu ou illisible ne lève pas', () => {
    assert.doesNotThrow(() => notifyRunEnd('20990101-000000-absent-0000', { env: forced, platform: 'win32', launch: () => 1 }));
  });

  it('désactivé par l’environnement de test : le lanceur n’est pas appelé', () => {
    const id = finished('PANNE');
    const { calls, launch } = spy();
    notifyRunEnd(id, { env: { AGENTICOS_RUNS_DIR: 'x' }, platform: 'win32', launch });
    assert.equal(calls.length, 0);
    assert.match(transcript(id), /toast Windows ignoré : AGENTICOS_RUNS_DIR défini \(dossier de test\)/);
  });

  it('désactivation explicite et identifiant hors forme tracés ; statut sans toast (OK, ARRETE) : rien', () => {
    const off = finished('PANNE');
    notifyRunEnd(off, { env: { AGENTICOS_NO_TOAST: '1' }, platform: 'win32', launch: () => 1 });
    assert.match(transcript(off), /toast Windows ignoré : AGENTICOS_NO_TOAST=1/);
    const fake = finished('ECHEC');
    notifyRunEnd(fake, { env: { AGENTICOS_CLAUDE: 'x' }, platform: 'win32', launch: () => 1 });
    assert.match(transcript(fake), /toast Windows ignoré : AGENTICOS_CLAUDE défini \(faux claude\)/);
    for (const status of ['OK', 'ARRETE'] as const) {
      const id = finished(status, null);
      notifyRunEnd(id, { env: { AGENTICOS_NO_TOAST: '1' }, platform: 'win32', launch: () => 1 });
      assert.ok(!/toast/.test(transcript(id)), status);
    }
  });
});

describe('invariant : aucun toast réel dans les tests', () => {
  it('un worker dont le script échoue ne lance aucun toast (AGENTICOS_RUNS_DIR défini)', async () => {
    const { id } = createRun(action, {}, invocation);
    await runWorker(id);
    assert.equal(readMeta(id).status, 'ECHEC');
    assert.ok(!existsSync(runPath(id, 'toast.log')));
    assert.ok(!/toast Windows lancé/.test(transcript(id)));
    // En CI, AGENTICOS_CLAUDE est aussi défini (garde du workflow) et peut être cité en premier : l'un ou l'autre.
    assert.match(transcript(id), /toast Windows ignoré : AGENTICOS_(RUNS_DIR|CLAUDE) défini/);
  });
});

describe('scripts/Show-Toast.ps1 en -DryRun', { skip: process.platform !== 'win32' }, () => {
  const script = path.join(import.meta.dirname, '..', 'scripts', 'Show-Toast.ps1');
  const dryRun = (env: Record<string, string>) => {
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-DryRun'], {
      env: { ...process.env, ...env }, encoding: 'utf8',
    });
    return { code: result.status, out: result.stdout, err: result.stderr };
  };
  const good = { AGENTICOS_TOAST_RUN_ID: ID, AGENTICOS_TOAST_STATUS: 'A_VALIDER', AGENTICOS_TOAST_LABEL: 'Brief', AGENTICOS_TOAST_CAUSE: 'cause', AGENTICOS_TOAST_PORT: '4680' };

  it('XML : activation par protocole vers /runs/<id>, texte échappé', () => {
    const result = dryRun({ ...good, AGENTICOS_TOAST_LABEL: 'A<b>&"x"', AGENTICOS_TOAST_CAUSE: '<script>&\nfin' });
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /activationType="protocol" launch="http:\/\/127\.0\.0\.1:4680\/runs\/20261117-101010-brief-etat-ab12"/);
    assert.match(result.out, /<text>A&lt;b&gt;&amp;&quot;x&quot;<\/text>/);
    assert.ok(!result.out.includes('<script>'));
    assert.match(result.out, /&lt;script&gt;&amp; fin/);
  });

  it('refuse un identifiant ou un statut hors liste, sans sortie XML', () => {
    for (const patch of [
      { AGENTICOS_TOAST_RUN_ID: '..\\x" onclick="y' }, { AGENTICOS_TOAST_RUN_ID: `${ID}\n` },
      { AGENTICOS_TOAST_STATUS: 'OK' }, { AGENTICOS_TOAST_STATUS: 'partiel' }, { AGENTICOS_TOAST_STATUS: 'PANNE"' },
    ]) {
      const result = dryRun({ ...good, ...patch });
      assert.equal(result.code, 2, JSON.stringify(patch));
      assert.equal(result.out.trim(), '');
    }
  });

  it('A_REPONDRE : « À répondre » accentué (accent écrit en code, script resté en ASCII)', () => {
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-DryRun'], {
      env: { ...process.env, ...good, AGENTICOS_TOAST_STATUS: 'A_REPONDRE' }, encoding: 'latin1',
    });
    assert.equal(result.status, 0, result.stderr);
    // Sortie lue en latin1 : page OEM sur un poste français (un octet), UTF-8 sur le runner GitHub (deux octets, « Ã© »).
    // On vérifie qu'un caractère non ASCII sépare « r » de « pondre », pas un « e » nu.
    assert.match(result.stdout, /<text>[^<]*r[^\x00-\x7f]{1,2}pondre/);
    assert.ok(!result.stdout.includes('repondre'));
    assert.ok([...readFileSync(script)].every((byte) => byte < 0x80), 'Show-Toast.ps1 reste en ASCII');
  });

  it('geste automatique (#44) : « Décidé par iZy OS » à la place du statut', () => {
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-DryRun'], {
      env: { ...process.env, ...good, AGENTICOS_TOAST_STATUS: 'A_REPONDRE', AGENTICOS_TOAST_AUTO: '1', AGENTICOS_TOAST_CAUSE: 'x' }, encoding: 'latin1',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /<text>D[^\x00-\x7f]{1,2}cid[^\x00-\x7f]{1,2} par iZy OS : x<\/text>/);
    assert.ok(!/pondre/.test(result.stdout));
  });

  it('OK avec résumé (ADR-0048) : « Terminé : <résumé> » ; OK sans résumé refusé', () => {
    const ok = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-DryRun'], {
      env: { ...process.env, ...good, AGENTICOS_TOAST_STATUS: 'OK', AGENTICOS_TOAST_CAUSE: '', AGENTICOS_TOAST_RESUME: 'Trois <fichiers> & plus' }, encoding: 'latin1',
    });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /<text>Brief<\/text><text>Termin[^\x00-\x7f]{1,2} : Trois &lt;fichiers&gt; &amp; plus<\/text><\/binding>/);
    const bare = dryRun({ ...good, AGENTICOS_TOAST_STATUS: 'OK', AGENTICOS_TOAST_RESUME: '  ' });
    assert.equal(bare.code, 2);
    assert.equal(bare.out.trim(), '');
  });

  it('hors OK : le résumé en troisième ligne, borné à 160 caractères, sans contrôle', () => {
    const result = dryRun({ ...good, AGENTICOS_TOAST_RESUME: `Deux\u0007 sources ${'y'.repeat(400)}` });
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /<text>Brief<\/text><text>[^<]*cause<\/text><text>Deux sources y+/);
    assert.equal((/y{50,}/.exec(result.out)?.[0] ?? '').length, 159 - 'Deux sources '.length);
    const without = dryRun(good);
    assert.equal((without.out.match(/<text>/g) ?? []).length, 2);
  });

  it('ne coupe jamais un émoji en deux à la borne (revue #9)', () => {
    // Sortie forcée en UTF-8, comme le runner script : une moitié d'émoji y deviendrait U+FFFD au lieu de « … ».
    const command = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; & '${script.replaceAll("'", "''")}' -DryRun; exit $LASTEXITCODE`;
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], {
      env: { ...process.env, ...good, AGENTICOS_TOAST_RESUME: `${'y'.repeat(158)}\u{1F600}\u{1F600}` }, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(`${'y'.repeat(158)}…</text>`), result.stdout.slice(-120));
    assert.ok(!result.stdout.includes('�'));
  });

  it('borne le texte et retombe sur le port par défaut si le port est invalide', () => {
    const result = dryRun({ ...good, AGENTICOS_TOAST_CAUSE: 'x'.repeat(1000), AGENTICOS_TOAST_PORT: '99999999' });
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /127\.0\.0\.1:4680\//);
    // La sortie console est en page OEM : on compte les « x » plutôt que de relire l'ellipse.
    const count = (/x{50,}/.exec(result.out)?.[0] ?? '').length;
    assert.equal(count, 199);
  });
});

describe('notifyRunEnd : lecture de la to-do Notion (ADR-0030)', () => {
  const todoAction = { ...action, id: 'notion-todo', label: 'To-do', provides: 'todo' } as never;
  const finishedTodo = (status: Parameters<typeof finishRun>[1]['status']) => {
    const { id } = createRun(todoAction, {}, invocation);
    finishRun(id, { status, cause: 'raison' }, 'CR');
    return id;
  };

  it('OK et PARTIEL : aucun toast ; PANNE, ECHEC, TIMEOUT : un toast comme pour tout run', () => {
    for (const status of ['OK', 'PARTIEL'] as const) {
      const id = finishedTodo(status);
      const calls: string[] = [];
      notifyRunEnd(id, { env: forced, platform: 'win32', launch: (_plan, runId) => (calls.push(runId), 1) });
      assert.deepEqual(calls, [], status);
      assert.doesNotMatch(transcript(id), /toast Windows/, status);
    }
    for (const status of ['PANNE', 'ECHEC', 'TIMEOUT'] as const) {
      const id = finishedTodo(status);
      const calls: string[] = [];
      notifyRunEnd(id, { env: forced, platform: 'win32', launch: (_plan, runId) => (calls.push(runId), 1) });
      assert.deepEqual(calls, [id], status);
    }
  });

  it('OK avec résumé : la lecture de la to-do reste muette', () => {
    const { id } = createRun(todoAction, {}, invocation);
    finishRun(id, { status: 'OK', cause: null }, 'CR', { resume: 'Sept tâches lues.' });
    const calls: string[] = [];
    notifyRunEnd(id, { env: forced, platform: 'win32', launch: (_plan, runId) => (calls.push(runId), 1) });
    assert.deepEqual(calls, []);
    assert.doesNotMatch(transcript(id), /toast Windows/);
  });

  it('une action sans fournit garde son toast PARTIEL', () => {
    const { id } = createRun(action, {}, invocation);
    finishRun(id, { status: 'PARTIEL', cause: 'raison' }, 'CR');
    const calls: string[] = [];
    notifyRunEnd(id, { env: forced, platform: 'win32', launch: (_plan, runId) => (calls.push(runId), 1) });
    assert.deepEqual(calls, [id]);
  });
});
