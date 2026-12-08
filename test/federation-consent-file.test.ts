// Fichier d'accords des fournisseurs (#11) : lecture défensive, échec fermé, comparaison de dossier.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { MAX_CONSENT_BYTES, decisionFor, parseConsent, readConsent, writeConsent } from '../src/federation/consent-file.ts';

const AT = '2026-12-08T10:00:00.000Z';
const DIR = path.resolve(path.parse(process.cwd()).root, 'fournisseurs', 'agentpo');
const entry = (over: Record<string, unknown> = {}) => ({ name: 'AgentPO', dir: DIR, decision: 'accepte', at: AT, ...over });
const doc = (providers: unknown[]) => JSON.stringify({ schemaVersion: 1, providers });

let root: string;
before(() => { root = mkdtempSync(path.join(tmpdir(), 'agenticos-consent-')); });
after(() => rmSync(root, { recursive: true, force: true }));

describe('readConsent', () => {
  it('fichier absent : absent, liste vide', () => {
    const read = readConsent(path.join(root, 'nope.json'));
    assert.equal(read.state, 'absent');
    assert.deepEqual(read.file.providers, []);
  });
  it('BOM accepté', () => {
    const file = path.join(root, 'bom.json');
    writeFileSync(file, '﻿' + doc([entry()]), 'utf8');
    const read = readConsent(file);
    assert.equal(read.state, 'ok');
    assert.equal(read.file.providers.length, 1);
  });
  it('plus de 64 Ko : invalid', () => {
    const file = path.join(root, 'big.json');
    writeFileSync(file, doc([entry()]) + ' '.repeat(MAX_CONSENT_BYTES), 'utf8');
    assert.equal(readConsent(file).state, 'invalid');
  });
  it('JSON illisible : invalid', () => {
    const file = path.join(root, 'bad.json');
    writeFileSync(file, '{', 'utf8');
    assert.equal(readConsent(file).state, 'invalid');
  });
  it('lecture d’un dossier : invalid, sans lever', () => {
    assert.equal(readConsent(root).state, 'invalid');
  });
  it('écriture puis relecture', () => {
    const file = path.join(root, 'rt.json');
    writeConsent({ schemaVersion: 1, providers: [entry() as never] }, file);
    const read = readConsent(file);
    assert.equal(read.state, 'ok');
    assert.equal(decisionFor(read, 'AgentPO', DIR), 'accepte');
  });
});

describe('parseConsent', () => {
  it('schemaVersion 2, racine non objet, providers non tableau : invalid', () => {
    assert.equal(parseConsent(JSON.stringify({ schemaVersion: 2, providers: [] })).state, 'invalid');
    assert.equal(parseConsent('[]').state, 'invalid');
    assert.equal(parseConsent('null').state, 'invalid');
    assert.equal(parseConsent(JSON.stringify({ schemaVersion: 1, providers: {} })).state, 'invalid');
  });
  it('dir relatif, décision inconnue, at non ISO, nom invalide : entrée ignorée avec avertissement', () => {
    const read = parseConsent(doc([
      entry({ dir: 'relatif/dossier' }), entry({ decision: 'peut-etre' }), entry({ at: 'hier' }), entry({ name: '../x' }), entry(),
    ]));
    assert.equal(read.state, 'ok');
    assert.equal(read.file.providers.length, 1);
    assert.equal(read.warnings.length, 4);
  });
  it('clé __proto__ sans effet', () => {
    const read = parseConsent('{"schemaVersion":1,"providers":[{"__proto__":{"decision":"accepte"},"name":"AgentPO","dir":' + JSON.stringify(DIR) + ',"at":"' + AT + '"}]}');
    assert.equal(read.state, 'ok');
    assert.equal(read.file.providers.length, 0);
    assert.equal(({} as Record<string, unknown>).decision, undefined);
  });
});

describe('decisionFor', () => {
  it('nom différent pour un même dossier : undefined (D390)', () => {
    const read = parseConsent(doc([entry()]));
    assert.equal(decisionFor(read, 'AgentPO', DIR), 'accepte');
    assert.equal(decisionFor(read, 'Autre', DIR), undefined);
    assert.equal(decisionFor(read, 'agentpo', DIR), undefined);
  });
  it('dossier comparé après path.resolve', () => {
    const read = parseConsent(doc([entry()]));
    assert.equal(decisionFor(read, 'AgentPO', path.join(DIR, 'sous', '..')), 'accepte');
  });
  it('casse ignorée sous win32 seulement', () => {
    const read = parseConsent(doc([entry()]));
    assert.equal(decisionFor(read, 'AgentPO', DIR.toUpperCase(), 'win32'), 'accepte');
    assert.equal(decisionFor(read, 'AgentPO', DIR.toUpperCase(), 'linux'), undefined);
  });
  it('doublon (nom, dossier) : la dernière entrée gagne', () => {
    const read = parseConsent(doc([entry({ decision: 'accepte' }), entry({ decision: 'refuse' })]));
    assert.equal(decisionFor(read, 'AgentPO', DIR), 'refuse');
  });
  it('fichier invalide : undefined', () => {
    assert.equal(decisionFor(parseConsent('{'), 'AgentPO', DIR), undefined);
  });
});
