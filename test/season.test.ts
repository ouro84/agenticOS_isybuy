/// <reference lib="dom" />
// Ces tests importent du code de web/src, écrit pour le navigateur : la directive donne au `tsc` racine (sans lib DOM) les types qu’il attend.
// Saison de Noël (#82, ADR-0035, lot A) : fenêtre de décembre, date simulée, état de saison, table des flocons.

import assert from 'node:assert/strict';
import { after, describe, it, mock } from 'node:test';
import {
  estSaisonNoel,
  parseSeasonDate,
  readSeason,
  SEASON_DATE_KEY,
  seasonDate,
  SNOW_FLAKES,
  SNOW_FLAKES_NARROW,
  SNOW_MS,
  SNOW_NARROW_MAX,
  snowflakeCount,
  snowflakes,
} from '../web/src/izy/season.ts';

// `seasonDate` écrit un `console.info` une seule fois par chargement : on compte tous les appels du fichier
// (dernier test) au lieu de dépendre de l'ordre des cas.
const info = mock.method(console, 'info', () => undefined);
after(() => info.mock.restore());

const fakeStorage = (value: string | null) => ({ getItem: (key: string) => (key === SEASON_DATE_KEY ? value : null) });
const ymd = (date: Date): string => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

describe('estSaisonNoel : décembre, heure locale', () => {
  it('30 novembre 23:59 faux, 1er décembre 00:00 vrai', () => {
    assert.equal(estSaisonNoel(new Date(2026, 10, 30, 23, 59, 59, 999)), false);
    assert.equal(estSaisonNoel(new Date(2026, 11, 1, 0, 0, 0, 0)), true);
  });
  it('31 décembre 23:59:59,999 vrai, 1er janvier 00:00 faux', () => {
    assert.equal(estSaisonNoel(new Date(2026, 11, 31, 23, 59, 59, 999)), true);
    assert.equal(estSaisonNoel(new Date(2027, 0, 1, 0, 0, 0, 0)), false);
  });
  it('juin faux', () => {
    assert.equal(estSaisonNoel(new Date(2026, 5, 15, 12)), false);
  });
});

describe('parseSeasonDate : AAAA-MM-JJ strict', () => {
  it('2026-12-05 donne le 5 décembre 2026 à 12:00 locales', () => {
    const date = parseSeasonDate('2026-12-05');
    assert.ok(date);
    assert.equal(date.getFullYear(), 2026);
    assert.equal(date.getMonth(), 11);
    assert.equal(date.getDate(), 5);
    assert.equal(date.getHours(), 12);
    assert.equal(date.getMinutes(), 0);
    assert.equal(date.getSeconds(), 0);
    assert.equal(date.getMilliseconds(), 0);
  });

  it('refuse les valeurs absentes, mal formées ou impossibles', () => {
    const refused: Array<string | null | undefined> = [
      null,
      undefined,
      '',
      '2026-12-5',
      '2026-13-01',
      '2026-00-10',
      '2026-02-30',
      '2026-12-00',
      '2026-12-32',
      ' 2026-12-01',
      '2026-12-01 ',
      '2026-12-01\n',
      '2026-12-01T10:00',
      '05/12/2026',
      '2026/12/01',
      '２０２６-１２-０１',
    ];
    for (const raw of refused) assert.equal(parseSeasonDate(raw), null, JSON.stringify(raw));
  });

  it('accepte le 29 février d’une année bissextile seulement', () => {
    assert.ok(parseSeasonDate('2028-02-29'));
    assert.equal(parseSeasonDate('2027-02-29'), null);
  });
});

describe('seasonDate : date simulée ou date réelle, jamais d’exception', () => {
  const real = new Date(2026, 5, 15, 9, 30).getTime();

  it('clé valide : ce jour, à 12:00', () => {
    const date = seasonDate({ storage: fakeStorage('2026-12-10'), now: () => real });
    assert.equal(date.getFullYear(), 2026);
    assert.equal(date.getMonth(), 11);
    assert.equal(date.getDate(), 10);
    assert.equal(date.getHours(), 12);
    assert.equal(estSaisonNoel(date), true);
  });

  it('clé invalide ou absente : la date réelle (now injecté)', () => {
    for (const value of [null, '', 'noel', '2026-12-5', '2026-02-30', ' 2026-12-10']) {
      assert.equal(seasonDate({ storage: fakeStorage(value), now: () => real }).getTime(), real, JSON.stringify(value));
    }
  });

  it('getItem qui lève : la date réelle', () => {
    const storage = {
      getItem(): string | null {
        throw new Error('SecurityError');
      },
    };
    assert.equal(seasonDate({ storage, now: () => real }).getTime(), real);
  });

  it('stockage null : la date réelle', () => {
    assert.equal(seasonDate({ storage: null, now: () => real }).getTime(), real);
  });

  it('sans option : ne lève pas, rend une date valide (pas de localStorage sous Node)', () => {
    const date = seasonDate();
    assert.ok(date instanceof Date);
    assert.ok(Number.isFinite(date.getTime()));
  });

  it('une date simulée ne change que le jour : l’année et le mois de la clé, midi', () => {
    const date = seasonDate({ storage: fakeStorage('2027-01-01'), now: () => real });
    assert.equal(ymd(date), '2027-1-1');
    assert.equal(estSaisonNoel(date), false);
  });
});

describe('readSeason : saison × préférence', () => {
  const winter = new Date(2026, 11, 24, 12);
  const summer = new Date(2026, 6, 14, 12);
  it('en saison, préférence active : tout est actif', () => {
    assert.deepEqual(readSeason(true, winter), { inSeason: true, active: true });
  });
  it('en saison, préférence coupée : dans la saison mais inactif', () => {
    assert.deepEqual(readSeason(false, winter), { inSeason: true, active: false });
  });
  it('hors saison, préférence active : inactif', () => {
    assert.deepEqual(readSeason(true, summer), { inSeason: false, active: false });
  });
  it('hors saison, préférence coupée : inactif', () => {
    assert.deepEqual(readSeason(false, summer), { inSeason: false, active: false });
  });
});

describe('constantes et snowflakeCount', () => {
  it('valeurs de l’ADR-0035', () => {
    assert.equal(SEASON_DATE_KEY, 'agenticos:izy:date');
    assert.equal(SNOW_FLAKES, 30);
    assert.equal(SNOW_FLAKES_NARROW, 20);
    assert.equal(SNOW_NARROW_MAX, 600);
    assert.equal(SNOW_MS, 4000);
  });
  it('20 flocons à 600 px ou moins, 30 au-delà', () => {
    assert.equal(snowflakeCount(375), 20);
    assert.equal(snowflakeCount(600), 20);
    assert.equal(snowflakeCount(601), 30);
    assert.equal(snowflakeCount(1920), 30);
  });
});

describe('snowflakes : table déterministe', () => {
  const inRange = (value: number, min: number, max: number, label: string): void => {
    assert.ok(value >= min && value <= max, `${label} : ${value} hors de ${min}..${max}`);
  };

  it('30 flocons par défaut, bornes de chaque champ respectées', () => {
    const flakes = snowflakes(30);
    assert.equal(flakes.length, 30);
    assert.equal(snowflakes().length, SNOW_FLAKES);
    flakes.forEach((flake, i) => {
      const label = `flocon ${i}`;
      if (flake.shape === 'star') inRange(flake.size, flake.near ? 12 : 8, flake.near ? 16 : 11, `${label} taille étoile`);
      else inRange(flake.size, flake.near ? 6 : 3.5, flake.near ? 8 : 5.5, `${label} taille point`);
      inRange(flake.delay, 0, 1100, `${label} delay`);
      inRange(flake.duration, flake.near ? 2500 : 2700, flake.near ? 2700 : 2900, `${label} duration`);
      inRange(flake.duration, 2500, 2900, `${label} duration globale`);
      inRange(flake.x, 0, 100, `${label} x`);
      inRange(flake.fall, flake.near ? 0.85 : 0.6, flake.near ? 1.05 : 0.8, `${label} fall`);
      inRange(Math.abs(flake.drift), flake.near ? 26 : 14, flake.near ? 40 : 28, `${label} drift`);
      inRange(Math.abs(flake.drift), 14, 40, `${label} drift global`);
      inRange(flake.rotate, 60, 150, `${label} rotate`);
      assert.equal(flake.opacity, flake.near ? 0.95 : 0.75, `${label} opacité`);
      assert.ok(flake.delay + flake.duration <= SNOW_MS, `${label} : ${flake.delay + flake.duration} ms dépasse SNOW_MS`);
    });
  });

  it('formes mêlées : étoiles et points, près et loin', () => {
    const flakes = snowflakes(30);
    const stars = flakes.filter((flake) => flake.shape === 'star').length;
    assert.ok(stars > 0 && stars < 30, `${stars} étoiles sur 30`);
    assert.ok(flakes.some((flake) => flake.near) && flakes.some((flake) => !flake.near), 'près et loin mêlés');
    assert.ok(flakes.some((flake) => flake.drift < 0) && flakes.some((flake) => flake.drift > 0), 'dérive dans les deux sens');
  });

  it('étoile pour i pair ou multiple de 5, point sinon', () => {
    snowflakes(30).forEach((flake, i) => assert.equal(flake.shape, i % 2 === 0 || i % 5 === 0 ? 'star' : 'dot', `flocon ${i}`));
  });

  it('départs étalés : delay suit ((i × 7) mod count) / count × 1000 à 100 ms près', () => {
    const count = 30;
    snowflakes(count).forEach((flake, i) => {
      const base = (((i * 7) % count) / count) * 1000;
      inRange(flake.delay, Math.floor(base), Math.ceil(base + 100), `flocon ${i} delay`);
    });
  });

  it('deux appels identiques (déterministe, aucun Math.random)', () => {
    assert.deepEqual(snowflakes(30), snowflakes(30));
    assert.deepEqual(snowflakes(20), snowflakes(20));
    const random = mock.method(Math, 'random', () => {
      throw new Error('Math.random interdit');
    });
    try {
      assert.equal(snowflakes(30).length, 30);
    } finally {
      random.mock.restore();
    }
  });

  it('20 flocons : 20 éléments, mêmes bornes de durée totale', () => {
    const flakes = snowflakes(20);
    assert.equal(flakes.length, 20);
    for (const flake of flakes) assert.ok(flake.delay + flake.duration <= SNOW_MS);
  });

  it('rend des objets neufs à chaque appel (modifier l’un ne touche pas l’autre)', () => {
    const first = snowflakes(30);
    first[0]!.x = -1;
    assert.notEqual(snowflakes(30)[0]!.x, -1);
  });
});

// Dernier test du fichier : tous les appels de `seasonDate` avec une clé valide ont eu lieu.
describe('console.info de la date simulée', () => {
  it('une seule fois par chargement, avec la date et le nom de la clé', () => {
    seasonDate({ storage: fakeStorage('2026-12-10'), now: () => 0 });
    seasonDate({ storage: fakeStorage('2026-12-11'), now: () => 0 });
    assert.equal(info.mock.calls.length, 1, `${info.mock.calls.length} appels de console.info`);
    const message = String(info.mock.calls[0]!.arguments[0]);
    assert.match(message, /^iZy : date simulée \d{4}-\d{2}-\d{2} \(agenticos:izy:date\)$/);
  });
  it('rien d’écrit quand la date est réelle', () => {
    const before = info.mock.calls.length;
    seasonDate({ storage: fakeStorage(null), now: () => 0 });
    seasonDate({ storage: fakeStorage('pas une date'), now: () => 0 });
    assert.equal(info.mock.calls.length, before);
  });
});
