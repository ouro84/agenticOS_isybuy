// Lancement des scripts d'ouverture (src/server/open.ts) : le serveur tourne sous conhost --headless, où un powershell
// `detached` sort avec 0 sans exécuter le script (constaté le 27 novembre 2026). Le lancement réel n'a lieu qu'en tâche
// planifiée : ici un faux `spawn` prouve les options.

import assert from 'node:assert/strict';
import type { spawn } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';
import { launchScript } from '../src/server/open.ts';

describe('launchScript', () => {
  it('ne détache pas le processus, masque la fenêtre, passe le chemin par l\'environnement', () => {
    const calls: { exe: string; args: readonly string[]; options: Record<string, unknown> }[] = [];
    let unref = 0;
    const fake = ((exe: string, args: readonly string[], options: Record<string, unknown>) => {
      calls.push({ exe, args, options });
      return { on: () => undefined, unref: () => { unref += 1; } };
    }) as unknown as typeof spawn;

    const file = 'C:\\dossier avec espaces\\fichier.pptx';
    launchScript('Show-InExplorer.ps1', 'AGENTICOS_REVEAL_PATH', file, fake);

    assert.equal(calls.length, 1);
    const { exe, args, options } = calls[0]!;
    assert.match(exe, /WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
    assert.ok(options.detached !== true, '`detached: true` empêche le script de tourner sous conhost --headless');
    assert.equal(options.windowsHide, true);
    assert.equal(options.stdio, 'ignore');
    assert.equal((options.env as NodeJS.ProcessEnv).AGENTICOS_REVEAL_PATH, file);
    assert.ok(!args.some((arg) => arg.includes('fichier.pptx')), 'le chemin ne passe jamais en argument (ADR-0015)');
    assert.equal(path.win32.basename(args.at(-1) as string), 'Show-InExplorer.ps1');
    assert.equal(unref, 1);
  });

  it('variables supplémentaires : ajoutées à l environnement, sans écraser le chemin', () => {
    const calls: { options: Record<string, unknown> }[] = [];
    const fake = ((_exe: string, _args: readonly string[], options: Record<string, unknown>) => {
      calls.push({ options });
      return { on: () => undefined, unref: () => undefined };
    }) as unknown as typeof spawn;
    launchScript('Show-InExplorer.ps1', 'AGENTICOS_REVEAL_PATH', 'C:\\s\\a\\pj', fake, { AGENTICOS_REVEAL_ROOT: 'C:\\s', AGENTICOS_REVEAL_PATH: 'autre' });
    const env = calls[0]!.options.env as NodeJS.ProcessEnv;
    assert.equal(env.AGENTICOS_REVEAL_ROOT, 'C:\\s');
    assert.equal(env.AGENTICOS_REVEAL_PATH, 'C:\\s\\a\\pj');
  });
});
