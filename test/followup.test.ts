// Suivi post-livraison (#159, ADR-0057) : validation des entrées du bloc `releves`, rangement dans suivi.json,
// relecture revalidée, demande de clôture. Dossier de sujets temporaire ; `now` injecté.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { addDays, followedMondays, readFollowup, recordReleves, referenceMondays, requestClose, stateOf, validateReleveEntry } from '../src/subjects/followup.ts';

const NOW = new Date('2026-12-22T10:00:00Z'); // semaines du 07/12 et du 14/12 closes
const MEP = '2026-12-02';
let dir: string;

before(() => { dir = mkdtempSync(path.join(tmpdir(), 'agenticos-followup-')); });
after(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  subject('refonte-panier');
});

function subject(id: string, statut = 'actif'): void {
  mkdirSync(path.join(dir, id), { recursive: true });
  writeFileSync(path.join(dir, id, 'sujet.yaml'), `${JSON.stringify({ titre: `Sujet ${id}`, parcours: 'produit', statut })}\n`, 'utf8');
}
const week = (debut: string, sessions = 100, extra: Record<string, unknown> = {}) => ({ debut, sessions, utilisateurs: 10, part: 3.4, clients: 2, gestes: [{ nom: 'Supprimer', sessions: 5 }], qualite: null, ...extra });
const ref = () => referenceMondays(MEP).map((d) => week(d, 50));
const opening = (extra: Record<string, unknown> = {}) => ({
  sujet: 'refonte-panier', version: { id: '10234', nom: 'IDT 2026.12', mep: MEP },
  perimetre: { pages: ['app/a.php'], gestes: ['Supprimer'], source: 'IDT-1' }, reference: ref(), semaines: [week('2026-12-07')], ...extra,
});
const validate = (raw: unknown, existing = null as any) => validateReleveEntry(raw, { now: NOW, existing });
const refused = (raw: unknown, existing = null as any) => { const r = validate(raw, existing); assert.equal(r.ok, false); return (r as any).reason as string; };
const file = () => JSON.parse(readFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), 'utf8'));

describe('calendrier', () => {
  it('8 lundis de référence et 12 suivis autour de la MEP du mercredi 2026-12-02', () => {
    assert.equal(referenceMondays(MEP)[0], '2026-10-05');
    assert.equal(referenceMondays(MEP)[7], '2026-11-23');
    assert.equal(followedMondays(MEP)[0], '2026-12-07');
    assert.equal(followedMondays(MEP)[11], '2027-02-22');
    assert.equal(addDays('2026-12-28', 7), '2027-01-04');
  });
});

describe('validateReleveEntry', () => {
  it('ouverture valide', () => {
    const r = validate(opening());
    assert.equal(r.ok, true);
  });
  it('ouverture avec semaines vides : acceptée, suivi ouvert à 0 semaine', async () => {
    const r = validate(opening({ semaines: [] }));
    assert.equal(r.ok, true);
    const res = await recordReleves([opening({ semaines: [] })], { runId: 'r1', now: NOW, scope: null, dir });
    assert.equal(res.recorded, 1);
    assert.deepEqual(res.suivis, [{ sujet: 'refonte-panier', version: '10234', semaines: 0, ouvert: true, bilan: false, attente: false }]);
    const read = readFollowup('refonte-panier', dir, NOW);
    assert.ok(read.ok);
    assert.equal(stateOf(read.ok ? read.livraisons['10234'] : (null as any)), 'ouvert');
  });
  it('refus : version hors motif, mep fausse, nom multi-ligne ou trop long', () => {
    assert.match(refused(opening({ version: { id: '12a', nom: 'x', mep: MEP } })), /version\.id/);
    assert.match(refused(opening({ version: { id: '1', nom: 'x', mep: '2026-02-30' } })), /mep/);
    assert.match(refused(opening({ version: { id: '1', nom: 'a\nb', mep: MEP } })), /une seule ligne/);
    assert.match(refused(opening({ version: { id: '1', nom: 'x'.repeat(61), mep: MEP } })), /60/);
  });
  it('refus : sujet hors motif ou `../`', () => {
    assert.match(refused(opening({ sujet: '../x' })), /sujet/);
  });
  it('refus : semaine pas lundi, non close, de MEP, hors fenêtre', () => {
    assert.match(refused(opening({ semaines: [week('2026-12-08')] })), /lundi/);
    assert.match(refused(opening({ semaines: [week('2026-12-21')] })), /pas encore close/);
    assert.match(refused(opening({ semaines: [week('2026-11-30')] })), /MEP/);
    assert.match(refused(opening({ semaines: [week('2026-11-23')] })), /fenêtre/);
  });
  it('refus : référence incomplète ou décalée, périmètre sans référence, rien pour ouvrir', () => {
    assert.match(refused(opening({ reference: ref().slice(1) })), /reference/);
    assert.match(refused(opening({ reference: referenceMondays(MEP).map((d) => week(addDays(d, 7), 1)) })), /reference/);
    const { reference: _r, ...noRef } = opening();
    assert.match(refused(noRef), /vont ensemble/);
    assert.match(refused({ sujet: 'refonte-panier', version: { id: '1', nom: 'x', mep: MEP } }), /obligatoires/);
  });
  it('refus : nombres négatifs, NaN, infinis, trop grands, non entiers', () => {
    for (const bad of [-1, Number.NaN, Infinity, 2e9, 1.5]) assert.match(refused(opening({ semaines: [week('2026-12-07', bad as number)] })), /sessions/);
    assert.match(refused(opening({ semaines: [week('2026-12-07', 1, { part: 101 })] })), /part/);
    assert.match(refused(opening({ semaines: [week('2026-12-07', 1, { qualite: { erreurs: 1, frustration: 101, chargement_p75_ms: 1 } })] })), /frustration/);
  });
  it('null permis pour utilisateurs, clients, part, qualité', () => {
    assert.equal(validate(opening({ semaines: [week('2026-12-07', 1, { utilisateurs: null, clients: null, part: null, qualite: null })] })).ok, true);
  });
  it('bornes : pages, gestes de périmètre, gestes de semaine', () => {
    assert.match(refused(opening({ perimetre: { pages: [], gestes: [] } })), /pages/);
    assert.match(refused(opening({ perimetre: { pages: Array(11).fill('a'), gestes: [] } })), /pages/);
    assert.match(refused(opening({ perimetre: { pages: ['a'], gestes: Array(11).fill('g') } })), /gestes/);
    assert.match(refused(opening({ semaines: [week('2026-12-07', 1, { gestes: Array(16).fill({ nom: 'g', sessions: 1 }) })] })), /gestes/);
  });
  it('résumé multi-ligne ignoré avec avertissement ; champ inconnu signalé', () => {
    const r = validate(opening({ resume: 'a\nb', truc: 1 }));
    assert.ok(r.ok);
    assert.equal((r as any).entry.resume, null);
    assert.ok((r as any).warnings.length >= 2);
  });
  it('bilan prématuré ignoré ; accepté à 12 semaines ou clôture demandée', () => {
    const early = validate(opening({ bilan: { verdict: 'succes', texte: 'ok' } }));
    assert.ok(early.ok);
    assert.equal((early as any).entry.bilan, null);
    const twelve = followedMondays(MEP).slice(0, 12).map((d) => week(d));
    const far = new Date('2027-03-10T10:00:00Z');
    const full = validateReleveEntry(opening({ semaines: twelve, bilan: { verdict: 'mitige', texte: 'ok' } }), { now: far });
    assert.ok(full.ok);
    assert.equal((full as any).entry.bilan.verdict, 'mitige');
    assert.equal(validate(opening({ bilan: { verdict: 'bof', texte: 'x' } })).ok, false);
  });
  it('attente à la place de périmètre ; ignorée sur suivi ouvert', async () => {
    const att = { sujet: 'refonte-panier', version: { id: '10234', nom: 'v', mep: MEP }, attente: 'Quel écran ?' };
    assert.equal((validate(att) as any).entry.attente, 'Quel écran ?');
    assert.match(refused({ ...att, attente: 'x'.repeat(301) }), /300/);
    await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir });
    const existing = (readFollowup('refonte-panier', dir, NOW) as any).livraisons['10234'];
    assert.equal((validate(att, existing) as any).entry.attente, null);
  });
});

describe('recordReleves', () => {
  it('ouvre, fusionne (la plus récente remplace), trie', async () => {
    await recordReleves([opening({ semaines: [week('2026-12-14', 1)] })], { runId: 'r1', now: NOW, scope: null, dir });
    const res = await recordReleves([{ sujet: 'refonte-panier', version: { id: '10234', nom: 'IDT 2026.12', mep: MEP }, semaines: [week('2026-12-07', 7), week('2026-12-14', 9)] }], { runId: 'r2', now: NOW, scope: 'refonte-panier', dir });
    assert.equal(res.recorded, 1);
    const l = file().livraisons['10234'];
    assert.deepEqual(l.semaines.map((w: any) => [w.debut, w.sessions]), [['2026-12-07', 7], ['2026-12-14', 9]]);
    assert.deepEqual(l.runs, ['r1', 'r2']);
    assert.equal(l.reference.length, 8);
  });
  it('garde de portée, sujet clos, sujet inconnu, suivi clos', async () => {
    subject('ancien', 'clos');
    const res = await recordReleves([opening({ sujet: 'ancien' }), opening({ sujet: 'inconnu' }), opening()], { runId: 'r1', now: NOW, scope: 'autre-sujet', dir });
    assert.equal(res.recorded, 0);
    assert.equal(res.discarded, 3);
    const ok = await recordReleves([opening({ sujet: 'ancien' }), opening({ sujet: 'inconnu' })], { runId: 'r1', now: NOW, scope: null, dir });
    assert.equal(ok.recorded, 0);
    assert.match(ok.warnings.join(' '), /clos/);
  });
  it('un bilan clôt ; l\'entrée suivante est écartée', async () => {
    await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir });
    assert.equal((await requestClose('refonte-panier', '10234', NOW, { dir })).ok, true);
    const bil = await recordReleves([{ sujet: 'refonte-panier', version: { id: '10234', nom: 'x', mep: MEP }, bilan: { verdict: 'succes', texte: 'Adopté.' } }], { runId: 'r2', now: NOW, scope: null, dir });
    assert.equal(bil.bilans, 1);
    assert.equal(file().livraisons['10234'].bilan.verdict, 'succes');
    const after = await recordReleves([{ sujet: 'refonte-panier', version: { id: '10234', nom: 'x', mep: MEP }, semaines: [week('2026-12-14')] }], { runId: 'r3', now: NOW, scope: null, dir });
    assert.equal(after.recorded, 0);
    assert.match(after.warnings.join(' '), /clos/);
  });
  it('21e livraison refusée', async () => {
    const entries = Array.from({ length: 21 }, (_, i) => opening({ version: { id: String(100 + i), nom: 'v', mep: MEP } }));
    const res = await recordReleves(entries, { runId: 'r1', now: NOW, scope: null, dir });
    assert.equal(res.recorded, 20);
    assert.equal(res.discarded, 1);
  });
  it('suivi.json illisible : jamais écrasé', async () => {
    writeFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), '{pas du json');
    const res = await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir });
    assert.equal(res.recorded, 0);
    assert.equal(readFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), 'utf8'), '{pas du json');
  });
});

describe('readFollowup', () => {
  it('absent : aucun suivi ; id invalide : illisible sans exception', () => {
    assert.deepEqual(readFollowup('refonte-panier', dir, NOW), { ok: true, livraisons: {}, warnings: [] });
    assert.equal(readFollowup('../x', dir, NOW).ok, false);
  });
  it('fichier forgé : la livraison fautive est écartée seule', async () => {
    await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir });
    const data = file();
    data.livraisons['999'] = { ...data.livraisons['10234'], version: { id: '999', nom: 'x', mep: MEP }, runs: ['../evil'] };
    data.livraisons['10234'].semaines[0].sessions = -5;
    data.livraisons['77'] = { ...data.livraisons['10234'], version: { id: '77', nom: 'v', mep: MEP }, reference: [] };
    writeFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), JSON.stringify(data));
    const read = readFollowup('refonte-panier', dir, NOW);
    assert.ok(read.ok);
    assert.deepEqual(Object.keys((read as any).livraisons), []);
    assert.equal((read as any).warnings.length, 3);
  });
  it('schemaVersion fausse ou fichier trop grand : illisible', () => {
    writeFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), '{"schemaVersion":2,"livraisons":{}}');
    assert.equal(readFollowup('refonte-panier', dir, NOW).ok, false);
    writeFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), ' '.repeat(513 * 1024));
    assert.equal(readFollowup('refonte-panier', dir, NOW).ok, false);
  });
});

describe('requestClose', () => {
  it('pose la demande ; refuse suivi absent, version invalide, sujet clos ou introuvable, suivi clos', async () => {
    await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir });
    const ok = await requestClose('refonte-panier', '10234', NOW, { dir });
    assert.ok(ok.ok);
    assert.equal(file().livraisons['10234'].clotureDemandeeLe, NOW.toISOString());
    for (const [s, v] of [['refonte-panier', '999'], ['refonte-panier', 'abc'], ['inconnu', '1'], ['../x', '1']]) {
      const r = await requestClose(s, v, NOW, { dir });
      assert.equal(r.ok, false);
      assert.equal((r as any).code, 2);
    }
    subject('ancien', 'clos');
    assert.equal((await requestClose('ancien', '1', NOW, { dir })).ok, false);
    await recordReleves([{ sujet: 'refonte-panier', version: { id: '10234', nom: 'x', mep: MEP }, bilan: { verdict: 'echec', texte: 'x' } }], { runId: 'r2', now: NOW, scope: null, dir });
    assert.equal((await requestClose('refonte-panier', '10234', NOW, { dir })).ok, false);
  });
});

describe('masquage sous 5 (M3, M7)', () => {
  const entryOf = (extra: Record<string, unknown>, gestes: unknown[] = [{ nom: 'Supprimer', sessions: 5 }]) =>
    validate(opening({ semaines: [week('2026-12-07', 100, { gestes, ...extra })] }));
  it('utilisateurs ou clients de 1 à 4 : rangés à null avec un avertissement ; 0 et 5 inchangés', () => {
    const masked = entryOf({ utilisateurs: 3, clients: 4 });
    assert.ok(masked.ok);
    const w = (masked as any).entry.semaines[0];
    assert.equal(w.utilisateurs, null);
    assert.equal(w.clients, null);
    // La référence du jeu d'essai porte `clients: 2`, masqué lui aussi : on ne compte que la semaine suivie.
    assert.equal((masked as any).warnings.filter((x: string) => /^semaines\[1\]\.(utilisateurs|clients) : moins de 5, masqué par l'OS/.test(x)).length, 2);
    const kept = entryOf({ utilisateurs: 5, clients: 0 });
    assert.equal((kept as any).entry.semaines[0].utilisateurs, 5);
    assert.equal((kept as any).entry.semaines[0].clients, 0);
    assert.equal((kept as any).warnings.filter((x: string) => /^semaines/.test(x)).length, 0);
  });
  it('geste avec 1 à 4 sessions : null avec avertissement ; null explicite accepté', () => {
    const r = entryOf({}, [{ nom: 'Supprimer', sessions: 2 }, { nom: 'Filtrer', sessions: null }, { nom: 'Trier', sessions: 9 }]);
    assert.ok(r.ok);
    assert.deepEqual((r as any).entry.semaines[0].gestes, [{ nom: 'Supprimer', sessions: null }, { nom: 'Filtrer', sessions: null }, { nom: 'Trier', sessions: 9 }]);
    assert.equal((r as any).warnings.filter((x: string) => /gestes\[1\]\.sessions : moins de 5/.test(x)).length, 1);
  });
  it('relecture : le masquage s\'applique aussi à un fichier modifié à la main, sans avertissement ni refus', async () => {
    await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir });
    const data = file();
    data.livraisons['10234'].semaines[0].utilisateurs = 2;
    writeFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), JSON.stringify(data));
    const read = readFollowup('refonte-panier', dir, NOW);
    assert.ok(read.ok);
    assert.equal((read as any).livraisons['10234'].semaines[0].utilisateurs, null);
    assert.deepEqual((read as any).warnings, []);
  });
  it('au plus 15 gestes par semaine : au-delà l\'entrée est écartée avec sa raison', () => {
    assert.equal(entryOf({}, Array.from({ length: 15 }, (_, i) => ({ nom: `g${i}`, sessions: 9 }))).ok, true);
    assert.match(refused(opening({ semaines: [week('2026-12-07', 1, { gestes: Array.from({ length: 16 }, (_, i) => ({ nom: `g${i}`, sessions: 9 })) })] })), /gestes : 15 au plus/);
  });
});

describe('suivi.json relu avec une livraison écartée (I3, M1, M2)', () => {
  const forge = async (): Promise<string> => {
    await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir });
    const data = file();
    data.livraisons['999'] = { ...data.livraisons['10234'], version: { id: '999', nom: 'x', mep: MEP }, runs: ['../evil'] };
    const text = JSON.stringify(data);
    writeFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), text);
    return text;
  };
  it('recordReleves : refus comme un fichier illisible, avertissement repris, fichier intact', async () => {
    const text = await forge();
    const res = await recordReleves([opening({ semaines: [week('2026-12-07', 7), week('2026-12-14', 8)] })], { runId: 'r2', now: NOW, scope: null, dir });
    assert.equal(res.recorded, 0);
    assert.equal(res.discarded, 1);
    assert.match(res.warnings.join('\n'), /livraison 999 écartée/);
    assert.match(res.warnings.join('\n'), /réparer le fichier à la main/);
    assert.equal(readFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), 'utf8'), text);
  });
  it('requestClose : même refus (code 2), fichier intact', async () => {
    const text = await forge();
    const res = await requestClose('refonte-panier', '10234', NOW, { dir });
    assert.equal(res.ok, false);
    assert.equal((res as any).code, 2);
    assert.match((res as any).message, /livraison 999 écartée/);
    assert.match((res as any).message, /réparer le fichier à la main/);
    assert.equal(readFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), 'utf8'), text);
  });
  it('plus de 20 livraisons relues : refus aussi (les suivantes seraient perdues)', async () => {
    await recordReleves([opening()], { runId: 'r1', now: NOW, scope: null, dir });
    const base = file().livraisons['10234'];
    const data = { schemaVersion: 1, livraisons: {} as Record<string, unknown> };
    for (let i = 0; i < 21; i++) data.livraisons[String(100 + i)] = { ...base, version: { id: String(100 + i), nom: 'v', mep: MEP } };
    writeFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), JSON.stringify(data));
    const res = await recordReleves([opening({ version: { id: '5', nom: 'v', mep: MEP } })], { runId: 'r2', now: NOW, scope: null, dir });
    assert.equal(res.recorded, 0);
    assert.match(res.warnings.join('\n'), /seules les 20 premières sont gardées/);
  });
  it('M1 : une écriture qui échoue pour un sujet ne retire que les comptes de ce sujet', async () => {
    subject('autre-sujet');
    // Un répertoire à la place du fichier temporaire fait échouer l'écriture de ce seul sujet (EISDIR, sans nouvel essai).
    mkdirSync(path.join(dir, 'autre-sujet', `suivi.json.${process.pid}.tmp`));
    const res = await recordReleves([opening(), opening({ sujet: 'autre-sujet' }), opening({ sujet: 'autre-sujet', version: { id: '55', nom: 'v2', mep: MEP } })], { runId: 'r1', now: NOW, scope: null, dir });
    assert.equal(res.recorded, 1);
    assert.equal(res.discarded, 2);
    assert.deepEqual(res.suivis.map((s) => s.sujet), ['refonte-panier']);
    assert.match(res.warnings.join('\n'), /Écriture de suivi\.json impossible pour un sujet/);
    assert.equal(file().livraisons['10234'].version.id, '10234');
  });
  it('M2 : requestClose refuse un suivi en attente (périmètre nul)', async () => {
    await recordReleves([{ sujet: 'refonte-panier', version: { id: '20', nom: 'att', mep: MEP }, attente: 'Quel écran ?' }], { runId: 'r1', now: NOW, scope: null, dir });
    const before = readFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), 'utf8');
    const res = await requestClose('refonte-panier', '20', NOW, { dir });
    assert.equal(res.ok, false);
    assert.equal((res as any).code, 2);
    assert.match((res as any).message, /en attente/);
    assert.equal(readFileSync(path.join(dir, 'refonte-panier', 'suivi.json'), 'utf8'), before);
  });
});
