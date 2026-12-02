/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine les types DOM.
// Répliques d'iZy côté client (M4, lot G) : choix de la banque (part_glados, règle des 7 jours de cr_oublie),
// substitution des variables, écart des répliques à variable nulle, tirage sans répétition immédiate, remise à zéro
// au rechargement. L'aléa est une suite déterministe. Saison de Noël (ADR-0035) : banque `noel`, `festive`, sacs propres.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { countLines, createPersonaPicker, DEFAULT_PERSONA_SETTINGS, emptyPersona, festiveAllowed, fillLine, loadPersona, shuffle } from '../web/src/izy/persona.ts';
import type { PersonaPayload } from '../web/src/izy/persona.ts';
import { formatVars } from '../web/src/signals.ts';
import type { Signal } from '../web/src/signals.ts';

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const constant = (value: number) => () => value;

function persona(over: Partial<PersonaPayload> = {}): PersonaPayload {
  return {
    ...emptyPersona(),
    empreinte: 'e1',
    evenements: {
      run_ok: { jarvis: ['A {action}', 'B {action} {duree}', 'C {action} {cout}', 'D', 'E'] },
      run_panne: { jarvis: ['j1', 'j2', 'j3', 'j4', 'j5'], glados: ['g1', 'g2', 'g3', 'g4', 'g5'] },
      cr_oublie: { jarvis: ['cj {jours}', 'cj2', 'cj3', 'cj4', 'cj5'], glados: ['cg {jours}', 'cg2', 'cg3', 'cg4', 'cg5'] },
      lien_coupe: { jarvis: ['l1', 'l2', 'l3', 'l4', 'l5'], glados: ['lg1', 'lg2', 'lg3', 'lg4', 'lg5'], part_glados: 1 },
      inbox_zero: { jarvis: ['seule'] },
    },
    ...over,
  };
}

describe('substitution', () => {
  it('remplace les variables, écarte une réplique dont une variable est nulle ou absente', () => {
    assert.equal(fillLine('« {action} » en {duree}', { action: 'Brief', duree: '1 min' }), '« Brief » en 1 min');
    assert.equal(fillLine('{action} pour {cout}', { action: 'Brief', cout: null }), null);
    assert.equal(fillLine('{action} {inconnue}', { action: 'Brief' }), null);
    assert.equal(fillLine('sans variable', {}), 'sans variable');
  });

  it('formatVars de signals.ts : coût inconnu → les répliques à {cout} sont écartées du tirage', () => {
    const signal: Signal = {
      name: 'run_fini', at: 0, runId: 'r', run: null, runs: null,
      vars: { action: 'Agent', statut: 'OK', statut_libelle: 'OK', duree: 82_000, cout: null, cause: null, n_propositions: null },
    };
    const vars = formatVars(signal);
    const picker = createPersonaPicker(seeded(3), persona());
    for (let i = 0; i < 40; i += 1) {
      const text = picker.pick('run_ok', vars);
      assert.ok(text !== null && !text.startsWith('C '), `réplique à coût écartée (${text})`);
    }
  });

  it('aucune réplique utilisable : iZy se tait', () => {
    const picker = createPersonaPicker(seeded(1), persona({ evenements: { run_ok: { jarvis: ['{cout}'] } } }));
    assert.equal(picker.pick('run_ok', { cout: null }), null);
    assert.equal(picker.pick('run_lance', { action: 'x' }), null, 'événement absent de persona.yaml');
  });
});

describe('tirage sans répétition immédiate', () => {
  it('un sac entier avant de recommencer, jamais deux fois la même de suite', () => {
    for (const seed of [1, 2, 3, 42, 99, 1234]) {
      const picker = createPersonaPicker(seeded(seed), persona());
      const drawn: string[] = [];
      for (let i = 0; i < 50; i += 1) drawn.push(picker.pick('run_panne', {}) ?? '');
      // part_glados 0,35 : on vérifie par banque.
      for (let i = 1; i < drawn.length; i += 1) assert.notEqual(drawn[i], drawn[i - 1], `graine ${seed}, tirage ${i}`);
    }
  });

  it('sans glados : chaque cycle de 5 tirages contient les 5 répliques', () => {
    const picker = createPersonaPicker(seeded(7), persona());
    const vars = { action: 'X', duree: '1 s', cout: '0,42 $' };
    for (let cycle = 0; cycle < 6; cycle += 1) {
      const set = new Set<string>();
      for (let i = 0; i < 5; i += 1) set.add(picker.pick('run_ok', vars) ?? '');
      assert.equal(set.size, 5, `cycle ${cycle}`);
    }
  });

  it('une banque d’une seule réplique la redonne (rien d’autre à dire)', () => {
    const picker = createPersonaPicker(seeded(5), persona());
    assert.equal(picker.pick('inbox_zero', {}), 'seule');
    assert.equal(picker.pick('inbox_zero', {}), 'seule');
  });

  it('nouvelle empreinte : sacs remis à zéro, nouvelles répliques servies', () => {
    const picker = createPersonaPicker(seeded(11), persona());
    picker.pick('inbox_zero', {});
    picker.setPersona(persona({ empreinte: 'e2', evenements: { inbox_zero: { jarvis: ['neuve'] } } }));
    assert.equal(picker.pick('inbox_zero', {}), 'neuve');
  });

  it('shuffle : permutation complète', () => {
    assert.deepEqual(shuffle([1, 2, 3, 4], seeded(9)).sort(), [1, 2, 3, 4]);
  });
});

describe('choix de la banque', () => {
  it('part_glados des réglages : sous le seuil glados, au-dessus jarvis', () => {
    assert.match(createPersonaPicker(constant(0.2), persona()).pick('run_panne', {}) ?? '', /^g/);
    assert.match(createPersonaPicker(constant(0.5), persona()).pick('run_panne', {}) ?? '', /^j/);
  });

  it('part_glados de l’événement remplace celle des réglages', () => {
    assert.match(createPersonaPicker(constant(0.99), persona()).pick('lien_coupe', {}) ?? '', /^lg/);
  });

  it('part_glados 0 : jamais glados', () => {
    const picker = createPersonaPicker(constant(0), persona({ reglages: { ...emptyPersona().reglages, part_glados: 0 } }));
    assert.match(picker.pick('run_panne', {}) ?? '', /^j/);
  });

  it('cr_oublie : glados d’office au-delà de 7 jours, part_glados en deçà', () => {
    const late = createPersonaPicker(constant(0.99), persona());
    assert.match(late.pick('cr_oublie', { action: 'A', jours: '8' }, { jours: 8 }) ?? '', /^cg/);
    const seven = createPersonaPicker(constant(0.99), persona());
    assert.match(seven.pick('cr_oublie', { action: 'A', jours: '7' }, { jours: 7 }) ?? '', /^cj/);
  });

  it('glados sans réplique utilisable : retombe sur jarvis', () => {
    const p = persona({ evenements: { run_panne: { jarvis: ['j {action}'], glados: ['g {cause}', 'g2 {cause}', 'g3 {cause}', 'g4 {cause}', 'g5 {cause}'] } } });
    assert.equal(createPersonaPicker(constant(0), p).pick('run_panne', { action: 'A', cause: null }), 'j A');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Saison de Noël (ADR-0035, §4)

/** Persona avec la banque noel sur run_ok (jarvis + glados) et inbox_zero (jarvis seule). */
function noelPersona(over: { part_noel?: number; part_glados?: number; empreinte?: string } = {}): PersonaPayload {
  const base = persona();
  return {
    ...base,
    empreinte: over.empreinte ?? 'e1',
    reglages: {
      ...base.reglages,
      ...(over.part_noel !== undefined && { part_noel: over.part_noel }),
      ...(over.part_glados !== undefined && { part_glados: over.part_glados }),
    },
    evenements: {
      ...base.evenements,
      run_ok: {
        ...base.evenements.run_ok!,
        noel: { jarvis: ['nj1', 'nj2', 'nj3', 'nj4', 'nj5'], glados: ['ng1', 'ng2', 'ng3', 'ng4', 'ng5'] },
      },
      inbox_zero: { jarvis: ['seule'], noel: { jarvis: ['nz1', 'nz2', 'nz3', 'nz4', 'nz5'] } },
    },
  };
}

const ALL_VARS = { action: 'X', duree: '1 s', cout: '0,42 $' };
const yes = () => true;
const isNoel = (text: string | null) => text !== null && /^n[jgz]\d$/.test(text);

/** Aléa qui compte ses appels. */
function counting(random: () => number): { random: () => number; calls: () => number } {
  let n = 0;
  return { random: () => (n += 1, random()), calls: () => n };
}

describe('saison : réglage part_noel', () => {
  it('valeur par défaut 0,4, présente dans les réglages vides', () => {
    assert.equal(DEFAULT_PERSONA_SETTINGS.part_noel, 0.4);
    assert.equal(emptyPersona().reglages.part_noel, 0.4);
  });

  it('loadPersona : serveur d’avant #82 (ni part_noel ni noel) → 0,4 et aucune banque noel', async () => {
    const fake = (async () => new Response(JSON.stringify({ empreinte: 'x', reglages: { part_glados: 0.5 }, evenements: { run_ok: { jarvis: ['a'] } } }), { status: 200 })) as typeof fetch;
    const loaded = await loadPersona(fake);
    assert.equal(loaded.reglages.part_noel, 0.4);
    assert.equal(loaded.reglages.part_glados, 0.5);
    assert.equal(loaded.evenements.run_ok?.noel, undefined);
  });

  it('countLines compte aussi les répliques noel', () => {
    // persona() : run_ok 5, run_panne 10, cr_oublie 10, lien_coupe 10, inbox_zero 1 = 36 ; noel : 5 + 5 + 5.
    assert.equal(countLines(persona()), 36);
    assert.equal(countLines(noelPersona()), 36 + 15);
  });
});

describe('saison : tirage dans la banque noel', () => {
  it('festive absent ou faux : jamais noel, même avec une banque noel', () => {
    for (const options of [undefined, {}, { festive: () => false }]) {
      const picker = createPersonaPicker(seeded(5), noelPersona({ part_noel: 1 }), options);
      for (let i = 0; i < 100; i += 1) {
        assert.ok(!isNoel(picker.pick('run_ok', ALL_VARS)), 'run_ok');
        assert.ok(!isNoel(picker.pick('inbox_zero', {})), 'inbox_zero');
      }
    }
  });

  it('hors saison ou sans banque noel : aucun aléa consommé, suites de tirages identiques à celles d’avant #82', () => {
    const events = ['run_ok', 'run_panne', 'inbox_zero', 'cr_oublie', 'lien_coupe'] as const;
    const run = (p: PersonaPayload, options?: { festive?: () => boolean }) => {
      const dice = counting(seeded(21));
      const picker = createPersonaPicker(dice.random, p, options);
      const drawn: (string | null)[] = [];
      for (let i = 0; i < 60; i += 1) for (const event of events) drawn.push(picker.pick(event, { ...ALL_VARS, jours: '4' }));
      return { drawn, calls: dice.calls() };
    };
    const reference = run(persona());
    assert.deepEqual(run(noelPersona()), reference, 'festive absent');
    assert.deepEqual(run(noelPersona(), { festive: () => false }), reference, 'hors saison');
    // En saison, mais sans banque noel pour ces événements : le tirage ordinaire n'est pas dérangé.
    const withoutNoel = run(persona(), { festive: yes });
    assert.deepEqual(withoutNoel, reference, 'saison sans banque noel');
  });

  it('PickOptions.festive faux : jamais noel pour ce tirage, aucun aléa consommé', () => {
    const plain = counting(seeded(8));
    const forbidden = counting(seeded(8));
    const a = createPersonaPicker(plain.random, noelPersona({ part_noel: 1 }), { festive: () => false });
    const b = createPersonaPicker(forbidden.random, noelPersona({ part_noel: 1 }), { festive: yes });
    for (let i = 0; i < 40; i += 1) {
      const expected = a.pick('run_ok', ALL_VARS);
      const got = b.pick('run_ok', ALL_VARS, { festive: false });
      assert.equal(got, expected);
      assert.ok(!isNoel(got));
    }
    assert.equal(forbidden.calls(), plain.calls());
  });

  it('part_noel 1 : toujours noel ; part_noel 0 : jamais', () => {
    const always = createPersonaPicker(seeded(3), noelPersona({ part_noel: 1 }), { festive: yes });
    const never = createPersonaPicker(seeded(3), noelPersona({ part_noel: 0 }), { festive: yes });
    for (let i = 0; i < 200; i += 1) {
      assert.ok(isNoel(always.pick('run_ok', ALL_VARS)), 'part_noel 1');
      assert.ok(!isNoel(never.pick('run_ok', ALL_VARS)), 'part_noel 0');
    }
  });

  it('part observée proche de 0,4 sur 2 000 tirages à graine fixe', () => {
    const picker = createPersonaPicker(seeded(82), noelPersona(), { festive: yes });
    let festive = 0;
    for (let i = 0; i < 2000; i += 1) if (isNoel(picker.pick('inbox_zero', {}))) festive += 1;
    assert.ok(festive / 2000 > 0.36 && festive / 2000 < 0.44, `part observée ${festive / 2000}`);
  });

  it('part_noel illisible ou hors bornes : 0,4 par défaut pour NaN, borné à 0..1 sinon', () => {
    const share = (part: number) => {
      const picker = createPersonaPicker(seeded(4), noelPersona({ part_noel: part }), { festive: yes });
      let n = 0;
      for (let i = 0; i < 1000; i += 1) if (isNoel(picker.pick('inbox_zero', {}))) n += 1;
      return n / 1000;
    };
    assert.equal(share(7), 1);
    assert.equal(share(-3), 0);
    assert.ok(Math.abs(share(Number.NaN) - 0.4) < 0.06);
  });

  it('glados de noel selon part_glados, sinon jarvis de noel', () => {
    const p = noelPersona({ part_noel: 1 });
    assert.match(createPersonaPicker(constant(0.2), p, { festive: yes }).pick('run_ok', ALL_VARS) ?? '', /^ng/);
    assert.match(createPersonaPicker(constant(0.5), p, { festive: yes }).pick('run_ok', ALL_VARS) ?? '', /^nj/);
    const noGlados = noelPersona({ part_noel: 1, part_glados: 0 });
    assert.match(createPersonaPicker(constant(0), noGlados, { festive: yes }).pick('run_ok', ALL_VARS) ?? '', /^nj/);
  });

  it('glados de noel permise là où l’événement n’a pas de glados ordinaire ; absente : jarvis de noel', () => {
    // run_ok n'a pas de glados ordinaire et pourtant ng* est tiré ; inbox_zero n'a pas de noel.glados : nz*.
    assert.match(createPersonaPicker(constant(0.1), noelPersona({ part_noel: 1 }), { festive: yes }).pick('run_ok', ALL_VARS) ?? '', /^ng/);
    assert.match(createPersonaPicker(constant(0.1), noelPersona({ part_noel: 1 }), { festive: yes }).pick('inbox_zero', {}) ?? '', /^nz/);
  });

  it('part_glados de l’événement n’intervient pas pour noel (c’est reglages.part_glados)', () => {
    const p = noelPersona({ part_noel: 1 });
    p.evenements.run_ok = { ...p.evenements.run_ok!, part_glados: 1 };
    assert.match(createPersonaPicker(constant(0.5), p, { festive: yes }).pick('run_ok', ALL_VARS) ?? '', /^nj/);
  });

  it('réplique noel à variable nulle écartée ; aucune utilisable : repli sur la banque ordinaire', () => {
    const p = noelPersona({ part_noel: 1 });
    p.evenements.run_ok = {
      jarvis: ['ord {action}', 'ord2 {action}', 'ord3 {action}', 'ord4 {action}', 'ord5 {action}'],
      noel: { jarvis: ['nj1 {cout}', 'nj2 {cout}', 'nj3 {cout}'] },
    };
    const picker = createPersonaPicker(seeded(2), p, { festive: yes });
    for (let i = 0; i < 40; i += 1) {
      const text = picker.pick('run_ok', { action: 'A', cout: null });
      assert.ok(text !== null && text.startsWith('ord'), `repli sur l'ordinaire (${text})`);
    }
    // Un mélange : seules les répliques utilisables sortent.
    p.evenements.run_ok = { jarvis: ['ord'], noel: { jarvis: ['nj1 {cout}', 'nj2', 'nj3 {cout}', 'nj4', 'nj5'] } };
    const mixed = createPersonaPicker(seeded(2), p, { festive: yes });
    for (let i = 0; i < 40; i += 1) {
      const text = mixed.pick('run_ok', { cout: null });
      assert.ok(text === 'nj2' || text === 'nj4' || text === 'nj5', `noel utilisable seulement (${text})`);
    }
  });

  it('glados de noel sans réplique utilisable : retombe sur jarvis de noel avant l’ordinaire', () => {
    const p = noelPersona({ part_noel: 1 });
    p.evenements.run_ok = { jarvis: ['ord'], noel: { jarvis: ['nj1', 'nj2', 'nj3', 'nj4', 'nj5'], glados: ['ng {cout}'] } };
    assert.match(createPersonaPicker(constant(0), p, { festive: yes }).pick('run_ok', { cout: null }) ?? '', /^nj/);
  });

  it('banque noel vide ou absente pour l’événement : tirage ordinaire', () => {
    const p = noelPersona({ part_noel: 1 });
    p.evenements.run_ok = { jarvis: ['ord'], noel: { jarvis: [] } };
    assert.equal(createPersonaPicker(constant(0), p, { festive: yes }).pick('run_ok', {}), 'ord');
    assert.match(createPersonaPicker(constant(0), p, { festive: yes }).pick('run_panne', {}) ?? '', /^[gj]/, 'événement sans noel : ordinaire');
  });
});

describe('saison : sacs de noel', () => {
  it('sans répétition immédiate dans chaque sac noel, un sac entier avant de recommencer', () => {
    for (const seed of [1, 2, 3, 42, 99]) {
      const picker = createPersonaPicker(seeded(seed), noelPersona({ part_noel: 1, part_glados: 0 }), { festive: yes });
      const drawn: string[] = [];
      for (let i = 0; i < 50; i += 1) drawn.push(picker.pick('run_ok', ALL_VARS) ?? '');
      for (let i = 1; i < drawn.length; i += 1) assert.notEqual(drawn[i], drawn[i - 1], `graine ${seed}, tirage ${i}`);
      for (let cycle = 0; cycle < 10; cycle += 1) assert.equal(new Set(drawn.slice(cycle * 5, cycle * 5 + 5)).size, 5, `graine ${seed}, cycle ${cycle}`);
    }
  });

  it('sacs propres : jarvis et glados de noel ne se répètent pas dans leur sous-suite, l’ordinaire garde le sien', () => {
    const picker = createPersonaPicker(seeded(17), noelPersona({ part_noel: 0.5, part_glados: 0.5 }), { festive: yes });
    const drawn: string[] = [];
    for (let i = 0; i < 400; i += 1) drawn.push(picker.pick('run_ok', ALL_VARS) ?? '');
    for (const prefix of ['nj', 'ng']) {
      const own = drawn.filter((text) => text.startsWith(prefix));
      assert.ok(own.length > 30, prefix);
      for (let i = 1; i < own.length; i += 1) assert.notEqual(own[i], own[i - 1], `${prefix}, tirage ${i}`);
    }
    // Les tirages ordinaires restent un sac de 5 à chaque cycle : les noel ne le vident pas.
    const ordinary = drawn.filter((text) => !isNoel(text));
    assert.ok(ordinary.length >= 100);
    for (let cycle = 0; cycle + 5 <= ordinary.length; cycle += 5) assert.equal(new Set(ordinary.slice(cycle, cycle + 5)).size, 5, `cycle ordinaire ${cycle / 5}`);
  });

  it('nouvelle empreinte : sacs noel remis à zéro, nouvelles répliques servies', () => {
    const picker = createPersonaPicker(seeded(11), noelPersona({ part_noel: 1 }), { festive: yes });
    picker.pick('inbox_zero', {});
    picker.pick('run_ok', ALL_VARS);
    const next = noelPersona({ part_noel: 1, empreinte: 'e2' });
    next.evenements.inbox_zero = { jarvis: ['seule'], noel: { jarvis: ['neuf'] } };
    next.evenements.run_ok = { jarvis: ['ord'], noel: { jarvis: ['nouveau'] } };
    picker.setPersona(next);
    assert.equal(picker.pick('inbox_zero', {}), 'neuf');
    assert.equal(picker.pick('run_ok', ALL_VARS), 'nouveau');
  });

  it('même empreinte : les sacs noel survivent', () => {
    const picker = createPersonaPicker(seeded(6), noelPersona({ part_noel: 1, part_glados: 0 }), { festive: yes });
    const first = Array.from({ length: 3 }, () => picker.pick('run_ok', ALL_VARS));
    picker.setPersona(noelPersona({ part_noel: 1, part_glados: 0 }));
    const rest = Array.from({ length: 2 }, () => picker.pick('run_ok', ALL_VARS));
    assert.equal(new Set([...first, ...rest]).size, 5, 'le sac de 5 continue après setPersona');
  });
});

describe('saison : festiveAllowed', () => {
  it('panne et hors ligne : jamais de fête', () => {
    assert.equal(festiveAllowed('panne'), false);
    assert.equal(festiveAllowed('hors_ligne'), false);
    assert.equal(festiveAllowed('panne', ['OK']), false);
  });

  it('autres mines sans statut : permis', () => {
    for (const expression of ['neutre', 'concentre', 'content', 'a_valider'] as const) assert.equal(festiveAllowed(expression), true, expression);
    assert.equal(festiveAllowed('neutre', []), true);
  });

  it('lot : un statut autre que OK (PANNE, PARTIEL, ECHEC, A_VALIDER…) interdit la fête, tout OK la permet', () => {
    assert.equal(festiveAllowed('content', ['OK', 'OK', 'OK']), true);
    assert.equal(festiveAllowed('content', ['OK']), true);
    for (const status of ['PANNE', 'PARTIEL', 'ECHEC', 'TIMEOUT', 'A_VALIDER', 'A_REPONDRE', 'INCONNU', 'ARRETE'] as const) {
      assert.equal(festiveAllowed('content', ['OK', status]), false, status);
      assert.equal(festiveAllowed('neutre', [status]), false, status);
    }
  });

  it('branché sur le tirage : un lot mêlé d’un échec ne prend jamais une réplique de fête', () => {
    const picker = createPersonaPicker(seeded(9), noelPersona({ part_noel: 1 }), { festive: yes });
    for (let i = 0; i < 50; i += 1) {
      const text = picker.pick('run_ok', ALL_VARS, { festive: festiveAllowed('content', ['OK', 'PANNE']) });
      assert.ok(!isNoel(text), String(text));
    }
    assert.ok(isNoel(picker.pick('run_ok', ALL_VARS, { festive: festiveAllowed('content', ['OK', 'OK']) })));
  });
});

describe('saison : date injectée par festive', () => {
  it('24 décembre : fête ; 30 novembre : pas de fête, même avec part_noel 1', async () => {
    const { readSeason } = await import('../web/src/izy/season.ts');
    const picker = (date: Date) => createPersonaPicker(seeded(2), noelPersona({ part_noel: 1 }), { festive: () => readSeason(true, date).active });
    assert.ok(isNoel(picker(new Date(2026, 11, 24)).pick('inbox_zero', {})));
    assert.ok(!isNoel(picker(new Date(2026, 10, 30)).pick('inbox_zero', {})));
    const off = createPersonaPicker(seeded(2), noelPersona({ part_noel: 1 }), { festive: () => readSeason(false, new Date(2026, 11, 24)).active });
    assert.ok(!isNoel(off.pick('inbox_zero', {})), 'préférence coupée en décembre');
  });
});

describe('lecture de /api/persona', () => {
  it('complète les champs manquants et compte les répliques', async () => {
    const fake = (async () => new Response(JSON.stringify({ empreinte: 'x', evenements: { run_ok: { jarvis: ['a', 'b'] }, run_panne: { jarvis: ['c'], glados: ['d'] } } }), { status: 200 })) as typeof fetch;
    const loaded = await loadPersona(fake);
    assert.equal(loaded.reglages.panne_heures, 24);
    assert.deepEqual(loaded.erreurs, []);
    assert.equal(countLines(loaded), 4);
  });

  it('réponse en erreur : lève', async () => {
    const fake = (async () => new Response('', { status: 503 })) as typeof fetch;
    await assert.rejects(loadPersona(fake));
  });
});

/** Persona avec des sous-blocs de ton sur run_ok (jarvis et glados) et run_panne (prudent, jarvis seule). */
function tonePersona(over: { part_glados?: number; empreinte?: string } = {}): PersonaPayload {
  const base = noelPersona({ part_noel: 1, ...over });
  return {
    ...base,
    evenements: {
      ...base.evenements,
      run_ok: {
        ...base.evenements.run_ok!,
        confiant: { jarvis: ['cj1', 'cj2', 'cj3', 'cj4', 'cj5'], glados: ['cg1', 'cg2', 'cg3', 'cg4', 'cg5'] },
        prudent: { jarvis: ['pj1', 'pj2', 'pj3', 'pj4', 'pj5'] },
      },
      run_panne: { ...base.evenements.run_panne!, prudent: { jarvis: ['pp1 {cause}', 'pp2 {cause}', 'pp3 {cause}', 'pp4 {cause}', 'pp5 {cause}'] } },
    },
  };
}

describe('ton (ADR-0048) : tirage dans les sous-blocs', () => {
  it('ton confiant : toujours le sous-bloc confiant, glados selon part_glados', () => {
    const jarvisOnly = createPersonaPicker(seeded(4), tonePersona({ part_glados: 0 }), { festive: yes });
    const gladosOnly = createPersonaPicker(seeded(4), tonePersona({ part_glados: 1 }), { festive: yes });
    for (let i = 0; i < 50; i += 1) {
      assert.match(jarvisOnly.pick('run_ok', ALL_VARS, { ton: 'confiant' }) ?? '', /^cj\d$/);
      assert.match(gladosOnly.pick('run_ok', ALL_VARS, { ton: 'confiant' }) ?? '', /^cg\d$/);
    }
  });

  it('ton prudent : le sous-bloc prudent passe avant Noël ; sans sous-bloc, ordinaire et jamais de Noël', () => {
    const picker = createPersonaPicker(seeded(6), tonePersona(), { festive: yes });
    for (let i = 0; i < 50; i += 1) assert.match(picker.pick('run_ok', ALL_VARS, { ton: 'prudent' }) ?? '', /^pj\d$/);
    const noSub = createPersonaPicker(seeded(6), noelPersona({ part_noel: 1 }), { festive: yes });
    for (let i = 0; i < 100; i += 1) assert.ok(!isNoel(noSub.pick('run_ok', ALL_VARS, { ton: 'prudent' })));
  });

  it('ton neutre, absent, ou sans sous-bloc (confiant) : suites identiques au tirage d’avant #9, aucun aléa de plus', () => {
    const events = ['run_ok', 'run_panne', 'inbox_zero', 'cr_oublie', 'lien_coupe'] as const;
    const run = (p: PersonaPayload, ton?: 'neutre' | 'confiant') => {
      const dice = counting(seeded(31));
      const picker = createPersonaPicker(dice.random, p, { festive: yes });
      const drawn: (string | null)[] = [];
      for (let i = 0; i < 60; i += 1) for (const event of events) drawn.push(picker.pick(event, { ...ALL_VARS, jours: '4' }, ton ? { ton } : {}));
      return { drawn, calls: dice.calls() };
    };
    const reference = run(noelPersona());
    assert.deepEqual(run(noelPersona(), 'neutre'), reference);
    assert.deepEqual(run(noelPersona(), 'confiant'), reference);
  });

  it('sous-bloc sans réplique utilisable : repli sur l’ordinaire (prudent : toujours sans Noël)', () => {
    const picker = createPersonaPicker(seeded(2), tonePersona(), { festive: yes });
    for (let i = 0; i < 30; i += 1) {
      const line = picker.pick('run_panne', { action: 'X', duree: '1 s', cause: null }, { ton: 'prudent' });
      assert.ok(line !== null && !line.startsWith('pp'), String(line));
    }
  });

  it('sacs propres à chaque sous-bloc : un sac entier avant de recommencer', () => {
    const picker = createPersonaPicker(seeded(9), tonePersona({ part_glados: 0 }), { festive: yes });
    const first = Array.from({ length: 5 }, () => picker.pick('run_ok', ALL_VARS, { ton: 'confiant' }));
    assert.deepEqual([...first].sort(), ['cj1', 'cj2', 'cj3', 'cj4', 'cj5']);
  });

  it('countLines compte les sous-blocs', () => {
    assert.equal(countLines(tonePersona()), countLines(noelPersona()) + 15 + 5);
  });
});

describe('{resume} (ADR-0048) : préférence au tirage', () => {
  const withResume = (): PersonaPayload => ({
    ...persona(),
    evenements: { ...persona().evenements, run_ok: { jarvis: ['« {action} » est bouclé. {resume}', 'R2 {resume}', 'A {action}', 'D', 'E'] } },
  });

  it('un résumé et des répliques à {resume} : seules celles-là sont tirées', () => {
    const picker = createPersonaPicker(seeded(12), withResume());
    for (let i = 0; i < 40; i += 1) {
      const line = picker.pick('run_ok', { ...ALL_VARS, resume: 'Six doublons trouvés.' }) ?? '';
      assert.ok(line.endsWith('Six doublons trouvés.'), line);
    }
  });

  it('sans résumé : les répliques à {resume} sont écartées, le tirage reste celui d’avant', () => {
    const picker = createPersonaPicker(seeded(12), withResume());
    for (let i = 0; i < 40; i += 1) assert.ok(!(picker.pick('run_ok', { ...ALL_VARS, resume: null }) ?? '').includes('bouclé'));
  });

  it('une banque sans {resume} reste tirée en entier même avec un résumé', () => {
    const picker = createPersonaPicker(seeded(12), persona());
    const seen = new Set(Array.from({ length: 5 }, () => picker.pick('run_ok', { ...ALL_VARS, resume: 'x' })));
    assert.equal(seen.size, 5);
  });

  it('lot_termine garde son tirage entier : sa variable {resume} n’est pas celle d’un run', () => {
    const p: PersonaPayload = { ...persona(), evenements: { lot_termine: { jarvis: ['L1 {resume}', 'L2', 'L3', 'L4', 'L5'] } } };
    const picker = createPersonaPicker(seeded(12), p);
    const seen = new Set(Array.from({ length: 5 }, () => picker.pick('lot_termine', { n: '2', resume: '2 OK' })));
    assert.equal(seen.size, 5);
  });
});
