// Plafond de lancements en vol, partagé par les routes de lancement et la to-do Notion (#37, ADR-0030) : tout ce que le
// serveur confie au CLI passe ici, donc « Rafraîchir » et « Suivre » comptent comme un clic « Lancer ». Le serveur n'écrit
// rien : le CLI fait foi (ADR-0002), la porte ne compte que les processus en vol.

import { setTimeout as sleep } from 'node:timers/promises';
import type { RunIndex } from './index.ts';
import { specOf } from './launcher.ts';
import type { Launcher, LaunchRequest, LaunchResult } from './launcher.ts';

/** Lancements en vol (CLI pas encore sorti) : au-delà, 429. Le doublon, lui, est jugé par le CLI. */
export const MAX_IN_FLIGHT = 4;
/** Run attendu dans l'index 2 s au plus avant la réponse. */
export const INGEST_WAIT_MS = 2_000;
export const INGEST_RETRY_MS = 100;

/** Index minimal : sans `get` (doubles de test), le run est seulement ingéré, jamais attendu. */
export type GateIndex = Partial<Pick<RunIndex, 'get' | 'ingest'>>;

export type GatedLaunch = { busy: true } | { busy: false; result: LaunchResult };

/** Refus du CLI tel que le launcher le rend. */
export type LaunchRefusal = Extract<LaunchResult, { ok: false }>;

/** Porte pleine : même message pour toute route ou tout service qui confie un geste au CLI. */
export const BUSY_ERROR = 'trop de lancements en cours, réessayer dans un instant';

/**
 * Champs d'un refus rendus au navigateur, dans cet ordre : `error`, `runId` (lancement d'un run : le doublon en vol,
 * demandé par `runId: true`), `code` (tu par `code: false` : création de sujet depuis la to-do), `reason`, chacun s'il est présent.
 */
export interface RefusalFields {
  runId?: boolean;
  code?: boolean;
}

/** Corps JSON d'un refus du CLI. */
export function refusalBody(result: LaunchRefusal, fields: RefusalFields = {}): Record<string, unknown> {
  return {
    error: result.error,
    ...(fields.runId === true && result.runId !== undefined && { runId: result.runId }),
    ...(fields.code !== false && result.code !== undefined && { code: result.code }),
    ...(result.reason !== undefined && { reason: result.reason }),
  };
}

/**
 * Issue d'un lancement passé par la porte : `{ ok: true, id }`, ou la réponse HTTP du refus (429 porte pleine, sinon statut
 * et corps du CLI) avec le refus du CLI (`refusal`, null pour la porte pleine). Seule traduction d'un `LaunchResult` en HTTP (#195).
 */
export type GatedOutcome =
  | { ok: true; id: string }
  | { ok: false; refusal: LaunchRefusal | null; reply: { status: LaunchRefusal['status'] | 429; body: Record<string, unknown> } };

export function gatedOutcome(gated: GatedLaunch, fields: RefusalFields = {}): GatedOutcome {
  if (gated.busy) return { ok: false, refusal: null, reply: { status: 429, body: { error: BUSY_ERROR } } };
  const result = gated.result;
  if (result.ok) return { ok: true, id: result.id };
  return { ok: false, refusal: result, reply: { status: result.status, body: refusalBody(result, fields) } };
}

export class LaunchGate {
  private count = 0;
  /** Runs lancés mais pas encore vus par l'index au moment de la réponse : signalés dans health jusqu'à leur ingestion. */
  readonly errors = new Map<string, { message: string; at: string }>();

  private readonly max: number;

  constructor(max: number = MAX_IN_FLIGHT) {
    this.max = max;
  }

  /** Lancements en vol à cet instant (tests). */
  get inFlight(): number {
    return this.count;
  }

  /** Attend que le run soit dans l'index, en le relisant toutes les 100 ms ; faux au-delà de 2 s. */
  async waitIndexed(index: GateIndex, id: string): Promise<boolean> {
    const deadline = Date.now() + INGEST_WAIT_MS;
    for (;;) {
      if (index.get?.(id) ?? index.ingest?.(id)) return true;
      if (Date.now() >= deadline) return false;
      await sleep(INGEST_RETRY_MS);
    }
  }

  /**
   * Lance par le CLI sous le plafond. Compté avant le spawn, décompté après l'ingestion du run ou l'échec. Un run créé
   * puis passé en ECHEC, ou le run existant d'un doublon, est ingéré tout de suite. Une commande qui ne produit pas de run (`producesRun` de son descripteur dans
   * launcher.ts : sujet, pièce, autonomie, planification) rend un id de sujet, de pièce ou de réglage, jamais attendu dans l'index.
   */
  async launch(launcher: Launcher, request: LaunchRequest, index: GateIndex): Promise<GatedLaunch> {
    if (this.count >= this.max) return { busy: true };
    this.count++;
    try {
      const result = await launcher(request);
      if (!result.ok) {
        if (result.runId) index.ingest?.(result.runId);
        return { busy: false, result };
      }
      if (specOf(request).producesRun) {
        if (index.get === undefined) index.ingest?.(result.id);
        else if (!(await this.waitIndexed(index, result.id))) {
          this.errors.set(`launch:${result.id}`, {
            message: `run lancé mais absent de l'index après ${INGEST_WAIT_MS / 1000} s (dossier des runs du CLI différent ?)`,
            at: new Date().toISOString(),
          });
        }
      }
      return { busy: false, result };
    } finally {
      this.count--;
    }
  }
}
