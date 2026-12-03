// Modèles de fréquence (#75, ADR-0051) : validation aux bords, traduction en déclencheur natif, reconnaissance d'un
// déclencheur lu (aller-retour), libellés, prochains passages.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  describeFrequency, describeTriggers, durationMinutes, isoDuration, nextOccurrences, recognizeTriggers, startDateOf, toNativeTrigger, validateFrequency,
} from '../src/schedule/models.ts';
import type { Frequency, NativeTrigger, RawTrigger } from '../src/schedule/models.ts';

const ok = (input: unknown): Frequency => {
  const result = validateFrequency(input);
  assert.ok(result.ok, result.ok ? '' : result.reason);
  return result.value;
};
const refused = (input: unknown): string => {
  const result = validateFrequency(input);
  assert.ok(!result.ok, `devrait être refusé : ${JSON.stringify(input)}`);
  return result.reason;
};

/** Ce que le script de lecture rendrait pour un déclencheur natif écrit par `toNativeTrigger`. */
function readBack(native: NativeTrigger): RawTrigger {
  return {
    type: native.kind === 'daily' ? 'Daily' : 'Weekly', startBoundary: native.startBoundary, endBoundary: null, enabled: true, randomDelay: null,
    repetitionInterval: native.repetition?.interval ?? null, repetitionDuration: native.repetition?.duration ?? null,
    daysInterval: native.daysInterval ?? null, weeksInterval: native.weeksInterval ?? null, daysOfWeek: native.daysOfWeek ?? null,
  };
}

const raw = (patch: Partial<RawTrigger>): RawTrigger => ({
  type: 'Weekly', startBoundary: '2026-09-28T12:45:00', endBoundary: null, enabled: true, randomDelay: null, repetitionInterval: null,
  repetitionDuration: null, daysInterval: null, weeksInterval: 1, daysOfWeek: 4, ...patch,
});

describe('validation des modèles', () => {
  it('heure à la minute, de 00:00 à 23:59, refus du reste', () => {
    assert.deepEqual(ok({ type: 'quotidien', heure: '00:00' }), { type: 'quotidien', heure: '00:00' });
    assert.deepEqual(ok({ type: 'quotidien', heure: '23:59' }), { type: 'quotidien', heure: '23:59' });
    for (const heure of ['24:00', '7:30', '07:60', '07:30:00', '7h30', '', ' 07:30', '07:30\n', 730, null, undefined]) {
      refused({ type: 'quotidien', heure });
    }
  });

  it('forme fermée : modèle inconnu, champ en trop ou entrée qui n’est pas un objet', () => {
    refused({ type: 'mensuel', heure: '07:30' });
    refused({ type: 'quotidien', heure: '07:30', jours: ['lun'] });
    refused({ heure: '07:30' });
    for (const bad of [null, 'quotidien', 3, [], undefined]) refused(bad);
  });

  it('hebdomadaire : jours distincts dans l’ordre de la semaine, 1 à 4 semaines', () => {
    assert.deepEqual(ok({ type: 'hebdomadaire', jours: ['mer', 'lun'], heure: '08:00', semaines: 2 }), { type: 'hebdomadaire', jours: ['lun', 'mer'], heure: '08:00', semaines: 2 });
    for (const semaines of [0, 5, 1.5, '2', null]) refused({ type: 'hebdomadaire', jours: ['lun'], heure: '08:00', semaines });
    for (const jours of [[], ['lundi'], ['lun', 'lun'], 'lun', null, ['lun', 3]]) refused({ type: 'hebdomadaire', jours, heure: '08:00', semaines: 1 });
    refused({ type: 'hebdomadaire', jours: ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim', 'lun'], heure: '08:00', semaines: 1 });
  });

  it('hebdomadaire du lundi au vendredi chaque semaine devient jours ouvrés ; avec 2 semaines, il reste hebdomadaire', () => {
    assert.deepEqual(ok({ type: 'hebdomadaire', jours: ['ven', 'lun', 'mar', 'mer', 'jeu'], heure: '09:00', semaines: 1 }), { type: 'jours-ouvres', heure: '09:00' });
    assert.equal(ok({ type: 'hebdomadaire', jours: ['lun', 'mar', 'mer', 'jeu', 'ven'], heure: '09:00', semaines: 2 }).type, 'hebdomadaire');
  });

  it('toutes les N heures : N de 1 à 23, début avant fin le même jour, plage au moins aussi longue que N heures', () => {
    const base = { type: 'toutes-les-n-heures', heures: 2, debut: '09:00', fin: '18:00', jours: 'ouvres' };
    assert.deepEqual(ok(base), base);
    assert.deepEqual(ok({ ...base, heures: 1, debut: '00:00', fin: '23:59', jours: 'tous' }), { ...base, heures: 1, debut: '00:00', fin: '23:59', jours: 'tous' });
    assert.ok(ok({ ...base, heures: 23, debut: '00:00', fin: '23:59' }));
    for (const heures of [0, 24, 1.5, '2', null]) refused({ ...base, heures });
    refused({ ...base, debut: '18:00', fin: '09:00' });
    refused({ ...base, debut: '09:00', fin: '09:00' });
    assert.match(refused({ ...base, heures: 4, debut: '09:00', fin: '12:59' }), /au moins 4 h/);
    assert.ok(ok({ ...base, heures: 4, debut: '09:00', fin: '13:00' }));
    refused({ ...base, jours: 'lun' });
    refused({ ...base, fin: '25:00' });
  });
});

describe('traduction en déclencheur natif', () => {
  it('quotidien, jours ouvrés, hebdomadaire', () => {
    assert.deepEqual(toNativeTrigger(ok({ type: 'quotidien', heure: '07:30' }), '2026-12-02'), { kind: 'daily', startBoundary: '2026-12-02T07:30:00', daysInterval: 1 });
    assert.deepEqual(toNativeTrigger(ok({ type: 'jours-ouvres', heure: '12:45' }), '2026-12-02'), { kind: 'weekly', startBoundary: '2026-12-02T12:45:00', weeksInterval: 1, daysOfWeek: 62 });
    assert.deepEqual(
      toNativeTrigger(ok({ type: 'hebdomadaire', jours: ['mar', 'dim'], heure: '12:45', semaines: 2 }), '2026-10-05'),
      { kind: 'weekly', startBoundary: '2026-10-05T12:45:00', weeksInterval: 2, daysOfWeek: 5 },
    );
  });

  it('toutes les N heures : répétition PT<N>H sur la durée de la plage, tous les jours ou jours ouvrés', () => {
    assert.deepEqual(
      toNativeTrigger(ok({ type: 'toutes-les-n-heures', heures: 2, debut: '09:00', fin: '18:00', jours: 'tous' }), '2026-12-02'),
      { kind: 'daily', startBoundary: '2026-12-02T09:00:00', daysInterval: 1, repetition: { interval: 'PT2H', duration: 'PT9H' } },
    );
    assert.deepEqual(
      toNativeTrigger(ok({ type: 'toutes-les-n-heures', heures: 1, debut: '08:15', fin: '17:45', jours: 'ouvres' }), '2026-12-02'),
      { kind: 'weekly', startBoundary: '2026-12-02T08:15:00', weeksInterval: 1, daysOfWeek: 62, repetition: { interval: 'PT1H', duration: 'PT9H30M' } },
    );
  });

  it('date d’ancrage invalide : refusée', () => {
    assert.throws(() => toNativeTrigger(ok({ type: 'quotidien', heure: '07:30' }), '2026-13-02'));
    assert.throws(() => toNativeTrigger(ok({ type: 'quotidien', heure: '07:30' }), '2026-12-02T00:00'));
  });

  it('durées ISO', () => {
    assert.equal(isoDuration(540), 'PT9H');
    assert.equal(isoDuration(570), 'PT9H30M');
    assert.equal(isoDuration(30), 'PT30M');
    assert.equal(durationMinutes('PT9H30M'), 570);
    assert.equal(durationMinutes('P1D'), 1440);
    assert.equal(durationMinutes('PT10S'), null);
    assert.equal(durationMinutes('PT0S'), 0);
    for (const bad of ['', 'P', 'PT', '9H', 'PT-1H', 'garbage']) assert.equal(durationMinutes(bad), null, bad);
  });
});

describe('reconnaissance d’un déclencheur lu', () => {
  const samples: Frequency[] = [
    ok({ type: 'quotidien', heure: '07:30' }),
    ok({ type: 'quotidien', heure: '00:00' }),
    ok({ type: 'jours-ouvres', heure: '12:45' }),
    ok({ type: 'hebdomadaire', jours: ['mar'], heure: '12:45', semaines: 2 }),
    ok({ type: 'hebdomadaire', jours: ['lun', 'jeu', 'dim'], heure: '23:59', semaines: 4 }),
    ok({ type: 'hebdomadaire', jours: ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'], heure: '08:00', semaines: 1 }),
    ok({ type: 'toutes-les-n-heures', heures: 2, debut: '09:00', fin: '18:00', jours: 'tous' }),
    ok({ type: 'toutes-les-n-heures', heures: 1, debut: '08:15', fin: '17:45', jours: 'ouvres' }),
    ok({ type: 'toutes-les-n-heures', heures: 23, debut: '00:00', fin: '23:59', jours: 'tous' }),
  ];

  it('aller-retour : un modèle écrit se relit tel quel, avec son jour d’ancrage', () => {
    for (const frequency of samples) {
      const recognized = recognizeTriggers([readBack(toNativeTrigger(frequency, '2026-10-05'))]);
      assert.deepEqual(recognized.frequency, frequency, JSON.stringify(frequency));
      assert.equal(recognized.startDate, '2026-10-05');
    }
  });

  it('les déclencheurs réels du poste : hebdomadaire du mardi, une semaine sur deux ; quotidien avec décalage', () => {
    const finDeSprint = raw({ startBoundary: '2026-10-05T12:45:00', weeksInterval: 2, daysOfWeek: 2 });
    assert.deepEqual(recognizeTriggers([finDeSprint]).frequency, { type: 'hebdomadaire', jours: ['lun'], heure: '12:45', semaines: 2 });
    const quotidien = raw({ type: 'Daily', startBoundary: '2026-11-24T07:30:00+01:00', daysInterval: 1, weeksInterval: null, daysOfWeek: null });
    assert.deepEqual(recognizeTriggers([quotidien]).frequency, { type: 'quotidien', heure: '07:30' });
  });

  it('hors modèles : aucun, deux, ouverture de session, fin, délai aléatoire, désactivé, secondes, intervalle de jours', () => {
    const daily = raw({ type: 'Daily', daysInterval: 1, weeksInterval: null, daysOfWeek: null });
    assert.equal(recognizeTriggers([]).frequency, null);
    assert.equal(recognizeTriggers([daily, raw({})]).frequency, null);
    assert.equal(recognizeTriggers([raw({ type: 'Logon', startBoundary: null, weeksInterval: null, daysOfWeek: null })]).frequency, null);
    assert.equal(recognizeTriggers([raw({ type: 'Time', startBoundary: '2026-12-25T10:00:00' })]).frequency, null);
    assert.equal(recognizeTriggers([{ ...daily, endBoundary: '2027-01-01T00:00:00' }]).frequency, null);
    assert.equal(recognizeTriggers([{ ...daily, randomDelay: 'PT30M' }]).frequency, null);
    assert.equal(recognizeTriggers([{ ...daily, enabled: false }]).frequency, null);
    assert.equal(recognizeTriggers([{ ...daily, startBoundary: '2026-12-02T07:30:15' }]).frequency, null);
    assert.equal(recognizeTriggers([{ ...daily, daysInterval: 2 }]).frequency, null);
    assert.equal(recognizeTriggers([raw({ weeksInterval: 5 })]).frequency, null);
    assert.equal(recognizeTriggers([raw({ daysOfWeek: 0 })]).frequency, null);
    assert.equal(recognizeTriggers([{ ...daily, startBoundary: null }]).frequency, null);
    assert.equal(recognizeTriggers([{ ...daily, startBoundary: '2026-12-02T07:30:00; DROP' }]).frequency, null);
    // Délai aléatoire à zéro : pas un délai.
    assert.ok(recognizeTriggers([{ ...daily, randomDelay: 'PT0S' }]).frequency);
  });

  it('hors modèles : répétition illisible, ou répétition sur un hebdomadaire hors jours ouvrés, ou plage plus courte que l’intervalle', () => {
    const daily = raw({ type: 'Daily', daysInterval: 1, weeksInterval: null, daysOfWeek: null, startBoundary: '2026-12-02T09:00:00' });
    assert.equal(recognizeTriggers([{ ...daily, repetitionInterval: 'PT30M', repetitionDuration: 'PT9H' }]).frequency, null);
    assert.equal(recognizeTriggers([{ ...daily, repetitionInterval: 'PT2H', repetitionDuration: '' }]).frequency, null);
    assert.equal(recognizeTriggers([{ ...daily, repetitionInterval: 'PT4H', repetitionDuration: 'PT2H' }]).frequency, null);
    assert.equal(recognizeTriggers([{ ...daily, repetitionInterval: 'PT2H', repetitionDuration: 'P1D' }]).frequency, null);
    assert.equal(recognizeTriggers([{ ...daily, repetitionInterval: 'PT24H', repetitionDuration: 'PT24H' }]).frequency, null);
    assert.equal(recognizeTriggers([raw({ repetitionInterval: 'PT2H', repetitionDuration: 'PT9H', daysOfWeek: 4 })]).frequency, null);
  });

  it('libellés lisibles des réglages hors modèles', () => {
    assert.equal(describeTriggers([]), 'aucun déclencheur');
    assert.equal(
      describeTriggers([raw({ startBoundary: '2026-11-18T12:45:00+01:00', daysOfWeek: 16 }), raw({ type: 'Logon', startBoundary: null, weeksInterval: null, daysOfWeek: null })]),
      '2 déclencheurs : hebdomadaire, jeudi à 12:45 ; à l’ouverture de session',
    );
    assert.equal(describeTriggers([raw({ daysOfWeek: 2 | 8, weeksInterval: 2 })]), 'hebdomadaire, lundi et mercredi à 12:45, toutes les 2 semaines');
    assert.equal(describeTriggers([raw({ type: 'Daily', daysInterval: 3, weeksInterval: null, daysOfWeek: null, enabled: false })]), 'tous les 3 jours à 12:45 (désactivé)');
    assert.equal(
      describeTriggers([raw({ type: 'Daily', daysInterval: 1, weeksInterval: null, daysOfWeek: null, repetitionInterval: 'PT90M', repetitionDuration: 'PT9H', endBoundary: '2027-01-01T00:00:00' })]),
      'tous les jours à 12:45, répété toutes les 1 h 30 pendant 9 h, avec une date de fin',
    );
    assert.match(describeTriggers([raw({ type: 'Exotique' })]), /type Exotique/);
  });

  it('réglage en une phrase', () => {
    assert.equal(describeFrequency(ok({ type: 'quotidien', heure: '07:30' })), 'Quotidien à 07:30');
    assert.equal(describeFrequency(ok({ type: 'hebdomadaire', jours: ['mar'], heure: '12:45', semaines: 2 })), 'Hebdomadaire, mardi à 12:45, toutes les 2 semaines');
    assert.equal(describeFrequency(ok({ type: 'toutes-les-n-heures', heures: 2, debut: '09:00', fin: '18:00', jours: 'ouvres' })), 'Toutes les 2 h de 09:00 à 18:00, jours ouvrés');
  });
});

describe('prochains passages (aperçu)', () => {
  // mercredi 2 décembre 2026, 10:00 locale
  const from = new Date(2026, 11, 2, 10, 0);
  const text = (dates: Date[]) => dates.map((d) => `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);

  it('quotidien : aujourd’hui si l’heure n’est pas passée, sinon demain', () => {
    assert.deepEqual(text(nextOccurrences(ok({ type: 'quotidien', heure: '11:00' }), from, 2)), ['12/2 11:00', '12/3 11:00']);
    assert.deepEqual(text(nextOccurrences(ok({ type: 'quotidien', heure: '09:00' }), from, 2)), ['12/3 09:00', '12/4 09:00']);
    assert.deepEqual(text(nextOccurrences(ok({ type: 'quotidien', heure: '10:00' }), from, 1)), ['12/3 10:00']);
  });

  it('jours ouvrés : saute le week-end', () => {
    assert.deepEqual(text(nextOccurrences(ok({ type: 'jours-ouvres', heure: '12:00' }), new Date(2026, 11, 4, 13, 0), 3)), ['12/7 12:00', '12/8 12:00', '12/9 12:00']);
  });

  it('hebdomadaire : une semaine sur deux depuis la semaine d’ancrage', () => {
    const biweekly = ok({ type: 'hebdomadaire', jours: ['mar'], heure: '12:45', semaines: 2 });
    // ancrage lundi 5 octobre 2026 : mardis 6/10, 20/10, 3/11, 17/11, 1/12, 15/12, 29/12
    assert.deepEqual(text(nextOccurrences(biweekly, from, 3, '2026-10-05')), ['12/15 12:45', '12/29 12:45', '1/12 12:45']);
    assert.deepEqual(text(nextOccurrences(ok({ type: 'hebdomadaire', jours: ['mer', 'lun'], heure: '07:30', semaines: 1 }), from, 3)), ['12/7 07:30', '12/9 07:30', '12/14 07:30']);
  });

  it('toutes les N heures : de début à fin inclus, jours ouvrés ; plage du jour déjà commencée : premier passage le prochain jour, comme le StartBoundary', () => {
    const hourly = ok({ type: 'toutes-les-n-heures', heures: 2, debut: '09:00', fin: '18:00', jours: 'ouvres' });
    assert.deepEqual(text(nextOccurrences(hourly, from, 4)), ['12/3 09:00', '12/3 11:00', '12/3 13:00', '12/3 15:00']);
    assert.equal(startDateOf(hourly, from), '2026-12-03');
    assert.deepEqual(text(nextOccurrences(hourly, new Date(2026, 11, 4, 18, 0), 2)), ['12/7 09:00', '12/7 11:00']);
    const exact = ok({ type: 'toutes-les-n-heures', heures: 3, debut: '09:00', fin: '18:00', jours: 'tous' });
    assert.deepEqual(text(nextOccurrences(exact, new Date(2026, 11, 2, 8, 0), 4)), ['12/2 09:00', '12/2 12:00', '12/2 15:00', '12/2 18:00']);
  });
});

describe('jour du StartBoundary (prochain passage strictement futur)', () => {
  const now = new Date(2026, 11, 2, 10, 0); // mercredi 2 décembre 2026, 10:00
  it('quotidien : aujourd’hui seulement si l’heure est à venir (10:00 pile est passée), sinon demain', () => {
    assert.equal(startDateOf(ok({ type: 'quotidien', heure: '11:00' }), now), '2026-12-02');
    assert.equal(startDateOf(ok({ type: 'quotidien', heure: '09:00' }), now), '2026-12-03');
    assert.equal(startDateOf(ok({ type: 'quotidien', heure: '10:00' }), now), '2026-12-03');
  });
  it('jours ouvrés : saute le week-end', () => {
    assert.equal(startDateOf(ok({ type: 'jours-ouvres', heure: '12:00' }), new Date(2026, 11, 4, 13, 0)), '2026-12-07');
  });
  it('toutes les 2 semaines : sans ancre, le prochain jour choisi ; avec une ancre ancienne, la phase est gardée', () => {
    const biweekly = ok({ type: 'hebdomadaire', jours: ['lun'], heure: '12:45', semaines: 2 });
    assert.equal(startDateOf(biweekly, now), '2026-12-07');
    // ancre lundi 5 octobre : lundis 5/10, 19/10, 2/11, 16/11, 30/11, 14/12
    assert.equal(startDateOf(biweekly, now, '2026-10-05'), '2026-12-14');
    assert.equal(startDateOf(biweekly, now, '2026-10-12'), '2026-12-07');
  });
  it('toutes les N heures : début de plage du prochain jour concerné', () => {
    const hourly = ok({ type: 'toutes-les-n-heures', heures: 2, debut: '09:00', fin: '18:00', jours: 'ouvres' });
    assert.equal(startDateOf(hourly, now), '2026-12-03');
    assert.equal(startDateOf(ok({ type: 'toutes-les-n-heures', heures: 2, debut: '11:00', fin: '18:00', jours: 'tous' }), now), '2026-12-02');
    assert.equal(startDateOf(hourly, new Date(2026, 11, 4, 13, 0)), '2026-12-07');
  });
  it('l’aperçu sans ancre part du premier passage, pas de la semaine en cours', () => {
    const biweekly = ok({ type: 'hebdomadaire', jours: ['mar'], heure: '12:45', semaines: 2 });
    const dates = nextOccurrences(biweekly, now, 2);
    assert.deepEqual(dates.map((d) => `${d.getMonth() + 1}/${d.getDate()}`), ['12/8', '12/22']);
  });
});
