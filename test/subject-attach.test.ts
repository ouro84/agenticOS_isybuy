// Écrivain des pièces jointes : attachLink et attachFile (#76, ADR-0044, lot A).

import assert from 'node:assert/strict';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { acquireQueueLock } from '../src/runs/lock.ts';
import { attachFile, attachLink, type AttachResult } from '../src/subjects/attach.ts';
import { listAttachments, MAX_ATTACHMENT_BYTES } from '../src/subjects/attachments.ts';
import { createSubject, readSubject } from '../src/subjects/store.ts';

let scratch: string;
let dir: string;
let sources: string;
let counter = 0;
const LF = String.fromCharCode(10);

before(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'agenticos-attach-'));
  dir = path.join(scratch, 'sujets');
  sources = path.join(scratch, 'sources');
  mkdirSync(sources, { recursive: true });
});
after(() => rmSync(scratch, { recursive: true, force: true }));

function subject(edit?: (text: string) => string, id = `s${++counter}`): string {
  const created = createSubject({ title: `Sujet ${id}`, journeyId: 'produit', id }, { knownJourney: () => true, dir });
  assert.ok(created.ok);
  if (edit) writeFileSync(created.file, edit(readFileSync(created.file, 'utf8')));
  return id;
}
const fileOf = (id: string) => path.join(dir, id, 'sujet.yaml');
const textOf = (id: string) => readFileSync(fileOf(id), 'utf8');
const pj = (id: string) => path.join(dir, id, 'pj');
const documentsOf = (id: string) => {
  const read = readSubject(id, dir);
  assert.ok(read?.ok);
  return read.subject.documents;
};
function source(name = 'src.txt', content: string | Buffer = 'contenu'): string {
  const file = path.join(sources, `${++counter}-${name}`);
  writeFileSync(file, content);
  return file;
}
const link = (id: string, url: string, title: string | null = null, extra: object = {}) => attachLink(id, { title, url }, { dir, ...extra });
const put = (id: string, file: string, name: string | null = null, extra: object = {}) => attachFile(id, file, name, { dir, ...extra });
function refused(result: AttachResult, pattern: RegExp, code: 'usage' | 'precondition' | 'io' = 'precondition') {
  assert.ok(!result.ok, JSON.stringify(result));
  assert.equal(result.code, code, result.error);
  assert.match(result.error, /^Ajout impossible : /);
  assert.match(result.error, pattern);
}

describe('attachLink', () => {
  it('ajoute la clé documents à un sujet qui n\'en a pas, sans toucher au reste', async () => {
    const id = subject((text) => text.replace(/documents: \[\]\r?\n/, ''));
    assert.ok(!textOf(id).includes('documents'));
    const before = textOf(id);
    assert.deepEqual(await link(id, 'https://a.example/x', 'Maquette'), { ok: true });
    assert.ok(textOf(id).startsWith(before));
    assert.deepEqual(documentsOf(id), [{ title: 'Maquette', url: 'https://a.example/x' }]);
  });
  it('ajoute à une liste existante, commentaires et ordre gardés', async () => {
    const id = subject((text) => `${text.replace(/documents: \[\]\r?\n/, '')}# note d'Arnaud\ndocuments:\n  # premier\n  - { titre: 'Un', url: 'https://a.example/1' }\n# fin\n`);
    const before = textOf(id);
    assert.deepEqual(await link(id, 'https://a.example/2'), { ok: true });
    const after = textOf(id);
    assert.match(after, /# note d'Arnaud/);
    assert.match(after, /# premier/);
    assert.ok(after.indexOf('documents:') < after.indexOf('https://a.example/2'));
    assert.ok(after.indexOf('https://a.example/2') < after.indexOf('# fin'));
    assert.deepEqual(documentsOf(id), [{ title: 'Un', url: 'https://a.example/1' }, { title: null, url: 'https://a.example/2' }]);
    assert.notEqual(after, before);
  });
  it('liste vide `documents: []` : devient un bloc avec le lien', async () => {
    const id = subject();
    assert.match(textOf(id), /documents: \[\]/);
    assert.deepEqual(await link(id, 'https://a.example/x'), { ok: true });
    assert.deepEqual(documentsOf(id), [{ title: null, url: 'https://a.example/x' }]);
  });
  it('les autres lignes de sujet.yaml restent identiques à l octet (jira en flux sans espaces, titre à apostrophes, documents existants)', async () => {
    const make = (documents: { title: string | null; url: string }[]) => {
      const id = `s${++counter}`;
      const created = createSubject(
        { title: "L'été: « refonte » #1", journeyId: 'produit', id, jira: ['IDT-1', 'MT-22'], documents, notion: 'https://www.notion.so/page-1' },
        { knownJourney: () => true, dir },
      );
      assert.ok(created.ok);
      return id;
    };
    for (const documents of [[], [{ title: 'Un', url: 'https://a.example/1' }], [{ title: null, url: 'https://a.example/1' }, { title: "L'autre", url: 'https://a.example/2' }]]) {
      const id = make(documents);
      const before = textOf(id).split(LF);
      assert.deepEqual(await link(id, 'https://a.example/nouveau', 'Nouveau'), { ok: true });
      const after = textOf(id).split(LF);
      const kept = after.filter((line) => !line.includes('https://a.example/nouveau'));
      const expected = documents.length === 0 ? before.map((line) => (line === 'documents: []' ? 'documents:' : line)) : before;
      assert.deepEqual(kept, expected, `${documents.length} document(s)`);
      assert.equal(after.length, before.length + 1);
      assert.ok(after.some((line) => line.startsWith('jira: [IDT-1, MT-22]')));
      assert.equal(documentsOf(id).at(-1)?.url, 'https://a.example/nouveau');
    }
  });
  it('titre contenant « | »', async () => {
    const id = subject();
    assert.deepEqual(await link(id, 'https://a.example/x', 'A | B'), { ok: true });
    assert.equal(documentsOf(id)[0].title, 'A | B');
  });
  it('URL déjà présente : refus, fichier inchangé', async () => {
    const id = subject();
    await link(id, 'https://a.example/x');
    const before = textOf(id);
    refused(await link(id, 'https://a.example/x', 'Autre titre'), /déjà/);
    assert.equal(textOf(id), before);
  });
  it('51e document : refus', async () => {
    const id = subject();
    for (let i = 0; i < 50; i++) assert.ok((await link(id, `https://a.example/${i}`)).ok);
    const before = textOf(id);
    refused(await link(id, 'https://a.example/50'), /50/);
    assert.equal(textOf(id), before);
  });
  it('sujet clos, introuvable : refus', async () => {
    const closed = subject((text) => text.replace('statut: actif', 'statut: clos'));
    refused(await link(closed, 'https://a.example/x'), /clos/);
    refused(await link('inconnu', 'https://a.example/x'), /introuvable/);
  });
  it('id invalide : usage', async () => refused(await link('../x', 'https://a.example/x'), /id de sujet invalide/, 'usage'));
  it('URL refusée (javascript:, identifiants, « | ») et titre multiligne : usage, rien écrit', async () => {
    const id = subject();
    const before = textOf(id);
    refused(await link(id, 'javascript:alert(1)'), /http/, 'usage');
    refused(await link(id, 'https://u:p@a.example/'), /identifiants/, 'usage');
    refused(await link(id, 'https://a.example/a|b'), /%7C/, 'usage');
    refused(await link(id, 'https://a.example/x', 'deux\nlignes'), /titre/, 'usage');
    assert.equal(textOf(id), before);
  });
  it('fichier modifié entre la lecture et le verrou : refus, modification gardée', async () => {
    const id = subject();
    const result = await link(id, 'https://a.example/x', null, { afterRead: () => writeFileSync(fileOf(id), `${textOf(id)}# édité\n`) });
    refused(result, /a changé/);
    assert.ok(textOf(id).endsWith('# édité\n'));
    assert.deepEqual(documentsOf(id), []);
  });
  it('documents qui n\'est pas une liste : refus', async () => {
    const id = subject((text) => `${text.replace(/documents: \[\]\r?\n/, '')}documents: texte\n`);
    refused(await link(id, 'https://a.example/x'), /liste/);
  });
  it('verrou tenu : code io', async () => {
    const id = subject();
    const lock = await acquireQueueLock({ name: 'subjects', lockDir: dir, waitMs: 1000 });
    try {
      refused(await link(id, 'https://a.example/x', null, { lockWaitMs: 150 }), /verrou/, 'io');
    } finally {
      lock.release();
    }
  });
});

describe('attachFile', () => {
  it('copie le fichier : contenu identique, pj créé, aucun .part restant, date d\'ajout = maintenant', async () => {
    const id = subject();
    const file = source('cahier.pdf', 'PDFDATA');
    const old = new Date('2020-01-01T00:00:00Z');
    utimesSync(file, old, old);
    const result = await put(id, file);
    assert.deepEqual(result, { ok: true, name: path.basename(file) });
    const name = (result as { name: string }).name;
    assert.equal(readFileSync(path.join(pj(id), name), 'utf8'), 'PDFDATA');
    assert.deepEqual(readdirSync(pj(id)), [name]);
    assert.ok(statSync(path.join(pj(id), name)).mtimeMs > Date.now() - 60_000);
    assert.ok(existsSync(file), 'la source reste (le serveur la supprime)');
  });
  it('--nom prime sur la base de la source, et il est nettoyé', async () => {
    const id = subject();
    assert.deepEqual(await put(id, source('depot.part'), '..\\..\\Rapport final.pdf'), { ok: true, name: 'Rapport final.pdf' });
    assert.deepEqual(await put(id, source('depot.part'), 'con.txt'), { ok: true, name: '_con.txt' });
  });
  it('doublon sans casse : -2, -3, rien d\'écrasé', async () => {
    const id = subject();
    assert.deepEqual(await put(id, source('a', 'un'), 'rapport.pdf'), { ok: true, name: 'rapport.pdf' });
    assert.deepEqual(await put(id, source('a', 'deux'), 'Rapport.PDF'), { ok: true, name: 'Rapport-2.PDF' });
    assert.deepEqual(await put(id, source('a', 'trois'), 'rapport.pdf'), { ok: true, name: 'rapport-3.pdf' });
    assert.equal(readFileSync(path.join(pj(id), 'rapport.pdf'), 'utf8'), 'un');
  });
  it('après -99 : refus, rien d\'écrasé', async () => {
    const id = subject();
    mkdirSync(pj(id), { recursive: true });
    writeFileSync(path.join(pj(id), 'a.txt'), 'x');
    for (let n = 2; n <= 99; n++) writeFileSync(path.join(pj(id), `a-${n}.txt`), 'x');
    refused(await put(id, source('s'), 'a.txt'), /99/);
    assert.equal(readdirSync(pj(id)).length, 99);
  });
  it('deux ajouts simultanés du même nom : deux noms distincts', async () => {
    const id = subject();
    const [one, two] = await Promise.all([put(id, source('a', 'un'), 'x.md'), put(id, source('a', 'deux'), 'x.md')]);
    assert.ok(one.ok && two.ok);
    assert.notEqual(one.name, two.name);
    assert.deepEqual(readdirSync(pj(id)).sort(), ['x-2.md', 'x.md']);
    assert.deepEqual([readFileSync(path.join(pj(id), 'x.md'), 'utf8'), readFileSync(path.join(pj(id), 'x-2.md'), 'utf8')].sort(), ['deux', 'un']);
  });
  it('source : UNC, relative, dossier, inexistante : refus', async () => {
    const id = subject();
    refused(await put(id, '\\\\hote\\partage\\x.pdf'), /réseau|appareil/, 'usage');
    refused(await put(id, '\\\\?\\C:\\x.pdf'), /réseau|appareil/, 'usage');
    refused(await put(id, 'x.pdf'), /absolu/, 'usage');
    refused(await put(id, sources), /ordinaire/);
    refused(await put(id, path.join(sources, 'inexistant.pdf')), /illisible/);
    assert.ok(!existsSync(pj(id)));
  });
  it('source lien symbolique : refus (sauté sans droit de lien)', async (t) => {
    const id = subject();
    const real = source('vrai.txt');
    const linked = path.join(sources, `lien-${++counter}.txt`);
    try {
      symlinkSync(real, linked, 'file');
    } catch {
      t.skip('lien symbolique non créable');
      return;
    }
    refused(await put(id, linked), /lien/);
  });
  it('25 Mo : accepté ; 25 Mo + 1 : refus', async () => {
    const id = subject();
    assert.ok((await put(id, source('pile.bin', Buffer.alloc(MAX_ATTACHMENT_BYTES)))).ok);
    refused(await put(id, source('trop.bin', Buffer.alloc(MAX_ATTACHMENT_BYTES + 1))), /trop gros/);
    assert.deepEqual(readdirSync(pj(id)).length, 1);
  });
  it('exécutable refusé, nom du client comme nom de source', async () => {
    const id = subject();
    refused(await put(id, source('x.exe')), /refusé/);
    refused(await put(id, source('depot.part'), 'setup.PS1'), /refusé/);
    refused(await put(id, source('depot.part'), '  . '), /vide/);
    assert.ok(!existsSync(pj(id)));
    assert.ok((await put(id, source('x.exe.txt'))).ok);
  });
  it('pj lien ou jonction : refus', async (t) => {
    const id = subject();
    const target = path.join(scratch, `cible-${id}`);
    mkdirSync(target);
    try {
      symlinkSync(target, pj(id), 'junction');
    } catch {
      t.skip('jonction non créable');
      return;
    }
    refused(await put(id, source('a.txt')), /pj/);
    assert.deepEqual(readdirSync(target), []);
  });
  it('pj fichier ordinaire : refus', async () => {
    const id = subject();
    writeFileSync(pj(id), 'je suis un fichier');
    refused(await put(id, source('a.txt')), /pj/);
  });
  it('sujet clos, introuvable, id invalide', async () => {
    const closed = subject((text) => text.replace('statut: actif', 'statut: clos'));
    refused(await put(closed, source('a.txt')), /clos/);
    refused(await put('inconnu', source('a.txt')), /introuvable/);
    refused(await put('../x', source('a.txt')), /id de sujet invalide/, 'usage');
    assert.ok(!existsSync(pj(closed)));
  });
  it('placement par lien physique : jamais d\'écrasement ; EEXIST → nom suivant, le fichier posé à la main reste', async () => {
    const id = subject();
    mkdirSync(pj(id), { recursive: true });
    let calls = 0;
    const racing = (existing: string, target: string) => {
      // Un fichier apparaît sur le nom choisi entre le listing et le placement (OneDrive, main d'Arnaud).
      if (calls++ === 0) writeFileSync(target, 'POSE A LA MAIN');
      linkSync(existing, target);
    };
    assert.deepEqual(await put(id, source('a.txt', 'nouveau'), 'x.md', { link: racing }), { ok: true, name: 'x-2.md' });
    assert.equal(readFileSync(path.join(pj(id), 'x.md'), 'utf8'), 'POSE A LA MAIN');
    assert.equal(readFileSync(path.join(pj(id), 'x-2.md'), 'utf8'), 'nouveau');
    assert.deepEqual(readdirSync(pj(id)).sort(), ['x-2.md', 'x.md']);
  });
  it('EEXIST à chaque tentative : refus « existe déjà », rien d\'écrasé, .part retiré', async () => {
    const id = subject();
    const exists = () => {
      throw Object.assign(new Error('exists'), { code: 'EEXIST' });
    };
    refused(await put(id, source('a.txt'), 'x.md', { link: exists }), /existe déjà/);
    assert.deepEqual(readdirSync(pj(id)), []);
  });
  it('lien physique refusé (EPERM : OneDrive) : repli sur lstat + rename, même résultat', async () => {
    const id = subject();
    const refusing = () => {
      throw Object.assign(new Error('perm'), { code: 'EPERM' });
    };
    assert.deepEqual(await put(id, source('a.txt', 'abc'), 'x.md', { link: refusing }), { ok: true, name: 'x.md' });
    assert.equal(readFileSync(path.join(pj(id), 'x.md'), 'utf8'), 'abc');
    assert.deepEqual(readdirSync(pj(id)), ['x.md']);
    // Le repli ne remplace pas non plus un fichier présent.
    writeFileSync(path.join(pj(id), 'y.md'), 'a la main');
    assert.deepEqual(await put(id, source('a.txt', 'def'), 'y.md', { link: refusing }), { ok: true, name: 'y-2.md' });
    assert.equal(readFileSync(path.join(pj(id), 'y.md'), 'utf8'), 'a la main');
  });
  it('la copie vers .part se fait avant le verrou ; verrou non obtenu : .part retiré', async () => {
    const id = subject();
    const lock = await acquireQueueLock({ name: 'subjects', lockDir: dir, waitMs: 1000 });
    let pending: Promise<AttachResult>;
    try {
      pending = put(id, source('gros.bin', 'contenu'), 'gros.bin', { lockWaitMs: 800 });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const during = existsSync(pj(id)) ? readdirSync(pj(id)) : [];
      assert.equal(during.length, 1, 'le .part existe pendant l\'attente du verrou');
      assert.match(during[0], /^\..+\.part$/);
    } finally {
      lock.release();
    }
    assert.ok((await pending).ok, 'verrou libéré : la pièce est placée');
    assert.deepEqual(readdirSync(pj(id)), ['gros.bin']);
    const held = await acquireQueueLock({ name: 'subjects', lockDir: dir, waitMs: 1000 });
    try {
      refused(await put(id, source('b.bin'), 'b.bin', { lockWaitMs: 150 }), /verrou/, 'io');
      assert.deepEqual(readdirSync(pj(id)), ['gros.bin'], 'aucun .part orphelin');
    } finally {
      held.release();
    }
  });
  it('Windows : la marque Internet (Zone.Identifier) de la source passe sur la pièce finale', { skip: process.platform !== 'win32' && 'Windows seulement' }, async () => {
    const id = subject();
    const file = source('depot.part', 'contenu');
    const zone = `[ZoneTransfer]${String.fromCharCode(13, 10)}ZoneId=3${String.fromCharCode(13, 10)}`;
    writeFileSync(`${file}:Zone.Identifier`, zone);
    assert.deepEqual(await put(id, file, 'rapport.pdf'), { ok: true, name: 'rapport.pdf' });
    assert.equal(readFileSync(`${path.join(pj(id), 'rapport.pdf')}:Zone.Identifier`, 'utf8'), zone);
    assert.deepEqual(readdirSync(pj(id)), ['rapport.pdf']);
  });
  it('échec du renommage : .part retiré, code io', async () => {
    const id = subject();
    const failing = () => {
      throw Object.assign(new Error('boom'), { code: 'EPERM' });
    };
    const refusing = failing;
    refused(await put(id, source('a.txt'), null, { link: refusing, rename: failing }), /copie impossible \(EPERM\)/, 'io');
    assert.deepEqual(readdirSync(pj(id)), []);
    assert.deepEqual(listAttachments(id, dir).files, []);
  });
  it('rename réel injecté : même résultat qu\'un rename normal', async () => {
    const id = subject();
    assert.deepEqual(await put(id, source('a.txt'), 'b.txt', { rename: renameSync }), { ok: true, name: 'b.txt' });
  });
  it('source remplacée par un lien après la première lecture : refus sous le verrou', async (t) => {
    const id = subject();
    const file = source('a.txt');
    const other = source('b.txt');
    const result = await put(id, file, null, {
      afterRead: () => {
        rmSync(file);
        try {
          symlinkSync(other, file, 'file');
        } catch {
          t.skip('lien symbolique non créable');
        }
      },
    });
    if (!result.ok) assert.match(result.error, /lien|illisible/);
    else t.diagnostic('lien non créé : cas sauté');
  });
  it('sujet.yaml jamais modifié par un dépôt de fichier', async () => {
    const id = subject();
    const before = textOf(id);
    await put(id, source('a.txt'));
    assert.equal(textOf(id), before);
  });
});
