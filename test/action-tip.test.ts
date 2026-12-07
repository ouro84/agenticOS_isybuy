// Infobulle d'action (ADR-0040, #120) : composition des parties Départ, Déroulé, Arrivée et placement à l'écran.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ActionsJourney, ActionSummary } from '../web/src/api.ts';
import { actionTipLead, actionTipParts, actionWhat, hasActionTip, splitFirstSentence, nextSteps, tipActionOf, paramNote, previousSteps, TIP_DEFAULT_MAX, TIP_GAP, TIP_MARGIN, tipPlacement, toolLabel } from '../web/src/actionTip.ts';

const action = (patch: Partial<ActionSummary> = {}): ActionSummary => ({
  id: 'spec', label: 'Rédiger une spec', provider: 'AgentPO', runner: 'claude', url: null, schedule: null, stateOf: null,
  params: [], stateRun: null, ...patch,
});

const journey: ActionsJourney = {
  id: 'evolution', label: 'Évolution', provider: 'AgentPO',
  steps: [
    { id: 'discovery', label: 'Discovery', actionId: null, after: [] },
    { id: 'spec', label: 'Spécification', actionId: 'spec', after: ['discovery'] },
    { id: 'refinement', label: 'Refinement', actionId: 'refine', after: ['spec'] },
    { id: 'recette', label: 'Recette', actionId: null, after: ['spec'] },
  ],
};

describe('actionTipParts', () => {
  it('action sans rien à dire : aucune partie (pas d’infobulle)', () => {
    assert.deepEqual(actionTipParts(action(), []), []);
  });

  it('texte du fournisseur en tête de sa partie, déduit à la suite ; ordre Départ, Déroulé, Arrivée', () => {
    const parts = actionTipParts(
      action({
        details: { arrivee: 'Une US au gabarit.', depart: 'Un besoin brut.' },
        params: [{ name: 'besoin', type: 'text', required: true }],
        outputs: ['journal/sorties/spec/*.md'],
      }),
      [],
    );
    assert.deepEqual(parts.map((part) => [part.key, part.title]), [['depart', 'Départ'], ['arrivee', 'Arrivée']]);
    assert.equal(parts[0].provided, 'Un besoin brut.');
    assert.deepEqual(parts[0].derived, [{ text: 'Paramètre', codes: ['besoin'], note: 'requis' }]);
    assert.equal(parts[1].provided, 'Une US au gabarit.');
    assert.deepEqual(parts[1].derived, [{ text: 'Fichier produit', codes: ['journal/sorties/spec/*.md'] }]);
  });

  it('partie avec le seul texte du fournisseur : affichée sans ligne déduite ; texte blanc ignoré', () => {
    const parts = actionTipParts(action({ details: { deroule: 'Lit, questionne, rédige.', depart: '   ' } }), []);
    assert.deepEqual(parts, [{ key: 'deroule', title: 'Déroulé', provided: 'Lit, questionne, rédige.', derived: [] }]);
  });

  it('texte brut conservé tel quel (aucune interprétation ici)', () => {
    const hostile = '<img src=x onerror=alert(1)> **gras**';
    assert.equal(actionTipParts(action({ details: { depart: hostile } }), [])[0].provided, hostile);
  });

  it('Départ : paramètres (requis, facultatif, défaut) ; questionsOnly en tête', () => {
    const [depart] = actionTipParts(
      action({
        questionsOnly: true,
        params: [
          { name: 'questions', type: 'questions', required: true },
          { name: 'profil', type: 'string', required: false, default: 'standard' },
          { name: 'note', type: 'text', required: false },
        ],
      }),
      [],
    );
    assert.equal(depart.key, 'depart');
    assert.ok(depart.derived[0].text.includes('Envoyer à…'));
    assert.deepEqual(depart.derived.slice(1).map((line) => [line.codes, line.note]), [
      [['questions'], 'requis'],
      [['profil'], 'défaut « standard »'],
      [['note'], 'facultatif'],
    ]);
  });

  it('paramNote : défaut long coupé avec « … »', () => {
    const note = paramNote({ name: 'x', type: 'string', required: false, default: 'a'.repeat(200) });
    assert.equal(note, `défaut « ${'a'.repeat(TIP_DEFAULT_MAX - 1)}… »`);
    assert.equal(paramNote({ name: 'x', type: 'string', required: true, default: '' }), 'requis', 'défaut vide : rien à dire');
  });

  it('Déroulé : étape, précédentes et suivantes, puis skill et fiche d’agent', () => {
    const [deroule] = actionTipParts(action({ skill: 'product-spec', agent: 'product-agent-refinement' }), [journey]);
    assert.equal(deroule.key, 'deroule');
    assert.deepEqual(deroule.derived, [
      { text: 'Étape « Spécification » du parcours Évolution', note: 'après Discovery · avant Refinement, Recette' },
      { text: 'Skill', codes: ['product-spec'] },
      { text: 'Fiche d’agent', codes: ['product-agent-refinement'] },
    ]);
  });

  it('Déroulé : première et dernière étape ; une action dans deux parcours a deux lignes', () => {
    const solo: ActionsJourney = { id: 'veille', label: 'Veille', provider: 'AgentPO', steps: [{ id: 'lire', label: 'Lire', actionId: 'spec', after: [] }] };
    const [deroule] = actionTipParts(action(), [journey, solo]);
    assert.deepEqual(deroule.derived.map((line) => line.note), ['après Discovery · avant Refinement, Recette', 'en tête du parcours · dernière étape']);
  });

  it('Déroulé : ancien serveur sans after, toléré (en tête, dernière étape)', () => {
    const old: ActionsJourney = { id: 'j', label: 'J', provider: 'P', steps: [{ id: 'a', label: 'A', actionId: 'spec' }, { id: 'b', label: 'B', actionId: null }] };
    const [deroule] = actionTipParts(action(), [old]);
    assert.equal(deroule.derived[0].note, 'en tête du parcours · dernière étape');
  });

  it('nextSteps et previousSteps : libellés ; id inconnu écrit tel quel', () => {
    assert.deepEqual(nextSteps(journey, 'spec'), ['Refinement', 'Recette']);
    assert.deepEqual(nextSteps(journey, 'recette'), []);
    assert.deepEqual(previousSteps(journey, 'spec'), ['Discovery']);
    const odd: ActionsJourney = { ...journey, steps: [{ id: 'z', label: 'Z', actionId: null, after: ['fantome'] }] };
    assert.deepEqual(previousSteps(odd, 'z'), ['fantome']);
  });

  it('Arrivée : fichiers produits au pluriel, outils proposables en noms lisibles', () => {
    const [arrivee] = actionTipParts(
      action({ outputs: ['a/*.md', 'b/*.html'], proposableTools: ['mcp__claude_ai_Atlassian__editJiraIssue', 'mcp__notion__notion-update-page'] }),
      [],
    );
    assert.deepEqual(arrivee.derived, [
      { text: 'Fichiers produits', codes: ['a/*.md', 'b/*.html'] },
      { text: 'Peut proposer, à valider avant écriture', codes: ['editJiraIssue (Atlassian)', 'notion-update-page (notion)'] },
    ]);
  });

  it('toolLabel : serveur à identifiant opaque tu', () => {
    assert.equal(toolLabel('mcp__3a0fd421-d0be-4d75-8b92-dfb7f4954b51__getJiraIssue'), 'getJiraIssue');
    assert.equal(toolLabel('Read'), 'Read');
  });
});

describe('tipPlacement', () => {
  const viewport = { width: 1200, height: 800 };
  const tip = { width: 300, height: 200 };

  it('sous l’ancre, aligné sur son bord gauche', () => {
    assert.deepEqual(tipPlacement({ left: 100, top: 100, width: 400, height: 40 }, tip, viewport), { left: 100, top: 140 + TIP_GAP, side: 'below' });
  });

  it('au-dessus quand la place manque dessous et qu’il y en a plus dessus', () => {
    const placed = tipPlacement({ left: 100, top: 700, width: 400, height: 40 }, tip, viewport);
    assert.equal(placed.side, 'above');
    assert.equal(placed.top, 700 - TIP_GAP - 200);
  });

  it('ramené dans la fenêtre à droite et à gauche', () => {
    assert.equal(tipPlacement({ left: 1100, top: 100, width: 80, height: 40 }, tip, viewport).left, 1200 - TIP_MARGIN - 300);
    assert.equal(tipPlacement({ left: -50, top: 100, width: 80, height: 40 }, tip, viewport).left, TIP_MARGIN);
  });

  it('plus haute que la fenêtre : collée à la marge du haut, jamais négative', () => {
    const placed = tipPlacement({ left: 10, top: 300, width: 80, height: 40 }, { width: 300, height: 2000 }, viewport);
    assert.equal(placed.top, TIP_MARGIN);
    assert.ok(placed.left >= TIP_MARGIN);
  });

  it('fenêtre étroite (375 px) : la gauche reste à la marge', () => {
    const placed = tipPlacement({ left: 200, top: 100, width: 150, height: 40 }, { width: 359, height: 200 }, { width: 375, height: 812 });
    assert.equal(placed.left, TIP_MARGIN);
  });
});

describe('actionTipLead, hasActionTip, tipActionOf', () => {
  it('description seule : tête de l’infobulle, et une infobulle même sans partie', () => {
    const only = action({ description: 'Une phrase coupée à deux lignes sur la ligne' });
    assert.equal(actionTipLead(only), 'Une phrase coupée à deux lignes sur la ligne');
    assert.deepEqual(actionTipParts(only, []), []);
    assert.equal(hasActionTip(actionTipLead(only), actionTipParts(only, [])), true);
  });
  it('sans description ni partie : pas d’infobulle ; description blanche ignorée', () => {
    assert.equal(actionTipLead(action({ description: '   ' })), null);
    assert.equal(actionTipLead(action({ description: null })), null);
    assert.equal(hasActionTip(null, []), false);
  });
  it('station de la frise : action au registre seulement, jamais un jalon', () => {
    const spec = action();
    const byId = new Map([[spec.id, spec]]);
    assert.equal(tipActionOf({ kind: 'action', action: { id: 'spec' } }, byId), spec);
    assert.equal(tipActionOf({ kind: 'action', action: { id: 'sortie-du-registre' } }, byId), undefined);
    assert.equal(tipActionOf({ kind: 'jalon', action: null }, byId), undefined);
    assert.equal(tipActionOf({ kind: 'action', action: null }, byId), undefined);
  });
});

describe('« Ce que fait cette action » (#131)', () => {
  it('splitFirstSentence : coupe à la première fin de phrase suivie d’une majuscule, garde la suite', () => {
    assert.deepEqual(splitFirstSentence('Transforme un besoin en US. Puis la découpe en tickets.'), { first: 'Transforme un besoin en US.', rest: 'Puis la découpe en tickets.' });
    assert.deepEqual(splitFirstSentence('  Une seule phrase.  '), { first: 'Une seule phrase.', rest: null });
    assert.deepEqual(splitFirstSentence('Lit Jira, Teams, etc. et rend une liste.'), { first: 'Lit Jira, Teams, etc. et rend une liste.', rest: null });
    assert.deepEqual(splitFirstSentence('Prête ? « Oui » sinon.'), { first: 'Prête ?', rest: '« Oui » sinon.' });
  });

  it('la description passe en tête ; les parties restent entières', () => {
    const what = actionWhat(action({ description: 'Rédige une spec. Puis la contrôle.', details: { deroule: 'Cherche.' } }), []);
    assert.equal(what.first, 'Rédige une spec.');
    assert.equal(what.rest, 'Puis la contrôle.');
    assert.equal(what.parts.find((part) => part.key === 'deroule')?.provided, 'Cherche.');
  });

  it('sans description, le Déroulé du fournisseur passe en tête et quitte sa partie (pas de doublon)', () => {
    const what = actionWhat(action({ details: { depart: 'Un besoin.', deroule: 'Cherche l’antériorité. Rédige la spec.' }, skill: 'product-spec' }), []);
    assert.equal(what.first, 'Cherche l’antériorité.');
    assert.equal(what.rest, 'Rédige la spec.');
    const deroule = what.parts.find((part) => part.key === 'deroule');
    assert.equal(deroule?.provided, null, 'le texte repris en tête ne se répète pas');
    assert.deepEqual(deroule?.derived.map((line) => line.text), ['Skill'], 'les lignes déduites restent');
    assert.equal(what.parts.find((part) => part.key === 'depart')?.provided, 'Un besoin.');
  });

  it('une partie reprise en tête et sans ligne déduite disparaît du dépliant', () => {
    const what = actionWhat(action({ details: { arrivee: 'Une US.' } }), []);
    assert.equal(what.first, 'Une US.');
    assert.deepEqual(what.parts, []);
  });

  it('sans aucun texte : pas de phrase, les parties déduites seules', () => {
    assert.deepEqual(actionWhat(action(), []), { first: null, rest: null, parts: [] });
    const what = actionWhat(action({ params: [{ name: 'cle', type: 'string', required: true }] }), []);
    assert.equal(what.first, null);
    assert.deepEqual(what.parts.map((part) => part.key), ['depart']);
  });
});
