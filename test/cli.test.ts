import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const fixture = (name: string) => path.join(import.meta.dirname, 'fixtures', 'registry', name);

/** Lance le CLI depuis un dossier sans rapport avec le projet, comme une tâche planifiée. */
function run(...args: string[]) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: 'utf8' });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('izy-os actions', () => {
  it('sort en 0 et liste les actions d’un registre valide', () => {
    const { code, stdout, stderr } = run('actions', '--registry', fixture('valid/actions.yaml'));
    assert.equal(code, 0, stderr);
    assert.match(stdout, /lire-specs\s+Lire un dossier de specs\s+claude\s+izy-os/);
  });

  it('sort en 1 et donne fichier:ligne pour un registre fautif', () => {
    const { code, stderr } = run('actions', '--registry', fixture('invalid.yaml'));
    assert.equal(code, 1);
    assert.ok(stderr.includes(`${fixture('invalid.yaml')}:8 runner`), stderr);
  });

  it('sort en 2 sur une commande ou une option inconnue', () => {
    assert.equal(run('lancer').code, 2);
    assert.equal(run('actions', '--inconnue').code, 2);
    assert.equal(run().code, 2);
  });

  it('produit du JSON UTF-8 valide avec les chemins absolus', () => {
    const { code, stdout } = run('actions', '--json', '--registry', fixture('valid/actions.yaml'));
    assert.equal(code, 0);
    const registry = JSON.parse(stdout);
    const audit = registry.actions.find((action: { id: string }) => action.id === 'audit');
    assert.ok(path.isAbsolute(audit.cwd));
    assert.ok(path.isAbsolute(audit.promptFile));
    assert.equal(registry.actions.find((action: { id: string }) => action.id === 'lire-specs').label, 'Lire un dossier de specs');
  });

  it('trouve actions.yaml d’iZy OS sans dépendre du dossier courant', () => {
    const { stdout } = run('actions', '--json');
    const registry = JSON.parse(stdout);
    assert.ok(Array.isArray(registry.actions));
    assert.ok(
      registry.actions.length > 0 || registry.errors.some((issue: { message: string }) => issue.message.includes('AgentPO')),
      'le registre racine doit être lu même lancé hors du projet',
    );
  });
});

describe('izy-os pieces', () => {
  it('l’aide décrit pieces rattraper', () => {
    const { code, stdout } = run('--help');
    assert.equal(code, 0);
    assert.match(stdout, /pieces rattraper \[--registry <fichier>\] \[--\] <id>/);
  });

  it('sort en 2 sur une sous-commande inconnue, un id manquant ou un id legacy', () => {
    assert.equal(run('pieces').code, 2);
    assert.equal(run('pieces', 'inconnue').code, 2);
    assert.equal(run('pieces', 'rattraper').code, 2);
    assert.equal(run('pieces', 'rattraper', 'legacy:abc').code, 2);
  });
});
