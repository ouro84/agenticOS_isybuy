/// <reference lib="dom" />
// Modèle du formulaire de lancement (#202, W5) : état + réducteur purs. Fige surtout la priorité entre run rejoué (`?from=`)
// et sujet choisi (`?sujet=`, menu), qui n'était décrite que dans des commentaires.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SubjectItem } from '../web/src/api.ts';
import {
  askedSubject, buildParams, firstRefused, initialState, launchOptions, reduce, replaySource, validate,
} from '../web/src/launchFormModel.ts';
import type { LaunchFormAction, LaunchFormState, Param, SubjectContext } from '../web/src/launchFormModel.ts';

const param = (name: string, over: Partial<Param> = {}): Param => ({ name, type: 'string', required: false, ...over }) as Param;

const PARAMS: Param[] = [
  param('besoin', { required: true }),
  param('cle', { default: 'IDT-0' }),
  param('note'),
];

function subject(id: string, prefill: Record<string, string>, status: 'actif' | 'clos' = 'actif'): SubjectItem {
  return {
    id, title: `Sujet ${id}`, status,
    prefill: { spec: { stepId: 'etape', params: prefill } },
  } as unknown as SubjectItem;
}

const A = subject('alpha', { besoin: 'besoin alpha', cle: 'IDT-1' });
const B = subject('beta', { besoin: 'besoin beta' });
const ctx = (active: SubjectItem[], params: Param[] = PARAMS): SubjectContext => ({ active, params, actionId: 'spec' });

function run(state: LaunchFormState, ...actions: LaunchFormAction[]): LaunchFormState {
  return actions.reduce(reduce, state);
}

const replay = (over: Partial<Extract<LaunchFormAction, { type: 'replay' }>> = {}): LaunchFormAction => ({
  type: 'replay', params: PARAMS, previous: { besoin: 'repris', cle: 'IDT-9', inconnu: 'x', note: 7 },
  subject: { id: 'beta' }, subjectContext: true, subjectPieces: ['a.md', 3, 'b.md'], ...over,
});

describe('adresse', () => {
  it('askedSubject : motif de sujet seulement', () => {
    assert.equal(askedSubject('?sujet=alpha-2'), 'alpha-2');
    assert.equal(askedSubject('?sujet=Alpha'), null);
    assert.equal(askedSubject('?sujet='), null);
    assert.equal(askedSubject(''), null);
  });

  it('replaySource : id de run sans « .. », sans séparateur', () => {
    assert.equal(replaySource('?from=2026-12-01-abc'), '2026-12-01-abc');
    assert.equal(replaySource('?from=a..b'), null);
    assert.equal(replaySource('?from=a%2Fb'), null);
    assert.equal(replaySource('?from=.cache'), null);
    assert.equal(replaySource('?sujet=x'), null);
  });
});

describe('état initial', () => {
  it('défauts du manifeste ; sans ?sujet=, rien n\'est choisi', () => {
    const s = initialState(PARAMS, '');
    assert.deepEqual(s.values, { besoin: '', cle: 'IDT-0', note: '' });
    assert.equal(s.wanted, null);
    assert.equal(s.picked, false);
    assert.deepEqual(s.shownParams, PARAMS);
  });

  it('?sujet= valide : sujet demandé et déjà « choisi »', () => {
    const s = initialState(PARAMS, '?sujet=alpha');
    assert.equal(s.wanted, 'alpha');
    assert.equal(s.picked, true);
  });
});

describe('paramètres retirés', () => {
  it('un paramètre ajouté arrive avec son défaut, un retiré reste affiché avec sa valeur', () => {
    let s = initialState(PARAMS, '');
    s = run(s, { type: 'edit', name: 'besoin', value: 'saisi' });
    const next = [PARAMS[0]!, param('neuf', { default: 'd' })];
    s = run(s, { type: 'params', params: next });
    assert.deepEqual(s.shownParams.map((p) => p.name), ['besoin', 'neuf', 'cle', 'note']);
    assert.equal(s.values.neuf, 'd');
    assert.equal(s.values.besoin, 'saisi');
    assert.equal(s.values.cle, 'IDT-0');
  });

  it('sans changement de paramètres, les valeurs gardent leur référence', () => {
    const s = initialState(PARAMS, '');
    assert.equal(reduce(s, { type: 'params', params: PARAMS }).values, s.values);
  });
});

describe('saisie', () => {
  it('edit efface l\'erreur du champ modifié seulement', () => {
    let s = run(initialState(PARAMS, ''), { type: 'errors', errors: { besoin: 'Ce champ est obligatoire.', cle: 'x' } });
    s = run(s, { type: 'edit', name: 'besoin', value: 'ok' });
    assert.deepEqual(s.errors, { besoin: '', cle: 'x' });
  });
});

describe('run rejoué', () => {
  it('reprend les valeurs des paramètres déclarés, les verrouille, ignore les autres et les non-chaînes', () => {
    const s = run(initialState(PARAMS, ''), replay());
    assert.deepEqual(s.values, { besoin: 'repris', cle: 'IDT-9', note: '' });
    assert.deepEqual([...s.locked].sort(), ['besoin', 'cle']);
  });

  it('présélectionne le sujet explicite du run rejoué quand rien n\'a été choisi', () => {
    assert.equal(run(initialState(PARAMS, ''), replay()).wanted, 'beta');
  });

  it('reprend les pièces du run rejoué (chaînes seulement) pour une action à contexte de sujet', () => {
    const s = run(initialState(PARAMS, ''), replay());
    assert.deepEqual(s.pieceOrigin, { subjectId: 'beta', pieces: ['a.md', 'b.md'] });
    assert.equal(run(initialState(PARAMS, ''), replay({ subjectContext: false })).pieceOrigin, null);
    assert.equal(run(initialState(PARAMS, ''), replay({ subjectPieces: [] })).pieceOrigin, null);
    assert.equal(run(initialState(PARAMS, ''), replay({ subjectPieces: undefined })).pieceOrigin, null);
  });

  it('sans sujet explicite : ni sujet demandé ni pièces', () => {
    const s = run(initialState(PARAMS, ''), replay({ subject: null }));
    assert.equal(s.wanted, null);
    assert.equal(s.pieceOrigin, null);
  });
});

describe('priorité entre run rejoué et sujet choisi', () => {
  it('?sujet= l\'emporte : le sujet du run rejoué ne remplace pas le sujet demandé', () => {
    const s = run(initialState(PARAMS, '?sujet=alpha'), replay());
    assert.equal(s.wanted, 'alpha');
  });

  it('un sujet déjà choisi (menu ou run rejoué résolu) : le run rejoué qui arrive ensuite ne demande rien', () => {
    const chosen = run(initialState(PARAMS, ''), { type: 'select', id: 'alpha', user: true, ...ctx([A, B]) });
    assert.equal(run(chosen, replay()).wanted, null);
    assert.equal(run(chosen, replay()).subjectId, 'alpha');
  });

  it('les pièces du run rejoué sont gardées même quand le sujet demandé est celui de l\'adresse', () => {
    const s = run(initialState(PARAMS, '?sujet=alpha'), replay());
    assert.equal(s.pieceOrigin?.subjectId, 'beta');
  });

  it('sujet demandé résolu automatiquement : il ne remplace pas les valeurs du run rejoué', () => {
    let s = run(initialState(PARAMS, ''), replay());
    s = run(s, { type: 'resolveWanted', all: [A, B], ...ctx([A, B]) });
    assert.equal(s.subjectId, 'beta');
    assert.equal(s.wanted, null);
    assert.equal(s.picked, true);
    assert.equal(s.values.besoin, 'repris');
    assert.equal(s.values.cle, 'IDT-9');
  });

  it('?sujet= résolu avant l\'arrivée du run rejoué : les valeurs du sujet sont posées, puis celles du run rejoué les remplacent', () => {
    let s = run(initialState(PARAMS, '?sujet=alpha'), { type: 'resolveWanted', all: [A, B], ...ctx([A, B]) });
    assert.equal(s.values.besoin, 'besoin alpha');
    assert.equal(s.values.cle, 'IDT-1');
    s = run(s, replay());
    assert.equal(s.subjectId, 'alpha');
    assert.equal(s.values.besoin, 'repris');
    assert.equal(s.values.cle, 'IDT-9');
  });

  it('choix explicite dans le menu : libère les valeurs verrouillées et l\'emporte sur le run rejoué', () => {
    let s = run(initialState(PARAMS, ''), replay());
    s = run(s, { type: 'select', id: 'alpha', user: true, ...ctx([A, B]) });
    assert.equal(s.locked.size, 0);
    assert.equal(s.values.besoin, 'besoin alpha');
    assert.equal(s.values.cle, 'IDT-1');
  });
});

describe('choix du sujet', () => {
  it('pose la proposition, vide les pièces et l\'étiquette, retire les erreurs des champs proposés', () => {
    let s = run(initialState(PARAMS, ''), { type: 'pieces', pieces: ['x'] }, { type: 'stepLabel', label: 'Étape' });
    s = run(s, { type: 'errors', errors: { besoin: 'obligatoire', note: 'motif' } });
    s = run(s, { type: 'select', id: 'alpha', user: true, ...ctx([A]) });
    assert.equal(s.subjectId, 'alpha');
    assert.deepEqual(s.proposed, { stepId: 'etape', params: { besoin: 'besoin alpha', cle: 'IDT-1' } });
    assert.deepEqual(s.pieces, []);
    assert.equal(s.stepLabel, null);
    assert.deepEqual(s.errors, { note: 'motif' });
  });

  it('rechoisir le même sujet garde les pièces ; changer de sujet les vide', () => {
    let s = run(initialState(PARAMS, ''), { type: 'select', id: 'alpha', user: true, ...ctx([A, B]) }, { type: 'pieces', pieces: ['x'] });
    assert.deepEqual(run(s, { type: 'select', id: 'alpha', user: false, ...ctx([A, B]) }).pieces, ['x']);
    assert.deepEqual(run(s, { type: 'select', id: 'beta', user: true, ...ctx([A, B]) }).pieces, []);
  });

  it('changer de sujet remet au défaut ce que l\'ancien avait proposé et que personne n\'a touché', () => {
    let s = run(initialState(PARAMS, ''), { type: 'select', id: 'alpha', user: true, ...ctx([A, B]) });
    s = run(s, { type: 'select', id: 'beta', user: true, ...ctx([A, B]) });
    assert.equal(s.values.besoin, 'besoin beta');
    assert.equal(s.values.cle, 'IDT-0');
  });

  it('aucun sujet : les valeurs proposées reviennent au défaut', () => {
    let s = run(initialState(PARAMS, ''), { type: 'select', id: 'alpha', user: true, ...ctx([A]) });
    s = run(s, { type: 'select', id: '', user: true, ...ctx([A]) });
    assert.equal(s.subjectId, '');
    assert.equal(s.proposed, null);
    assert.deepEqual(s.values, { besoin: '', cle: 'IDT-0', note: '' });
  });

  it('id inconnu des sujets actifs : champ vidé', () => {
    const s = run(initialState(PARAMS, ''), { type: 'select', id: 'fantome', user: false, ...ctx([A]) });
    assert.equal(s.subjectId, '');
    assert.equal(s.picked, true);
  });

  it('un choix explicite efface la note « plus actif »', () => {
    let s = run(initialState(PARAMS, '?sujet=clos'), { type: 'resolveWanted', all: [subject('clos', {}, 'clos')], ...ctx([]) });
    assert.equal(s.gone, 'Sujet clos');
    s = run(s, { type: 'select', id: '', user: true, ...ctx([]) });
    assert.equal(s.gone, null);
  });
});

describe('sujet demandé', () => {
  it('actif : choisi ; clos ou disparu : une note avec le titre, sinon l\'identifiant', () => {
    const open = run(initialState(PARAMS, '?sujet=alpha'), { type: 'resolveWanted', all: [A], ...ctx([A]) });
    assert.equal(open.subjectId, 'alpha');
    assert.equal(open.gone, null);
    const closed = run(initialState(PARAMS, '?sujet=clos'), { type: 'resolveWanted', all: [subject('clos', {}, 'clos')], ...ctx([]) });
    assert.equal(closed.subjectId, '');
    assert.equal(closed.gone, 'Sujet clos');
    assert.equal(closed.wanted, null);
    const missing = run(initialState(PARAMS, '?sujet=perdu'), { type: 'resolveWanted', all: [A], ...ctx([A]) });
    assert.equal(missing.gone, 'perdu');
  });

  it('rien à résoudre sans sujet demandé', () => {
    const s = initialState(PARAMS, '');
    assert.equal(reduce(s, { type: 'resolveWanted', all: [A], ...ctx([A]) }), s);
  });
});

describe('liste des sujets relue', () => {
  const chosen = (): LaunchFormState => run(initialState(PARAMS, ''), { type: 'select', id: 'alpha', user: true, ...ctx([A, B]) });

  it('liste pas encore lue ou aucun sujet choisi : rien ne bouge', () => {
    const s = chosen();
    assert.equal(reduce(s, { type: 'subjectsChanged', all: null, ...ctx([]) }), s);
    const none = initialState(PARAMS, '');
    assert.equal(reduce(none, { type: 'subjectsChanged', all: [A], ...ctx([A]) }), none);
  });

  it('sujet choisi devenu clos : champ vidé, note, valeurs proposées non touchées retirées', () => {
    const closed = subject('alpha', { besoin: 'besoin alpha' }, 'clos');
    const s = run(chosen(), { type: 'subjectsChanged', all: [closed, B], ...ctx([B]) });
    assert.equal(s.subjectId, '');
    assert.equal(s.gone, 'Sujet alpha');
    assert.equal(s.values.besoin, '');
    assert.equal(s.values.cle, 'IDT-0');
  });

  it('sujet modifié à la main : nouvelles valeurs posées, sauf celle que l\'utilisateur a changée', () => {
    let s = run(chosen(), { type: 'edit', name: 'besoin', value: 'mon besoin' });
    const edited = subject('alpha', { besoin: 'autre', cle: 'IDT-2' });
    s = run(s, { type: 'subjectsChanged', all: [edited, B], ...ctx([edited, B]) });
    assert.equal(s.values.besoin, 'mon besoin');
    assert.equal(s.values.cle, 'IDT-2');
    assert.equal(s.proposed?.params.cle, 'IDT-2');
  });

  it('proposition identique : même état', () => {
    const s = chosen();
    assert.equal(reduce(s, { type: 'subjectsChanged', all: [A, B], ...ctx([A, B]) }), s);
  });

  it('étape qui change : l\'étiquette est relue ; même étape : elle reste', () => {
    const same = run(chosen(), { type: 'stepLabel', label: 'Étape 1' });
    const renamed = subject('alpha', { besoin: 'nouveau' });
    assert.equal(run(same, { type: 'subjectsChanged', all: [renamed], ...ctx([renamed]) }).stepLabel, 'Étape 1');
    const moved = { ...A, prefill: { spec: { stepId: 'autre', params: { besoin: 'besoin alpha', cle: 'IDT-1' } } } } as unknown as SubjectItem;
    assert.equal(run(same, { type: 'subjectsChanged', all: [moved], ...ctx([moved]) }).stepLabel, null);
  });
});

describe('pièces et erreurs', () => {
  it('pièces refusées : le compteur de relecture monte', () => {
    assert.equal(run(initialState(PARAMS, ''), { type: 'piecesRefused' }, { type: 'piecesRefused' }).piecesRefresh, 2);
  });
});

describe('validation et corps', () => {
  it('obligatoire vide, motif non respecté ; facultatif vide non contrôlé', () => {
    const params = [param('a', { required: true }), param('b', { pattern: '[0-9]+' }), param('c', { pattern: '[0-9]+' })];
    assert.deepEqual(validate(params, { a: '  ', b: 'x', c: '' }), {
      a: 'Ce champ est obligatoire.',
      b: 'La valeur ne respecte pas le motif attendu.',
    });
    assert.deepEqual(validate(params, { a: 'ok', b: '12', c: '' }), {});
    assert.equal(firstRefused(params, { b: 'm', a: 'o' })?.name, 'a');
    assert.equal(firstRefused(params, {}), undefined);
  });

  it('buildParams : un facultatif vide est omis, un obligatoire part tel quel', () => {
    assert.deepEqual(buildParams(PARAMS, { besoin: 'x', cle: '', note: ' ' }), { besoin: 'x' });
    assert.deepEqual(buildParams(PARAMS, { besoin: 'x', cle: 'IDT-3', note: 'n' }), { besoin: 'x', cle: 'IDT-3', note: 'n' });
  });

  it('launchOptions : sujet, modèle et pièces seulement quand ils s\'appliquent', () => {
    const values = { besoin: 'x', cle: 'IDT-0', note: '' };
    const base = { params: PARAMS, values, model: null, pieces: ['p.md'] };
    assert.deepEqual(launchOptions({ ...base, action: { id: 'spec', subjectContext: true }, chosen: { id: 'alpha' } }), {
      actionId: 'spec', params: { besoin: 'x', cle: 'IDT-0' }, subjectId: 'alpha', model: undefined, pieces: ['p.md'],
    });
    assert.equal(launchOptions({ ...base, action: { id: 'spec', subjectContext: true }, chosen: null }).pieces, undefined);
    assert.equal(launchOptions({ ...base, action: { id: 'spec' }, chosen: { id: 'alpha' } }).pieces, undefined);
    assert.equal(launchOptions({ ...base, pieces: [], action: { id: 'spec', subjectContext: true }, chosen: { id: 'alpha' } }).pieces, undefined);
    assert.equal(launchOptions({ ...base, model: 'opus', action: { id: 'spec' }, chosen: null }).model, 'opus');
  });
});
