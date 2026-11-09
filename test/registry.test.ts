import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { parseDuration } from '../src/registry/duration.ts';
import { loadRegistry } from '../src/registry/load.ts';
import type { RegistryIssue } from '../src/registry/schema.ts';

const fixtures = path.join(import.meta.dirname, 'fixtures', 'registry');
const fixture = (...parts: string[]) => path.join(fixtures, ...parts);

function errorFor(errors: RegistryIssue[], field: string, fragment: string): RegistryIssue {
  const found = errors.find((issue) => issue.field === field && issue.message.includes(fragment));
  assert.ok(found, `erreur attendue sur ${field} contenant « ${fragment} », reçu :\n${JSON.stringify(errors, null, 2)}`);
  return found;
}

describe('parseDuration', () => {
  it('convertit secondes, minutes et heures', () => {
    assert.equal(parseDuration('90s'), 90_000);
    assert.equal(parseDuration('15m'), 900_000);
    assert.equal(parseDuration('1h'), 3_600_000);
  });

  it('rejette les formes illisibles', () => {
    for (const text of ['', '15', 'm', '1.5h', '0m', 'bientôt', '15 min']) assert.equal(parseDuration(text), null, text);
  });
});

describe('loadRegistry', () => {
  it('charge les includes avant les actions propres, chemins résolus par manifeste', () => {
    const registry = loadRegistry(fixture('valid', 'actions.yaml'));
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    assert.deepEqual(registry.actions.map((action) => action.id), ['audit', 'graphe', 'brief', 'lire-specs']);

    const [audit, graphe, brief, lireSpecs] = registry.actions;
    assert.equal(audit.runner, 'claude');
    assert.equal(audit.provider, 'sub');
    assert.equal(audit.cwd, fixture('valid', 'sub'));
    assert.equal(audit.runner === 'claude' && audit.promptFile, fixture('valid', 'sub', 'consigne.md'));
    assert.equal(audit.timeoutMs, 90_000);
    assert.deepEqual(audit.allowedTools, ['Read']);
    assert.deepEqual(audit.source, { file: fixture('valid', 'sub', '.agenticos', 'actions.yaml'), line: 2 });

    assert.equal(graphe.runner === 'script' && graphe.command, fixture('valid', 'sub', 'run.ps1'));
    assert.deepEqual(graphe.runner === 'script' && graphe.args, ['-Mode', '{{mode}}']);
    assert.deepEqual(graphe.params, [{ name: 'mode', type: 'string', required: false, default: 'complet' }]);

    assert.equal(brief.runner === 'cloud-trigger' && brief.triggerId, 'trig_123');

    assert.equal(lireSpecs.provider, 'AgenticOS');
    assert.equal(lireSpecs.gainMinutes, 30);
    assert.deepEqual(lireSpecs.params, [{ name: 'dossier', type: 'path', required: true }]);
  });

  it('applique les valeurs par défaut', () => {
    const registry = loadRegistry(fixture('valid', 'actions.yaml'));
    const lireSpecs = registry.actions.find((action) => action.id === 'lire-specs');
    assert.ok(lireSpecs);
    assert.equal(lireSpecs.timeoutMs, 15 * 60_000);
    assert.equal(lireSpecs.cwd, fixture('valid'));
    assert.deepEqual(lireSpecs.allowedTools, []);
    assert.deepEqual(lireSpecs.outputs, []);
  });

  it('signale chaque erreur avec fichier, ligne et champ, et garde les actions valides', () => {
    const file = fixture('invalid.yaml');
    const registry = loadRegistry(file);
    assert.deepEqual(registry.actions.map((action) => action.id), ['bonne', 'champ-en-trop']);
    for (const issue of registry.errors) assert.equal(issue.file, file);

    assert.equal(errorFor(registry.errors, 'runner', 'docker').line, 8);
    assert.equal(errorFor(registry.errors, 'id', 'requis').line, 10, 'champ absent : ligne de début de l’action');
    assert.equal(errorFor(registry.errors, 'prompt', 'exactement un').line, 13);
    assert.equal(errorFor(registry.errors, 'timeout', 'bientôt').line, 22);
    assert.equal(errorFor(registry.errors, 'prompt', '{{dossier}}').line, 26);
    assert.equal(errorFor(registry.errors, 'params.name', 'deux fois').line, 33);
    assert.equal(errorFor(registry.errors, 'params.default', 'required').line, 34);
    assert.equal(errorFor(registry.errors, 'command', 'introuvable').line, 38);

    const warning = registry.warnings.find((issue) => issue.field === 'couleur');
    assert.equal(warning?.line, 43);
  });

  it('signale un include absent sans perdre les actions du manifeste', () => {
    const registry = loadRegistry(fixture('missing-include.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id), ['seule']);
    const error = errorFor(registry.errors, 'include', 'introuvable');
    assert.equal(error.line, 2);
  });

  it('détecte un cycle d’include sans boucler', () => {
    const registry = loadRegistry(fixture('cycle-a.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id).sort(), ['a', 'b']);
    const error = errorFor(registry.errors, 'include', 'cycle');
    assert.equal(error.file, fixture('cycle-b.yaml'));
  });

  it('rejette toujours la seconde déclaration d’un id en citant la première', () => {
    const registry = loadRegistry(fixture('duplicate.yaml'));
    assert.equal(registry.actions.length, 1);
    assert.equal(registry.actions[0].label, 'Inclus', 'les includes passent avant les actions propres');
    const error = errorFor(registry.errors, 'id', 'déjà déclaré');
    assert.equal(error.file, fixture('duplicate.yaml'));
    assert.ok(error.message.includes(`${fixture('duplicate-included.yaml')}:2`));
  });

  it('invalide un fichier en erreur de syntaxe sans lever d’exception', () => {
    const registry = loadRegistry(fixture('syntax-error.yaml'));
    assert.deepEqual(registry.actions, []);
    assert.ok(registry.errors.length > 0);
    assert.ok(registry.errors.every((issue) => issue.message.startsWith('YAML invalide')));
  });

  it('signale un registre racine absent', () => {
    const registry = loadRegistry(fixture('absent.yaml'));
    assert.deepEqual(registry.actions, []);
    assert.equal(registry.errors[0].line, 0);
  });

  it('lit un manifeste UTF-8 avec BOM et CRLF en gardant les bons numéros de ligne', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-'));
    const file = path.join(dir, 'actions.yaml');
    const lines = [
      'actions:',
      '  - id: accentuee',
      '    label: Collecte du reporting hebdomadaire — équipe',
      '    runner: claude',
      '    prompt: Prépare la matière.',
      '  - id: fautive',
      '    label: Fautive',
      '    runner: claude',
      '    prompt: x',
      '    timeout: été',
    ];
    writeFileSync(file, '﻿' + lines.join('\r\n') + '\r\n', 'utf8');
    const registry = loadRegistry(file);
    assert.equal(registry.actions[0].label, 'Collecte du reporting hebdomadaire — équipe');
    assert.equal(errorFor(registry.errors, 'timeout', 'été').line, 10);
  });
});

describe('legacy_journal', () => {
  const ACTION = ['actions:', '  - id: audit', '    label: Audit', '    runner: claude', '    prompt: x'];
  const BLOCK = [
    'legacy_journal:',
    '  file: journal/_execution.log',
    '  format: agentpo-execution-log',
    '  actions: { hygiene: audit }',
    '  statuses: { OK: OK, A-COMPLETER: PARTIEL }',
  ];
  function manifest(block: string[], dir = mkdtempSync(path.join(tmpdir(), 'agenticos-legacy-'))): string {
    const file = path.join(dir, 'actions.yaml');
    writeFileSync(file, [...block, ...ACTION].join('\n') + '\n', 'utf8');
    return file;
  }

  it('bloc valide sans provider : fournisseur du manifeste, fichier résolu depuis son dossier', () => {
    const file = manifest(BLOCK);
    const registry = loadRegistry(file);
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    assert.deepEqual(registry.legacyJournals, [{
      provider: 'AgenticOS',
      file: path.join(path.dirname(file), 'journal', '_execution.log'),
      format: 'agentpo-execution-log',
      actions: { hygiene: 'audit' },
      statuses: { OK: 'OK', 'A-COMPLETER': 'PARTIEL' },
      source: { file, line: 1 },
    }]);
  });

  it('bloc valide avec provider explicite ; fournisseur par défaut = dossier parent de .agenticos', () => {
    const withProvider = loadRegistry(manifest(['legacy_journal:', '  provider: AgentPO', ...BLOCK.slice(1)]));
    assert.deepEqual(withProvider.errors, []);
    assert.equal(withProvider.legacyJournals[0].provider, 'AgentPO');

    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'agenticos-legacy-')), 'Fournisseur', '.agenticos');
    mkdirSync(dir, { recursive: true });
    const nested = loadRegistry(manifest(BLOCK, dir));
    assert.equal(nested.legacyJournals[0].provider, 'Fournisseur');
  });

  it('fichier de journal absent : pas une erreur de registre', () => {
    const registry = loadRegistry(manifest(BLOCK));
    assert.deepEqual(registry.errors, []);
  });

  it('format inconnu : erreur avec ligne, les actions restent chargées', () => {
    const registry = loadRegistry(manifest(['legacy_journal:', '  file: j.log', '  format: autre-format']));
    assert.equal(errorFor(registry.errors, 'legacy_journal.format', 'autre-format').line, 3);
    assert.deepEqual(registry.legacyJournals, []);
    assert.deepEqual(registry.actions.map((action) => action.id), ['audit']);
  });

  it('statut cible hors ADR-0005 : erreur avec ligne de la valeur', () => {
    const registry = loadRegistry(manifest([...BLOCK.slice(0, 4), '  statuses:', '    OK: OK', '    PANNE-MOTCLE: PANEN']));
    assert.equal(errorFor(registry.errors, 'legacy_journal.statuses', 'PANEN').line, 7);
    assert.deepEqual(registry.legacyJournals, []);
    assert.deepEqual(registry.actions.map((action) => action.id), ['audit']);
  });

  it('champs requis absents et types invalides : erreurs', () => {
    const registry = loadRegistry(manifest(['legacy_journal:', '  actions: [a, b]']));
    errorFor(registry.errors, 'legacy_journal.file', 'requis');
    errorFor(registry.errors, 'legacy_journal.format', 'requis');
    errorFor(registry.errors, 'legacy_journal.actions', 'objet');
    assert.deepEqual(registry.legacyJournals, []);
  });

  it('id d\'action invalide dans actions : erreur', () => {
    const registry = loadRegistry(manifest([...BLOCK.slice(0, 3), '  actions: { hygiene: Audit_Hygiene }']));
    errorFor(registry.errors, 'legacy_journal.actions', 'Audit_Hygiene');
  });

  it('clé inconnue dans le bloc : avertissement, le bloc reste valide', () => {
    const registry = loadRegistry(manifest([...BLOCK, '  inconnu: 1']));
    assert.deepEqual(registry.errors, []);
    const warning = registry.warnings.find((issue) => issue.field === 'legacy_journal.inconnu');
    assert.ok(warning);
    assert.equal(warning.message, 'champ inconnu, ignoré');
    assert.equal(warning.line, 6);
    assert.equal(registry.legacyJournals.length, 1);
  });

  it('action absente du registre : avertissement avec ligne, bloc conservé', () => {
    const registry = loadRegistry(manifest([...BLOCK.slice(0, 3), '  actions: { hygiene: audit, graphe: fantome }', BLOCK[4]]));
    assert.deepEqual(registry.errors, []);
    const warning = registry.warnings.find((issue) => issue.message.includes('fantome'));
    assert.ok(warning);
    assert.equal(warning.line, 4);
    assert.equal(registry.legacyJournals.length, 1);
  });

  it('le bloc du registre racine du projet est valide', () => {
    const registry = loadRegistry(path.join(import.meta.dirname, '..', 'actions.yaml'));
    assert.equal(registry.legacyJournals.length, 1);
    assert.equal(registry.legacyJournals[0].provider, 'AgentPO');
    assert.equal(registry.legacyJournals[0].statuses['A-COMPLETER'], 'PARTIEL');
  });
});

describe('champs url, schedule et state_of', () => {
  const issueAt = (issues: RegistryIssue[], field: string, line: number) =>
    issues.find((issue) => issue.field === field && issue.line === line);

  it('url : http(s) sans identifiants, sinon erreur de champ avec la ligne', () => {
    const registry = loadRegistry(fixture('champs', 'url.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id), ['url-ok']);
    assert.equal(registry.actions[0].url, 'https://example.com/page?x=1');
    assert.ok(issueAt(registry.errors, 'url', 12)?.message.includes('ftp:'));
    assert.ok(issueAt(registry.errors, 'url', 17)?.message.includes('identifiants'));
    assert.ok(!registry.errors.some((issue) => issue.message.includes('secret')), 'le mot de passe ne figure pas dans le message');
    assert.ok(issueAt(registry.errors, 'url', 22)?.message.includes('illisible'));
    assert.ok(issueAt(registry.errors, 'url', 27)?.message.includes('javascript:'));
    assert.equal(registry.errors.length, 4);
  });

  it('schedule : une ligne, 120 caractères au plus', () => {
    const registry = loadRegistry(fixture('champs', 'schedule.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id), ['schedule-ok', 'schedule-limite']);
    assert.equal(registry.actions[0].schedule, 'lun, mer, ven 6h52 (cloud, heure de Paris)');
    assert.equal(registry.actions[1].schedule?.length, 120);
    assert.ok(issueAt(registry.errors, 'schedule', 12)?.message.includes('une seule ligne'));
    assert.ok(issueAt(registry.errors, 'schedule', 19)?.message.includes('120'));
    assert.equal(registry.errors.length, 2);
  });

  it('state_of : cible absente, non cloud-trigger, auto-référence et cible partagée donnent un avertissement avec ligne', () => {
    const registry = loadRegistry(fixture('champs', 'state-of.yaml'));
    const byId = (id: string) => registry.actions.find((action) => action.id === id);
    assert.equal(byId('lecteur-ok')?.stateOf, 'cible-seule');
    assert.ok(issueAt(registry.warnings, 'state_of', 20)?.message.includes('fantome'));
    assert.ok(issueAt(registry.warnings, 'state_of', 25)?.message.includes('cloud-trigger'));
    assert.ok(issueAt(registry.warnings, 'state_of', 34)?.message.includes('elle-même'));
    assert.ok(issueAt(registry.warnings, 'state_of', 44)?.message.includes('plusieurs actions'));
    assert.equal(issueAt(registry.warnings, 'state_of', 11), undefined, "un seul lecteur d'une cible : rien à signaler");
    assert.equal(issueAt(registry.warnings, 'state_of', 39), undefined, "le premier lecteur n'est pas signalé seul");
    assert.equal(registry.warnings.length, 4);
    // Un id invalide est une erreur de champ : l'action n'est pas chargée.
    assert.ok(issueAt(registry.errors, 'state_of', 49));
    assert.equal(byId('lecteur-invalide'), undefined);
    assert.equal(registry.errors.length, 1);
  });

  it("state_of résolu entre manifestes : la cible peut venir d'un autre fichier", () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-stateof-'));
    writeFileSync(path.join(dir, 'cible.yaml'), 'actions:\n  - id: cible\n    label: C\n    runner: cloud-trigger\n    trigger_id: t\n', 'utf8');
    writeFileSync(path.join(dir, 'actions.yaml'), 'include: [cible.yaml]\nactions:\n  - id: lecteur\n    label: L\n    runner: claude\n    prompt: x\n    state_of: cible\n', 'utf8');
    const registry = loadRegistry(path.join(dir, 'actions.yaml'));
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
  });

  it('les trois champs sont connus : aucun avertissement « champ inconnu »', () => {
    for (const name of ['url.yaml', 'schedule.yaml', 'state-of.yaml']) {
      const registry = loadRegistry(fixture('champs', name));
      assert.ok(!registry.warnings.some((issue) => issue.message.includes('champ inconnu')), name);
    }
  });
});

describe('variable réservée {{now}}', () => {
  it('{{now}} est accepté sans paramètre déclaré, une autre variable inconnue reste refusée', () => {
    const registry = loadRegistry(fixture('champs', 'now.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id), ['now-libre', 'now-argument']);
    const unknown = errorFor(registry.errors, 'prompt', '{{autre}}');
    assert.equal(unknown.line, 22);
  });

  it('un paramètre nommé now est refusé : nom réservé', () => {
    const registry = loadRegistry(fixture('champs', 'now.yaml'));
    const issue = errorFor(registry.errors, 'params.name', 'nom réservé');
    assert.equal(issue.line, 17);
    assert.equal(registry.errors.length, 2);
  });
});

describe('noms réservés par le CLI (03-03)', () => {
  const write = (content: string) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-cli-flags-'));
    const file = path.join(dir, 'actions.yaml');
    writeFileSync(file, content, 'utf8');
    return loadRegistry(file);
  };

  it('detach et registry sont refusés comme noms de paramètre ; replay-of par le motif', () => {
    const registry = write([
      'actions:',
      '  - { id: a, label: A, runner: claude, prompt: P, params: [{ name: detach }] }',
      '  - { id: b, label: B, runner: claude, prompt: P, params: [{ name: registry }] }',
      '  - { id: c, label: C, runner: claude, prompt: P, params: [{ name: replay-of }] }',
      '  - { id: d, label: D, runner: claude, prompt: P, params: [{ name: detach_ok }] }',
    ].join('\n'));
    assert.equal(errorFor(registry.errors, 'params.name', 'nom réservé par le CLI (--detach)').line, 2);
    assert.equal(errorFor(registry.errors, 'params.name', 'nom réservé par le CLI (--registry)').line, 3);
    assert.equal(errorFor(registry.errors, 'params.name', 'lettres, chiffres et _').line, 4);
    assert.deepEqual(registry.actions.map((action) => action.id), ['d']);
  });

  it('{{registry}} dans une consigne reste une erreur ; une clé resume: est ignorée (champ inconnu)', () => {
    const registry = write([
      'actions:',
      '  - { id: a, label: A, runner: claude, prompt: "Voir {{registry}}" }',
      '  - { id: b, label: B, runner: claude, prompt: "Bonjour", resume: 0f8e2c1a-1111-4222-8333-444455556666 }',
    ].join('\n'));
    errorFor(registry.errors, 'prompt', '{{registry}}');
    const b = registry.actions.find((action) => action.id === 'b');
    assert.ok(b);
    assert.equal('resume' in b, false);
    assert.ok(registry.warnings.some((issue) => issue.field === 'resume' && issue.message.includes('champ inconnu')));
  });
});

describe('manifeste brief-matinal', () => {
  it("se charge seul sans erreur ni avertissement, avec la lecture d'état en lecture seule", () => {
    const registry = loadRegistry(path.join(import.meta.dirname, '..', 'providers', 'brief-matinal', 'actions.yaml'));
    assert.deepEqual(registry.errors, []);
    assert.deepEqual(registry.warnings, []);
    const cloud = registry.actions.find((action) => action.id === 'brief-matinal');
    assert.equal(cloud?.runner, 'cloud-trigger');
    assert.ok(cloud?.url?.startsWith('https://'));
    assert.ok(cloud?.schedule);
    const etat = registry.actions.find((action) => action.id === 'brief-etat');
    assert.equal(etat?.stateOf, 'brief-matinal');
    assert.deepEqual(etat?.allowedTools, ['ArtifactData']);
    assert.equal(etat?.model, 'haiku');
    assert.equal(etat?.timeoutMs, 120_000);
  });
});

describe('signatures, références et drift (03-04)', () => {
  const tree = (files: Record<string, string>) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-live-load-'));
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), content, 'utf8');
    }
    return dir;
  };
  const sigOf = (registry: ReturnType<typeof loadRegistry>, file: string) =>
    registry.files?.find((entry) => entry.path.toLowerCase() === file.toLowerCase())?.signature;

  it('signe racine, inclus (même introuvable), prompt_file (même introuvable) et command, avant lecture', () => {
    const dir = tree({
      'actions.yaml': 'include: [inclus.yaml, absent.yaml]\nactions:\n  - { id: a, label: A, runner: claude, prompt_file: consigne.md }\n  - { id: b, label: B, runner: claude, prompt_file: manquante.md }\n',
      'inclus.yaml': `actions:\n  - { id: s, label: S, runner: script, command: ${JSON.stringify(process.execPath)} }\n`,
      'consigne.md': 'Bonjour',
    });
    const registry = loadRegistry(path.join(dir, 'actions.yaml'));
    assert.equal(sigOf(registry, path.join(dir, 'actions.yaml'))?.state, 'file');
    assert.equal(sigOf(registry, path.join(dir, 'inclus.yaml'))?.state, 'file');
    assert.deepEqual(sigOf(registry, path.join(dir, 'absent.yaml')), { state: 'absent' });
    assert.equal(sigOf(registry, path.join(dir, 'consigne.md'))?.state, 'file');
    assert.deepEqual(sigOf(registry, path.join(dir, 'manquante.md')), { state: 'absent' });
    assert.equal(sigOf(registry, process.execPath)?.state, 'file');
    const signature = sigOf(registry, path.join(dir, 'consigne.md'));
    assert.ok(signature?.state === 'file' && signature.ino !== '' && signature.size === 7);
    assert.ok(typeof registry.statAt === 'number');
    assert.equal(registry.fileErrors, 1);
  });

  it('références : prompt_file de chaque action, valid seulement si l’action est chargée (doublon d’id compris)', () => {
    const dir = tree({
      'actions.yaml': [
        'actions:',
        '  - { id: a, label: A, runner: claude, prompt_file: ok.md }',
        '  - { id: b, label: B, runner: claude, prompt_file: casse.md }',
        '  - { id: a, label: A2, runner: claude, prompt_file: double.md }',
        '  - { id: c, label: C, runner: claude, prompt_file: absente.md }',
      ].join('\n'),
      'ok.md': 'x', 'casse.md': 'x {{inconnu}}', 'double.md': 'x',
    });
    const registry = loadRegistry(path.join(dir, 'actions.yaml'));
    const refs = Object.fromEntries((registry.promptRefs ?? []).map((ref) => [path.basename(ref.path), ref]));
    assert.equal(refs['ok.md']!.valid, true);
    assert.equal(refs['casse.md']!.valid, false);
    assert.equal(refs['double.md']!.valid, false);
    assert.equal(refs['absente.md']!.valid, false);
    assert.equal(refs['casse.md']!.source.line, 3);
  });

  it('EBUSY sur un stat ou une lecture : erreur visible, aucune exception, les autres actions restent', () => {
    const dir = tree({
      'actions.yaml': 'include: [tenu.yaml]\nactions:\n  - { id: a, label: A, runner: claude, prompt_file: p.md }\n  - { id: b, label: B, runner: claude, prompt: Bonjour }\n',
      'tenu.yaml': 'actions: []\n', 'p.md': 'x',
    });
    const busy = (target: string) => Object.assign(new Error(`EBUSY: ${target}`), { code: 'EBUSY' });
    const stat = (file: string) => {
      if (file.endsWith('tenu.yaml')) throw busy(file);
      return statSync(file, { bigint: true });
    };
    const read = (file: string) => {
      if (file.endsWith('p.md')) throw busy(file);
      return readFileSync(file, 'utf8');
    };
    const registry = loadRegistry(path.join(dir, 'actions.yaml'), { stat, read });
    assert.deepEqual(registry.actions.map((action) => action.id), ['b']);
    assert.ok(registry.errors.some((issue) => /lecture impossible de .*tenu\.yaml : EBUSY/.test(issue.message)));
    assert.ok(registry.errors.some((issue) => issue.field === 'prompt_file' && /EBUSY/.test(issue.message)));
  });

  it('drift : racine seulement, motifs et dossiers dangereux refusés sans toucher aux actions', () => {
    const dir = tree({
      'actions.yaml': [
        'include: [inclus.yaml]',
        'drift:',
        '  - { dir: consignes, glob: "**/*.md", ignore: ["_*.md"] }',
        '  - { dir: autres, glob: "../*.md" }',
        '  - { dir: autres, glob: "C:/x/*.md" }',
        '  - { dir: autres, glob: "*.md", ignore: ["/abs/*.md"] }',
        '  - { dir: "//serveur/partage", glob: "*.md" }',
        '  - { glob: "*.md" }',
        'actions:',
        '  - { id: a, label: A, runner: claude, prompt: Bonjour }',
      ].join('\n'),
      'inclus.yaml': 'drift:\n  - { dir: x, glob: "*.md" }\n',
    });
    const registry = loadRegistry(path.join(dir, 'actions.yaml'));
    assert.deepEqual(registry.actions.map((action) => action.id), ['a']);
    assert.equal(registry.drift?.length, 1);
    assert.equal(registry.drift![0]!.dir, path.join(dir, 'consignes'));
    assert.deepEqual(registry.drift![0]!.ignore, ['_*.md']);
    const fields = registry.errors.map((issue) => issue.field);
    for (const field of ['drift.1.glob', 'drift.2.glob', 'drift.3.ignore', 'drift.4.dir', 'drift.5.dir']) assert.ok(fields.includes(field), field);
    assert.ok(registry.warnings.some((issue) => issue.field === 'drift' && /hors d'actions.yaml racine/.test(issue.message)));
    const root = loadRegistry(tree({ 'actions.yaml': 'drift:\n  - { dir: "C:/", glob: "*.md" }\n' }).concat('', path.sep, 'actions.yaml'));
    assert.ok(root.errors.some((issue) => issue.field === 'drift.0.dir'));
  });
});
