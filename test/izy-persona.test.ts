/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine les types DOM.
// Répliques d'iZy côté client (M4, lot G) : choix de la banque (part_glados, règle des 7 jours de cr_oublie),
// substitution des variables, écart des répliques à variable nulle, tirage sans répétition immédiate, remise à zéro
// au rechargement. L'aléa est une suite déterministe.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { countLines, createPersonaPicker, emptyPersona, fillLine, loadPersona, shuffle } from '../web/src/izy/persona.ts';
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
