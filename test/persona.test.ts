import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  addressPersona, checkLine, countLines, defaultPersonaFile, DEFAULT_SETTINGS, LivePersona, MAX_LINE_LENGTH, MAX_PERSONA_BYTES, MIN_BANK_LINES,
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

/** Banque de `n` répliques numérotées, indentée de `indent` espaces (sous `noel.jarvis:` : 8). */
const bankAt = (text: string, n: number, indent: number) => Array.from({ length: n }, (_, k) => `${' '.repeat(indent)}- "${text} ${k + 1}"`).join('\n');

/** `run_ok` avec sa banque `noel` (jarvis et glados) ; `extra` s'ajoute dans le bloc `noel`. */
const withNoel = (noelBody: string, event = 'run_ok', jarvis = bank('{action} : terminé en {duree}.')) => `version: 1
evenements:
  ${event}:
    jarvis:
${jarvis}
    noel:
${noelBody}
`;
const NOEL_BANKS = `      jarvis:
${bankAt('{action} : terminé, et la maison sent bon', 5, 8)}
      glados:
${bankAt('{action} est fini, vos guirlandes peuvent attendre', 5, 8)}`;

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

const NOEL_EVENTS = ['run_ok', 'lot_termine', 'inbox_zero', 'debut_journee', 'debut_journee_vide'];

describe('parsePersona — banque noel et part_noel (ADR-0035)', () => {
  it('le schéma n’accepte noel que sur les cinq événements joyeux', () => {
    const accepted = Object.entries(PERSONA_EVENTS).filter(([, spec]) => spec.noel).map(([name]) => name);
    assert.deepEqual(accepted.sort(), [...NOEL_EVENTS].sort());
  });

  it('noel valide : jarvis et glados chargés, aucune remarque, comptées par countLines', () => {
    const { data, issues } = parsePersona(withNoel(NOEL_BANKS), 'p.yaml');
    assert.deepEqual(issues, []);
    const banks = data?.evenements.run_ok;
    assert.equal(banks?.jarvis.length, 5);
    assert.equal(banks?.noel?.jarvis.length, 5);
    assert.equal(banks?.noel?.glados?.length, 5);
    assert.equal(banks?.noel?.jarvis[0], '{action} : terminé, et la maison sent bon 1');
    assert.equal(countLines(data!), 15);
  });

  it('noel avec jarvis seule : glados absente, sans remarque', () => {
    const { data, issues } = parsePersona(withNoel(`      jarvis:\n${bankAt('Lu', 5, 8)}`, 'inbox_zero', bank('Vide')), 'p.yaml');
    assert.deepEqual(issues, []);
    assert.equal(data?.evenements.inbox_zero?.noel?.glados, undefined);
    assert.equal(data?.evenements.inbox_zero?.noel?.jarvis.length, 5);
  });

  it('noel sur un événement qui n’en a pas : erreur, l’événement garde ses banques', () => {
    const text = `version: 1
evenements:
  run_panne:
    jarvis:
${bank('{action} en panne : {cause}')}
    glados:
${bank('Panne de {action}.')}
    noel:
${NOEL_BANKS}
`;
    const { data, issues } = parsePersona(text, 'p.yaml');
    assert.deepEqual(errors(issues).map((issue) => issue.field), ['evenements.run_panne.noel']);
    assert.match(errors(issues)[0]!.message, /pas de banque noel pour cet événement, ignorée/);
    assert.equal(data?.evenements.run_panne?.jarvis.length, 5);
    assert.equal(data?.evenements.run_panne?.glados?.length, 5);
    assert.equal(data?.evenements.run_panne?.noel, undefined);
  });

  it('noel refusé sur chacun des treize événements qui ne le prévoient pas', () => {
    for (const [name, spec] of Object.entries(PERSONA_EVENTS)) {
      if (spec.noel) continue;
      const vars = spec.vars.length > 0 ? spec.vars.map((v) => `{${v}}`).join(' ') : 'Rien';
      const text = withNoel(`      jarvis:\n${bankAt(vars, 5, 8)}`, name, bank(vars));
      const { data, issues } = parsePersona(text, 'p.yaml');
      assert.equal(data?.evenements[name as PersonaEventName]?.noel, undefined, name);
      assert.ok(errors(issues).some((issue) => issue.field === `evenements.${name}.noel`), name);
    }
  });

  it('noel qui n’est pas un objet : erreur, ignoré, le reste de l’événement est gardé', () => {
    for (const body of ['    noel: oui', '    noel:\n      - "Joyeux"', '    noel: ~']) {
      const text = `version: 1\nevenements:\n  run_ok:\n    jarvis:\n${bank('{action} : fini.')}\n${body}\n`;
      const { data, issues } = parsePersona(text, 'p.yaml');
      assert.equal(data?.evenements.run_ok?.jarvis.length, 5, body);
      assert.equal(data?.evenements.run_ok?.noel, undefined, body);
      const [issue] = errors(issues);
      assert.equal(issue?.field, 'evenements.run_ok.noel', body);
      assert.match(issue!.message, /doit être un objet avec une banque jarvis/, body);
    }
  });

  it('noel sans jarvis ou sans réplique valide : erreur, banque noel ignorée, glados aussi', () => {
    for (const body of [`      glados:\n${bankAt('Sec', 5, 8)}`, `      jarvis: []\n      glados:\n${bankAt('Sec', 5, 8)}`, `      jarvis:\n        - "{inconnue}"\n      glados:\n${bankAt('Sec', 5, 8)}`]) {
      const { data, issues } = parsePersona(withNoel(body), 'p.yaml');
      assert.equal(data?.evenements.run_ok?.jarvis.length, 5, body);
      assert.equal(data?.evenements.run_ok?.noel, undefined, body);
      assert.ok(errors(issues).some((issue) => issue.field === 'evenements.run_ok.noel.jarvis' && /aucune réplique jarvis valide : banque noel ignorée/.test(issue.message)), body);
    }
  });

  it('clé inconnue dans noel : avertissement, banques gardées', () => {
    const { data, issues } = parsePersona(withNoel(`${NOEL_BANKS}\n      part_glados: 0.5`), 'p.yaml');
    assert.deepEqual(errors(issues), []);
    assert.deepEqual(warnings(issues).map((issue) => [issue.field, issue.message]), [['evenements.run_ok.noel.part_glados', 'champ inconnu, ignoré']]);
    assert.equal(data?.evenements.run_ok?.noel?.jarvis.length, 5);
  });

  it('variable hors de l’événement dans noel : réplique écartée à sa ligne, les autres restent', () => {
    const text = withNoel(`      jarvis:\n        - "{action} fini"\n${bankAt('Lu', 5, 8)}\n      glados:\n        - "{n} reste"\n${bankAt('Sec', 5, 8)}`, 'inbox_zero', bank('Vide'));
    const { data, issues } = parsePersona(text, 'p.yaml');
    assert.equal(data?.evenements.inbox_zero?.noel?.jarvis.length, 5);
    assert.equal(data?.evenements.inbox_zero?.noel?.glados?.length, 5);
    assert.deepEqual(errors(issues).map((issue) => issue.field), ['evenements.inbox_zero.noel.jarvis', 'evenements.inbox_zero.noel.glados']);
    assert.match(errors(issues)[0]!.message, /variable inconnue \{action\} \(connues : aucune\)/);
    assert.equal(errors(issues)[0]!.line, 12);
  });

  it('variables de l’événement permises dans noel (run_ok : action, duree, cout)', () => {
    const body = `      jarvis:\n        - "{action} en {duree}, pour {cout}"\n${bankAt('Lu', 4, 8)}`;
    const { data, issues } = parsePersona(withNoel(body), 'p.yaml');
    assert.deepEqual(issues, []);
    assert.equal(data?.evenements.run_ok?.noel?.jarvis[0], '{action} en {duree}, pour {cout}');
  });

  it('doublon dans noel : écarté avec un avertissement ; banque trop courte : avertissement', () => {
    const body = `      jarvis:\n        - "Vide."\n        - "vide."\n        - "Lu."\n      glados:\n${bankAt('Sec', 5, 8)}`;
    const { data, issues } = parsePersona(withNoel(body, 'inbox_zero', bank('Vide')), 'p.yaml');
    assert.deepEqual(data?.evenements.inbox_zero?.noel?.jarvis, ['Vide.', 'Lu.']);
    assert.deepEqual(errors(issues), []);
    const fields = warnings(issues).map((issue) => issue.field);
    assert.deepEqual(fields, ['evenements.inbox_zero.noel.jarvis', 'evenements.inbox_zero.noel.jarvis']);
    assert.match(warnings(issues)[0]!.message, /en double/);
    assert.match(warnings(issues)[1]!.message, new RegExp(`${MIN_BANK_LINES} au moins`));
  });

  it('noel.glados qui n’est pas une liste : erreur, jarvis de noel gardée', () => {
    const { data, issues } = parsePersona(withNoel(`      jarvis:\n${bankAt('Lu', 5, 8)}\n      glados: sec`), 'p.yaml');
    assert.deepEqual(errors(issues).map((issue) => issue.field), ['evenements.run_ok.noel.glados']);
    assert.equal(data?.evenements.run_ok?.noel?.jarvis.length, 5);
    assert.equal(data?.evenements.run_ok?.noel?.glados, undefined);
  });

  it('même texte dans la banque ordinaire et dans noel : pas un doublon du schéma (chaque banque a sa liste)', () => {
    const same = bank('{action} : terminé.');
    const noel = `      jarvis:
${bankAt('{action} : terminé.', 5, 8)}`;
    assert.deepEqual(parsePersona(withNoel(noel, 'run_ok', same), 'p.yaml').issues, []);
  });

  it('part_noel : 0,4, 0 et 1 chargés ; 1,5, -0,1 et texte refusés (0,4 par défaut)', () => {
    assert.equal(DEFAULT_SETTINGS.part_noel, 0.4);
    const read = (value: string) => parsePersona(`version: 1\nreglages:\n  part_noel: ${value}\nevenements:\n  inbox_zero:\n    jarvis:\n${bank('Vide')}\n`, 'p.yaml');
    for (const value of ['0.4', '0', '1']) {
      const { data, issues } = read(value);
      assert.deepEqual(issues, [], value);
      assert.equal(data?.reglages.part_noel, Number(value));
    }
    for (const value of ['1.5', '-0.1', '"beaucoup"']) {
      const { data, issues } = read(value);
      assert.equal(data?.reglages.part_noel, 0.4, value);
      assert.deepEqual(errors(issues).map((issue) => issue.field), ['reglages.part_noel'], value);
    }
  });

  it('sans part_noel : 0,4 par défaut', () => {
    assert.equal(parsePersona(VALID, 'p.yaml').data?.reglages.part_noel, 0.4);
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
  const OPTIONAL_VARS = ['{cout}', '{cause}', '{prenom}'];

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

  /** Banques ordinaires et de saison d'un événement : [nom, lignes]. */
  const ordinaryBanksOf = (name: string, banks: NonNullable<typeof data>['evenements'][PersonaEventName] & object): [string, string[]][] => [
    [`${name}.jarvis`, banks.jarvis],
    [`${name}.glados`, banks.glados ?? []],
    [`${name}.noel.jarvis`, banks.noel?.jarvis ?? []],
    [`${name}.noel.glados`, banks.noel?.glados ?? []],
  ];
  /** Banques des sous-blocs de ton (ADR-0048) : [nom, lignes]. */
  const toneBanksOf = (name: string, banks: NonNullable<typeof data>['evenements'][PersonaEventName] & object): [string, string[]][] => [
    [`${name}.confiant.jarvis`, banks.confiant?.jarvis ?? []],
    [`${name}.confiant.glados`, banks.confiant?.glados ?? []],
    [`${name}.prudent.jarvis`, banks.prudent?.jarvis ?? []],
    [`${name}.prudent.glados`, banks.prudent?.glados ?? []],
  ];
  /** Toutes les banques de répliques d'un événement, noel et tons compris. */
  const banksOf = (name: string, banks: NonNullable<typeof data>['evenements'][PersonaEventName] & object): [string, string[]][] => [
    ...ordinaryBanksOf(name, banks),
    ...toneBanksOf(name, banks),
  ];

  it('noel : exactement sur les cinq événements joyeux, jarvis et glados de 5 répliques au moins, part_noel à 0,4', () => {
    assert.equal(data!.reglages.part_noel, 0.4);
    const withNoelBank = Object.entries(data!.evenements).filter(([, banks]) => banks!.noel).map(([name]) => name);
    assert.deepEqual(withNoelBank.sort(), [...NOEL_EVENTS].sort());
    for (const name of NOEL_EVENTS) {
      const noel = data!.evenements[name as PersonaEventName]!.noel!;
      assert.ok(noel.jarvis.length >= MIN_BANK_LINES, `${name}.noel.jarvis : ${noel.jarvis.length}`);
      assert.ok((noel.glados?.length ?? 0) >= MIN_BANK_LINES, `${name}.noel.glados : ${noel.glados?.length ?? 0}`);
    }
  });

  it('noel : aucune {cout} ni {cause} (répliques toujours tirables), 56 répliques au total', () => {
    let total = 0;
    for (const name of NOEL_EVENTS) {
      const noel = data!.evenements[name as PersonaEventName]!.noel!;
      for (const line of [...noel.jarvis, ...(noel.glados ?? [])]) {
        total += 1;
        // {prenom} y est permise (#224) : sans nom réglé, la banque garde 5 répliques (test suivant).
        for (const variable of ['{cout}', '{cause}']) assert.ok(!line.includes(variable), `${name} : ${line}`);
      }
    }
    assert.equal(total, 56);
  });

  it('sans doublon (noel et tons compris), au moins 5 répliques par banque ordinaire sans variable facultative', () => {
    const all = new Set<string>();
    for (const [name, banks] of Object.entries(data!.evenements)) {
      // {resume} est facultative sur les fins de run (run sans phrase), toujours présente sur lot_termine.
      const optional = RESUME_EVENTS.includes(name) ? [...OPTIONAL_VARS, '{resume}'] : OPTIONAL_VARS;
      const ordinary = new Set(ordinaryBanksOf(name, banks!).map(([label]) => label));
      for (const [label, lines] of banksOf(name, banks!)) {
        if (lines.length === 0) continue;
        const robust = lines.filter((line) => !optional.some((variable) => line.includes(variable)));
        // Un sous-bloc de ton sans réplique tirable retombe sur le tirage neutre : une seule suffit.
        const floor = ordinary.has(label) ? MIN_BANK_LINES : 1;
        assert.ok(robust.length >= floor, `${label} : ${robust.length} répliques sans ${optional.join(' ni ')}`);
        for (const line of lines) {
          const key = line.toLocaleLowerCase('fr');
          assert.ok(!all.has(key), `doublon : ${line}`);
          all.add(key);
        }
      }
    }
  });

  it('tons (ADR-0048) : confiant et prudent sur les sept événements, jarvis et glados de 5 répliques au moins', () => {
    for (const [name, banks] of Object.entries(data!.evenements)) {
      const labels = toneBanksOf(name, banks!).filter(([, lines]) => lines.length > 0).map(([label]) => label);
      if (!TONE_EVENTS.includes(name)) {
        assert.deepEqual(labels, [], `${name} n'a pas de sous-bloc de ton`);
        continue;
      }
      for (const [label, lines] of toneBanksOf(name, banks!)) assert.ok(lines.length >= MIN_BANK_LINES, `${label} : ${lines.length}`);
    }
  });

  it('{resume} (ADR-0048) : en fin de réplique, et dans chaque banque d’une fin de run qui affiche la phrase', () => {
    for (const [name, banks] of Object.entries(data!.evenements)) {
      for (const [label, lines] of banksOf(name, banks!)) {
        for (const line of lines.filter((l) => l.includes('{resume}') && name !== 'lot_termine')) {
          assert.ok(line.endsWith('{resume}'), `${label} : ${line}`);
        }
        // Une banque de fin de run sans {resume} n'afficherait jamais la phrase de l'agent quand elle est tirée.
        if (RESUME_EVENTS.includes(name) && lines.length > 0) {
          assert.ok(lines.some((l) => l.includes('{resume}')), `${label} sans {resume}`);
        }
      }
    }
  });

  it('règles d’écriture (noel et tons compris) : 18 mots au plus, ni point d’exclamation, ni tiret cadratin, ni émoji', () => {
    for (const [name, banks] of Object.entries(data!.evenements)) {
      for (const [label, lines] of banksOf(name, banks!)) {
        for (const line of lines) {
          const words = line.replace(/[«»:,.?;]/g, ' ').split(/\s+/).filter(Boolean).length;
          assert.ok(words <= 18, `${label} : ${words} mots : ${line}`);
          assert.doesNotMatch(line, /[!—]/u, line);
          assert.doesNotMatch(line, /\p{Extended_Pictographic}/u, line);
          assert.doesNotMatch(line, /\b(IA|intelligence artificielle|modèle de langage|je suis là pour vous aider)\b/iu, line);
        }
      }
    }
  });
});

const TONE_EVENTS = ['run_ok', 'run_partiel', 'run_panne', 'run_a_valider', 'run_a_repondre', 'debut_journee', 'inactivite'];
// Pas run_inconnu : INCONNU veut dire « pas de ligne STATUT », donc jamais de phrase lue (revue #9).
const RESUME_EVENTS = ['run_ok', 'run_partiel', 'run_panne', 'run_a_valider', 'run_a_repondre'];

/** `run_ok` avec un sous-bloc de ton `tone` (corps indenté de 6 espaces). */
const withTone = (body: string, tone = 'confiant', event = 'run_ok', jarvis = bank('{action} : terminé en {duree}.')) => `version: 1
evenements:
  ${event}:
    jarvis:
${jarvis}
    ${tone}:
${body}
`;
const TONE_BANKS = `      jarvis:
${bankAt('{action} tourne rond, {resume}', 5, 8)}
      glados:
${bankAt('Encore réussi, {action}. Je commence à m’ennuyer', 5, 8)}`;

describe('parsePersona — sous-blocs de ton et variable {resume} (ADR-0048)', () => {
  it('le schéma n’accepte les tons que sur sept événements, et {resume} sur les cinq fins de run à verdict', () => {
    const tone = Object.entries(PERSONA_EVENTS).filter(([, spec]) => spec.ton).map(([name]) => name);
    assert.deepEqual(tone.sort(), [...TONE_EVENTS].sort());
    const resume = Object.entries(PERSONA_EVENTS).filter(([name, spec]) => name !== 'lot_termine' && (spec.vars as readonly string[]).includes('resume')).map(([name]) => name);
    assert.deepEqual(resume.sort(), [...RESUME_EVENTS].sort());
  });

  it('confiant et prudent valides : jarvis et glados chargés, sans remarque, comptés par countLines', () => {
    for (const tone of ['confiant', 'prudent'] as const) {
      const { data, issues } = parsePersona(withTone(TONE_BANKS, tone), 'persona.yaml');
      assert.deepEqual(issues, [], tone);
      const banks = data?.evenements.run_ok;
      assert.equal(banks?.[tone]?.jarvis.length, 5);
      assert.equal(banks?.[tone]?.glados?.length, 5);
      assert.equal(banks?.[tone]?.jarvis[0], '{action} tourne rond, {resume} 1');
      assert.equal(countLines(data!), 15);
    }
  });

  it('glados permise dans un sous-bloc même là où l’événement n’en a pas ; jarvis seule : glados absente', () => {
    const { data, issues } = parsePersona(withTone(`      jarvis:\n${bankAt('Bonjour, {heure}', 5, 8)}`, 'prudent', 'debut_journee', bank('Il est {heure}.')), 'persona.yaml');
    assert.deepEqual(issues, []);
    assert.equal(data?.evenements.debut_journee?.prudent?.glados, undefined);
    assert.equal(data?.evenements.debut_journee?.prudent?.jarvis.length, 5);
  });

  it('sous-bloc sur un événement sans ton : erreur, l’événement garde ses banques', () => {
    const { data, issues } = parsePersona(withTone(TONE_BANKS.replaceAll('{resume}', 'x'), 'confiant', 'run_lance', bank('{action} part.')), 'persona.yaml');
    assert.deepEqual(errors(issues).map((issue) => issue.field), ['evenements.run_lance.confiant']);
    assert.match(errors(issues)[0]!.message, /pas de sous-bloc de ton pour cet événement, ignoré/);
    assert.equal(data?.evenements.run_lance?.jarvis.length, 5);
    assert.equal(data?.evenements.run_lance?.confiant, undefined);
  });

  it('sous-bloc sans jarvis valide ou qui n’est pas un objet : erreur, sous-bloc ignoré', () => {
    const noJarvis = parsePersona(withTone(`      glados:\n${bankAt('Pique', 5, 8)}`), 'persona.yaml');
    assert.deepEqual(errors(noJarvis.issues).map((issue) => issue.field), ['evenements.run_ok.confiant.jarvis']);
    assert.equal(noJarvis.data?.evenements.run_ok?.confiant, undefined);
    const list = parsePersona(withTone(`      - "a"`), 'persona.yaml');
    assert.deepEqual(errors(list.issues).map((issue) => issue.field), ['evenements.run_ok.confiant']);
    assert.equal(list.data?.evenements.run_ok?.jarvis.length, 5);
  });

  it('champ inconnu dans un sous-bloc : avertissement', () => {
    const { issues } = parsePersona(withTone(`${TONE_BANKS}\n      part_glados: 0.5`), 'persona.yaml');
    assert.deepEqual(warnings(issues).map((issue) => issue.field), ['evenements.run_ok.confiant.part_glados']);
  });

  it('{resume} écartée hors des fins de run', () => {
    const { issues } = parsePersona(`version: 1\nevenements:\n  run_lance:\n    jarvis:\n${bank('{action} part, {resume}')}\n`, 'persona.yaml');
    assert.equal(errors(issues).filter((issue) => /variable inconnue \{resume\}/.test(issue.message)).length, 5);
  });

  it('{resume} écartée sur run_inconnu : sans ligne STATUT, aucune phrase n’est lue', () => {
    const { issues } = parsePersona(`version: 1\nevenements:\n  run_inconnu:\n    jarvis:\n${bank('{action} sans verdict. {resume}')}\n`, 'persona.yaml');
    assert.equal(errors(issues).filter((issue) => /variable inconnue \{resume\}/.test(issue.message)).length, 5);
  });
});

describe('addressPersona — {prenom} résolu par le serveur (#224)', () => {
  const head = 'version: 1\nnom: iZy\nevenements:\n  debut_journee_vide:\n    jarvis:\n';
  const persona = (lines: string) => parsePersona(`${head}${lines}\n    noel:\n      jarvis:\n${lines.replace(/^/gm, '  ')}\n`, 'p.yaml');
  const lines = [bank('Bonjour', 5), '      - "Bonjour {prenom}. Rien de neuf."'].join('\n');

  it('{prenom} est permise sur debut_journee et debut_journee_vide seulement', () => {
    const allowed = Object.entries(PERSONA_EVENTS).filter(([, spec]) => (spec.vars as readonly string[]).includes('prenom')).map(([name]) => name);
    assert.deepEqual(allowed.sort(), ['debut_journee', 'debut_journee_vide']);
    const { issues } = persona(lines);
    assert.deepEqual(issues, []);
  });

  it('nom réglé : remplacé partout, banques de saison comprises', () => {
    const { data } = persona(lines);
    const out = addressPersona(data!, 'Laurent');
    assert.ok(out.evenements.debut_journee_vide!.jarvis.includes('Bonjour Laurent. Rien de neuf.'));
    assert.ok(out.evenements.debut_journee_vide!.noel!.jarvis.includes('Bonjour Laurent. Rien de neuf.'));
    assert.ok(!JSON.stringify(out).includes('{prenom}'));
  });

  it('sans nom : les répliques à {prenom} sont retirées, les autres restent', () => {
    const { data } = persona(lines);
    const out = addressPersona(data!, null);
    assert.equal(out.evenements.debut_journee_vide!.jarvis.length, 5);
    assert.equal(out.evenements.debut_journee_vide!.noel!.jarvis.length, 5);
    assert.ok(!JSON.stringify(out).includes('{prenom}'));
  });

  it('LivePersona.payload salue le nom donné par l’option operator, sans changer l’empreinte', () => {
    const file = tempFile();
    writeAt(file, `${head}${lines}\n`, 0);
    const named = new LivePersona(file, { operator: () => 'Laurent' }).payload();
    const anonymous = new LivePersona(file, { operator: () => null }).payload();
    assert.ok(named.evenements.debut_journee_vide!.jarvis.includes('Bonjour Laurent. Rien de neuf.'));
    assert.equal(anonymous.evenements.debut_journee_vide!.jarvis.length, 5);
    assert.equal(named.empreinte, anonymous.empreinte);
  });

  it('persona.yaml du dépôt : aucun prénom en dur', () => {
    assert.doesNotMatch(readFileSync(repoPersona, 'utf8'), /Arnaud/);
  });
});
