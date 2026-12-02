// Ton d'iZy modulé par l'historique (ADR-0048, D255 à D257) : fonctions pures, horloge injectée, seuils fixes.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { actionTone, buildToneView, toneViewBefore, weekTone } from '../src/izy/tone.ts';
import type { ToneRun } from '../src/izy/tone.ts';
import type { QualityVerdict } from '../src/quality/mark.ts';

const NOW = Date.parse('2026-12-02T12:00:00.000Z');
const DAY = 86_400_000;
const at = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();

let counter = 0;
function run(actionId: string, daysAgo: number, status: ToneRun['status'] = 'OK', verdict?: QualityVerdict): ToneRun {
  counter += 1;
  return {
    id: `r${counter}`, actionId, status, endedAt: at(daysAgo),
    quality: verdict === undefined ? null : {
      verdict, geste: verdict === 'rejete' ? 'refuser' : 'autoriser', at: at(daysAgo - 0.01),
    },
  };
}

describe('actionTone', () => {
  it('moins de 3 runs finis en 30 jours : pas assez d’historique (null)', () => {
    assert.equal(actionTone([run('a', 1, 'OK', 'tel-quel'), run('a', 2, 'OK', 'tel-quel')], NOW), null);
    assert.equal(actionTone([run('a', 1), run('a', 2), run('a', 40)], NOW), null);
    // Un run en cours ne compte pas.
    assert.equal(actionTone([run('a', 1), run('a', 2), run('a', 0, 'EN_COURS')], NOW), null);
  });

  it('confiant : les 3 dernières décisions mesurées tel quel, aucune panne en 7 jours', () => {
    const runs = [run('a', 1, 'OK', 'tel-quel'), run('a', 2, 'OK', 'tel-quel'), run('a', 3, 'OK', 'tel-quel'), run('a', 4, 'OK', 'rejete')];
    assert.equal(actionTone(runs, NOW), 'confiant');
  });

  it('prudent : 2 décisions retouchées ou rejetées parmi les 5 dernières', () => {
    const runs = [
      run('a', 1, 'OK', 'tel-quel'), run('a', 2, 'OK', 'retouche'), run('a', 3, 'OK', 'tel-quel'),
      run('a', 4, 'OK', 'rejete'), run('a', 5, 'OK', 'tel-quel'), run('a', 6, 'OK', 'rejete'),
    ];
    assert.equal(actionTone(runs, NOW), 'prudent');
    // La 6e décision (la plus ancienne) ne compte plus : une seule mauvaise parmi les 5 dernières.
    const older = [
      run('a', 1, 'OK', 'tel-quel'), run('a', 2, 'OK', 'tel-quel'), run('a', 3, 'OK', 'tel-quel'),
      run('a', 4, 'OK', 'tel-quel'), run('a', 5, 'OK', 'rejete'), run('a', 6, 'OK', 'rejete'),
    ];
    assert.equal(actionTone(older, NOW), 'confiant');
  });

  it('prudent : une PANNE, un ECHEC ou un TIMEOUT dans les 7 derniers jours, même après 3 tel quel', () => {
    for (const status of ['PANNE', 'ECHEC', 'TIMEOUT'] as const) {
      const runs = [run('a', 1, 'OK', 'tel-quel'), run('a', 2, 'OK', 'tel-quel'), run('a', 3, 'OK', 'tel-quel'), run('a', 6, status)];
      assert.equal(actionTone(runs, NOW), 'prudent', status);
    }
    // Une panne de plus de 7 jours ne pèse plus.
    const old = [run('a', 1, 'OK', 'tel-quel'), run('a', 2, 'OK', 'tel-quel'), run('a', 3, 'OK', 'tel-quel'), run('a', 9, 'PANNE')];
    assert.equal(actionTone(old, NOW), 'confiant');
  });

  it('neutre sinon : historique suffisant, trop peu de décisions, ou une seule retouche', () => {
    assert.equal(actionTone([run('a', 1), run('a', 2), run('a', 3)], NOW), 'neutre');
    assert.equal(actionTone([run('a', 1, 'OK', 'tel-quel'), run('a', 2, 'OK', 'retouche'), run('a', 3, 'OK', 'tel-quel')], NOW), 'neutre');
  });

  it('les décisions se rangent par date de marque, pas par date de run', () => {
    const late = run('a', 10, 'OK', 'rejete');
    late.quality!.at = at(0.5);
    const runs = [run('a', 1, 'OK', 'tel-quel'), run('a', 2, 'OK', 'tel-quel'), run('a', 3, 'OK', 'tel-quel'), late];
    assert.equal(actionTone(runs, NOW), 'neutre');
  });
});

describe('weekTone', () => {
  const many = (n: number, status: ToneRun['status'] = 'OK', verdict?: QualityVerdict) =>
    Array.from({ length: n }, (_, i) => run(`x${i % 3}`, 1 + (i % 5), status, verdict));

  it('confiant : au moins 10 runs finis, aucune panne, moins de 10 % de rejets', () => {
    assert.equal(weekTone(many(10), NOW), 'confiant');
    assert.equal(weekTone(many(9), NOW), 'neutre');
    // 1 rejet sur 11 décisions (9 %) : encore confiant ; 1 sur 6 (17 %) : neutre.
    assert.equal(weekTone([...many(10, 'OK', 'tel-quel'), run('y', 1, 'OK', 'rejete')], NOW), 'confiant');
    assert.equal(weekTone([...many(5, 'OK', 'tel-quel'), ...many(5), run('y', 1, 'OK', 'rejete')], NOW), 'neutre');
  });

  it('prudent : plus de 20 % de pannes', () => {
    assert.equal(weekTone([...many(8), run('y', 1, 'PANNE'), run('y', 2, 'ECHEC'), run('y', 2, 'TIMEOUT')], NOW), 'prudent');
    // 2 sur 10 : 20 %, pas plus.
    assert.equal(weekTone([...many(8), run('y', 1, 'PANNE'), run('y', 2, 'ECHEC')], NOW), 'neutre');
  });

  it('prudent : plus de 30 % des décisions mesurées rejetées', () => {
    assert.equal(weekTone([...many(2, 'OK', 'tel-quel'), run('y', 1, 'OK', 'rejete')], NOW), 'prudent');
    // Une retouche n'est pas un rejet.
    assert.equal(weekTone([...many(2, 'OK', 'tel-quel'), run('y', 1, 'OK', 'retouche')], NOW), 'neutre');
  });

  it('7 jours glissants : un run de 8 jours ne compte pas ; une semaine vide est neutre', () => {
    assert.equal(weekTone([...many(10), run('y', 8, 'PANNE'), run('y', 8, 'PANNE'), run('y', 8, 'PANNE')], NOW), 'confiant');
    assert.equal(weekTone([], NOW), 'neutre');
  });
});

describe('buildToneView', () => {
  it('semaine, et un ton par action qui a assez d’historique ; les autres retombent sur la semaine côté client', () => {
    const runs = [
      run('sure', 1, 'OK', 'tel-quel'), run('sure', 2, 'OK', 'tel-quel'), run('sure', 3, 'OK', 'tel-quel'),
      run('fragile', 1, 'PANNE'), run('fragile', 2), run('fragile', 3),
      run('neuve', 1),
    ];
    const view = buildToneView(runs, NOW);
    assert.equal(view.semaine, 'neutre');
    assert.deepEqual(view.actions, { sure: 'confiant', fragile: 'prudent' });
  });

  it('un run sans date de fin ou à date illisible est ignoré', () => {
    const broken: ToneRun = { id: 'b', actionId: 'a', status: 'OK', endedAt: 'pas une date', quality: null };
    const none: ToneRun = { id: 'c', actionId: 'a', status: 'PANNE', endedAt: null, quality: null };
    assert.deepEqual(buildToneView([broken, none, run('a', 1)], NOW).actions, {});
  });
});

describe('toneViewBefore (page d’un run, revue #9)', () => {
  it('le ton vu juste avant la fin du run : ni ce run, ni ce qui le suit', () => {
    const history = [run('sure', 3, 'OK', 'tel-quel'), run('sure', 2.5, 'OK', 'tel-quel'), run('sure', 2, 'OK', 'tel-quel')];
    const panne = run('sure', 1);
    panne.status = 'PANNE';
    const later = run('sure', 0.5, 'OK', 'rejete');
    const all = [...history, panne, later];
    assert.equal(buildToneView(all, NOW).actions.sure, 'prudent');
    assert.equal(toneViewBefore(all, panne.id)?.actions.sure, 'confiant');
  });

  it('une décision posée après la fin du run ne compte pas, même sur un run plus ancien', () => {
    const history = [run('a', 3, 'OK', 'tel-quel'), run('a', 2.5, 'OK', 'tel-quel'), run('a', 2, 'OK', 'tel-quel')];
    // Deux runs plus anciens, rejetés après coup (après la fin du run visé) : comptés, ils rendraient l'action prudente.
    const late = [run('a', 2.9, 'OK', 'rejete'), run('a', 2.8, 'OK', 'rejete')];
    late[0]!.quality!.at = at(0.2);
    late[1]!.quality!.at = at(0.1);
    const target = run('a', 1);
    const all = [...history, ...late, target];
    assert.equal(buildToneView(all, NOW).actions.a, 'prudent');
    assert.equal(toneViewBefore(all, target.id)?.actions.a, 'confiant');
  });

  it('run inconnu, sans fin ou à date illisible : null', () => {
    const none: ToneRun = { id: 'c', actionId: 'a', status: 'EN_COURS', endedAt: null, quality: null };
    const broken: ToneRun = { id: 'd', actionId: 'a', status: 'OK', endedAt: 'pas une date', quality: null };
    assert.equal(toneViewBefore([none, broken], 'absent'), null);
    assert.equal(toneViewBefore([none, broken], 'c'), null);
    assert.equal(toneViewBefore([none, broken], 'd'), null);
  });
});
