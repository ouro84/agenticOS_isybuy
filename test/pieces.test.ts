import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { httpUrlProblem } from '../src/registry/schema.ts';
import { MAX_PIECE_URL, MAX_PIECES, parsePieces, pieceId, piecesFingerprint, readPieces } from '../src/runs/pieces.ts';
import type { Piece } from '../src/runs/pieces.ts';

const F = '```';
const block = (items: unknown[]): string => `Rapport.\n\n${F}pieces\n${JSON.stringify(items)}\n${F}\n`;
const pc = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  sujet: 'sujet-a',
  titre: 'Spécification',
  url: 'https://example.com/doc',
  source: 'Confluence',
  ...over,
});
const only = (over: Record<string, unknown>): ReturnType<typeof parsePieces> => parsePieces(block([pc(over)]));

describe('parsePieces', () => {
  it('lit une pièce complète avec id stable', () => {
    const r = parsePieces(block([pc({ raison: 'Décrit le périmètre' })]));
    assert.equal(r.error, null);
    assert.deepEqual(r.pieces, [{
      id: pieceId('sujet-a', 'https://example.com/doc'),
      subject: 'sujet-a',
      title: 'Spécification',
      url: 'https://example.com/doc',
      source: 'Confluence',
      reason: 'Décrit le périmètre',
    }]);
    assert.match(r.pieces[0].id, /^[0-9a-f]{16}$/);
    assert.deepEqual(r.warnings, []);
  });

  it('id : 16 premiers hexa du sha256 de sujet + saut de ligne + url', () => {
    assert.equal(pieceId('a', 'https://x.test/'), createHash('sha256').update('a\nhttps://x.test/', 'utf8').digest('hex').slice(0, 16));
    assert.equal(pieceId('a', 'https://x.test/'), pieceId('a', 'https://x.test/'));
    assert.notEqual(pieceId('a', 'https://x.test/'), pieceId('b', 'https://x.test/'));
    assert.notEqual(pieceId('a', 'https://x.test/1'), pieceId('a', 'https://x.test/2'));
  });

  it('raison absente : null', () => {
    assert.equal(parsePieces(block([pc()])).pieces[0].reason, null);
  });

  it('bloc absent, deux blocs, JSON invalide, trop gros', () => {
    assert.equal(parsePieces('rien').absent, true);
    assert.match(parsePieces(`${block([pc()])}${block([pc()])}`).error ?? '', /2 blocs/);
    assert.match(parsePieces(`${F}pieces\nnon\n${F}`).error ?? '', /JSON valide/);
    assert.match(parsePieces(block([pc({ titre: 'x'.repeat(70 * 1024) })])).error ?? '', /dépasse 64 Ko/);
  });

  it('trop d\'entrées : coupé à 50 avec avertissement', () => {
    const items = Array.from({ length: MAX_PIECES + 3 }, (_, i) => pc({ sujet: `s-${i}`, url: `https://example.com/${i}` }));
    const r = parsePieces(block(items));
    assert.equal(r.pieces.length, MAX_PIECES);
    assert.ok(r.warnings.some((w) => /premières/.test(w)));
  });

  it('plafond de 10 par sujet : au-delà, coupé avec avertissement', () => {
    const items = Array.from({ length: 13 }, (_, i) => pc({ url: `https://example.com/${i}` }));
    items.push(pc({ sujet: 'sujet-b', url: 'https://example.com/b' }));
    const r = parsePieces(block(items));
    assert.equal(r.pieces.filter((p) => p.subject === 'sujet-a').length, 10);
    assert.equal(r.pieces.filter((p) => p.subject === 'sujet-b').length, 1);
    assert.equal(r.warnings.filter((w) => /par sujet/.test(w)).length, 3);
  });

  it('dédoublonne par (sujet, url) et garde la première', () => {
    const r = parsePieces(block([pc({ titre: 'Un' }), pc({ titre: 'Deux' }), pc({ sujet: 'sujet-b', titre: 'Trois' })]));
    assert.deepEqual(r.pieces.map((p) => p.title), ['Un', 'Trois']);
    assert.ok(r.warnings.some((w) => /même sujet et même URL/.test(w)));
  });

  it('champ inconnu ignoré avec avertissement', () => {
    const r = only({ extra: 1 });
    assert.equal(r.pieces.length, 1);
    assert.match(r.warnings[0], /champ « extra » ignoré/);
  });

  it('refuse un sujet hors motif', () => {
    for (const sujet of ['Sujet', 'a b', '../x', 'a\nb', '', 3, undefined]) assert.equal(only({ sujet }).pieces.length, 0, String(sujet));
  });

  it('refuse un titre manquant, vide, sur plusieurs lignes', () => {
    for (const titre of [undefined, '', '   ', '​', 'a\nb', 'a\r\nb', 'a b', 5]) assert.equal(only({ titre }).pieces.length, 0, String(titre));
  });

  it('nettoie les invisibles du titre et coupe à 120', () => {
    const r = only({ titre: `  A​B‮${'x'.repeat(200)}  ` });
    assert.equal(r.pieces[0].title.length, 120);
    assert.ok(r.pieces[0].title.startsWith('AB'));
  });

  it('coupe la source à 30 et la raison à 200', () => {
    const r = only({ source: 's'.repeat(50), raison: 'r'.repeat(300) });
    assert.equal(r.pieces[0].source.length, 30);
    assert.equal(r.pieces[0].reason?.length, 200);
  });

  it('espace en position de coupe (titre 120, source 30, raison 200) : bords nettoyés, la liste se relit', () => {
    const r = only({ titre: `${'x'.repeat(119)} suite`, source: `${'s'.repeat(29)} suite`, raison: `${'r'.repeat(199)} suite` });
    assert.equal(r.pieces.length, 1);
    const [p] = r.pieces;
    assert.deepEqual([p.title.length, p.source.length, p.reason?.length], [119, 29, 199]);
    assert.notEqual(readPieces(r.pieces), null, 'readPieces exige des bords nets : une espace finale vidait toute la liste');
    for (const text of [p.title, p.source, p.reason!]) assert.equal(text, text.trim());
  });

  it('caractères de format retirés du titre, de la source et de la raison (U+00AD, U+2061, U+180E, étiquettes U+E0041)', () => {
    const noise = '\u00ad\u2061\u2062\u2063\u2064\u180e\u{e0041}\u{e007f}\ufff9\ufffa\ufffb';
    const r = only({ titre: `Cahier${noise} des charges`, source: `Share${noise}Point`, raison: `cité${noise} dans Teams` });
    assert.deepEqual([r.pieces[0].title, r.pieces[0].source, r.pieces[0].reason], ['Cahier des charges', 'SharePoint', 'cité dans Teams']);
    assert.notEqual(readPieces(r.pieces), null);
  });

  it('readPieces refuse un titre ou une source qui garde un caractère de format', () => {
    const base = parsePieces(block([pc()])).pieces;
    assert.equal(readPieces([{ ...base[0], title: 'Spéc\u00adification' }]), null);
    assert.equal(readPieces([{ ...base[0], source: 'Conf\u{e0041}luence' }]), null);
  });

  it('refuse une source absente ou sur plusieurs lignes', () => {
    for (const source of [undefined, '', 'a\nb']) assert.equal(only({ source }).pieces.length, 0);
  });

  it('raison sur plusieurs lignes : ignorée, pièce gardée', () => {
    const r = only({ raison: 'a\nb' });
    assert.equal(r.pieces.length, 1);
    assert.equal(r.pieces[0].reason, null);
    assert.ok(r.warnings.some((w) => /raison ignorée/.test(w)));
  });

  it('refuse les URL dangereuses ou mal formées', () => {
    const bad = [
      'javascript:alert(1)',
      'file:///etc/passwd',
      'ftp://example.com/x',
      'https://user:pass@example.com/',
      'https://user@example.com/',
      'https://example.com/a b',
      'https://example.com/a\nb',
      'https://example.com/​',
      'example.com/sans-schema',
      `https://example.com/${'a'.repeat(2000)}`,
      '',
      42,
      undefined,
    ];
    for (const url of bad) assert.equal(only({ url }).pieces.length, 0, String(url).slice(0, 40));
  });

  it('URL : 500 caractères au plus (au-delà, pièce écartée avec avertissement), pas de « | » (refusé par le CLI)', () => {
    const at = `https://example.com/${'a'.repeat(MAX_PIECE_URL - 'https://example.com/'.length)}`;
    assert.equal(at.length, MAX_PIECE_URL);
    assert.equal(only({ url: at }).pieces.length, 1);
    assert.notEqual(readPieces(only({ url: at }).pieces), null);
    const over = only({ url: `${at}b` });
    assert.equal(over.pieces.length, 0);
    assert.ok(over.warnings.some((w) => /500 caractères au plus/.test(w)), over.warnings.join('|'));
    const pipe = only({ url: 'https://example.com/a|b' });
    assert.equal(pipe.pieces.length, 0);
    assert.ok(pipe.warnings.some((w) => /\|/.test(w) && /écartée/.test(w)));
    const piece = (url: string): Piece => ({ id: pieceId('sujet-a', url), subject: 'sujet-a', title: 'T', url, source: 'S', reason: null });
    assert.equal(readPieces([piece(`${at}b`)]), null);
    assert.equal(readPieces([piece('https://example.com/a|b')]), null);
  });

  it('URL avec contrôle, caractère de format ou séparateur (U+00AD, U+2061, U+E0041, U+202E, U+200B, U+2028) : refusée à l’analyse et à la relecture', () => {
    for (const bad of ['\u00ad', '\u2061', '\u{e0041}', '\u202e', '\u200b', '\u2028', '\u2029', '\u180e', '\ufff9', '\u0085']) {
      const url = `https://example.com/a${bad}b`;
      assert.equal(only({ url }).pieces.length, 0, JSON.stringify(bad));
      const piece: Piece = { id: pieceId('sujet-a', url), subject: 'sujet-a', title: 'T', url, source: 'S', reason: null };
      assert.equal(readPieces([piece]), null, JSON.stringify(bad));
      assert.notEqual(httpUrlProblem(url), null, JSON.stringify(bad));
    }
  });

  it('avertissements plafonnés à 20, puis « … et N autres »', () => {
    const many = Array.from({ length: 30 }, () => ({ sujet: 'Mauvais Sujet' }));
    const capped = parsePieces(block(many)).warnings;
    assert.equal(capped.length, 21);
    assert.equal(capped[20], '… et 10 autres');
    const few = parsePieces(block(many.slice(0, 20))).warnings;
    assert.equal(few.length, 20);
    assert.ok(!few.some((w) => w.startsWith('… et')));
    const one = parsePieces(block(many.slice(0, 21))).warnings;
    assert.equal(one[20], '… et 1 autre');
  });

  it('un avertissement ne recopie pas la valeur fautive', () => {
    const secret = 'SECRET-VALEUR';
    const r = parsePieces(block([
      pc({ url: `https://user:${secret}@example.com/` }),
      pc({ sujet: `${secret} X` }),
      pc({ titre: `${secret}\nsuite` }),
      pc({ source: `${secret}\nsuite` }),
    ]));
    assert.equal(r.pieces.length, 0);
    for (const w of r.warnings) assert.ok(!w.includes(secret), w);
  });

  it('écarte une entrée non objet', () => {
    const r = parsePieces(block([pc(), 'x'] as unknown[]));
    assert.equal(r.pieces.length, 1);
    assert.equal(r.warnings.length, 1);
  });
});

describe('piecesFingerprint', () => {
  const list = (): Piece[] => parsePieces(block([pc(), pc({ url: 'https://example.com/2', raison: 'r' })])).pieces;

  it('sha256 hexadécimal de 64 caractères, déterministe', () => {
    const fp = piecesFingerprint(list());
    assert.match(fp, /^[0-9a-f]{64}$/);
    assert.equal(fp, piecesFingerprint(list()));
  });

  it('change avec un champ, l\'ordre ou la longueur', () => {
    const base = piecesFingerprint(list());
    const l = list();
    assert.notEqual(piecesFingerprint([{ ...l[0], title: 'Autre' }, l[1]]), base);
    assert.notEqual(piecesFingerprint([l[1], l[0]]), base);
    assert.notEqual(piecesFingerprint([l[0]]), base);
    assert.notEqual(piecesFingerprint([l[0], { ...l[1], reason: null }]), base);
  });
});

describe('readPieces', () => {
  const good = (): Piece[] => parsePieces(block([pc(), pc({ url: 'https://example.com/2', raison: 'r' })])).pieces;
  const roundTrip = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

  it('relit une liste valide, identique à l\'analyse', () => {
    assert.deepEqual(readPieces(roundTrip(good())), good());
  });

  it('liste vide : acceptée', () => {
    assert.deepEqual(readPieces([]), []);
  });

  it('refuse ce qui n\'est pas un tableau, ou trop long', () => {
    for (const v of [null, undefined, {}, 'x', 3]) assert.equal(readPieces(v), null);
    const many = Array.from({ length: MAX_PIECES + 1 }, (_, i) => {
      const url = `https://example.com/${i}`;
      return { id: pieceId(`s-${i}`, url), subject: `s-${i}`, title: 't', url, source: 's', reason: null };
    });
    assert.equal(readPieces(many), null);
  });

  it('refuse une pièce corrompue', () => {
    const corrupt: Array<(p: Record<string, unknown>) => void> = [
      (p) => { p.id = 'abc'; },
      (p) => { p.id = 'a'.repeat(16); },
      (p) => { delete p.id; },
      (p) => { p.subject = 'Autre Sujet'; },
      (p) => { p.subject = 3; },
      (p) => { p.title = ''; },
      (p) => { p.title = 'a\nb'; },
      (p) => { p.title = 'a​b'; },
      (p) => { p.title = 'x'.repeat(121); },
      (p) => { p.title = null; },
      (p) => { p.source = 'x'.repeat(31); },
      (p) => { p.source = ' '; },
      (p) => { p.reason = ''; },
      (p) => { p.reason = 'a\nb'; },
      (p) => { p.reason = 'x'.repeat(201); },
      (p) => { p.reason = 4; },
      (p) => { delete p.reason; },
      (p) => { p.url = 'javascript:alert(1)'; p.id = pieceId(String(p.subject), String(p.url)); },
      (p) => { p.url = 'https://u:p@example.com/'; p.id = pieceId(String(p.subject), String(p.url)); },
      (p) => { p.url = 'https://example.com/changee'; },
    ];
    for (const [i, mutate] of corrupt.entries()) {
      const data = roundTrip(good()) as Array<Record<string, unknown>>;
      mutate(data[0]);
      assert.equal(readPieces(data), null, `cas ${i}`);
    }
  });

  it('refuse un élément qui n\'est pas un objet', () => {
    assert.equal(readPieces([null]), null);
    assert.equal(readPieces(['x']), null);
    assert.equal(readPieces([[]]), null);
  });

  it('refuse un doublon et le dépassement par sujet', () => {
    const l = roundTrip(good()) as unknown[];
    assert.equal(readPieces([l[0], l[0]]), null);
    const eleven = Array.from({ length: 11 }, (_, i) => {
      const url = `https://example.com/${i}`;
      return { id: pieceId('sujet-a', url), subject: 'sujet-a', title: 't', url, source: 's', reason: null };
    });
    assert.equal(readPieces(eleven), null);
    assert.notEqual(readPieces(eleven.slice(0, 10)), null);
  });
});
