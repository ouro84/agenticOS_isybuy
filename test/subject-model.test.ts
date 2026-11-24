// Modèle pur des sujets côté web (ADR-0029) : textes de rattachement, filtrage, préremplissage, lien Jira.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SubjectAttachment, SubjectItem } from '../web/src/api.ts';
import { activeSubjects, attachmentTarget, attachmentText, jiraHref, prefillOf } from '../web/src/subjectModel.ts';

const item = (id: string, status: 'actif' | 'clos', prefill: SubjectItem['prefill'] = {}): SubjectItem => ({
  id, title: id, status, journeyId: 'produit', journey: null, notion: null, jira: [], createdAt: null, runs: 0, prefill, warnings: [],
});

describe('subjectModel', () => {
  it('attachmentText : un mot écrit pour chaque cas, jamais la couleur seule', () => {
    const explicit: SubjectAttachment = { kind: 'explicite', id: 'a', title: 'Facturation', missing: false };
    assert.equal(attachmentText(explicit), 'Facturation');
    assert.equal(attachmentText({ kind: 'explicite', id: 'a', title: null, missing: true }), 'Sujet introuvable');
    assert.equal(attachmentText({ kind: 'explicite', id: 'a', title: null, missing: true, unreadable: true }), 'Sujet illisible');
    assert.equal(attachmentText({ kind: 'deduit', id: 'a', title: 'Facturation', key: 'IDT-1' }), 'Facturation · déduit');
    assert.equal(
      attachmentText({ kind: 'ambigu', keys: ['IDT-9'], candidates: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] }),
      'Sujet ambigu (IDT-9)',
    );
  });

  it('attachmentTarget : pas de lien pour un rattachement ambigu ou un sujet introuvable', () => {
    assert.equal(attachmentTarget({ kind: 'explicite', id: 'a', title: 'A', missing: false }), 'a');
    assert.equal(attachmentTarget({ kind: 'deduit', id: 'b', title: 'B', key: 'IDT-1' }), 'b');
    assert.equal(attachmentTarget({ kind: 'explicite', id: 'a', title: null, missing: true }), null);
    assert.equal(attachmentTarget({ kind: 'explicite', id: 'a', title: null, missing: true, unreadable: true }), null);
    assert.equal(attachmentTarget({ kind: 'ambigu', keys: ['IDT-9'], candidates: [] }), null);
  });

  it('activeSubjects : les actifs seuls, ordre conservé', () => {
    assert.deepEqual(activeSubjects([item('a', 'actif'), item('b', 'clos'), item('c', 'actif')]).map((s) => s.id), ['a', 'c']);
    assert.deepEqual(activeSubjects([]), []);
  });

  it('prefillOf : étape de l’action, null sinon, jamais une clé de prototype', () => {
    const prefill = { 'product-spec': { stepId: 'spec', params: { besoin: 'x' } } };
    assert.deepEqual(prefillOf(item('a', 'actif', prefill), 'product-spec'), { stepId: 'spec', params: { besoin: 'x' } });
    assert.equal(prefillOf(item('a', 'actif', prefill), 'autre'), null);
    assert.equal(prefillOf(item('a', 'actif', prefill), 'constructor'), null);
  });

  it('jiraHref : base http(s) + clé encodée ; sans base valide, texte', () => {
    assert.equal(jiraHref('https://exemple.atlassian.net/browse/', 'IDT-12'), 'https://exemple.atlassian.net/browse/IDT-12');
    assert.equal(jiraHref(null, 'IDT-12'), null);
    assert.equal(jiraHref(undefined, 'IDT-12'), null);
    assert.equal(jiraHref('javascript:alert(1)//', 'IDT-12'), null);
    assert.equal(jiraHref('https://x/', 'A B/../'), 'https://x/A%20B%2F..%2F');
  });
});
