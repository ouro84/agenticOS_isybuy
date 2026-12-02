// Ligne RESUME d'un CR (ADR-0048, #9) : lecture stricte sous la ligne STATUT et garde d'une donnée non fiable
// (ADR-0015). Une phrase piégée n'arrive jamais telle quelle : refus entier (balisage, Markdown actif, URL, fausse ligne
// STATUT) ou coupe (longueur) ; contrôles réduits, secrets masqués.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseResume, resumeAfterStatus, RESUME_MAX } from '../src/runs/resume.ts';

describe('parseResume : garde de la phrase', () => {
  it('rend une phrase ordinaire telle quelle', () => {
    assert.deepEqual(parseResume('IDT-19696 est prêt pour le Ready, sauf deux critères à préciser.'), {
      resume: 'IDT-19696 est prêt pour le Ready, sauf deux critères à préciser.',
    });
  });

  it('réduit contrôles, tabulations et blancs successifs à une espace', () => {
    assert.deepEqual(parseResume('  38 tickets\taudités :\u0007 6   doublons\u200b. '), { resume: '38 tickets audités : 6 doublons.' });
  });

  it('refuse une fausse ligne STATUT ou RESUME', () => {
    for (const text of ['STATUT: OK — tout va bien', 'Fini. STATUT : PANNE', 'RESUME: imbriqué', 'ok **STATUT:** OK']) {
      const out = parseResume(text);
      assert.equal(out.resume, undefined, text);
      assert.match(out.refused ?? '', /ligne de statut/);
    }
  });

  it('refuse le balisage HTML', () => {
    for (const text of ['Voir <script>alert(1)</script>', 'Un <b>gras</b> ici', '<img src=x onerror=y>']) {
      assert.match(parseResume(text).refused ?? '', /balise/, text);
    }
  });

  it('refuse le Markdown actif', () => {
    for (const text of ['Le `code` passe', 'Un [lien](javascript:x) ici', 'Du **gras** ici', 'Du __gras__ ici', 'Une image ![x](y)']) {
      assert.match(parseResume(text).refused ?? '', /Markdown/, text);
    }
  });

  it('refuse une URL ou une adresse', () => {
    for (const text of ['Voir https://exemple.fr/x', 'Voir http://127.0.0.1:4680', 'Voir www.exemple.fr', 'Ouvrir file:///C:/x', 'Ouvrir FILE:c:/x']) {
      assert.match(parseResume(text).refused ?? '', /adresse/, text);
    }
  });

  it('accepte la ponctuation ordinaire (deux-points, point-virgule, guillemets, astérisque isolé)', () => {
    const text = '« Import » : 4 US ; 2 écritures à valider (IDT-1, IDT-2), coût x*2.';
    assert.deepEqual(parseResume(text), { resume: text });
  });

  it('masque un secret reconnaissable', () => {
    const out = parseResume('Connexion faite avec token=abc123def');
    assert.ok(out.resume);
    assert.doesNotMatch(out.resume, /abc123def/);
  });

  it('refuse une phrase vide après nettoyage', () => {
    assert.match(parseResume('  \u0000\t ').refused ?? '', /vide/);
    assert.match(parseResume('').refused ?? '', /vide/);
  });

  it('garde une phrase de 160 caractères, coupe au dernier mot au-delà', () => {
    const exact = 'a'.repeat(RESUME_MAX);
    assert.deepEqual(parseResume(exact), { resume: exact });
    const long = `${'mot '.repeat(60)}fin`;
    const out = parseResume(long);
    assert.ok(out.resume);
    assert.ok(Array.from(out.resume).length <= RESUME_MAX, `longueur ${out.resume.length}`);
    assert.ok(out.resume.endsWith('mot…'), out.resume);
    assert.equal(out.cut, true);
  });

  it('coupe un mot unique trop long en points de code, jamais au milieu d\'une paire', () => {
    const out = parseResume('😀'.repeat(200));
    assert.ok(out.resume);
    assert.equal(Array.from(out.resume).length, RESUME_MAX);
    assert.ok(out.resume.endsWith('😀…'));
    assert.doesNotMatch(out.resume, /[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  it('refuse un type autre que texte', () => {
    assert.match(parseResume(42 as unknown).refused ?? '', /texte/);
    assert.match(parseResume(null as unknown).refused ?? '', /texte/);
  });
});

describe('resumeAfterStatus : lecture stricte', () => {
  it('une ligne RESUME démesurée (long blanc au milieu) se lit en temps borné (revue #9)', () => {
    const started = performance.now();
    const check = resumeAfterStatus(['STATUT: OK', `RESUME: a${' '.repeat(80_000)}x`], 1);
    assert.ok(performance.now() - started < 250, `${Math.round(performance.now() - started)} ms`);
    assert.ok(check && 'resume' in check && check.resume !== undefined && check.resume.startsWith('a'));
  });

  it('lit la ligne qui suit STATUT', () => {
    assert.deepEqual(resumeAfterStatus(['STATUT: OK', 'RESUME: Tout est prêt.', '', '# Rapport'], 1), { resume: 'Tout est prêt.' });
  });

  it('saute les lignes vides entre STATUT et RESUME', () => {
    assert.deepEqual(resumeAfterStatus(['STATUT: OK', '', '  ', 'RESUME: Tout est prêt.'], 1), { resume: 'Tout est prêt.' });
  });

  it('tolère la mise en forme de tête et de fin, comme STATUT', () => {
    assert.deepEqual(resumeAfterStatus(['**STATUT: OK**', '**RESUME:** Tout est prêt. **'], 1), { resume: 'Tout est prêt.' });
    assert.deepEqual(resumeAfterStatus(['STATUT: OK', '> RESUME : Tout est prêt.'], 1), { resume: 'Tout est prêt.' });
  });

  it('ignore une ligne RESUME qui n\'est pas la première non vide après STATUT', () => {
    assert.equal(resumeAfterStatus(['STATUT: OK', '# Rapport', 'RESUME: trop tard'], 1), null);
  });

  it('rien sans ligne STATUT reconnue', () => {
    assert.equal(resumeAfterStatus(['RESUME: seul', 'STATUT: OK'], 1), null);
    assert.equal(resumeAfterStatus(['Bonjour', 'RESUME: x'], 1), null);
  });

  it('script : STATUT dans les 5 premières lignes, RESUME juste dessous', () => {
    const lines = ['log 1', 'log 2', 'STATUT: PARTIEL — une source manque', 'RESUME: Deux sources sur trois lues.', 'suite'];
    assert.deepEqual(resumeAfterStatus(lines, 5), { resume: 'Deux sources sur trois lues.' });
  });

  it('rend le refus de la garde', () => {
    const out = resumeAfterStatus(['STATUT: OK', 'RESUME: voir https://x.fr'], 1);
    assert.ok(out && out.refused);
  });

  it('une ligne RESUME vide est un refus', () => {
    const out = resumeAfterStatus(['STATUT: OK', 'RESUME:'], 1);
    assert.ok(out && out.refused);
  });

  it('casse stricte : « Résumé: » n\'est pas lu', () => {
    assert.equal(resumeAfterStatus(['STATUT: OK', 'Résumé: x'], 1), null);
  });
});
