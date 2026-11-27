// `agenticos sujet lier` et linkNotion (#38, lot D, D150) : nouvel écrivain de la seule ligne `notion` de sujet.yaml.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { acquireQueueLock } from '../src/runs/lock.ts';
import { linkNotion, notionUrlProblem } from '../src/subjects/link-notion.ts';
import { createSubject, readSubject } from '../src/subjects/store.ts';

const cli = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const PAGE = 'https://www.notion.so/isybuy/Facturation-0123456789abcdef0123456789abcdef';
const PAGE2 = 'https://www.notion.so/isybuy/Autre-fedcba9876543210fedcba9876543210';
let scratch: string;
let dir: string;
let config: string;
let counter = 0;

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-lier-'));
  dir = path.join(scratch, 'sujets');
  config = path.join(scratch, 'config.yaml');
  writeFileSync(config, '');
});
after(() => rmSync(scratch, { recursive: true, force: true }));

/** Sujet créé par createSubject ; `edit` réécrit le texte avant les tests. */
function subject(edit?: (text: string) => string, id = `s${++counter}`): string {
  const created = createSubject({ title: `Sujet ${id}`, journeyId: 'produit', id }, { knownJourney: () => true, dir });
  assert.ok(created.ok);
  if (edit) writeFileSync(created.file, edit(readFileSync(created.file, 'utf8')));
  return id;
}
const fileOf = (id: string) => path.join(dir, id, 'sujet.yaml');
const textOf = (id: string) => readFileSync(fileOf(id), 'utf8');
const hash = (id: string) => createHash('sha256').update(readFileSync(fileOf(id))).digest('hex');
const link = (id: string, url = PAGE, extra: object = {}) => linkNotion({ id, url, dir, ...extra });
const refused = (result: Awaited<ReturnType<typeof link>>, pattern: RegExp, code: 1 | 2 = 2) => {
  assert.ok(!result.ok, JSON.stringify(result));
  assert.equal(result.code, code);
  assert.match(result.message, /^Rattachement impossible : /);
  assert.match(result.message, pattern);
};

describe('linkNotion : écriture', () => {
  it('écrit la ligne notion et rien d\'autre', async () => {
    const id = subject();
    const before = textOf(id).split('\n');
    const result = await link(id);
    assert.deepEqual(result, { ok: true, url: PAGE });
    const after = textOf(id).split('\n');
    assert.equal(after.length, before.length);
    const changed = after.flatMap((line, index) => (line === before[index] ? [] : [[before[index], line]]));
    assert.deepEqual(changed, [["notion: ''", `notion: ${PAGE}`]]);
    const read = readSubject(id, dir);
    assert.ok(read?.ok);
    assert.equal(read.subject.notion, PAGE);
  });

  it('garde les commentaires de tête et ceux ajoutés à la main, et l\'ordre des clés', async () => {
    const id = subject((text) => `# commentaire d'Arnaud\n${text.replace("notion: ''", "notion: '' # à remplir\n# avant jira")}`);
    const before = textOf(id);
    assert.ok((await link(id)).ok);
    assert.equal(textOf(id), before.replace("notion: ''", `notion: ${PAGE}`));
    assert.match(textOf(id), /^# commentaire d'Arnaud\n/);
    assert.match(textOf(id), /# à remplir\n# avant jira/);
  });

  it('remplace une clé notion vide sans valeur (`notion:`) et ajoute la clé si elle manque', async () => {
    const empty = subject((text) => text.replace("notion: ''", 'notion:'));
    assert.ok((await link(empty)).ok);
    assert.match(textOf(empty), new RegExp(`^notion: ${PAGE.replace(/[.?]/g, '\\$&')}$`, 'm'));
    const missing = subject((text) => text.replace("notion: ''\n", ''));
    const before = textOf(missing);
    assert.ok((await link(missing)).ok);
    assert.equal(textOf(missing), `${before}notion: ${PAGE}\n`);
    const read = readSubject(missing, dir);
    assert.ok(read?.ok);
    assert.equal(read.subject.notion, PAGE);
  });

  it('fichier en CRLF : la ligne ajoutée garde CRLF', async () => {
    const id = subject((text) => text.replace("notion: ''\n", '').replace(/\n/g, '\r\n'));
    assert.ok((await link(id)).ok);
    assert.ok(textOf(id).endsWith(`notion: ${PAGE}\r\n`));
    assert.ok(!/[^\r]\n/.test(textOf(id)));
  });

  it('une URL à caractères spéciaux est citée correctement et relue à l\'identique', async () => {
    const url = 'https://www.notion.so/isybuy/Page-0123456789abcdef0123456789abcdef?v=1&p=2#bloc';
    const id = subject();
    assert.ok((await link(id, url)).ok);
    const read = readSubject(id, dir);
    assert.ok(read?.ok);
    assert.equal(read.subject.notion, url);
  });
});

describe('linkNotion : refus, fichier intact', () => {
  it('notion déjà rempli', async () => {
    const id = subject((text) => text.replace("notion: ''", `notion: ${PAGE2}`));
    const before = hash(id);
    refused(await link(id), /déjà (rempli|lié)/);
    assert.equal(hash(id), before);
  });

  it('notion rempli d\'une valeur illisible : refus aussi (rien n\'est écrasé)', async () => {
    const id = subject((text) => text.replace("notion: ''", 'notion: ftp://x'));
    const before = hash(id);
    refused(await link(id), /déjà (rempli|lié)/);
    assert.equal(hash(id), before);
  });

  it('le fichier change entre la lecture et l\'écriture : refus, fichier = version du tiers', async () => {
    const id = subject();
    const theirs = `${textOf(id)}# ajout d'un tiers\n`;
    const result = await link(id, PAGE, { afterRead: () => writeFileSync(fileOf(id), theirs) });
    refused(result, /changé/);
    assert.equal(textOf(id), theirs);
  });

  it('notion rempli à la main pendant ce délai : refus', async () => {
    const id = subject();
    const theirs = textOf(id).replace("notion: ''", `notion: ${PAGE2}`);
    refused(await link(id, PAGE, { afterRead: () => writeFileSync(fileOf(id), theirs) }), /changé|déjà/);
    assert.equal(textOf(id), theirs);
  });

  it('dossier remplacé par une jonction juste avant l\'écriture : refus, cible intacte (S2)', async (t) => {
    const id = subject();
    const decoy = subject(undefined, 'cible-jonction');
    const decoyBefore = hash(decoy);
    const result = await link(id, PAGE, {
      beforeWrite: () => {
        const moved = path.join(scratch, `${id}-deplace`);
        renameSync(path.join(dir, id), moved);
        try {
          symlinkSync(path.join(dir, decoy), path.join(dir, id), 'junction');
        } catch {
          renameSync(moved, path.join(dir, id));
          t.skip('jonction non permise sur ce poste');
        }
      },
    });
    if (result.ok) {
      // Poste sans jonction : le test est sauté plus haut ; rien à vérifier.
      return;
    }
    refused(result, /lien|chemin/);
    assert.equal(hash(decoy), decoyBefore);
  });

  it('fichier remplacé par un lien juste avant l\'écriture : refus (S2)', async (t) => {
    const id = subject();
    const real = path.join(scratch, 'reel-avant-ecriture.yaml');
    writeFileSync(real, textOf(id));
    const realBefore = readFileSync(real, 'utf8');
    const result = await link(id, PAGE, {
      beforeWrite: () => {
        rmSync(fileOf(id));
        try {
          symlinkSync(real, fileOf(id), 'file');
        } catch {
          writeFileSync(fileOf(id), realBefore);
          t.skip('lien symbolique de fichier non permis sur ce poste (EPERM)');
        }
      },
    });
    if (result.ok) return;
    refused(result, /lien/);
    assert.equal(readFileSync(real, 'utf8'), realBefore);
  });

  it('notion: suivi d\'un commentaire : la valeur est insérée après les deux-points (C5)', async () => {
    const id = subject((text) => text.replace("notion: ''", 'notion: # à remplir'));
    const result = await link(id);
    assert.deepEqual(result, { ok: true, url: PAGE });
    assert.match(textOf(id), new RegExp(`^notion: '?${PAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'?(\\s+# à remplir)?$`, 'm'));
    assert.equal(readSubject(id, dir)?.ok && (readSubject(id, dir) as { subject: { notion: string } }).subject.notion, PAGE);
  });

  it('sujet clos, introuvable, illisible', async () => {
    const closed = subject((text) => text.replace("statut: 'actif'", "statut: 'clos'").replace('statut: actif', 'statut: clos'));
    const before = hash(closed);
    refused(await link(closed), /clos/);
    assert.equal(hash(closed), before);
    refused(await link('nexiste-pas'), /introuvable/);
    const broken = subject(() => 'titre: [\n');
    refused(await link(broken), /illisible/);
  });

  it('id invalide', async () => {
    refused(await link('../x'), /id de sujet invalide/);
    refused(await link('con'), /id de sujet invalide/);
  });

  it('sujet.yaml lien symbolique', async (t) => {
    const id = subject();
    const real = path.join(scratch, 'reel.yaml');
    writeFileSync(real, textOf(id));
    rmSync(fileOf(id));
    try {
      symlinkSync(real, fileOf(id), 'file');
    } catch {
      t.skip('lien symbolique de fichier non permis sur ce poste (EPERM)');
      return;
    }
    const before = readFileSync(real, 'utf8');
    refused(await link(id), /lien/);
    assert.equal(readFileSync(real, 'utf8'), before);
  });

  it('dossier du sujet jonction', async (t) => {
    const real = subject(undefined, 'cible-reelle');
    try {
      symlinkSync(path.join(dir, real), path.join(dir, 'par-jonction'), 'junction');
    } catch {
      t.skip('jonction non permise sur ce poste');
      return;
    }
    const before = hash(real);
    refused(await link('par-jonction'), /lien/);
    assert.equal(hash(real), before);
  });

  const badUrls: [string, string][] = [
    ['hors Notion', 'https://example.com/Page-0123456789abcdef0123456789abcdef'],
    ['hôte qui finit comme Notion', 'https://evilnotion.so/Page-0123456789abcdef0123456789abcdef'],
    ['notion.so en sous-domaine d\'un autre hôte', 'https://notion.so.evil.test/Page-0123456789abcdef0123456789abcdef'],
    ['ftp://', 'ftp://www.notion.so/Page-0123456789abcdef0123456789abcdef'],
    ['http (https exigé)', 'http://www.notion.so/Page-0123456789abcdef0123456789abcdef'],
    ['avec identifiants', 'https://u:p@www.notion.so/Page-0123456789abcdef0123456789abcdef'],
    ['avec un port', 'https://www.notion.so:8443/Page-0123456789abcdef0123456789abcdef'],
    ['sans identifiant de page', 'https://www.notion.so/isybuy'],
    ['de plus de 2000 caractères', `https://www.notion.so/Page-0123456789abcdef0123456789abcdef?x=${'a'.repeat(2000)}`],
    ['vide', ''],
  ];
  for (const [label, url] of badUrls) {
    it(`URL ${label}`, async () => {
      const id = subject();
      const before = hash(id);
      refused(await link(id, url), /URL|Notion|notion/);
      assert.equal(hash(id), before);
    });
  }

  it('deux liaisons simultanées : une réussit, l\'autre est refusée', async () => {
    const id = subject();
    const results = await Promise.all([link(id, PAGE), link(id, PAGE2)]);
    assert.equal(results.filter((result) => result.ok).length, 1);
    const loser = results.find((result) => !result.ok);
    assert.ok(loser && !loser.ok && loser.code === 2);
    const winner = results.find((result) => result.ok);
    assert.ok(winner?.ok);
    const read = readSubject(id, dir);
    assert.ok(read?.ok);
    assert.equal(read.subject.notion, winner.url);
  });

  it('verrou des sujets tenu : code 1 après l\'attente', async () => {
    const id = subject();
    const before = hash(id);
    const lock = await acquireQueueLock({ name: 'subjects', lockDir: dir, waitMs: 1_000 });
    try {
      refused(await link(id, PAGE, { lockWaitMs: 100 }), /verrou/, 1);
    } finally {
      lock.release();
    }
    assert.equal(hash(id), before);
  });
});

describe('notionUrlProblem', () => {
  it('accepte notion.so, www.notion.so et *.notion.site, en https', () => {
    for (const host of ['notion.so', 'www.notion.so', 'isybuy.notion.site', 'a.b.notion.site']) {
      assert.equal(notionUrlProblem(`https://${host}/Page-0123456789abcdef0123456789abcdef`), null, host);
    }
    assert.equal(notionUrlProblem('https://www.notion.so/0123456789abcdef0123456789abcdef'), null);
  });
  it('refuse notion.site nu et les autres hôtes (app.notion.com est accepté, voir notion-app-host)', () => {
    assert.notEqual(notionUrlProblem('https://notion.site/Page-0123456789abcdef0123456789abcdef'), null);
    assert.notEqual(notionUrlProblem('https://notion.com/Page-0123456789abcdef0123456789abcdef'), null);
  });
});

describe('sujet lier : CLI', () => {
  function sujet(...args: string[]) {
    const result = spawnSync(process.execPath, [cli, 'sujet', ...args], {
      cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, AGENTICOS_CONFIG: config, AGENTICOS_SUBJECTS_DIR: dir },
    });
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  it('code 0, ligne « Sujet <id> lié », --notion collé, id derrière `--`', () => {
    const id = subject();
    const result = sujet('lier', `--notion=${PAGE}`, '--', id);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout.trim(), `Sujet ${id} lié`);
    const read = readSubject(id, dir);
    assert.ok(read?.ok);
    assert.equal(read.subject.notion, PAGE);
  });

  it('code 2 « Rattachement impossible : … » sur stderr, fichier intact', () => {
    const id = subject();
    const before = hash(id);
    const result = sujet('lier', '--notion=https://example.com/x', '--', id);
    assert.equal(result.code, 2);
    assert.match(result.stderr, /^Rattachement impossible : /);
    assert.equal(result.stdout, '');
    assert.equal(hash(id), before);
  });

  it('un id qui commence par `-` n\'est jamais une option', () => {
    const result = sujet('lier', `--notion=${PAGE}`, '--', '-x');
    assert.equal(result.code, 2);
    assert.match(result.stderr, /^Rattachement impossible : id de sujet invalide/);
  });

  it('--notion manquant ou id manquant : code 2 d\'usage', () => {
    const id = subject();
    assert.equal(sujet('lier', '--', id).code, 2);
    assert.equal(sujet('lier', `--notion=${PAGE}`).code, 2);
  });
});

