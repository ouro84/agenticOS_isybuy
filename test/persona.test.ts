import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  checkLine, countLines, defaultPersonaFile, DEFAULT_SETTINGS, LivePersona, MAX_LINE_LENGTH, MAX_PERSONA_BYTES, MIN_BANK_LINES,
  parsePersona, PERSONA_EVENTS, personaProbe, sanitizeLine,
} from '../src/server/persona.ts';
import type { PersonaEventName, PersonaIssue } from '../src/server/persona.ts';

const repoPersona = path.join(import.meta.dirname, '..', 'persona.yaml');
const roots: string[] = [];

after(() => {
  for (const root of roots) {
    try {
      rmSync(root, { recursive: true, force: true });
    } catch {
      // EBUSY et consorts ignorés (Windows).
    }
  }
});

function tempFile(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'agenticos-persona-'));
  roots.push(dir);
  return path.join(dir, 'persona.yaml');
}

/** Écrit avec un mtime ancien et distinct : la signature change, la règle des 2 s ne joue pas. */
function writeAt(file: string, content: string, at: number): void {
  writeFileSync(file, content);
  const when = new Date(Date.UTC(2026, 0, 1) + at);
  utimesSync(file, when, when);
}

/** Banque de `n` répliques numérotées, au format liste YAML indentée sous `jarvis:` ou `glados:`. */
const bank = (text: string, n = 5) => Array.from({ length: n }, (_, k) => `      - "${text} ${k + 1}"`).join('\n');

const VALID = `version: 1
nom: iZy
reglages:
  part_glados: 0.5
evenements:
  run_ok:
    jarvis:
${bank('{action} : terminé en {duree}.')}
  run_panne:
    jarvis:
${bank('{action} en panne : {cause}')}
    glados:
${bank('Panne de {action}, quelle surprise.')}
    part_glados: 0.2
`;

const errors = (issues: PersonaIssue[]) => issues.filter((issue) => issue.level === 'error');
const warnings = (issues: PersonaIssue[]) => issues.filter((issue) => issue.level === 'warning');

describe('parsePersona — fichier valide', () => {
  it('charge événements, banques, réglages et part_glados, sans aucune remarque', () => {
    const { data, issues } = parsePersona(VALID, 'persona.yaml');
    assert.deepEqual(issues, []);
    assert.ok(data);
    assert.equal(data.nom, 'iZy');
    assert.deepEqual(data.reglages, { ...DEFAULT_SETTINGS, part_glados: 0.5 });
    assert.equal(data.evenements.run_ok?.jarvis.length, 5);
    assert.equal(data.evenements.run_ok?.jarvis[0], '{action} : terminé en {duree}. 1');
    assert.equal(data.evenements.run_panne?.glados?.length, 5);
    assert.equal(data.evenements.run_panne?.part_glados, 0.2);
    assert.equal(countLines(data), 15);
  });

  it('BOM, tabulations, contrôles et bidi retirés ; réplique nettoyée gardée', () => {
    const text = `\uFEFFversion: 1\nevenements:\n  inbox_zero:\n    jarvis:\n      - "\\tBoîte\\u0007 vide\\u202E."\n${bank('Lu', 4)}\n`;
    const { data, issues } = parsePersona(text, 'p.yaml');
    assert.deepEqual(errors(issues), []);
    assert.equal(data?.evenements.inbox_zero?.jarvis[0], 'Boîte vide.');
    assert.equal(sanitizeLine(' \u200Fa\u0085b\u2066 '), 'ab');
  });
});

describe('parsePersona — rejets (une réplique écartée, les autres restent)', () => {
  /** La réplique testée est toujours à la ligne 5, suivie de cinq répliques valides. */
  const withLine = (event: string, line: string) => `version: 1\nevenements:\n  ${event}:\n    jarvis:\n      - ${line}\n${bank('Ligne', 5)}\n`;

  it('variable inconnue : erreur à la ligne de la réplique, réplique écartée', () => {
    const { data, issues } = parsePersona(withLine('run_lance', '"{action} parti en {duree}."'), 'p.yaml');
    assert.equal(data?.evenements.run_lance?.jarvis.length, 5);
    const [issue] = errors(issues);
    assert.equal(issue?.line, 5);
    assert.equal(issue?.field, 'evenements.run_lance.jarvis');
    assert.match(issue!.message, /variable inconnue \{duree\}.*\{action\}/);
  });

  it('variable sur un événement sans variable, variable avec espaces, accolade orpheline', () => {
    assert.match(checkLine('Boîte vide, {n}.', []) ?? '', /variable inconnue \{n\} \(connues : aucune\)/);
    assert.match(checkLine('{ action } lancé', ['action']) ?? '', /variable inconnue/);
    assert.equal(checkLine('Lancé : {action', ['action']), 'accolade orpheline');
    assert.equal(checkLine('{action} : lancé.', ['action']), null);
  });

  it('plafond de longueur : 280 caractères passent, 281 non', () => {
    const ok = 'a'.repeat(MAX_LINE_LENGTH);
    assert.equal(checkLine(ok, []), null);
    const { data, issues } = parsePersona(withLine('inbox_zero', `"${ok}b"`), 'p.yaml');
    assert.equal(data?.evenements.inbox_zero?.jarvis.length, 5);
    assert.match(errors(issues)[0]!.message, /trop longue \(281 caractères, 280 au plus\)/);
  });

  it('réplique vide, non textuelle, sur plusieurs lignes', () => {
    for (const line of ['""', '"  \\u200E "', '42', '{ a: 1 }', '"une\\nautre"']) {
      const { data, issues } = parsePersona(withLine('inbox_zero', line), 'p.yaml');
      assert.equal(data?.evenements.inbox_zero?.jarvis.length, 5, line);
      assert.equal(errors(issues).length, 1, line);
      assert.equal(errors(issues)[0]!.line, 5, line);
    }
  });

  it('doublon écarté avec un avertissement ; banque trop courte : avertissement seulement', () => {
    const text = `version: 1\nevenements:\n  inbox_zero:\n    jarvis:\n      - "Vide."\n      - "vide."\n      - "Lu."\n`;
    const { data, issues } = parsePersona(text, 'p.yaml');
    assert.deepEqual(data?.evenements.inbox_zero?.jarvis, ['Vide.', 'Lu.']);
    assert.deepEqual(errors(issues), []);
    assert.deepEqual(warnings(issues).map((issue) => issue.line), [6, 5]);
    assert.match(warnings(issues)[1]!.message, new RegExp(`${MIN_BANK_LINES} au moins`));
  });

  it('événement inconnu, glados interdite, jarvis absente, champs et réglages inconnus', () => {
    const text = `version: 1
couleur: laiton
reglages:
  part_glados: 2
  humeur: 3
evenements:
  run_explose:
    jarvis:
${bank('Boum')}
  inbox_zero:
    jarvis:
${bank('Vide')}
    glados:
${bank('Vide, enfin')}
    ton: sec
  lien_coupe:
    glados:
${bank('Silence')}
`;
    const { data, issues } = parsePersona(text, 'p.yaml');
    assert.ok(data);
    assert.deepEqual(Object.keys(data.evenements), ['inbox_zero']);
    assert.equal(data.evenements.inbox_zero?.glados, undefined);
    assert.equal(data.reglages.part_glados, DEFAULT_SETTINGS.part_glados);
    const fields = (list: PersonaIssue[]) => list.map((issue) => issue.field).sort();
    assert.deepEqual(fields(errors(issues)), [
      'evenements.inbox_zero.glados', 'evenements.lien_coupe.jarvis', 'evenements.run_explose', 'reglages.part_glados',
    ]);
    assert.deepEqual(fields(warnings(issues)), ['couleur', 'evenements.inbox_zero.ton', 'reglages.humeur']);
  });
});

describe('parsePersona — fichier inutilisable en entier', () => {
  for (const [label, text] of [
    ['YAML cassé', 'version: 1\nevenements: [\n'],
    ['clé en double', 'version: 1\nversion: 1\n'],
    ['version absente', 'evenements: {}\n'],
    ['version inconnue', 'version: 2\nevenements: {}\n'],
    ['pas un objet', '- a\n- b\n'],
    ['vide', ''],
  ] as const) {
    it(label, () => {
      const { data, issues } = parsePersona(text, 'p.yaml');
      assert.equal(data, null);
      assert.ok(errors(issues).length > 0);
    });
  }

  it('plus de 64 Ko', () => {
    const { data, issues } = parsePersona(`version: 1\n# ${'x'.repeat(MAX_PERSONA_BYTES)}\n`, 'p.yaml');
    assert.equal(data, null);
    assert.match(issues[0]!.message, /trop gros/);
  });
});

describe('LivePersona — relecture par signature, dernière version valide', () => {
  it('fichier absent au démarrage : evenements vides, erreur exposée, puis chargé à sa création', () => {
    const file = tempFile();
    const live = new LivePersona(file);
    const empty = live.payload();
    assert.deepEqual(empty.evenements, {});
    assert.equal(empty.version, 1);
    assert.equal(empty.nom, 'iZy');
    assert.match(empty.erreurs[0]!.message, /introuvable/);
    assert.match(live.healthErrors()[0]!.message, /persona\.yaml:0 — persona introuvable/);

    writeAt(file, VALID, 0);
    const loaded = live.payload();
    assert.equal(loaded.evenements.run_ok?.jarvis.length, 5);
    assert.deepEqual(loaded.erreurs, []);
    assert.deepEqual(live.healthErrors(), []);
    assert.notEqual(loaded.empreinte, empty.empreinte);
  });

  it('YAML cassé après un chargement réussi : version précédente servie, erreur dans health ; réparé : nouvelle version', () => {
    const file = tempFile();
    writeAt(file, VALID, 0);
    const live = new LivePersona(file);
    const first = live.current();
    assert.equal(first.stale, false);

    writeAt(file, 'version: 1\nevenements: [\n', 1_000);
    const broken = live.current();
    assert.equal(broken.stale, true);
    assert.equal(broken.fingerprint, first.fingerprint);
    assert.equal(broken.version, first.version);
    assert.equal(broken.data.evenements.run_ok?.jarvis.length, 5);
    assert.ok(broken.issues.some((issue) => issue.level === 'warning' && /dernière version valide/.test(issue.message)));
    assert.ok(live.healthErrors().some((error) => error.id.startsWith('persona:') && /YAML invalide/.test(error.message)));

    unlinkSync(file);
    assert.equal(live.current().data.evenements.run_ok?.jarvis.length, 5, 'fichier supprimé : toujours la dernière version');

    writeAt(file, VALID.replace('terminé en', 'fini en'), 2_000);
    const repaired = live.current();
    assert.equal(repaired.stale, false);
    assert.notEqual(repaired.fingerprint, first.fingerprint);
    assert.equal(repaired.version, first.version + 1);
    assert.deepEqual(live.healthErrors(), []);
  });

  it('signature inchangée : aucune relecture ; mtime récent : relu à chaque appel', () => {
    const file = tempFile();
    writeAt(file, VALID, 0);
    let reads = 0;
    const live = new LivePersona(file, { read: (target) => (reads++, readFileSync(target, 'utf8')) });
    live.current();
    live.current();
    live.payload();
    assert.equal(reads, 1);

    writeFileSync(file, VALID);
    live.current();
    live.current();
    assert.equal(reads, 3, 'fichier modifié à l’instant : relu tant que son mtime est frais');
  });

  it('lecture qui lève (EBUSY) : erreur, puis relue au prochain appel', () => {
    const file = tempFile();
    writeAt(file, VALID, 0);
    let busy = true;
    const live = new LivePersona(file, {
      read: (target) => {
        if (busy) throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' });
        return readFileSync(target, 'utf8');
      },
    });
    assert.match(live.payload().erreurs[0]!.message, /EBUSY/);
    busy = false;
    assert.equal(live.payload().evenements.run_ok?.jarvis.length, 5);
  });

  it('personaProbe : muet au premier appel, vrai une fois par changement de version servie', () => {
    const file = tempFile();
    writeAt(file, VALID, 0);
    const live = new LivePersona(file);
    const probe = personaProbe(live);
    assert.equal(probe(), false);
    assert.equal(probe(), false);
    writeAt(file, VALID.replace('quelle surprise', 'sans surprise'), 1_000);
    assert.equal(probe(), true);
    assert.equal(probe(), false);
    writeAt(file, 'version: 3\n', 2_000);
    assert.equal(probe(), false, 'fichier invalide : la version servie ne change pas');
  });

  it('AGENTICOS_PERSONA_FILE remplace le chemin par défaut', () => {
    const previous = process.env.AGENTICOS_PERSONA_FILE;
    try {
      process.env.AGENTICOS_PERSONA_FILE = 'ailleurs/persona.yaml';
      assert.equal(defaultPersonaFile(), path.resolve('ailleurs/persona.yaml'));
      delete process.env.AGENTICOS_PERSONA_FILE;
      assert.equal(defaultPersonaFile(), path.resolve(repoPersona));
    } finally {
      if (previous === undefined) delete process.env.AGENTICOS_PERSONA_FILE;
      else process.env.AGENTICOS_PERSONA_FILE = previous;
    }
  });
});

describe('persona.yaml du dépôt', () => {
  const { data, issues } = parsePersona(readFileSync(repoPersona, 'utf8'), repoPersona);
  /** Variables qui peuvent manquer au tirage (coût inconnu, pas de cause) : il faut assez de répliques sans elles. */
  const OPTIONAL_VARS = ['{cout}', '{cause}'];

  it('valide, sans erreur ni avertissement', () => {
    assert.deepEqual(issues, []);
    assert.ok(data);
  });

  it('complet : chaque événement du schéma, jarvis partout, glados exactement là où le plan la prévoit', () => {
    assert.deepEqual(Object.keys(data!.evenements).sort(), Object.keys(PERSONA_EVENTS).sort());
    for (const [name, spec] of Object.entries(PERSONA_EVENTS)) {
      const banks = data!.evenements[name as PersonaEventName]!;
      assert.ok(banks.jarvis.length >= MIN_BANK_LINES, `${name}.jarvis : ${banks.jarvis.length}`);
      if (spec.glados) assert.ok((banks.glados?.length ?? 0) >= MIN_BANK_LINES, `${name}.glados`);
      else assert.equal(banks.glados, undefined, `${name} n'a pas de banque glados`);
    }
  });

  it('sans doublon, au moins 5 répliques par banque sans variable facultative', () => {
    const all = new Set<string>();
    for (const [name, banks] of Object.entries(data!.evenements)) {
      for (const [bankName, lines] of Object.entries({ jarvis: banks!.jarvis, glados: banks!.glados ?? [] })) {
        if (lines.length === 0) continue;
        const robust = lines.filter((line) => !OPTIONAL_VARS.some((variable) => line.includes(variable)));
        assert.ok(robust.length >= MIN_BANK_LINES, `${name}.${bankName} : ${robust.length} répliques sans {cout} ni {cause}`);
        for (const line of lines) {
          const key = line.toLocaleLowerCase('fr');
          assert.ok(!all.has(key), `doublon : ${line}`);
          all.add(key);
        }
      }
    }
  });

  it('règles d’écriture : 18 mots au plus, ni point d’exclamation, ni tiret cadratin, ni émoji', () => {
    for (const banks of Object.values(data!.evenements)) {
      for (const line of [...banks!.jarvis, ...(banks!.glados ?? [])]) {
        const words = line.replace(/[«»:,.?;]/g, ' ').split(/\s+/).filter(Boolean).length;
        assert.ok(words <= 18, `${words} mots : ${line}`);
        assert.doesNotMatch(line, /[!—]/u, line);
        assert.doesNotMatch(line, /\p{Extended_Pictographic}/u, line);
        assert.doesNotMatch(line, /\b(IA|intelligence artificielle|modèle de langage|je suis là pour vous aider)\b/iu, line);
      }
    }
  });
});
