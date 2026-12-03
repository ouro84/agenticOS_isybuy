// Attentes de l'écran « Aujourd'hui » (#48, ADR-0055, D344 à D346) : le cache `attentes.json` de l'action
// `fournit: attentes`, relu et revalidé à chaque lecture. Aucun geste local, aucune marque : une attente sort quand la
// lecture suivante ne la relève plus.

import { ATTENTES_FILE, MAX_ATTENTES_BLOCK_BYTES, parseAttentesFile } from '../runs/attentes.ts';
import type { Attente, Attentes } from '../runs/attentes.ts';
import { ProvidedFeed } from './feed.ts';
import type { FeedOptions, FeedState } from './feed.ts';

export type AttentesView =
  | { available: false }
  | (FeedState & { available: true; truncated: boolean; items: Attente[] });

const MAX_ATTENTES_FILE_BYTES = 2 * MAX_ATTENTES_BLOCK_BYTES;

export class AttentesService {
  private readonly feed: ProvidedFeed<Attentes>;

  constructor(options: Omit<FeedOptions<Attentes>, 'role' | 'file' | 'maxBytes' | 'parse' | 'label'>) {
    this.feed = new ProvidedFeed<Attentes>({
      ...options, role: 'attentes', file: ATTENTES_FILE, maxBytes: MAX_ATTENTES_FILE_BYTES, parse: parseAttentesFile, label: 'attentes',
    });
  }

  refresh = () => this.feed.refresh();
  startupRefresh = () => this.feed.startupRefresh();
  stop = () => this.feed.stop();

  /** Ce que GET /api/attentes rend ; jamais d'exception. */
  view(): AttentesView {
    const current = this.feed.current();
    if (current === null) return { available: false };
    return { available: true, ...current.state, truncated: current.data?.truncated ?? false, items: current.data?.items ?? [] };
  }
}
