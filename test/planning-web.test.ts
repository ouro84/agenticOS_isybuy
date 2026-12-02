/// <reference lib="dom" />
// Planification côté interface (#75, ADR-0051) : modèle du formulaire (brouillon ↔ fréquence, validation, aperçu),
// client de POST /api/schedule et forme de `planning`, câblage du bloc dans la fiche (lecture de la source : les .tsx
// ne se chargent pas sous `node --test`).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { ApiError } from '../web/src/api.ts';
import { isPlanningView, postSchedule } from '../web/src/planningApi.ts';
import { checkDraft, draftFrom, frequencyOf, paramProblem, paramsToSend, previewText } from '../web/src/planningModel.ts';
import type { Frequency } from '../src/schedule/models.ts';

const WEB = join(import.meta.dirname, '..', 'web', 'src');
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const view = (over: Record<string, unknown> = {}) => ({
  scheduleFolder: '\\AgenticOS\\', unavailable: null, planifiable: true, reason: null, choosable: [], task: null, others: [], ...over,
});
const task = (over: Record<string, unknown> = {}) => ({
  path: '\\AgenticOS\\a', state: 'Ready', enabled: true, nextRunAt: null, lastRunAt: null, modifiable: true, reason: null, detail: null,
  frequency: { type: 'quotidien', heure: '07:30' }, label: 'Quotidien à 07:30', startDate: '2026-12-01', params: {}, reprisable: false, ...over,
});

describe('brouillon et validation', () => {
  it('sans réglage lu : quotidien 07:30 ; avec un réglage : le brouillon le reprend, paramètres compris', () => {
    assert.equal(draftFrom(null).model, 'quotidien');
    assert.equal(draftFrom(null).heure, '07:30');
    const weekly: Frequency = { type: 'hebdomadaire', jours: ['mar', 'jeu'], heure: '12:45', semaines: 2 };
    const draft = draftFrom(weekly, { equipe: 'RAS' });
    assert.deepEqual([draft.model, draft.jours, draft.heure, draft.semaines, draft.params], ['hebdomadaire', ['mar', 'jeu'], '12:45', 2, { equipe: 'RAS' }]);
    assert.deepEqual(frequencyOf(draft), weekly);
    const hours: Frequency = { type: 'toutes-les-n-heures', heures: 3, debut: '09:00', fin: '18:00', jours: 'tous' };
    assert.deepEqual(frequencyOf(draftFrom(hours)), hours);
  });

  it('checkDraft : la validation du serveur rejouée (jours vides, heure hors plage, plage trop courte)', () => {
    assert.equal(checkDraft(draftFrom({ type: 'quotidien', heure: '07:30' })).ok, true);
    assert.equal(checkDraft({ ...draftFrom(null), heure: '25:00' }).ok, false);
    assert.equal(checkDraft({ ...draftFrom(null), model: 'hebdomadaire', jours: [] }).ok, false);
    assert.equal(checkDraft({ ...draftFrom(null), model: 'toutes-les-n-heures', heures: 6, debut: '09:00', fin: '10:00' }).ok, false);
  });

  it('hebdomadaire lundi à vendredi, chaque semaine : devient jours ouvrés (forme canonique du serveur)', () => {
    const checked = checkDraft({ ...draftFrom(null), model: 'hebdomadaire', jours: ['lun', 'mar', 'mer', 'jeu', 'ven'], semaines: 1 });
    assert.ok(checked.ok);
    assert.equal(checked.frequency.type, 'jours-ouvres');
  });
});

describe('paramètres', () => {
  const equipe = { name: 'equipe', pattern: 'OT|RAS', default: 'OT' };
  it('valeur vide ou égale au défaut : non envoyée', () => {
    const base = draftFrom(null);
    assert.deepEqual(paramsToSend({ ...base, params: { equipe: '' } }, [equipe]), {});
    assert.deepEqual(paramsToSend({ ...base, params: { equipe: 'OT' } }, [equipe]), {});
    assert.deepEqual(paramsToSend({ ...base, params: { equipe: ' RAS ' } }, [equipe]), { equipe: 'RAS' });
  });
  it('paramProblem : motif du manifeste sur la valeur entière, puis jeu fermé de caractères', () => {
    assert.equal(paramProblem(equipe, ''), null);
    assert.equal(paramProblem(equipe, 'RAS'), null);
    assert.match(paramProblem(equipe, 'RASX')!, /motif/);
    assert.match(paramProblem({ name: 'x', pattern: '.+', default: null }, 'a b')!, /espace/);
    assert.match(paramProblem({ name: 'x', pattern: '.+', default: null }, '-a')!, /espace|tiret/);
  });
});

describe('aperçu', () => {
  const now = new Date(2026, 11, 2, 12, 0); // mercredi 2 décembre 2026, heure locale
  it('quotidien : trois prochains jours', () => {
    const text = previewText({ type: 'quotidien', heure: '07:30' }, now)!;
    assert.match(text, /07:30, puis /);
    assert.equal(text.split(', puis ')[1]!.split(', ').length, 2);
  });
  it('toutes les N heures : prochaines heures du jour', () => {
    const text = previewText({ type: 'toutes-les-n-heures', heures: 2, debut: '09:00', fin: '18:00', jours: 'tous' }, now)!;
    assert.match(text, /15:00/);
  });
  it('intervalle de semaines : suit l’ancre de la tâche lue', () => {
    const weekly: Frequency = { type: 'hebdomadaire', jours: ['mar'], heure: '12:45', semaines: 2 };
    const a = previewText(weekly, now, '2026-10-05')!;
    const b = previewText(weekly, now, '2026-10-12')!;
    assert.notEqual(a, b);
  });
});

describe('isPlanningView', () => {
  it('accepte la forme servie, avec ou sans tâche', () => {
    assert.equal(isPlanningView(view()), true);
    assert.equal(isPlanningView(view({ task: task(), choosable: [{ name: 'equipe', pattern: 'OT|RAS', default: null }] })), true);
    assert.equal(isPlanningView(view({ planifiable: false, reason: 'cloud' })), true);
  });
  it('refuse une forme cassée', () => {
    assert.equal(isPlanningView(null), false);
    assert.equal(isPlanningView(view({ task: task({ reason: 'autre' }) })), false);
    assert.equal(isPlanningView(view({ others: [1] })), false);
    assert.equal(isPlanningView({ ...view(), scheduleFolder: 3 }), false);
  });
});

describe('postSchedule', () => {
  it('envoie le corps, l’en-tête du dashboard, et rend la planification', async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ planning: view({ task: task() }) }), { status: 200 });
    }) as typeof fetch;
    const out = await postSchedule('a/b', { op: 'set', modele: { type: 'quotidien', heure: '07:30' } });
    assert.equal(seen!.url, '/api/schedule/a%2Fb');
    assert.equal((seen!.init.headers as Record<string, string>)['X-AgenticOS'], '1');
    assert.deepEqual(JSON.parse(seen!.init.body as string), { op: 'set', modele: { type: 'quotidien', heure: '07:30' } });
    assert.equal(out.task!.path, '\\AgenticOS\\a');
  });

  it('refus motivé : message du serveur et raison, ApiError au statut du serveur', async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: 'planification refusée', reason: 'tâche héritée' }), { status: 409 })) as typeof fetch;
    await assert.rejects(() => postSchedule('a', { op: 'enable' }), (err: unknown) => err instanceof ApiError && err.status === 409 && /tâche héritée/.test(err.message));
  });

  it('réseau coupé : ApiError(0) ; corps inattendu : ApiError(502)', async () => {
    globalThis.fetch = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;
    await assert.rejects(() => postSchedule('a', { op: 'enable' }), (err: unknown) => err instanceof ApiError && err.status === 0);
    globalThis.fetch = (async () => new Response(JSON.stringify({ planning: { x: 1 } }), { status: 200 })) as typeof fetch;
    await assert.rejects(() => postSchedule('a', { op: 'enable' }), (err: unknown) => err instanceof ApiError && err.status === 502);
  });
});

describe('câblage', () => {
  const read = (file: string) => readFileSync(join(WEB, file), 'utf8');
  it('la fiche monte le bloc après l’autonomie et avant les paramètres, jamais pour une action cloud-trigger', () => {
    const form = read('components/ActionFormView.tsx');
    const at = form.indexOf('<PlanningBlock');
    assert.ok(at > form.indexOf('<AutonomyBlock') && at < form.indexOf('aria-labelledby={paramsTitleId}'));
    assert.match(form, /action\.runner !== 'cloud-trigger'/);
  });
  it('le CSS n’emploie que le préfixe planif, jamais sched', () => {
    const css = read('planning.css');
    assert.ok(/\.planif__/.test(css));
    assert.ok(!/\.sched/.test(css));
  });
  it('le dossier d’écriture vient de la vue du serveur, pas du code du bloc', () => {
    const block = read('components/PlanningBlock.tsx');
    assert.ok(block.includes('view.scheduleFolder'));
    assert.ok(!/\\\\AgenticOS\\\\/.test(block));
  });
});
