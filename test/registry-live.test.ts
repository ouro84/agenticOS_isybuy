// Registre relu à la demande (03-04, ADR-0013) : signatures, règle des 2 s, fichiers absents surveillés, erreurs.
// Aucune attente réelle : horloge injectée, mtime réglés par utimesSync.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadRegistry } from '../src/registry/load.ts';
import type { LoadOptions } from '../src/registry/load.ts';
import { LiveRegistry, MAX_ERROR_MESSAGE, MAX_REGISTRY_ERRORS } from '../src/registry/live.ts';

let root: string;
before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'agenticos-live-'));
});
after(() => rmSync(root, { recursive: true, force: true }));

const OLD = new Date('2026-01-01T00:00:00Z');
/** Horloge du test, loin après les mtime « anciens ». */
let clock = Date.parse('2026-11-09T12:00:00Z');
const now = () => clock;

/** Fichiers d'un registre, tous datés d'OLD (hors de la règle des 2 s). */
function setup(name: string, files: Record<string, string>): string {
  const dir = path.join(root, name);
  for (const [file, content] of Object.entries(files)) write(path.join(dir, file), content);
  return dir;
}
function write(file: string, content: string, at: Date = OLD): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
  utimesSync(file, at, at);
}

/** LiveRegistry dont on compte les chargements. */
function live(dir: string, extra: ConstructorParameters<typeof LiveRegistry>[1] = {}) {
  let loads = 0;
  const registry = new LiveRegistry(path.join(dir, 'actions.yaml'), {
    now, load: (file: string, options: LoadOptions) => {
      loads++;
      return loadRegistry(file, options);
    }, ...extra,
  });
  return { registry, loads: () => loads };
}

const ids = (snapshot: ReturnType<LiveRegistry['current']>) => snapshot.registry.actions.map((action) => action.id);

describe('LiveRegistry', () => {
  it('ajout d’une action dans un inclus : vue au prochain appel ; sans changement, aucun rechargement', () => {
    const dir = setup('ajout', {
      'actions.yaml': 'include: [inclus.yaml]\n',
      'inclus.yaml': 'actions:\n  - { id: a, label: A, runner: claude, prompt: P }\n',
    });
    const { registry, loads } = live(dir);
    const first = registry.current();
    assert.deepEqual(ids(first), ['a']);
    registry.current();
    assert.equal(loads(), 1, 'rien n’a changé : aucun rechargement');
    write(path.join(dir, 'inclus.yaml'), 'actions:\n  - { id: a, label: A, runner: claude, prompt: P }\n  - { id: b, label: B, runner: claude, prompt: P }\n', new Date(OLD.getTime() + 1000));
    const second = registry.current();
    assert.deepEqual(ids(second), ['a', 'b']);
    assert.equal(second.version, first.version + 1);
  });

  it('écriture de même contenu (mtime seul) : rechargé, mais même version', () => {
    const dir = setup('meme', { 'actions.yaml': 'actions:\n  - { id: a, label: A, runner: claude, prompt: P }\n' });
    const { registry, loads } = live(dir);
    const first = registry.current();
    utimesSync(path.join(dir, 'actions.yaml'), new Date(OLD.getTime() + 5000), new Date(OLD.getTime() + 5000));
    const second = registry.current();
    assert.equal(loads(), 2);
    assert.equal(second.version, first.version);
    assert.equal(second.fingerprint, first.fingerprint);
  });

  it('prompt_file modifié (placeholder inconnu) : l’action devient invalide avec son erreur', () => {
    const dir = setup('consigne', { 'actions.yaml': 'actions:\n  - { id: a, label: A, runner: claude, prompt_file: c.md }\n', 'c.md': 'Bonjour' });
    const { registry } = live(dir);
    assert.deepEqual(ids(registry.current()), ['a']);
    write(path.join(dir, 'c.md'), 'Bonjour {{inconnu}}', new Date(OLD.getTime() + 1000));
    const snapshot = registry.current();
    assert.deepEqual(ids(snapshot), []);
    assert.ok(snapshot.errors.some((issue) => issue.field === 'prompt_file' && /\{\{inconnu\}\}/.test(issue.message)));
  });

  it('mtime de moins de 2 s au chargement : relu à chaque appel jusqu’à ce qu’il soit plus ancien', () => {
    const dir = setup('frais', { 'actions.yaml': 'actions: []\n' });
    utimesSync(path.join(dir, 'actions.yaml'), new Date(clock - 500), new Date(clock - 500));
    const { registry, loads } = live(dir);
    registry.current();
    registry.current();
    registry.current();
    assert.equal(loads(), 3, 'fichier récent : relu à chaque appel');
    clock += 3_000;
    registry.current();
    registry.current();
    assert.equal(loads(), 4, 'plus ancien que 2 s au dernier chargement : plus relu');
  });

  it('fichiers absents surveillés : include créé, prompt_file créé, command supprimé', () => {
    const script = path.join(root, 'cmd-script.ps1');
    write(script, 'Write-Output ok');
    const dir = setup('absents', {
      'actions.yaml': [
        'include: [plus-tard.yaml]',
        'actions:',
        '  - { id: c, label: C, runner: claude, prompt_file: viendra.md }',
        `  - { id: s, label: S, runner: script, command: ${JSON.stringify(script)} }`,
      ].join('\n'),
    });
    const { registry } = live(dir);
    assert.deepEqual(ids(registry.current()), ['s']);
    write(path.join(dir, 'plus-tard.yaml'), 'actions:\n  - { id: i, label: I, runner: claude, prompt: P }\n');
    write(path.join(dir, 'viendra.md'), 'Consigne');
    assert.deepEqual(ids(registry.current()).sort(), ['c', 'i', 's']);
    unlinkSync(script);
    const snapshot = registry.current();
    assert.deepEqual(ids(snapshot).sort(), ['c', 'i']);
    assert.ok(snapshot.errors.some((issue) => issue.field === 'command' && /introuvable/.test(issue.message)));
  });

  it('remplacement par renommage, mtime et taille identiques : vu par l’ino', () => {
    const dir = setup('renomme', { 'actions.yaml': 'actions:\n  - { id: a, label: A, runner: claude, prompt: P }\n' });
    const { registry } = live(dir);
    assert.deepEqual(ids(registry.current()), ['a']);
    const temp = path.join(dir, 'tmp.yaml');
    write(temp, 'actions:\n  - { id: b, label: B, runner: claude, prompt: P }\n');
    assert.equal(statSync(temp).size, statSync(path.join(dir, 'actions.yaml')).size);
    renameSync(temp, path.join(dir, 'actions.yaml'));
    assert.deepEqual(ids(registry.current()), ['b']);
  });

  it('EBUSY au stat : aucune exception, erreur visible, puis réparation effacée', () => {
    const dir = setup('busy', { 'actions.yaml': 'include: [tenu.yaml]\nactions:\n  - { id: a, label: A, runner: claude, prompt: P }\n', 'tenu.yaml': 'actions: []\n' });
    let busy = true;
    const stat = (file: string) => {
      if (busy && file.endsWith('tenu.yaml')) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
      return statSync(file, { bigint: true });
    };
    const { registry } = live(dir, { stat });
    const held = registry.current();
    assert.deepEqual(ids(held), ['a']);
    assert.ok(held.errors.some((issue) => /tenu\.yaml : EBUSY/.test(issue.message)));
    busy = false;
    assert.deepEqual(registry.current().errors, []);
  });

  it('erreurs : since stable tant que l’erreur reste, 50 au plus, messages bornés à 300', () => {
    const lines = ['actions:'];
    for (let i = 0; i < MAX_REGISTRY_ERRORS + 5; i++) lines.push(`  - { id: x${i}, label: X, runner: inconnu${'z'.repeat(400)} }`);
    const dir = setup('bornes', { 'actions.yaml': lines.join('\n') });
    const { registry } = live(dir);
    const first = registry.current();
    assert.equal(first.errors.length, MAX_REGISTRY_ERRORS);
    assert.equal(first.errorsTruncated, 5);
    assert.ok(first.errors.every((issue) => issue.message.length <= MAX_ERROR_MESSAGE));
    const since = first.errors[0]!.since;
    clock += 10_000;
    utimesSync(path.join(dir, 'actions.yaml'), new Date(OLD.getTime() + 9000), new Date(OLD.getTime() + 9000));
    const second = registry.current();
    assert.equal(second.errors[0]!.since, since, 'since stable');
    assert.equal(second.fingerprint, first.fingerprint, 'since hors empreinte');
  });

  it('exception inattendue du chargement : registre vide avec « registre illisible », jamais la version précédente', () => {
    const dir = setup('crash', { 'actions.yaml': 'actions:\n  - { id: a, label: A, runner: claude, prompt: P }\n' });
    let crash = false;
    const registry = new LiveRegistry(path.join(dir, 'actions.yaml'), {
      now, load: (file, options) => {
        if (crash) throw new Error('boum');
        return loadRegistry(file, options);
      },
    });
    assert.deepEqual(ids(registry.current()), ['a']);
    crash = true;
    utimesSync(path.join(dir, 'actions.yaml'), new Date(OLD.getTime() + 1000), new Date(OLD.getTime() + 1000));
    const snapshot = registry.current();
    assert.deepEqual(ids(snapshot), []);
    assert.match(snapshot.errors[0]!.message, /registre illisible : boum/);
    assert.equal(snapshot.errors[0]!.line, 0);
  });

  it('legacy_journal modifié → « redémarrage nécessaire » ; racine cassée → pas ce message', () => {
    const journal = (provider: string) => `legacy_journal:\n  provider: ${provider}\n  file: j.log\n  format: agentpo-execution-log\n  actions: { r: a }\n  statuses: { OK: OK }\nactions:\n  - { id: a, label: A, runner: claude, prompt: P }\n`;
    const dir = setup('journal', { 'actions.yaml': journal('AgentPO') });
    const baseline = loadRegistry(path.join(dir, 'actions.yaml')).legacyJournals[0]!;
    const { registry } = live(dir, { legacyBaseline: baseline });
    assert.deepEqual(registry.current().errors, []);
    write(path.join(dir, 'actions.yaml'), journal('Autre'), new Date(OLD.getTime() + 1000));
    assert.ok(registry.current().errors.some((issue) => /redémarrage nécessaire/.test(issue.message)));
    write(path.join(dir, 'actions.yaml'), 'actions: [\n', new Date(OLD.getTime() + 2000));
    const broken = registry.current();
    assert.ok(broken.errors.some((issue) => /YAML invalide/.test(issue.message)));
    assert.ok(!broken.errors.some((issue) => /redémarrage nécessaire/.test(issue.message)));
    assert.equal(broken.driftIncomplete, true);
  });

  it('revue : mtime futur lointain → pas de relecture à chaque appel ; dossier de dérive récent → relu', () => {
    const dir = setup('futur', { 'actions.yaml': 'drift:\n  - { dir: c, glob: "*.md" }\n', 'c/a.md': 'x' });
    const future = new Date(clock + 3_600_000);
    utimesSync(path.join(dir, 'actions.yaml'), future, future);
    utimesSync(path.join(dir, 'c'), OLD, OLD);
    const { registry, loads } = live(dir);
    registry.current();
    registry.current();
    assert.equal(loads(), 1, 'mtime futur : pas « frais »');
    utimesSync(path.join(dir, 'c'), new Date(clock - 500), new Date(clock - 500));
    registry.current();
    registry.current();
    assert.equal(loads(), 3, 'dossier de dérive changé puis récent : relu à chaque appel');
  });

  it('revue : après une exception, chaque appel retente le chargement', () => {
    const dir = setup('retente', { 'actions.yaml': 'actions: []\n' });
    let crash = true;
    let loads = 0;
    const registry = new LiveRegistry(path.join(dir, 'actions.yaml'), {
      now, load: (file, options) => {
        loads++;
        if (crash) throw new Error('inclus en panne');
        return loadRegistry(file, options);
      },
    });
    registry.current();
    registry.current();
    assert.equal(loads, 2);
    crash = false;
    assert.deepEqual(registry.current().errors, []);
  });

  it('revue : racine valide avec une action invalide → « redémarrage nécessaire » si le journal change', () => {
    const journal = (provider: string) => `legacy_journal:\n  provider: ${provider}\n  file: j.log\n  format: agentpo-execution-log\n  actions: { r: a }\n  statuses: { OK: OK }\nactions:\n  - 42\n`;
    const dir = setup('journal-action', { 'actions.yaml': journal('AgentPO') });
    const baseline = loadRegistry(path.join(dir, 'actions.yaml')).legacyJournals[0]!;
    const { registry } = live(dir, { legacyBaseline: baseline });
    write(path.join(dir, 'actions.yaml'), journal('Autre'), new Date(OLD.getTime() + 1000));
    assert.ok(registry.current().errors.some((issue) => /redémarrage nécessaire/.test(issue.message)));
  });

  it('revue : signature prise avant la lecture — un fichier modifié pendant la lecture est relu ensuite', () => {
    const dir = setup('pendant', { 'actions.yaml': 'actions:\n  - { id: a, label: A, runner: claude, prompt: P }\n' });
    const file = path.join(dir, 'actions.yaml');
    let first = true;
    const registry = new LiveRegistry(file, {
      now, load: (target, options) => loadRegistry(target, {
        ...options,
        read: (read) => {
          const content = readFileSync(read, 'utf8');
          if (first && read === target) {
            first = false;
            // Écriture concurrente juste après la lecture : la signature prise avant doit la trahir.
            write(file, 'actions:\n  - { id: b, label: B, runner: claude, prompt: P }\n', new Date(OLD.getTime() + 7000));
          }
          return content;
        },
      }),
    });
    assert.deepEqual(ids(registry.current()), ['a']);
    assert.deepEqual(ids(registry.current()), ['b']);
  });

  it('dérive : une consigne créée dans un sous-dossier recharge le registre et apparaît', () => {
    const dir = setup('derive', {
      'actions.yaml': 'drift:\n  - { dir: consignes, glob: "**/*.md" }\nactions:\n  - { id: a, label: A, runner: claude, prompt_file: consignes/a.md }\n',
      'consignes/a.md': 'x',
      'consignes/sous/.garde': '',
    });
    // L'horloge du test est figée : la règle des 2 s ne joue pas, seul le mtime du dossier signale la création. Sous
    // Windows, ce mtime a la résolution de l'horloge système : créé dans le même tic que l'écriture, il resterait égal
    // (#32). On le recule d'une minute pour que l'écriture le change à coup sûr.
    const past = new Date(Date.now() - 60_000);
    utimesSync(path.join(dir, 'consignes', 'sous'), past, past);
    const { registry } = live(dir);
    const first = registry.current();
    assert.deepEqual(first.undeclared, []);
    assert.equal(first.driftIncomplete, false);
    writeFileSync(path.join(dir, 'consignes', 'sous', 'nouvelle.md'), 'x');
    const second = registry.current();
    assert.deepEqual(second.undeclared.map((entry) => entry.relative), ['sous/nouvelle.md']);
    assert.equal(second.version, first.version + 1);
  });
});

describe('LiveRegistry : fournit (ADR-0030)', () => {
  it('ajouter puis retirer fournit change la version ; l’action reste la même', () => {
    const plain = 'actions:\n  - { id: a, label: A, runner: claude, prompt: P }\n';
    const dir = setup('fournit', { 'actions.yaml': plain });
    const { registry } = live(dir);
    const v1 = registry.current().version;
    write(path.join(dir, 'actions.yaml'), 'actions:\n  - { id: a, label: A, runner: claude, prompt: P, fournit: todo }\n', new Date('2026-02-01T00:00:00Z'));
    const withTodo = registry.current();
    assert.ok(withTodo.version > v1, 'fournit ajouté : nouvelle version');
    assert.equal(withTodo.registry.actions[0].runner === 'claude' && withTodo.registry.actions[0].provides, 'todo');
    write(path.join(dir, 'actions.yaml'), plain, new Date('2026-03-01T00:00:00Z'));
    assert.ok(registry.current().version > withTodo.version, 'fournit retiré : nouvelle version');
  });
});
