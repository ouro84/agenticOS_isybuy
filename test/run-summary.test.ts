// #79, ADR-0034 : fonctions pures de vue de src/registry/view.ts (paramètre principal d'un run, parcours, rattachement
// au sujet) et leurs points d'appel dans src/server/view.ts (runSummary, legacySummary, actionSummary).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { journeysView, paramPreviewOf, subjectFieldsOf, subjectRefsOf } from '../src/registry/view.ts';
import type { Action, Journey } from '../src/registry/schema.ts';
import type { RunMeta } from '../src/runs/store.ts';
import { SubjectIndex } from '../src/server/subjects.ts';
import type { SubjectSnapshot } from '../src/server/subjects.ts';
import { actionSummary, legacySummary, runSummary } from '../src/server/view.ts';
import { runMeta } from './fixtures/runs/setup.ts';

type Declared = { name?: unknown; type?: unknown; required?: unknown; default?: unknown };
const decl = (name: string, extra: Record<string, unknown> = {}): Declared => ({ name, type: 'string', required: false, ...extra });

/** Entrée minimale de paramPreviewOf : `declared` absent = instantané sans tableau `params`. */
function metaOf(params: unknown, declared?: unknown): Pick<RunMeta, 'params' | 'action'> {
  return { params, action: declared === undefined ? {} : { params: declared } } as unknown as Pick<RunMeta, 'params' | 'action'>;
}

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

describe('paramPreviewOf : choix du paramètre principal (ADR-0034 §1)', () => {
  it('premier paramètre required, dans l’ordre de déclaration de l’instantané', () => {
    const preview = paramPreviewOf(metaOf({ a: '1', b: '2', c: '3' }, [decl('a'), decl('b', { required: true }), decl('c', { required: true })]));
    assert.deepEqual(preview, { name: 'b', value: '2', truncated: false, others: 2 });
  });

  it('l’ordre vient de meta.action.params, pas de l’ordre des clés de meta.params', () => {
    const preview = paramPreviewOf(metaOf({ z: 'dernier', a: 'premier' }, [decl('a'), decl('z')]));
    assert.equal(preview?.name, 'a');
  });

  it('à défaut de required, premier dont la valeur diffère de son défaut (sans défaut : diffère)', () => {
    const declared = [decl('a', { default: 'x' }), decl('b', { default: 'y' }), decl('c')];
    assert.equal(paramPreviewOf(metaOf({ a: 'x', b: 'z', c: 'w' }, declared))?.name, 'b');
    assert.equal(paramPreviewOf(metaOf({ a: 'x', b: 'y', c: 'w' }, declared))?.name, 'c');
  });

  it('sinon le premier', () => {
    const preview = paramPreviewOf(metaOf({ a: 'x', b: 'y' }, [decl('a', { default: 'x' }), decl('b', { default: 'y' })]));
    assert.deepEqual(preview, { name: 'a', value: 'x', truncated: false, others: 1 });
  });

  it('le paramètre questions est ignoré, y compris du décompte', () => {
    const preview = paramPreviewOf(metaOf({ q: 'Question composée par le CLI', ticket: 'IDT-1' }, [decl('q', { type: 'questions', required: true }), decl('ticket')]));
    assert.deepEqual(preview, { name: 'ticket', value: 'IDT-1', truncated: false, others: 0 });
    assert.equal(paramPreviewOf(metaOf({ q: 'seule' }, [decl('q', { type: 'questions' })])), null);
  });

  it('un nom absent de l’instantané est ignoré quand l’instantané déclare ses paramètres', () => {
    const preview = paramPreviewOf(metaOf({ a: '1', intrus: '2' }, [decl('a')]));
    assert.deepEqual(preview, { name: 'a', value: '1', truncated: false, others: 0 });
    assert.equal(paramPreviewOf(metaOf({ intrus: '2' }, [decl('a')])), null);
    assert.equal(paramPreviewOf(metaOf({ intrus: '2' }, [])), null, 'instantané qui ne déclare rien');
  });

  it('un paramètre déclaré mais absent de meta.params ne compte pas', () => {
    const preview = paramPreviewOf(metaOf({ b: '2' }, [decl('a', { required: true }), decl('b')]));
    assert.deepEqual(preview, { name: 'b', value: '2', truncated: false, others: 0 });
  });

  it('meta.action.params absent ou illisible : ordre des clés de meta.params, règle « premier » seule', () => {
    const preview = paramPreviewOf(metaOf({ zeta: '1', alpha: '2' }));
    assert.deepEqual(preview, { name: 'zeta', value: '1', truncated: false, others: 1 });
    for (const broken of [null, 'texte', 12, { a: 1 }, true]) {
      assert.equal(paramPreviewOf(metaOf({ zeta: '1', alpha: '2' }, broken))?.name, 'zeta', JSON.stringify(broken));
    }
    // Sans instantané du tout (meta.action absent ou non objet).
    assert.equal(paramPreviewOf({ params: { a: 'x' }, action: undefined } as never)?.name, 'a');
    assert.equal(paramPreviewOf({ params: { a: 'x' }, action: null } as never)?.name, 'a');
    assert.equal(paramPreviewOf({ params: { a: 'x' }, action: 'texte' } as never)?.name, 'a');
  });

  it('meta.params absent, null, tableau ou non objet : aucun aperçu', () => {
    for (const params of [undefined, null, [], ['a', 'b'], 'texte', 12, true, {}]) {
      assert.equal(paramPreviewOf(metaOf(params, [decl('a')])), null, JSON.stringify(params));
      assert.equal(paramPreviewOf(metaOf(params)), null, JSON.stringify(params));
    }
    assert.equal(paramPreviewOf({} as never), null);
  });

  it('others compte les autres paramètres retenus, pas les valeurs vides ni non textuelles', () => {
    const declared = [decl('a'), decl('b'), decl('c'), decl('d'), decl('e')];
    const preview = paramPreviewOf(metaOf({ a: 'un', b: 'deux', c: '   ', d: 5, e: '\u202e \n' }, declared));
    assert.deepEqual(preview, { name: 'a', value: 'un', truncated: false, others: 1 });
  });

  it('valeur non textuelle ignorée, nom hors motif ignoré', () => {
    const declared = [decl('a'), decl('b'), decl('c'), decl('d'), decl('mauvais-nom'), decl('autre nom'), decl('1abc'), decl('bon')];
    const params = { a: 5, b: { x: 1 }, c: null, d: ['x'], 'mauvais-nom': 'x', 'autre nom': 'x', '1abc': 'x', bon: 'ok' };
    assert.deepEqual(paramPreviewOf(metaOf(params, declared)), { name: 'bon', value: 'ok', truncated: false, others: 0 });
    // Sans instantané, le même tri se fait sur les clés de meta.params.
    assert.deepEqual(paramPreviewOf(metaOf(params)), { name: 'bon', value: 'ok', truncated: false, others: 0 });
  });

  it('nom de plus de 64 caractères ignoré', () => {
    const long = 'a'.repeat(65);
    const preview = paramPreviewOf(metaOf({ [long]: 'x', ok: 'y' }));
    assert.equal(preview?.name, 'ok');
    assert.equal(paramPreviewOf(metaOf({ ['a'.repeat(64)]: 'x' }))?.name, 'a'.repeat(64));
  });
});

describe('paramPreviewOf : nettoyage, longueur, secrets', () => {
  const valueOf = (value: string, name = 'texte') => paramPreviewOf(metaOf({ [name]: value }));

  it('texte multi-ligne aplati sur une ligne, espaces réduites, bords retirés', () => {
    assert.equal(valueOf('  ligne 1\r\n\r\nligne\t2\u2028ligne\u20293 ')?.value, 'ligne 1 ligne 2 ligne 3');
    assert.equal(valueOf('a\u0000b\u007fc\u0085d')?.value, 'a b c d');
  });

  it('caractères de direction du texte (U+202E, U+2066, U+200F…) remplacés par une espace', () => {
    assert.equal(valueOf('abc\u202edef')?.value, 'abc def');
    assert.equal(valueOf('abc\u2066def\u2069ghi')?.value, 'abc def ghi');
    assert.equal(valueOf('abc\u200fdef\u200eghi')?.value, 'abc def ghi');
    for (const code of [0x061c, 0x200b, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]) {
      const value = valueOf(`x${String.fromCodePoint(code)}y`)?.value;
      assert.equal(value, 'x y', `U+${code.toString(16)}`);
    }
    assert.equal(valueOf('\u202e\u202e')?.value, undefined, 'que des caractères de direction : rien à afficher');
  });

  it('espace de largeur nulle (U+200B) et marque de lettre arabe (U+061C) retirées comme les caractères de direction', () => {
    const zwsp = String.fromCodePoint(0x200b);
    const alm = String.fromCodePoint(0x061c);
    assert.equal(valueOf(`IDT${zwsp}-${zwsp}4521`)?.value, 'IDT - 4521', 'une valeur ne se cache pas derrière des espaces invisibles');
    assert.equal(valueOf(`abc${alm}def`)?.value, 'abc def');
    assert.equal(valueOf(`${zwsp}${alm}${zwsp}`)?.value, undefined, 'que des invisibles : rien à afficher');
    assert.equal(paramPreviewOf(metaOf({ a: `${zwsp}${alm}`, b: 'ok' }))?.name, 'b', 'valeur vide après nettoyage : ignorée');
    assert.equal(paramPreviewOf(metaOf({ a: 'un', b: zwsp }))?.others, 0, 'une valeur faite d’invisibles ne compte pas dans others');
  });

  it('80 points de code : une valeur de 80 passe entière, 81 est coupée avec « … » et truncated', () => {
    const exact = valueOf('a'.repeat(80));
    assert.deepEqual([exact?.value.length, exact?.truncated], [80, false]);
    const cut = valueOf('a'.repeat(81));
    assert.equal(cut?.truncated, true);
    assert.equal(Array.from(cut?.value ?? '').length, 80, '« … » compris');
    assert.ok(cut?.value.endsWith('…'));
  });

  it('coupure jamais au milieu d’une paire de substitution (emoji à la frontière)', () => {
    // 78 caractères, un emoji (point de code 79), puis le reste : la coupure tombe juste après l'emoji.
    const preview = valueOf(`${'a'.repeat(78)}😀${'b'.repeat(20)}`);
    assert.equal(preview?.truncated, true);
    assert.equal(Array.from(preview?.value ?? '').length, 80);
    assert.ok(preview?.value.endsWith('😀…'), preview?.value);
    assert.doesNotMatch(preview?.value ?? '', LONE_SURROGATE);
    // Emoji sur le 80e point de code : il saute avec la coupure, pas de moitié de paire.
    const second = valueOf(`${'a'.repeat(79)}😀${'b'.repeat(20)}`);
    assert.equal(Array.from(second?.value ?? '').length, 80);
    assert.doesNotMatch(second?.value ?? '', LONE_SURROGATE);
    assert.equal(second?.truncated, true);
    // Que des emojis : 80 passent, 81 sont coupés.
    assert.equal(valueOf('😀'.repeat(80))?.truncated, false);
    const emojis = valueOf('😀'.repeat(81));
    assert.equal(emojis?.truncated, true);
    assert.equal(Array.from(emojis?.value ?? '').length, 80);
    assert.doesNotMatch(emojis?.value ?? '', LONE_SURROGATE);
  });

  it('nom sensible : valeur entière masquée, sans casse', () => {
    for (const name of ['token', 'api_key', 'Credential', 'user_password', 'MY_SECRET', 'apikey', 'dbPasswd', 'pwd', 'AccessToken']) {
      const preview = valueOf('valeur-confidentielle', name);
      assert.deepEqual(preview, { name, value: '••••', truncated: false, others: 0 }, name);
    }
    assert.equal(valueOf('IDT-4521', 'ticket')?.value, 'IDT-4521');
  });

  it('jeton long (un mot de 32 caractères ou plus mêlant lettres et chiffres) masqué', () => {
    assert.equal(valueOf('a1'.repeat(16))?.value, '••••');
    assert.equal(valueOf('Abc123-_'.repeat(6))?.value, '••••');
    assert.equal(valueOf('x'.repeat(31) + '1')?.value, '••••', '32 caractères pile');
    assert.equal(valueOf('a1'.repeat(15) + 'a')?.value, 'a1'.repeat(15) + 'a', '31 caractères : pas un jeton');
    assert.equal(valueOf('a'.repeat(40))?.value, 'a'.repeat(40), 'que des lettres : pas un jeton');
    assert.equal(valueOf('1'.repeat(40))?.value, '1'.repeat(40), 'que des chiffres : pas un jeton');
    assert.equal(valueOf(`${'a1'.repeat(16)} suite`)?.value, `${'a1'.repeat(16)} suite`, 'plusieurs mots : pas un jeton seul');
    const wholeMask = valueOf('a1'.repeat(5_000));
    assert.deepEqual([wholeMask?.value, wholeMask?.truncated], ['••••', false]);
  });

  it('identifiants dans une URL et clé=valeur masqués par maskSecrets', () => {
    const url = valueOf('voir https://jean:motdepasse@exemple.test/page')?.value ?? '';
    assert.ok(url.includes('••••'), url);
    assert.ok(!url.includes('motdepasse') && !url.includes('jean:'), url);
    const pair = valueOf('lancer avec api_key=sk-abc123 puis voir')?.value ?? '';
    assert.ok(pair.includes('••••'), pair);
    assert.ok(!pair.includes('sk-abc123'), pair);
    const bearer = valueOf('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9')?.value ?? '';
    assert.ok(!bearer.includes('eyJhbGci'), bearer);
  });

  it('le masquage passe avant la coupure : un secret à cheval sur la frontière ne fuit pas', () => {
    const preview = valueOf(`${'a'.repeat(70)} token=SECRETSECRETSECRETSECRET reste`);
    const value = preview?.value ?? '';
    assert.ok(!value.includes('SECRET'), value);
    assert.ok(Array.from(value).length <= 80);
  });

  it('valeur énorme : texte borné à 80 points de code, truncated, même si le masque réduit le texte', () => {
    const preview = valueOf('x'.repeat(10_000));
    assert.equal(Array.from(preview?.value ?? '').length, 80);
    assert.equal(preview?.truncated, true);
    const masked = valueOf(`token=${'y'.repeat(10_000)}`);
    assert.ok(Array.from(masked?.value ?? '').length <= 80);
    assert.ok(masked?.value.includes('••••'));
    assert.equal(masked?.truncated, true, 'la suite au-delà de la fenêtre examinée est coupée : truncated');
  });
});

describe('paramPreviewOf : valeurs hostiles (point de revue 1)', () => {
  it('HTML, Markdown, javascript:, saut de ligne : texte inerte rendu tel quel, jamais interprété', () => {
    for (const hostile of [
      '<img src=x onerror=alert(1)>',
      '<script>alert(1)</script>',
      '[clic](javascript:alert(1))',
      '![x](http://exemple.test/x.png)',
      'javascript:alert(1)',
      '# titre **gras** `code`',
      'a\nb\r\nc',
    ]) {
      const preview = paramPreviewOf(metaOf({ texte: hostile }, [decl('texte', { type: 'text', required: true })]));
      assert.ok(preview, hostile);
      assert.equal(typeof preview.value, 'string');
      assert.doesNotMatch(preview.value, /[\r\n]/);
      assert.equal(preview.value, hostile.replace(/\s+/g, ' ').trim(), 'même texte, aplati seulement');
      assert.ok(Array.from(preview.value).length <= 80);
    }
  });

  it('10 000 caractères, U+202E, retours à la ligne mêlés : une ligne de 80 points de code au plus, sans caractère de direction', () => {
    const hostile = `\u202e${'ab\n'.repeat(5_000)}\u2066fin`;
    const preview = paramPreviewOf(metaOf({ texte: hostile }));
    assert.ok(preview);
    assert.ok(Array.from(preview.value).length <= 80);
    assert.equal(preview.truncated, true);
    assert.doesNotMatch(preview.value, /[\u202a-\u202e\u2066-\u2069\u200e\u200f\r\n]/);
  });

  it('nom __proto__ ou constructor : lu comme une propriété propre seulement, aucune pollution de prototype', () => {
    const polluted = JSON.parse('{"__proto__": "evil", "constructor": "ctor", "ticket": "IDT-1"}');
    const preview = paramPreviewOf(metaOf(polluted));
    assert.deepEqual(preview, { name: '__proto__', value: 'evil', truncated: false, others: 2 });
    assert.equal(({} as Record<string, unknown>).evil, undefined);
    assert.equal(Object.getPrototypeOf(preview), Object.prototype);
    assert.equal(Object.getPrototypeOf({}), Object.prototype);
    // Une valeur objet sous __proto__ n'est pas du texte : ignorée, jamais fusionnée.
    const nested = JSON.parse('{"__proto__": {"polluted": "oui"}, "ok": "x"}');
    assert.deepEqual(paramPreviewOf(metaOf(nested)), { name: 'ok', value: 'x', truncated: false, others: 0 });
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    // Déclaré mais absent de meta.params : le prototype n'est jamais lu (toString, constructor, __proto__).
    for (const name of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
      assert.equal(paramPreviewOf(metaOf({}, [decl(name, { required: true })])), null, name);
      assert.equal(paramPreviewOf(metaOf({ autre: 'x' }, [decl(name, { required: true })])), null, name);
    }
    // Déclaré et présent comme propriété propre : retenu comme les autres.
    assert.equal(paramPreviewOf(metaOf(JSON.parse('{"constructor":"ctor"}'), [decl('constructor')]))?.value, 'ctor');
  });
});

/** Params dont chaque accès (énumération, lecture, descripteur) est compté : prouve qu'un second appel ne recalcule rien. */
function counted(target: Record<string, unknown>): { params: Record<string, unknown>; touches: () => number } {
  let touches = 0;
  const params = new Proxy(target, {
    ownKeys: (object) => (touches++, Reflect.ownKeys(object)),
    get: (object, key) => (touches++, Reflect.get(object, key)),
    has: (object, key) => (touches++, Reflect.has(object, key)),
    getOwnPropertyDescriptor: (object, key) => (touches++, Reflect.getOwnPropertyDescriptor(object, key)),
  });
  return { params, touches: () => touches };
}

describe('paramPreviewOf : mémo par objet meta (revue finale de #79)', () => {
  it('deux appels sur le même objet meta : un seul calcul, mêmes résultats', () => {
    const { params, touches } = counted({ ticket: 'IDT-1', cadre: 'x', n: 'y' });
    const meta = metaOf(params);
    const first = paramPreviewOf(meta);
    const afterFirst = touches();
    assert.ok(afterFirst > 0);
    const second = paramPreviewOf(meta);
    assert.equal(touches(), afterFirst, 'le second appel ne touche plus aux paramètres');
    assert.deepEqual(second, first);
    assert.deepEqual(first, { name: 'ticket', value: 'IDT-1', truncated: false, others: 2 });
  });

  it('un objet meta différent recalcule, même avec les mêmes valeurs', () => {
    const { params, touches } = counted({ ticket: 'IDT-1' });
    paramPreviewOf(metaOf(params));
    const afterFirst = touches();
    paramPreviewOf(metaOf(params));
    assert.ok(touches() > afterFirst);
  });

  it('même résultat qu’un calcul à froid, y compris null ; l’appelant peut modifier sa copie sans fausser la suivante', () => {
    const meta = metaOf({ a: 'x', b: 'y' }, [decl('a'), decl('b', { required: true })]);
    const cold = paramPreviewOf(metaOf({ a: 'x', b: 'y' }, [decl('a'), decl('b', { required: true })]));
    const first = paramPreviewOf(meta);
    assert.deepEqual(first, cold);
    (first as { value: string }).value = 'modifié';
    assert.deepEqual(paramPreviewOf(meta), cold);
    const empty = metaOf({});
    assert.equal(paramPreviewOf(empty), null);
    assert.equal(paramPreviewOf(empty), null);
    assert.equal(paramPreviewOf(null as never), null, 'meta absent : rien, sans lever');
  });
});

describe('paramPreviewOf : meta.json modifié (point de revue 2)', () => {
  it('10 000 clés dans meta.params : jamais d’exception, au plus MAX_SCANNED valeurs lues, aperçu partiel', () => {
    const target: Record<string, string> = {};
    for (let n = 0; n < 10_000; n++) target[`p${n}`] = `valeur ${n} ${'x'.repeat(200)}`;
    // Preuve de borne sans horloge : on compte les valeurs réellement lues (le coût se mesure en lectures, pas en secondes).
    let valueReads = 0;
    const params = new Proxy(target, {
      get(object, key) {
        if (typeof key === 'string' && key.startsWith('p')) valueReads++;
        return Reflect.get(object, key);
      },
    });
    const preview = paramPreviewOf(metaOf(params));
    assert.ok(valueReads > 0 && valueReads <= 200, `valeurs lues : ${valueReads}`);
    assert.equal(preview?.name, 'p0');
    assert.ok(preview.others >= 1 && preview.others < 10_000, `others borné : ${preview.others}`);
    assert.ok(preview.others <= 199, `others plafonné par MAX_SCANNED : ${preview.others}`);
  });

  it('10 000 entrées dans meta.action.params : jamais d’exception', () => {
    const declared = Array.from({ length: 10_000 }, (_, n) => decl(`p${n}`));
    const preview = paramPreviewOf(metaOf({ p0: 'premier', p9999: 'dernier' }, declared));
    assert.equal(preview?.name, 'p0');
  });

  it('entrées d’instantané sans nom texte : ignorées, aperçu partiel', () => {
    const declared = [null, 5, 'texte', [], {}, { name: 7 }, { name: null }, { name: 'mauvais-nom' }, decl('ok', { required: true })];
    assert.deepEqual(paramPreviewOf(metaOf({ ok: 'v', 7: 'x' }, declared)), { name: 'ok', value: 'v', truncated: false, others: 0 });
    assert.equal(paramPreviewOf(metaOf({ ok: 'v' }, [null, 5, {}])), null, 'aucune entrée utilisable : rien retenu');
  });

  it('required, type et default hors type ne font pas lever : required non booléen ignoré, default non texte ignoré', () => {
    const declared = [decl('a', { required: 'oui' }), decl('b', { required: 1 }), decl('c', { required: true }), decl('d', { default: 5 }), decl('e', { type: 12 })];
    assert.equal(paramPreviewOf(metaOf({ a: '1', b: '2', c: '3', d: '4', e: '5' }, declared))?.name, 'c');
    assert.equal(paramPreviewOf(metaOf({ a: '1', d: '4' }, [decl('a', { default: 5 }), decl('d')]))?.name, 'a');
  });

  it('paramètre déclaré deux fois : compté une fois', () => {
    const preview = paramPreviewOf(metaOf({ a: '1', b: '2' }, [decl('a'), decl('a', { required: true }), decl('b')]));
    assert.equal(preview?.others, 1);
  });
});

describe('runSummary, legacySummary, actionSummary', () => {
  const entryOf = (patch: Record<string, unknown>) => {
    const meta = runMeta('2026-11-essai-ab12', patch);
    return { folder: String(meta.id), meta: meta as unknown as RunMeta, marks: { readAt: null }, hasTranscript: false, transcriptSize: null, metaStat: { mtimeMs: 0, size: 0 }, marksStat: null, reportCache: null } as never;
  };

  it('runSummary pose paramPreview (celui de paramPreviewOf)', () => {
    const base = runMeta('2026-11-essai-ab12') as { action: Record<string, unknown> };
    const patch = {
      params: { ticket: 'IDT-4521', mode: 'complet' },
      action: { ...base.action, params: [decl('ticket', { required: true }), decl('mode', { default: 'complet' })] },
    };
    const summary = runSummary(entryOf(patch));
    assert.deepEqual(summary.paramPreview, { name: 'ticket', value: 'IDT-4521', truncated: false, others: 1 });
    assert.deepEqual(summary.paramPreview, paramPreviewOf(patch as never));
  });

  it('runSummary pose model et costByModel (#81) ; null quand le meta.json ne les porte pas', () => {
    const summary = runSummary(entryOf({ model: 'claude-sonnet-5-5', costByModel: { 'claude-sonnet-5-5': 0.4 } }));
    assert.equal(summary.model, 'claude-sonnet-5-5');
    assert.deepEqual(summary.costByModel, { 'claude-sonnet-5-5': 0.4 });
    const before = runSummary(entryOf({}));
    assert.equal(before.model, null);
    assert.equal(before.costByModel, null);
  });

  it('runSummary : params vide → paramPreview null ; meta abîmé → pas d’exception ; les autres champs ne bougent pas', () => {
    assert.equal(runSummary(entryOf({ params: {} })).paramPreview, null);
    for (const params of [null, [], 'texte', 12, JSON.parse('{"__proto__":"x"}')]) {
      assert.doesNotThrow(() => runSummary(entryOf({ params })));
    }
    const summary = runSummary(entryOf({ params: { a: 'x' } }));
    assert.equal(summary.actionId, 'essai');
    assert.equal(summary.legacy, false);
    assert.ok(!('subjectId' in summary), 'runSummary ne pose pas subjectId : la route /api/runs le fait');
    assert.ok(!('subjectInferred' in summary));
  });

  it('entrée héritée : paramPreview null', () => {
    const summary = legacySummary({
      id: 'legacy:2026-10-13T14:31:13|hygiene|OK', legacy: true, provider: 'AgentPO', routine: 'hygiene', rawStatus: 'OK', actionId: 'audit-hygiene',
      actionKnown: true, status: 'OK', cause: null, startedAt: '2026-10-13T14:31:13.000Z', endedAt: '2026-10-13T14:31:20.000Z', durationMs: null, reportPath: null,
    }, () => undefined);
    assert.equal(summary.paramPreview, null);
    assert.ok(!('subjectId' in summary));
  });

  const scriptAction = (patch: Record<string, unknown> = {}): Action => ({
    id: 'a', label: 'A', provider: 'P', cwd: '/x', params: [], timeoutMs: 1, allowedTools: [], outputs: [], source: { file: 'f', line: 1 },
    runner: 'script', command: 'x.ps1', args: [], ...patch,
  }) as Action;

  it('actionSummary : details sur liste blanche (ADR-0040), null sans texte', () => {
    assert.deepEqual(actionSummary(scriptAction({ details: { depart: 'D', arrivee: 'A' } }), []).details, { depart: 'D', arrivee: 'A' });
    assert.equal(actionSummary(scriptAction(), []).details, null);
    assert.equal(actionSummary(scriptAction({ details: {} }), []).details, null);
    assert.equal(actionSummary(scriptAction({ details: { depart: '' } }), []).details, null);
    assert.deepEqual(actionSummary(scriptAction({ details: { deroule: 'R', intrus: 'x', arrivee: 7 } }), []).details, { deroule: 'R' }, 'clé inconnue et non-texte écartés');
    const hostile = '<img src=x onerror=alert(1)>';
    assert.equal(actionSummary(scriptAction({ details: { depart: hostile } }), []).details?.depart, hostile, 'texte brut : rendu tel quel');
  });

  it('actionSummary : outputs, copie des globs déclarés', () => {
    const action = scriptAction({ outputs: ['journal/sorties/*.md', 'docs/**/*.html'] });
    const summary = actionSummary(action, []);
    assert.deepEqual(summary.outputs, ['journal/sorties/*.md', 'docs/**/*.html']);
    summary.outputs.push('intrus');
    assert.equal(action.outputs.length, 2, 'copie, pas le tableau du registre');
    assert.deepEqual(actionSummary(scriptAction(), []).outputs, []);
  });

  it('actionSummary : modelDefault (#81) — manifeste, fiche d’agent, defaultModel, inherit ; null hors claude', () => {
    const claude = (patch: Record<string, unknown> = {}): Action => ({ ...scriptAction(), runner: 'claude', ...patch }) as unknown as Action;
    assert.deepEqual(actionSummary(claude({ model: 'haiku' }), [], [], 'sonnet').modelDefault, { kind: 'named', name: 'haiku' });
    assert.deepEqual(actionSummary(claude({ agent: 'product-agent-refinement' }), [], [], 'sonnet').modelDefault, { kind: 'agent' });
    assert.deepEqual(actionSummary(claude(), [], [], 'sonnet').modelDefault, { kind: 'named', name: 'sonnet' });
    assert.deepEqual(actionSummary(claude(), [], [], 'inherit').modelDefault, { kind: 'claude-code' });
    assert.equal(actionSummary(scriptAction(), [], [], 'sonnet').modelDefault, null);
  });

  it('actionSummary : description reprise du registre, null sans elle', () => {
    assert.equal(actionSummary(scriptAction({ description: 'Prépare le CR.' }), []).description, 'Prépare le CR.');
    assert.equal(actionSummary(scriptAction(), []).description, null);
    assert.equal(actionSummary(scriptAction({ description: '' }), []).description, null);
    assert.equal(actionSummary(scriptAction({ description: 42 }), []).description, null, 'jamais autre chose que du texte');
    const hostile = '<script>alert(1)</script> **gras**';
    assert.equal(actionSummary(scriptAction({ description: hostile }), []).description, hostile, 'texte brut : rendu tel quel');
  });

  it('actionSummary : providesTodo vrai (D174) pour une action claude qui fournit la to-do, absent sinon', () => {
    const claude = (patch: Record<string, unknown> = {}): Action => ({ ...scriptAction(), runner: 'claude', ...patch }) as unknown as Action;
    assert.equal(actionSummary(claude({ provides: 'todo' }), []).providesTodo, true);
    assert.ok(!('providesTodo' in actionSummary(claude(), [])), 'sans fournit : pas de champ');
    assert.ok(!('providesTodo' in actionSummary(scriptAction({ provides: 'todo' }), [])), 'seule une action claude fournit (comme todo.ts)');
  });
});

describe('journeysView', () => {
  const journey = (patch: Partial<Journey> = {}): Journey => ({
    id: 'evolution', label: 'Évolution', provider: 'AgentPO',
    steps: [
      { id: 'cadrage', label: 'Cadrage', action: 'cadrer', after: [], params: { ticket: '{{sujet.jira}}' }, source: { file: 'm.yaml', line: 3 } },
      { id: 'validation', label: 'Validation', after: ['cadrage'], params: {}, source: { file: 'm.yaml', line: 8 } },
      { id: 'fantome', label: 'Fantôme', declaredAction: 'disparue', after: ['validation'], params: {}, source: { file: 'm.yaml', line: 12 } },
      { id: 'recette', label: 'Recette', action: 'recetter', after: ['validation'], params: {}, source: { file: 'm.yaml', line: 16 } },
    ],
    source: { file: 'm.yaml', line: 1 },
    ...patch,
  });

  it('id, libellé, fournisseur, étapes dans l’ordre ; actionId nul pour un jalon ou une action disparue ; after ; rien d’autre', () => {
    assert.deepEqual(journeysView([journey()]), [{
      id: 'evolution', label: 'Évolution', provider: 'AgentPO',
      steps: [
        { id: 'cadrage', label: 'Cadrage', actionId: 'cadrer', after: [] },
        { id: 'validation', label: 'Validation', actionId: null, after: ['cadrage'] },
        { id: 'fantome', label: 'Fantôme', actionId: null, after: ['validation'] },
        { id: 'recette', label: 'Recette', actionId: 'recetter', after: ['validation'] },
      ],
    }]);
  });

  it('after est une copie : la vue ne partage pas le tableau du registre', () => {
    const source = journey();
    const view = journeysView([source]);
    view[0].steps[1].after.push('intrus');
    assert.deepEqual(source.steps[1].after, ['cadrage']);
  });

  it('ordre des parcours du registre, liste vide, parcours sans étape', () => {
    const view = journeysView([journey({ id: 'b', label: 'B' }), journey({ id: 'a', label: 'A', steps: [] })]);
    assert.deepEqual(view.map((entry) => entry.id), ['b', 'a']);
    assert.deepEqual(view[1].steps, []);
    assert.deepEqual(journeysView([]), []);
    for (const entry of view) assert.deepEqual(Object.keys(entry).sort(), ['id', 'label', 'provider', 'steps']);
    for (const step of view[0].steps) assert.deepEqual(Object.keys(step).sort(), ['actionId', 'after', 'id', 'label']);
  });
});

describe('subjectFieldsOf et subjectRefsOf', () => {
  const subject = (id: string, title: string, status: 'actif' | 'clos', jira: string[] = []) => ({
    id, title, journeyId: 'evolution', notion: null, jira, documents: [], status, createdAt: null, warnings: [],
  });
  const snapshotOf = (subjects: ReturnType<typeof subject>[]): SubjectSnapshot =>
    new SubjectIndex({ dir: 'dossier', signature: () => 'sig', list: () => ({ subjects, invalid: [{ id: 'abime', error: 'illisible' }], issues: [] }) }).current();

  const snapshot = snapshotOf([
    subject('un', 'Un', 'actif', ['IDT-1']),
    subject('deux', 'Deux', 'actif', ['IDT-2', 'IDT-3']),
    subject('partage-a', 'Partagé A', 'actif', ['SHARED-1']),
    subject('partage-b', 'Partagé B', 'clos', ['SHARED-1']),
  ]);
  const fieldsOf = (params: unknown, subjectId?: unknown, snap: SubjectSnapshot | null = snapshot) =>
    subjectFieldsOf({ params, ...(subjectId !== undefined && { subjectId }) } as never, snap);

  it('sujet explicite : son id, subjectInferred false, même sans clé Jira', () => {
    assert.deepEqual(fieldsOf({}, 'un'), { subjectId: 'un', subjectInferred: false });
    assert.deepEqual(fieldsOf({ ticket: 'IDT-2' }, 'un'), { subjectId: 'un', subjectInferred: false }, 'l’explicite prime sur la déduction');
  });

  it('sujet supprimé ou illisible : l’id brut reste', () => {
    assert.deepEqual(fieldsOf({}, 'fantome'), { subjectId: 'fantome', subjectInferred: false });
    assert.deepEqual(fieldsOf({}, 'abime'), { subjectId: 'abime', subjectInferred: false });
  });

  it('clé Jira d’un paramètre : déduit, subjectInferred true', () => {
    assert.deepEqual(fieldsOf({ ticket: 'IDT-2' }), { subjectId: 'deux', subjectInferred: true });
    assert.deepEqual(fieldsOf({ a: 'x', ticket: 'IDT-1' }), { subjectId: 'un', subjectInferred: true });
  });

  it('ambigu ou sans rattachement : null, false', () => {
    assert.deepEqual(fieldsOf({ ticket: 'SHARED-1' }), { subjectId: null, subjectInferred: false }, 'deux sujets portent la clé');
    assert.deepEqual(fieldsOf({ a: 'IDT-1', b: 'IDT-2' }), { subjectId: null, subjectInferred: false }, 'deux sujets distincts');
    assert.deepEqual(fieldsOf({ ticket: 'IDT-1,IDT-2' }), { subjectId: null, subjectInferred: false });
    assert.deepEqual(fieldsOf({}), { subjectId: null, subjectInferred: false });
    assert.deepEqual(fieldsOf({ ticket: 'INCONNU-9' }), { subjectId: null, subjectInferred: false });
  });

  it('index des sujets absent : null, false, même avec un sujet explicite ; params abîmés : null', () => {
    assert.deepEqual(fieldsOf({ ticket: 'IDT-1' }, 'un', null), { subjectId: null, subjectInferred: false });
    for (const params of [null, [], 'texte', 12, undefined]) {
      assert.deepEqual(fieldsOf(params), { subjectId: null, subjectInferred: false }, JSON.stringify(params));
    }
    assert.deepEqual(fieldsOf({ ticket: 'IDT-1' }, ''), { subjectId: 'un', subjectInferred: true }, 'subjectId vide : déduction');
  });

  it('subjectRefsOf : actifs d’abord, puis par titre (localeCompare fr), id titre statut seulement', () => {
    const refs = subjectRefsOf(snapshotOf([
      subject('z', 'Zèbre', 'actif'),
      subject('c1', 'beta', 'clos'),
      subject('e', 'Éclair', 'actif'),
      subject('c2', 'alpha', 'clos'),
    ]));
    assert.deepEqual(refs, [
      { id: 'e', title: 'Éclair', status: 'actif' },
      { id: 'z', title: 'Zèbre', status: 'actif' },
      { id: 'c2', title: 'alpha', status: 'clos' },
      { id: 'c1', title: 'beta', status: 'clos' },
    ]);
    for (const ref of refs) assert.deepEqual(Object.keys(ref).sort(), ['id', 'status', 'title']);
  });

  it('subjectRefsOf : [] sans index ou sans sujet lisible ; les sujets illisibles ne sont pas listés', () => {
    assert.deepEqual(subjectRefsOf(null), []);
    assert.deepEqual(subjectRefsOf(snapshotOf([])), []);
    assert.ok(!subjectRefsOf(snapshot).some((ref) => ref.id === 'abime'));
  });

  it('mémo par objet meta et par instantané : un calcul pour deux appels, recalcul si l’instantané change', () => {
    const { params, touches } = counted({ ticket: 'IDT-1' });
    const meta = { params } as never;
    const first = subjectFieldsOf(meta, snapshot);
    const afterFirst = touches();
    assert.ok(afterFirst > 0);
    assert.deepEqual(first, { subjectId: 'un', subjectInferred: true });
    assert.deepEqual(subjectFieldsOf(meta, snapshot), first);
    assert.equal(touches(), afterFirst, 'même objet, même instantané : aucun recalcul');
    // Autre instantané (un sujet a changé de clé Jira) : le résultat en dépend, on recalcule.
    const other = snapshotOf([subject('un', 'Un', 'actif', ['IDT-9']), subject('trois', 'Trois', 'actif', ['IDT-1'])]);
    assert.deepEqual(subjectFieldsOf(meta, other), { subjectId: 'trois', subjectInferred: true });
    assert.ok(touches() > afterFirst);
    // De retour sur le premier instantané : résultat juste, jamais celui de l'autre.
    assert.deepEqual(subjectFieldsOf(meta, snapshot), { subjectId: 'un', subjectInferred: true });
  });

  it('mémo : instantané absent sans lecture ; mêmes résultats qu’à froid ; copie rendue', () => {
    const { params, touches } = counted({ ticket: 'IDT-2' });
    const meta = { params } as never;
    assert.deepEqual(subjectFieldsOf(meta, null), { subjectId: null, subjectInferred: false });
    assert.equal(touches(), 0);
    const first = subjectFieldsOf(meta, snapshot);
    assert.deepEqual(first, fieldsOf({ ticket: 'IDT-2' }));
    (first as { subjectId: string | null }).subjectId = 'modifié';
    assert.deepEqual(subjectFieldsOf(meta, snapshot), fieldsOf({ ticket: 'IDT-2' }));
  });

  it('subjectRefsOf ne modifie pas l’instantané', () => {
    const subjects = [subject('b', 'B', 'actif'), subject('a', 'A', 'actif')];
    const snap = snapshotOf(subjects);
    subjectRefsOf(snap);
    assert.deepEqual(snap.listing.subjects.map((entry) => entry.id), ['b', 'a']);
  });
});
