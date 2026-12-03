import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { eventKey, MAX_EVENTS, parseEvents } from '../src/runs/events.ts';

const F = '```';
const block = (items: unknown[]): string => `Rapport.\n\n${F}evenements\n${JSON.stringify(items)}\n${F}\n`;
const ev = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ type: 'recette', ref: 'IDT-123', ...over });

describe('parseEvents', () => {
  it('lit un événement avec et sans cible', () => {
    const r = parseEvents(block([ev(), ev({ ref: 'IDT-124', cible: 'sujet-a' })]));
    assert.equal(r.error, null);
    assert.deepEqual(r.events, [
      { type: 'recette', ref: 'IDT-123', cible: null },
      { type: 'recette', ref: 'IDT-124', cible: 'sujet-a' },
    ]);
    assert.deepEqual(r.warnings, []);
  });

  it('bloc absent', () => {
    const r = parseEvents('Rien ici.');
    assert.equal(r.absent, true);
    assert.deepEqual(r.events, []);
    assert.equal(r.error, null);
  });

  it('deux blocs : erreur', () => {
    const r = parseEvents(`${block([ev()])}${block([ev()])}`);
    assert.match(r.error ?? '', /2 blocs/);
    assert.deepEqual(r.events, []);
  });

  it('JSON invalide et trop gros : erreur', () => {
    assert.match(parseEvents(`${F}evenements\n[{\n${F}`).error ?? '', /JSON valide/);
    assert.match(parseEvents(block([ev({ ref: 'x'.repeat(70 * 1024) })])).error ?? '', /dépasse 64 Ko/);
  });

  it('trop d\'entrées : coupé avec avertissement', () => {
    const items = Array.from({ length: MAX_EVENTS + 5 }, (_, i) => ev({ ref: `IDT-${i}` }));
    const r = parseEvents(block(items));
    assert.equal(r.events.length, MAX_EVENTS);
    assert.ok(r.warnings.some((w) => /premières/.test(w)));
  });

  it('champ inconnu ignoré avec avertissement', () => {
    const r = parseEvents(block([ev({ extra: 'x' })]));
    assert.equal(r.events.length, 1);
    assert.match(r.warnings[0], /champ « extra » ignoré/);
  });

  it('refuse les motifs hors règle, entrée par entrée, sans recopier la valeur', () => {
    const secret = 'SECRET-VALEUR';
    const r = parseEvents(block([
      ev({ type: 'Recette' }),
      ev({ type: 'a b' }),
      ev({ ref: `${secret} avec espace` }),
      ev({ ref: `${secret}\nsuite` }),
      ev({ ref: `${secret}..​` }),
      ev({ ref: '.commence-par-point' }),
      ev({ ref: 'x'.repeat(81) }),
      ev({ cible: `${secret}/chemin` }),
      ev({ type: 7 }),
      ev({ ref: undefined }),
      ev({ ref: 'ok' }),
    ]));
    assert.equal(r.error, null);
    assert.deepEqual(r.events, [{ type: 'recette', ref: 'ok', cible: null }]);
    assert.equal(r.warnings.filter((w) => /écarté/.test(w)).length, 10);
    for (const w of r.warnings) assert.ok(!w.includes(secret), w);
  });

  it('refuse une cible hors motif sans écarter les autres', () => {
    const r = parseEvents(block([ev({ cible: 'a b' }), ev({ ref: 'IDT-2', cible: 'ok' })]));
    assert.deepEqual(r.events.map((e) => e.ref), ['IDT-2']);
  });

  it('dédoublonne par clé : garde la première', () => {
    const r = parseEvents(block([ev({ cible: 'a' }), ev({ cible: 'b' }), ev({ type: 'autre' })]));
    assert.equal(r.events.length, 2);
    assert.equal(r.events[0].cible, 'a');
    assert.ok(r.warnings.some((w) => /déjà présente/.test(w)));
  });

  it('écarte une entrée non objet', () => {
    const r = parseEvents(block([ev(), 'x'] as unknown[]));
    assert.equal(r.events.length, 1);
    assert.equal(r.warnings.length, 1);
  });

  it('ne lit pas les clés héritées', () => {
    const r = parseEvents(`${F}evenements\n[{"__proto__":{"type":"x","ref":"y"}}]\n${F}`);
    assert.deepEqual(r.events, []);
  });
});

describe('eventKey', () => {
  it('compose type:ref', () => {
    assert.equal(eventKey('recette', 'IDT-123'), 'recette:IDT-123');
  });

  it('refuse une clé hors motif ou trop longue', () => {
    assert.equal(eventKey('recette', ''), null);
    assert.equal(eventKey('a', 'b c'), null);
    assert.equal(eventKey('a'.repeat(40), 'b'.repeat(79)), `${'a'.repeat(40)}:${'b'.repeat(79)}`);
    assert.equal(eventKey('a'.repeat(40), 'b'.repeat(80)), null);
    assert.equal(eventKey(':a', 'b'), null);
  });
});

describe('parseEvents : avertissements plafonnés', () => {
  it('20 au plus, puis « … et N autres »', () => {
    const warnings = parseEvents(block(Array.from({ length: 30 }, () => ({ type: 'MAUVAIS' })))).warnings;
    assert.equal(warnings.length, 21);
    assert.equal(warnings[20], '… et 10 autres');
    assert.equal(parseEvents(block(Array.from({ length: 20 }, () => ({ type: 'MAUVAIS' })))).warnings.length, 20);
  });
});
