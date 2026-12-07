// Modèle du suivi post-livraison (#159, ADR-0057) : formatage, tons, colonnes d'après la MEP, géométrie des graphes,
// pointage au clavier, mini-courbes, phrases de l'encart et de la page du run, route `/sujets/<id>/suivi`.
// Câblage des composants lu dans les sources (les .tsx ne se chargent pas sous `node --test`).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  COLS, MEP_COL, addDays, axisCols, barWidths, buildSlots, cardPhrase, cardStateText, caveatText, colAtX, colX, dayLabel, dayLabelLong, deltaText, fmtNum, fmtPercent, gestureRows,
  hasReleves, heatLevel, heroTick, lastPost, linePaths, marginsFor, maxOf, mondayOf, niceAxis, otherMarks, tickDecimals, tickText, pickLivraison, ptsText, readoutOf, readoutText, relevesLineState,
  relevesSummary, selectorWord, seriesOf, sparkOf, startCol, stepCol, toneLowerBetter, toneOfPct, toneOfShare, trendGlyph, verdictWord, weekNumber,
} from '../web/src/followupModel.ts';
import type { FollowupView, RunReleves, Week } from '../web/src/followupModel.ts';
import { parseRoute, subjectFollowupPath } from '../web/src/routes.ts';

const NBSP = ' ';
const MINUS = '−';

/** MEP le mercredi 4 novembre 2026 : sa semaine commence le lundi 2 novembre, la référence va du 7 septembre au 26 octobre. */
const MEP = '2026-11-04';
const week = (debut: string, sessions: number, over: Partial<Week> = {}): Week => ({ debut, sessions, utilisateurs: 70, part: 3, clients: 9, gestes: [], qualite: null, ...over });
const reference = (): Week[] => Array.from({ length: 8 }, (_, i) => week(addDays('2026-09-07', i * 7), 300 + i));

function view(over: Partial<FollowupView> = {}): FollowupView {
  return {
    version: { id: '10234', nom: 'IDT 2026.12', mep: MEP },
    etat: 'ouvert',
    ouvertLe: '2026-11-12T10:00:00.000Z',
    perimetre: { pages: ['app/temps/previsionnel_v2.php'], gestes: ['Supprimer'], source: 'IDT-19681' },
    reference: reference(),
    semaines: [week('2026-11-09', 350), week('2026-11-16', 390), week('2026-11-23', 400)],
    autresLivraisons: [],
    resume: 'Adoption en hausse.',
    dernierReleve: '2026-11-26T10:04:00.000Z',
    runs: ['a', 'b'],
    attente: null,
    clotureDemandeeLe: null,
    bilan: null,
    ecarts: null,
    closing: null,
    ...over,
  };
}

describe('nombres et écarts', () => {
  it('fmtNum : séparateur français, tiret sans valeur', () => {
    assert.equal(fmtNum(null), '—');
    assert.equal(fmtNum(undefined), '—');
    assert.equal(fmtNum(Number.NaN), '—');
    assert.equal(fmtNum(3.94, 1), '3,9');
    assert.match(fmtNum(1234), /^1\s234$/u);
  });
  it('fmtPercent : espace insécable avant le signe', () => {
    assert.equal(fmtPercent(3.9, 1), `3,9${NBSP}%`);
    assert.equal(fmtPercent(null), '—');
  });
  it('deltaText : signe typographique, une décimale sous 10 %, aucun signe quand l’arrondi est nul', () => {
    assert.equal(deltaText(39.4), `+39${NBSP}%`);
    assert.equal(deltaText(-4.24), `${MINUS}4,2${NBSP}%`);
    assert.equal(deltaText(0.02), `0,0${NBSP}%`);
    assert.equal(deltaText(-0.01), `0,0${NBSP}%`);
    assert.equal(deltaText(null), '—');
  });
  it('ptsText : points de pourcentage', () => {
    assert.equal(ptsText(0.84), `+0,8${NBSP}pt`);
    assert.equal(ptsText(-1.2), `${MINUS}1,2${NBSP}pt`);
    assert.equal(ptsText(null), '—');
    assert.equal(ptsText(-0.02), `${MINUS}0,02${NBSP}pt`);
    assert.equal(ptsText(0), `0,0${NBSP}pt`);
  });
});

describe('ton d’un écart', () => {
  it('10 % de seuil : en deçà comme d’habitude, au-delà mieux ou moins bien', () => {
    assert.equal(toneOfPct(9.9), 'flat');
    assert.equal(toneOfPct(-9.9), 'flat');
    assert.equal(toneOfPct(10), 'good');
    assert.equal(toneOfPct(-10), 'bad');
  });
  it('pas assez de recul ou pas d’écart : aucun ton', () => {
    assert.equal(toneOfPct(40, false), 'none');
    assert.equal(toneOfPct(null), 'none');
  });
  it('plus bas, c’est mieux : le ton s’inverse, « comme d’habitude » reste', () => {
    assert.equal(toneLowerBetter(-30), 'good');
    assert.equal(toneLowerBetter(30), 'bad');
    assert.equal(toneLowerBetter(3), 'flat');
  });
  it('part d’écran : écart relatif de la dernière valeur à sa référence', () => {
    const fig = { ref: 3, depuisMep: 3.5, ptsDepuisMep: 0.5, dernier: 3.6, dernierVsRefPts: 0.6, dernierVsPrecPts: 0.1 };
    assert.equal(toneOfShare(fig), 'good');
    assert.equal(toneOfShare({ ...fig, dernier: 3.1 }), 'flat');
    assert.equal(toneOfShare({ ...fig, ref: null }), 'none');
    assert.equal(toneOfShare({ ...fig, ref: 0 }), 'none');
  });
  it('flèche et couleur d’angle du bandeau suivent la tendance', () => {
    assert.equal(trendGlyph('good'), 'up');
    assert.equal(trendGlyph('bad'), 'down');
    assert.equal(trendGlyph('flat'), 'flat');
    assert.equal(trendGlyph('none'), null);
    assert.equal(heroTick('good'), 'OK');
    assert.equal(heroTick('bad'), 'PARTIEL');
    assert.equal(heroTick('none'), 'accent');
  });
  it('verdict en mots : jamais la couleur seule', () => {
    assert.equal(verdictWord('succes'), 'succès');
    assert.equal(verdictWord('indetermine'), 'indéterminé');
    assert.equal(verdictWord('autre'), 'autre');
    assert.equal(verdictWord(null), null);
  });
});

describe('calendrier', () => {
  it('lundi d’une semaine, quel que soit le jour', () => {
    assert.equal(mondayOf('2026-11-04'), '2026-11-02');
    assert.equal(mondayOf('2026-11-02'), '2026-11-02');
    assert.equal(mondayOf('2026-11-08'), '2026-11-02');
  });
  it('libellés de jour en français, en UTC', () => {
    assert.equal(dayLabel('2026-09-07'), '7 sept.');
    assert.equal(dayLabel('2027-01-04'), '4 janv.');
    assert.match(dayLabelLong('2026-11-04'), /^mer\.\s4\snov\.$/u);
  });
});

describe('colonnes', () => {
  it('21 colonnes : 8 de référence, la MEP exclue, 12 suivies, posées d’après le lundi de la MEP', () => {
    const slots = buildSlots(view());
    assert.equal(slots.length, COLS);
    assert.equal(slots[0]?.debut, '2026-09-07');
    assert.equal(slots[7]?.debut, '2026-10-26');
    assert.equal(slots[MEP_COL]?.kind, 'mep');
    assert.equal(slots[MEP_COL]?.debut, '2026-11-02');
    assert.equal(slots[9]?.debut, '2026-11-09');
    assert.equal(slots[9]?.k, 1);
    assert.equal(slots[20]?.k, 12);
  });
  it('une semaine manquante laisse sa colonne vide au lieu de décaler les suivantes', () => {
    const slots = buildSlots(view({ semaines: [week('2026-11-09', 350), week('2026-11-23', 400)] }));
    assert.equal(slots[10]?.week, null);
    assert.equal(slots[11]?.week?.sessions, 400);
    assert.equal(lastPost(slots)?.k, 3);
    assert.equal(weekNumber(slots), 3);
  });
  it('sans semaine suivie : numéro 0, pointage au focus sur la dernière référence', () => {
    const slots = buildSlots(view({ semaines: [] }));
    assert.equal(lastPost(slots), null);
    assert.equal(weekNumber(slots), 0);
    assert.equal(startCol(slots), 7);
  });
  it('pointage au focus : la dernière semaine relevée', () => {
    assert.equal(startCol(buildSlots(view())), 11);
  });
  it('flèches : saut de la semaine de MEP, bornes 0 et 20, départ sans position', () => {
    assert.equal(stepCol(7, 1, 11), 9);
    assert.equal(stepCol(9, -1, 11), 7);
    assert.equal(stepCol(0, -1, 11), 0);
    assert.equal(stepCol(20, 1, 11), 20);
    assert.equal(stepCol(null, 1, 11), 11);
    assert.equal(stepCol(10, 1, 11), 11);
  });
  it('souris : la colonne sous le pointeur, la MEP et les marges ne se pointent pas', () => {
    const m = marginsFor(1000);
    const w = (1000 - m.left - m.right) / COLS;
    assert.equal(colAtX(m.left + w * 3.5, 1000, m.left, m.right), 3);
    assert.equal(colAtX(m.left + w * 8.5, 1000, m.left, m.right), null);
    assert.equal(colAtX(m.left + w * 20.5, 1000, m.left, m.right), 20);
    assert.equal(colAtX(2, 1000, m.left, m.right), null);
    assert.equal(colAtX(999, 1000, m.left, m.right), null);
    assert.equal(colAtX(5, 10, 6, 6), null);
  });
  it('le centre d’une colonne tombe dans cette colonne', () => {
    const m = marginsFor(700);
    for (const col of [0, 7, 9, 20]) assert.equal(colAtX(colX(col, 700, m), 700, m.left, m.right), col);
  });
});

describe('axes et courbes', () => {
  it('niceAxis : graduations rondes de zéro au premier multiple au-dessus du maximum', () => {
    assert.deepEqual(niceAxis(470), { max: 500, step: 100, ticks: [0, 100, 200, 300, 400, 500] });
    assert.deepEqual(niceAxis(4.2), { max: 5, step: 1, ticks: [0, 1, 2, 3, 4, 5] });
    assert.deepEqual(niceAxis(100), { max: 100, step: 20, ticks: [0, 20, 40, 60, 80, 100] });
    // Compte : pas plancher de 1, jamais de graduation fractionnaire.
    assert.deepEqual(niceAxis(2.1, 5, 1), { max: 3, step: 1, ticks: [0, 1, 2, 3] });
    assert.equal(niceAxis(0).max > 0, true);
    assert.equal(niceAxis(Number.NaN).max > 0, true);
  });
  it('les graduations couvrent toujours le maximum', () => {
    for (const peak of [1, 3.3, 9, 47, 128, 470, 1234, 98_000]) {
      const axis = niceAxis(peak * 1.05);
      assert.ok(axis.max >= peak * 1.05 - 1e-6, `${peak}`);
      assert.ok(axis.ticks.length <= 6);
    }
  });
  it('part d’écran (#131) : étiquettes toutes distinctes, en %, quelle que soit l’échelle', () => {
    for (const peak of [0.04, 0.3, 3.4, 12, 87]) {
      const axis = niceAxis(peak * 1.05);
      const labels = axis.ticks.map((t) => tickText(t, axis.step, '%'));
      assert.equal(new Set(labels).size, labels.length, `${peak} : ${labels.join(' | ')}`);
      assert.ok(labels.every((label) => label.endsWith('%')));
    }
    // Le cas réel : parts de 0,01 à 0,04 % ; l'ancien axe écrivait « 0,0 » cinq fois.
    const real = niceAxis(0.04 * 1.05);
    assert.deepEqual(real.ticks.map((t) => tickText(t, real.step, '%')), ['0,00 %', '0,01 %', '0,02 %', '0,03 %', '0,04 %', '0,05 %']);
    assert.equal(tickText(200, 100, null), '200');
    assert.equal(tickDecimals(0.5), 1);
    assert.equal(tickDecimals(5), 0);
  });
  it('axisCols : une colonne sur deux de chaque côté, jamais la MEP', () => {
    assert.deepEqual(axisCols(2), [0, 2, 4, 6, 9, 11, 13, 15, 17, 19]);
    assert.deepEqual(axisCols(4), [0, 4, 9, 13, 17]);
  });
  it('linePaths : la MEP est enjambée, une semaine manquante coupe la ligne', () => {
    const values: (number | null)[] = Array.from({ length: COLS }, () => null);
    values[6] = 1;
    values[7] = 2;
    values[9] = 3;
    values[10] = 4;
    values[12] = 5;
    const { paths, points } = linePaths(values, (c) => c * 10, (v) => v * 10);
    assert.equal(points.length, 5);
    assert.equal(paths.length, 1, 'la colonne 11 manque : le segment 12 est isolé, donc sans trait');
    assert.equal(paths[0], 'M60 10 L70 20 L90 30 L100 40');
  });
  it('linePaths : un seul point ne trace rien mais garde sa pastille', () => {
    const values: (number | null)[] = Array.from({ length: COLS }, () => null);
    values[9] = 3;
    const { paths, points } = linePaths(values, (c) => c, (v) => v);
    assert.deepEqual(paths, []);
    assert.equal(points.length, 1);
  });
  it('seriesOf et maxOf : null sans semaine, maximum des valeurs connues', () => {
    const slots = buildSlots(view());
    const sessions = seriesOf(slots, (w) => w.sessions);
    assert.equal(sessions.length, COLS);
    assert.equal(sessions[MEP_COL], null);
    assert.equal(sessions[12], null);
    assert.equal(sessions[11], 400);
    assert.equal(maxOf(sessions, [null, 999]), 999);
    assert.equal(maxOf([]), 0);
  });
});

describe('ligne de lecture', () => {
  const slots = buildSlots(view({ semaines: [week('2026-11-09', 1234, { utilisateurs: null, part: 4.2 })] }));
  it('sans pointage : invitation', () => {
    assert.equal(readoutOf(null, 1).head, null);
    assert.match(readoutText(readoutOf(null, 1)), /Pointez une semaine/u);
  });
  it('semaine relevée : sessions, utilisateurs masqués, part', () => {
    const text = readoutText(readoutOf(slots[9] ?? null, 1));
    assert.match(text, /^S1 · semaine du 9 nov\./u);
    assert.match(text, /1\s234 sessions/u);
    assert.match(text, /utilisateurs masqués \(moins de 5\)/u);
    assert.match(text, /part d’écran 4,2/u);
  });
  it('semaine future, semaine manquante, semaine de MEP, référence', () => {
    assert.match(readoutText(readoutOf(slots[15] ?? null, 1)), /pas encore relevée/u);
    const gap = buildSlots(view({ semaines: [week('2026-11-09', 1), week('2026-11-23', 1)] }));
    assert.match(readoutText(readoutOf(gap[10] ?? null, 3)), /pas relevée$/u);
    assert.match(readoutText(readoutOf(slots[MEP_COL] ?? null, 1)), /exclue/u);
    assert.match(readoutText(readoutOf(slots[0] ?? null, 1)), /\(référence\)/u);
  });
});

describe('contrat nullable du serveur (B1)', () => {
  it('une vue sans résumé ni source de périmètre reste utilisable par le modèle', () => {
    const v = view({ resume: null, perimetre: { pages: ['a.php'], gestes: [], source: null } });
    assert.equal(v.resume, null);
    assert.equal(v.perimetre?.source, null);
    assert.doesNotThrow(() => buildSlots(v));
    assert.doesNotThrow(() => gestureRows(v, buildSlots(v)));
  });
});

describe('gestes', () => {
  it('lignes de la carte de chaleur : un geste absent ou une semaine absente reste vide (null), un geste masqué est distingué', () => {
    const v = view({
      semaines: [week('2026-11-09', 1, { gestes: [{ nom: 'Supprimer', sessions: 52 }] }), week('2026-11-16', 1, { gestes: [{ nom: 'Supprimer', sessions: null }] }), week('2026-11-23', 1, { gestes: [] })],
      reference: reference().map((w) => ({ ...w, gestes: [{ nom: 'Supprimer', sessions: 40 }] })),
    });
    const rows = gestureRows(v, buildSlots(v));
    assert.deepEqual(rows.map((r) => [r.nom, r.spec]), [['Supprimer', true]]);
    assert.equal(rows[0]?.values[0], 40);
    assert.equal(rows[0]?.values[MEP_COL], null);
    assert.equal(rows[0]?.values[9], 52);
    assert.equal(rows[0]?.values[10], null);
    assert.equal(rows[0]?.masked[10], true, 'masqué : distinct d’une case vide');
    assert.equal(rows[0]?.masked[9], false);
    assert.equal(rows[0]?.values[11], null);
    assert.equal(rows[0]?.masked[11], false, 'geste absent de la semaine : case vide, pas masquée');
  });
  it('les écarts du serveur fixent l’ordre et le drapeau « spec »', () => {
    const gap = (nom: string, spec: boolean) => ({ nom, spec, ref: 1, apres: 2, pct: 100, nouveau: false, serie: [] });
    const v = view({
      ecarts: { tendance: 'good', sessions: fig(), utilisateurs: fig(), part: figPts(), clients: { ref: null, dernier: null }, qualite: null, gestes: [gap('Filtrer', false), gap('Supprimer', true)] },
    });
    assert.deepEqual(gestureRows(v, buildSlots(v)).map((r) => [r.nom, r.spec]), [['Filtrer', false], ['Supprimer', true]]);
  });
  it('heatLevel : de 0 à 1, null pour une semaine absente, 0 sans maximum', () => {
    assert.equal(heatLevel(50, 100), 0.5);
    assert.equal(heatLevel(null, 100), null);
    assert.equal(heatLevel(5, 0), 0);
    assert.equal(heatLevel(500, 100), 1);
  });
  it('barWidths : la plus longue des deux prend 100 %', () => {
    assert.deepEqual(barWidths(10, 20), [50, 100]);
    assert.deepEqual(barWidths(0, 0), [0, 0]);
  });
});

function fig() {
  return { ref: 300, depuisMep: 400, pct: 33, dernier: 410, dernierVsRefPct: 36, dernierVsPrecPct: 2 };
}
function figPts() {
  return { ref: 3, depuisMep: 3.5, ptsDepuisMep: 0.5, dernier: 3.6, dernierVsRefPts: 0.6, dernierVsPrecPts: 0.1 };
}

describe('mini-courbes', () => {
  it('la bande couvre la référence, la ligne de MEP vient après, la dernière semaine est marquée', () => {
    const values = [...Array.from({ length: 8 }, () => 100), 150, 200];
    const spark = sparkOf(values, 210, 30);
    assert.ok(spark.band);
    assert.equal(spark.band?.width, 80);
    assert.equal(spark.mepX, 8 * 10 + 5);
    assert.ok(spark.last);
    assert.ok(spark.path.startsWith('M5 '));
    assert.equal(spark.last?.x, 10 * 10 + 5);
  });
  it('référence seule : pas de ligne de MEP ni de point', () => {
    const spark = sparkOf(Array.from({ length: 8 }, () => 100), 210, 30);
    assert.equal(spark.mepX, null);
    assert.equal(spark.last, null);
  });
  it('cases sans relevé (null) : la courbe se coupe, aucune case n’est tirée à zéro', () => {
    const values = [...Array.from({ length: 8 }, () => 100), 150, null, null, 200, 210];
    const spark = sparkOf(values, 210, 30);
    assert.equal(spark.path.split('M').length - 1, 2, 'référence prolongée jusqu’à 150, puis 200-210 après le trou');
    assert.equal(spark.last?.x, 13 * 10 + 5);
    const none = sparkOf([...Array.from({ length: 8 }, () => 100), ...Array.from({ length: 12 }, () => null)], 210, 30);
    assert.equal(none.mepX, null);
    assert.equal(none.last, null);
  });
  it('sans valeur : rien à tracer', () => {
    const spark = sparkOf([], 210, 30);
    assert.equal(spark.band, null);
    assert.equal(spark.path, '');
  });
  it('les valeurs restent dans la hauteur', () => {
    const spark = sparkOf([0, 50, 100, 50], 210, 30);
    const ys = [...spark.path.matchAll(/[ML][\d.]+ ([\d.]+)/gu)].map((m) => Number(m[1]));
    assert.ok(ys.every((y) => y >= 0 && y <= 30));
  });
});

describe('autres livraisons', () => {
  const slots = buildSlots(view());
  it('jalon posé sur la colonne de sa MEP, seulement dans la fenêtre déjà relevée', () => {
    const v = view({ autresLivraisons: [{ nom: 'IDT 2026.13', mep: '2026-11-18' }, { nom: 'IDT 2026.14', mep: '2027-01-06' }, { nom: 'IDT 2026.11', mep: '2026-10-07' }] });
    const marks = otherMarks(v, slots);
    assert.deepEqual(marks.map((m) => [m.nom, m.col]), [['IDT 2026.11', 4], ['IDT 2026.13', 10]]);
  });
  it('la semaine de la MEP elle-même ne porte pas de jalon', () => {
    assert.deepEqual(otherMarks(view({ autresLivraisons: [{ nom: 'X', mep: '2026-11-03' }] }), slots), []);
  });
  it('« corrélation n’est pas causalité » dès qu’un jalon est visible, rien sinon', () => {
    assert.equal(caveatText([]), '');
    assert.equal(caveatText([{ col: 10, nom: 'IDT 2026.13', mep: '2026-11-25' }]), 'IDT 2026.13 a aussi touché cette page le 25 nov. Corrélation n’est pas causalité.');
    assert.match(caveatText([{ col: 3, nom: 'A', mep: '2026-10-07' }, { col: 10, nom: 'B', mep: '2026-11-25' }]), /^A \(7 oct\.\) et B \(25 nov\.\) ont aussi touché cette page\. Corrélation/u);
  });
});

describe('phrases de l’encart et du sélecteur', () => {
  it('ligne de livraison : semaine N sur 12, clos avec bilan, périmètre à donner', () => {
    assert.equal(cardStateText({ etat: 'ouvert', semaines: 5, verdict: null }), 'semaine 5 sur 12');
    assert.equal(cardStateText({ etat: 'clos', semaines: 12, verdict: 'succes' }), 'clos, bilan : succès');
    assert.equal(cardStateText({ etat: 'clos', semaines: 12, verdict: null }), 'clos');
    assert.equal(cardStateText({ etat: 'attente', semaines: 0, verdict: null }), 'périmètre à donner');
    assert.equal(cardStateText({ etat: 'ouvert', semaines: 0, verdict: null }), 'ouvert, aucune semaine relevée');
  });
  it('phrase du dernier relevé, à défaut une phrase d’état', () => {
    assert.equal(cardPhrase({ etat: 'ouvert', resume: '  Adoption en hausse. ' }), 'Adoption en hausse.');
    assert.match(cardPhrase({ etat: 'attente', resume: '' }), /attend les pages/u);
    // Le serveur rend `resume: null` pour une ligne sans phrase de relevé (B1) : jamais d'exception.
    assert.match(cardPhrase({ etat: 'attente', resume: null }), /attend les pages/u);
    assert.equal(cardPhrase({ etat: 'clos', resume: null }), 'Suivi clos.');
    assert.equal(cardPhrase({ etat: 'ouvert', resume: null }), 'Pas encore de phrase de relevé.');
  });
  it('sélecteur : S5/12, clos, en attente', () => {
    assert.equal(selectorWord(view(), buildSlots(view())), 'S3/12');
    assert.equal(selectorWord(view({ etat: 'clos' }), []), 'clos');
    assert.equal(selectorWord(view({ etat: 'attente' }), []), 'en attente');
  });
  it('livraison affichée : celle de l’URL, sinon le suivi ouvert le plus récent', () => {
    const closed = view({ etat: 'clos', version: { id: '1', nom: 'A', mep: MEP } });
    const open = view({ version: { id: '2', nom: 'B', mep: MEP } });
    const waiting = view({ etat: 'attente', version: { id: '3', nom: 'C', mep: MEP } });
    assert.equal(pickLivraison([closed, open, waiting], null)?.version.id, '2');
    assert.equal(pickLivraison([closed, open, waiting], '1')?.version.id, '1');
    assert.equal(pickLivraison([closed, waiting], 'inconnue')?.version.id, '3');
    assert.equal(pickLivraison([closed], null)?.version.id, '1');
    assert.equal(pickLivraison([], null), null);
  });
});

describe('page du run (R209)', () => {
  const releves: RunReleves = {
    enregistres: 3,
    ecartes: 1,
    avertissements: ['entrée 2 : version.mep n’est pas une date'],
    bilans: 1,
    suivis: [
      { sujet: 'refonte-panier', version: '10234', semaines: 3, ouvert: true, bilan: false, attente: false },
      { sujet: 'autre', version: '10200', semaines: 12, ouvert: false, bilan: true, attente: false },
      { sujet: 'attend', version: '10300', semaines: 0, ouvert: false, bilan: false, attente: true },
    ],
  };
  it('ligne de bilan : suivis ouverts, semaines, bilans, entrées écartées', () => {
    assert.equal(relevesSummary(releves), `1${NBSP}suivi ouvert, 3${NBSP}semaines enregistrées, 1${NBSP}bilan, 1${NBSP}entrée écartée`);
    assert.equal(relevesSummary({ ...releves, suivis: [releves.suivis[0] as never, releves.suivis[0] as never], bilans: 0, ecartes: 0, enregistres: 1 }), `2${NBSP}suivis ouverts, 1${NBSP}semaine enregistrée`);
  });
  it('rien à montrer sans suivi, sans entrée ni avertissement', () => {
    assert.equal(hasReleves(null), false);
    assert.equal(hasReleves(undefined), false);
    assert.equal(hasReleves({ enregistres: 0, ecartes: 0, avertissements: [], bilans: 0, suivis: [] }), false);
    assert.equal(hasReleves(releves), true);
  });
  it('état de chaque suivi', () => {
    assert.equal(relevesLineState(releves.suivis[0] as never), 'ouvert, 3 semaines');
    assert.equal(relevesLineState(releves.suivis[1] as never), 'bilan rendu');
    assert.equal(relevesLineState(releves.suivis[2] as never), 'périmètre à donner');
  });
});

describe('route /sujets/<id>/suivi', () => {
  it('lit le sujet et la livraison facultative', () => {
    assert.deepEqual(parseRoute('/sujets/refonte-panier/suivi'), { name: 'subject-followup', id: 'refonte-panier', version: null });
    assert.deepEqual(parseRoute('/sujets/refonte-panier/suivi/', '?livraison=10234'), { name: 'subject-followup', id: 'refonte-panier', version: '10234' });
    assert.deepEqual(parseRoute('/sujets/a%20b/suivi?livraison=IDT%202026.12'), { name: 'subject-followup', id: 'a b', version: 'IDT 2026.12' });
  });
  it('la fiche du sujet garde sa route, le reste est introuvable', () => {
    assert.deepEqual(parseRoute('/sujets/refonte-panier'), { name: 'subject', id: 'refonte-panier' });
    assert.deepEqual(parseRoute('/sujets/refonte-panier/autre'), { name: 'not-found' });
    assert.deepEqual(parseRoute('/sujets/%E0%A4%A/suivi'), { name: 'not-found' });
  });
  it('subjectFollowupPath encode l’identifiant et la livraison', () => {
    assert.equal(subjectFollowupPath('a b'), '/sujets/a%20b/suivi');
    assert.equal(subjectFollowupPath('x', '10234'), '/sujets/x/suivi?livraison=10234');
    assert.deepEqual(parseRoute(subjectFollowupPath('a b', 'IDT 2026.12').split('?')[0] ?? '', `?${subjectFollowupPath('a b', 'IDT 2026.12').split('?')[1]}`), {
      name: 'subject-followup',
      id: 'a b',
      version: 'IDT 2026.12',
    });
  });
});

describe('câblage des composants (lu dans les sources)', () => {
  const src = (file: string): string => readFileSync(join(import.meta.dirname, '..', 'web', 'src', file), 'utf8');
  it('la fiche du sujet monte l’encart sous le parcours, avant les documents (#131)', () => {
    const text = src('components/SubjectView.tsx');
    const card = text.indexOf('<FollowupCardPanel');
    assert.ok(card > text.indexOf('id="subj-route"'));
    assert.ok(card < text.indexOf('<SubjectDocuments'));
  });
  it('la page du run monte le bloc des relevés', () => assert.match(src('components/RunDetailView.tsx'), /<RunReleves releves=\{run\.releves\}/u));
  it('l’écran est routé', () => assert.match(src('App.tsx'), /case 'subject-followup'/u));
  it('chaque graphe a un role="img", un aria-label et son tableau', () => {
    const charts = src('components/FollowupCharts.tsx');
    assert.match(charts, /role="img"/u);
    assert.match(charts, /aria-label=\{label\}/u);
    assert.match(charts, /Voir les chiffres/u);
    assert.match(charts, /aria-live=\{live \? 'polite' : 'off'\}/u);
  });
  it('la feuille n’écrit aucune couleur en dur', () => {
    const css = src('followup.css').replace(/\/\*[\s\S]*?\*\//gu, '');
    assert.equal(/#[0-9a-f]{3,8}\b/iu.test(css), false);
    assert.equal(/\b(?:rgb|rgba|hsl|hsla|oklch|oklab)\(/iu.test(css), false);
  });
});
