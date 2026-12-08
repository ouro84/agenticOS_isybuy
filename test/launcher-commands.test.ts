// Descripteurs de commandes du lanceur (#196) : la traduction de la sortie du CLI, par commande, en table ; le délai, la
// consigne sur stdin et « produit un run » lus du même descripteur.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LaunchGate } from '../src/server/launch-gate.ts';
import {
  ATTACH_REFUSAL, AUTHORIZE_REFUSAL, AUTONOMY_REFUSAL, CLOSE_REFUSAL, COMMANDS, LAUNCH_TIMEOUT_MS, LINK_REFUSAL, MARK_REFUSAL, PROVIDER_REFUSAL,
  PIECES_REFUSAL, SCHEDULE_LAUNCH_TIMEOUT_MS, SCHEDULE_REFUSAL, SEND_REFUSAL, SUBJECT_TAKEN, specOf, translateCliExit,
} from '../src/server/launcher.ts';
import type { CliExit, CommandName, LaunchRequest, LaunchResult } from '../src/server/launcher.ts';

const exit = (over: Partial<CliExit>): CliExit => ({ code: 0, signal: null, stdout: '', stderr: '', timedOut: false, spawnError: null, ...over });

const FAILED: LaunchResult = { ok: false, status: 503, error: 'le CLI a échoué' };
const TIMEOUT: LaunchResult = { ok: false, status: 503, error: 'le CLI n’a pas répondu à temps' };
const NO_CONFIRMATION: LaunchResult = { ok: false, status: 503, error: 'le CLI n’a pas rendu de confirmation' };
const refused = (status: 409 | 422, error: string, reason: string): LaunchResult => ({ ok: false, status, error, code: 'cli-refused', reason });

interface Row { name: string; exit: Partial<CliExit>; expected: LaunchResult }

const TABLE: Record<CommandName, Row[]> = {
  run: [
    { name: 'succès', exit: { stdout: 'Run r1\n' }, expected: { ok: true, id: 'r1' } },
    { name: 'succès sans id', exit: { stdout: '' }, expected: { ok: false, status: 503, error: 'le CLI n’a pas rendu d’id' } },
    { name: 'délai après id', exit: { code: null, timedOut: true, stdout: 'Run r1\n' }, expected: { ok: true, id: 'r1' } },
    { name: 'délai sans id', exit: { code: null, timedOut: true }, expected: TIMEOUT },
    { name: 'pièce refusée', exit: { code: 2, stderr: `${PIECES_REFUSAL}absente\n` }, expected: { ok: false, status: 400, error: `${PIECES_REFUSAL}absente`, code: 'pieces' } },
    { name: 'usage refusé', exit: { code: 2, stderr: 'param manquant\n\nAide' }, expected: { ok: false, status: 400, error: 'param manquant' } },
    { name: 'worker non démarré', exit: { code: 1, stdout: 'Run r2\n' }, expected: { ok: false, status: 500, error: 'le worker n’a pas pu démarrer', runId: 'r2' } },
    { name: 'doublon', exit: { code: 4, stdout: 'Doublon r3\n' }, expected: { ok: false, status: 409, error: 'un run identique est déjà en cours', runId: 'r3' } },
    { name: 'verrou', exit: { code: 1 }, expected: { ok: false, status: 503, error: 'file d’attente occupée ou CLI en échec, réessayer' } },
    { name: 'code 3 : pas une suite lancée', exit: { code: 3, stdout: 'Run r1\n' }, expected: FAILED },
  ],
  continue: [
    { name: 'succès', exit: { stdout: 'Run r1\n' }, expected: { ok: true, id: 'r1' } },
    { name: 'précondition', exit: { code: 2, stderr: 'Continuer impossible : run en cours\n' }, expected: { ok: false, status: 409, error: 'continuation impossible', reason: 'run en cours' } },
    { name: 'doublon', exit: { code: 4, stdout: 'Doublon r3\n' }, expected: { ok: false, status: 409, error: 'une suite de ce run est déjà en cours', runId: 'r3' } },
    { name: 'délai sans id', exit: { code: null, timedOut: true }, expected: TIMEOUT },
  ],
  authorize: [
    { name: 'succès', exit: { stdout: 'Run r1\n' }, expected: { ok: true, id: 'r1' } },
    { name: 'verdict non OK avec id', exit: { code: 3, stdout: 'Run r1\n' }, expected: { ok: true, id: 'r1' } },
    { name: 'verdict non OK sans id', exit: { code: 3 }, expected: FAILED },
    { name: 'refus motivé', exit: { code: 2, stderr: `${AUTHORIZE_REFUSAL}périmé\n` }, expected: { ok: false, status: 409, error: 'autorisation impossible', code: 'cli-refused', reason: 'périmé' } },
    { name: 'autre usage refusé', exit: { code: 2, stderr: 'mauvais numéro\n' }, expected: { ok: false, status: 400, error: 'mauvais numéro' } },
    { name: 'doublon', exit: { code: 4, stdout: 'Doublon r3\n' }, expected: { ok: false, status: 409, error: 'une suite de ce run est déjà en cours', runId: 'r3' } },
  ],
  'send-questions': [
    { name: 'succès', exit: { stdout: 'Run r1\n' }, expected: { ok: true, id: 'r1' } },
    { name: 'refus motivé', exit: { code: 2, stderr: `${SEND_REFUSAL}cible absente\n` }, expected: { ok: false, status: 409, error: 'envoi impossible', code: 'cli-refused', reason: 'cible absente' } },
    { name: 'autre usage refusé', exit: { code: 2, stderr: 'option inconnue\n' }, expected: { ok: false, status: 400, error: 'option inconnue' } },
    { name: 'doublon', exit: { code: 4, stdout: 'Doublon r3\n' }, expected: { ok: false, status: 409, error: 'un envoi des questions de ce run est déjà en cours', runId: 'r3' } },
  ],
  'subject-new': [
    { name: 'succès', exit: { stdout: 'Sujet mon-sujet\n' }, expected: { ok: true, id: 'mon-sujet' } },
    { name: 'succès sans id', exit: {}, expected: { ok: false, status: 503, error: 'le CLI n’a pas rendu d’id' } },
    { name: 'délai après id', exit: { code: null, timedOut: true, stdout: 'Sujet s\n' }, expected: { ok: true, id: 's' } },
    { name: 'id pris', exit: { code: 2, stderr: `${SUBJECT_TAKEN} : s\n` }, expected: { ok: false, status: 409, error: `${SUBJECT_TAKEN} : s`, code: 'taken' } },
    { name: 'refus', exit: { code: 2, stderr: 'titre vide\n' }, expected: { ok: false, status: 422, error: 'titre vide' } },
    { name: 'échec', exit: { code: 1 }, expected: FAILED },
  ],
  'subject-mark': [
    { name: 'succès', exit: { stdout: 'Marque s e fait\n' }, expected: { ok: true, id: 's' } },
    { name: 'succès sans ligne', exit: {}, expected: NO_CONFIRMATION },
    { name: 'précondition', exit: { code: 2, stderr: `${MARK_REFUSAL}étape inconnue\n` }, expected: refused(409, 'marquage impossible', 'étape inconnue') },
    { name: 'usage refusé', exit: { code: 2, stderr: 'id vide\n' }, expected: { ok: false, status: 400, error: 'id vide' } },
    { name: 'échec', exit: { code: 1 }, expected: FAILED },
  ],
  'subject-link': [
    { name: 'succès', exit: { stdout: 'Sujet s lié\r\n' }, expected: { ok: true, id: 's' } },
    { name: 'succès sans ligne', exit: {}, expected: NO_CONFIRMATION },
    { name: 'refus motivé', exit: { code: 2, stderr: `${LINK_REFUSAL}hôte refusé\n` }, expected: refused(422, 'rattachement impossible', 'hôte refusé') },
    { name: 'usage refusé', exit: { code: 2, stderr: 'url vide\n' }, expected: { ok: false, status: 400, error: 'url vide' } },
    { name: 'délai sans ligne', exit: { code: null, timedOut: true }, expected: TIMEOUT },
  ],
  'subject-attach': [
    { name: 'succès', exit: { stdout: 'Pièce jointe ajoutée : doc.pdf\r\n' }, expected: { ok: true, id: 'doc.pdf' } },
    { name: 'succès sans ligne', exit: {}, expected: NO_CONFIRMATION },
    { name: 'refus motivé', exit: { code: 2, stderr: `${ATTACH_REFUSAL}type refusé\n` }, expected: { ok: false, status: 422, error: `${ATTACH_REFUSAL}type refusé`, code: 'cli-refused', reason: 'type refusé' } },
    { name: 'refus sans préfixe', exit: { code: 2, stderr: 'sujet clos\n' }, expected: { ok: false, status: 422, error: 'sujet clos', code: 'cli-refused', reason: 'sujet clos' } },
    { name: 'échec', exit: { code: 1 }, expected: FAILED },
  ],
  'subject-followup-close': [
    { name: 'succès', exit: { stdout: 'Clôture demandée : s 12\n' }, expected: { ok: true, id: 's' } },
    { name: 'succès sans ligne', exit: {}, expected: NO_CONFIRMATION },
    { name: 'précondition', exit: { code: 2, stderr: `${CLOSE_REFUSAL}déjà close\n` }, expected: refused(409, 'clôture impossible', 'déjà close') },
    { name: 'usage refusé', exit: { code: 2, stderr: 'version vide\n' }, expected: { ok: false, status: 400, error: 'version vide' } },
  ],
  autonomy: [
    { name: 'succès', exit: {}, expected: { ok: true, id: 'autonomie' } },
    { name: 'refus motivé', exit: { code: 2, stderr: `${AUTONOMY_REFUSAL}outil non proposable\n` }, expected: refused(409, 'réglage refusé', 'outil non proposable') },
    { name: 'usage refusé', exit: { code: 2, stderr: 'niveau inconnu\n' }, expected: { ok: false, status: 400, error: 'niveau inconnu' } },
    { name: 'délai : jamais un succès', exit: { code: null, timedOut: true }, expected: TIMEOUT },
    { name: 'échec', exit: { code: 1, stderr: `${AUTONOMY_REFUSAL}ignoré\n` }, expected: FAILED },
  ],
  provider: [
    { name: 'succès', exit: {}, expected: { ok: true, id: 'fournisseur' } },
    { name: 'refus motivé', exit: { code: 2, stderr: `${PROVIDER_REFUSAL}inconnu\n` }, expected: refused(409, 'accord refusé', 'inconnu') },
    { name: 'usage refusé', exit: { code: 2, stderr: 'dossier manquant\n' }, expected: { ok: false, status: 400, error: 'dossier manquant' } },
    { name: 'délai : jamais un succès', exit: { code: null, timedOut: true }, expected: TIMEOUT },
  ],
  schedule: [
    { name: 'succès', exit: {}, expected: { ok: true, id: 'planification' } },
    { name: 'refus motivé', exit: { code: 2, stderr: `${SCHEDULE_REFUSAL}action inconnue\n` }, expected: refused(409, 'planification refusée', 'action inconnue') },
    { name: 'usage refusé', exit: { code: 2, stderr: 'heure invalide\n' }, expected: { ok: false, status: 400, error: 'heure invalide' } },
    { name: 'échec du Planificateur', exit: { code: 1, stderr: `${SCHEDULE_REFUSAL}accès refusé\n` }, expected: { ok: false, status: 503, error: 'le Planificateur n’a pas pu écrire', reason: 'accès refusé' } },
    { name: 'échec sans motif', exit: { code: 1, stderr: 'pile\n' }, expected: FAILED },
    { name: 'délai', exit: { code: null, timedOut: true }, expected: TIMEOUT },
  ],
};

describe('translateCliExit : une table par commande', () => {
  for (const [command, rows] of Object.entries(TABLE) as [CommandName, Row[]][]) {
    for (const row of rows) {
      it(`${command} : ${row.name}`, () => {
        assert.deepEqual(translateCliExit(exit(row.exit), command), row.expected);
      });
    }
  }

  it('chaque commande du registre a sa table', () => {
    assert.deepEqual(Object.keys(TABLE).sort(), Object.keys(COMMANDS).sort());
  });

  it('un CLI qui n’a pas démarré donne 503 pour toute commande', () => {
    for (const command of Object.keys(COMMANDS) as CommandName[]) {
      assert.deepEqual(
        translateCliExit(exit({ code: null, spawnError: new Error('ENOENT') }), command),
        { ok: false, status: 503, error: 'le CLI n’a pas pu démarrer' },
        command,
      );
    }
  });
});

const REGISTRY = 'actions.yaml';
const REQUESTS: LaunchRequest[] = [
  { actionId: 'a', params: {}, registryFile: REGISTRY },
  { command: 'run', actionId: 'a', params: {}, registryFile: REGISTRY },
  { command: 'continue', runId: 'r', prompt: 'suite', registryFile: REGISTRY },
  { command: 'authorize', runId: 'r', allow: [1], expect: 'e', note: 'précision', registryFile: REGISTRY },
  { command: 'send-questions', actionId: 'a', originRunId: 'r', expect: 'e', registryFile: REGISTRY },
  { command: 'subject-new', title: 't', journeyId: 'j', notion: null, jiraKey: null, registryFile: REGISTRY },
  { command: 'subject-mark', subjectId: 's', stepId: 'e', state: 'fait', registryFile: REGISTRY },
  { command: 'subject-link', subjectId: 's', notion: 'https://www.notion.so/x' },
  { command: 'subject-attach', subjectId: 's', url: 'https://exemple.test' },
  { command: 'subject-followup-close', subjectId: 's', versionId: '12' },
  { command: 'autonomy', pause: true, registryFile: REGISTRY },
  { command: 'provider', decision: 'accepter', dir: 'd', registryFile: REGISTRY },
  { command: 'schedule', actionId: 'a', op: 'enable', registryFile: REGISTRY },
];

describe('descripteurs : délai, consigne, run produit', () => {
  const byCommand = (command: string) => REQUESTS.filter((request) => (request.command ?? 'run') === command);

  it('seules les commandes de lancement produisent un run', () => {
    const producing = ['run', 'continue', 'authorize', 'send-questions'];
    for (const request of REQUESTS) {
      const command = request.command ?? 'run';
      assert.equal(specOf(request).producesRun, producing.includes(command), command);
    }
  });

  it('le délai est celui de la commande : plus large pour schedule seul', () => {
    for (const request of REQUESTS) {
      const command = request.command ?? 'run';
      assert.equal(specOf(request).timeoutMs, command === 'schedule' ? SCHEDULE_LAUNCH_TIMEOUT_MS : LAUNCH_TIMEOUT_MS, command);
    }
  });

  it('seules une suite et une autorisation reçoivent une entrée standard', () => {
    const [cont] = byCommand('continue');
    const [auth] = byCommand('authorize');
    assert.equal(specOf(cont!).stdin?.(cont!), 'suite');
    assert.equal(specOf(auth!).stdin?.(auth!), 'précision');
    for (const request of REQUESTS) {
      const command = request.command ?? 'run';
      if (command !== 'continue' && command !== 'authorize') assert.equal(specOf(request).stdin, undefined, command);
    }
  });

  it('la porte attend l’index pour une commande qui produit un run, jamais pour les autres', async () => {
    for (const request of REQUESTS) {
      const waited: string[] = [];
      const gate = new LaunchGate();
      const result = await gate.launch(async () => ({ ok: true, id: 'x1' }), request, { ingest: (id: string) => { waited.push(id); return undefined; } });
      assert.equal(result.busy, false);
      assert.deepEqual(waited, specOf(request).producesRun ? ['x1'] : [], request.command ?? 'run');
    }
  });
});
