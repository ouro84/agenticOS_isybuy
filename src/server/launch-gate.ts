// Plafond de lancements en vol, partagé par les routes de lancement et la to-do Notion (#37, ADR-0030) : tout ce que le
// serveur confie au CLI passe ici, donc « Rafraîchir » et « Suivre » comptent comme un clic « Lancer ». Le serveur n'écrit
// rien : le CLI fait foi (ADR-0002), la porte ne compte que les processus en vol.

import { setTimeout as sleep } from 'node:timers/promises';
import type { RunIndex } from './index.ts';
import type { Launcher, LaunchRequest, LaunchResult } from './launcher.ts';

/** Lancements en vol (CLI pas encore sorti) : au-delà, 429. Le doublon, lui, est jugé par le CLI. */
export const MAX_IN_FLIGHT = 4;
/** Run attendu dans l'index 2 s au plus avant la réponse. */
export const INGEST_WAIT_MS = 2_000;
export const INGEST_RETRY_MS = 100;

/** Index minimal : sans `get` (doubles de test), le run est seulement ingéré, jamais attendu. */
export type GateIndex = Partial<Pick<RunIndex, 'get' | 'ingest'>>;

export type GatedLaunch = { busy: true } | { busy: false; result: LaunchResult };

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
   * puis passé en ECHEC, ou le run existant d'un doublon, est ingéré tout de suite. `subject-new`, `subject-mark`, `subject-link` et `subject-attach` rendent un id de
   * sujet (ou un nom), jamais attendu dans l'index.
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
      if (request.command !== 'subject-new' && request.command !== 'subject-mark' && request.command !== 'subject-link' && request.command !== 'subject-attach'
        && request.command !== 'subject-followup-close' && request.command !== 'autonomy' && request.command !== 'schedule') {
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
