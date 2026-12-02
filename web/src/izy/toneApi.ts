// Client de GET /api/izy/ton (ADR-0048, D257). Types recopiés de src/izy/tone.ts : le front n'importe rien de src/.
// Le ton n'est qu'un confort : toute erreur rend null, et iZy tire alors dans les banques neutres.

export type Tone = 'confiant' | 'neutre' | 'prudent';

export interface ToneView {
  semaine: Tone;
  /** Actions qui ont assez d'historique ; les autres prennent le ton de la semaine. */
  actions: Record<string, Tone>;
}

const TONES: readonly string[] = ['confiant', 'neutre', 'prudent'];
const isTone = (value: unknown): value is Tone => typeof value === 'string' && TONES.includes(value);

export function isToneView(value: unknown): value is ToneView {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { semaine, actions } = value as Record<string, unknown>;
  if (!isTone(semaine) || typeof actions !== 'object' || actions === null || Array.isArray(actions)) return false;
  return Object.values(actions).every(isTone);
}

/** Ton d'une fin de run : celui de l'action, sinon celui de la semaine ; neutre sans vue. */
export function toneOf(view: ToneView | null, actionId?: string | null): Tone {
  if (view === null) return 'neutre';
  if (actionId && Object.hasOwn(view.actions, actionId)) return view.actions[actionId]!;
  return view.semaine;
}

/** Vue courante, ou vue d'avant la fin du run `before` (page d'un run fini : le ton ne dépend pas du jour de lecture). */
export async function fetchTone(signal?: AbortSignal, before?: string): Promise<ToneView | null> {
  try {
    const url = before ? `/api/izy/ton?avant=${encodeURIComponent(before)}` : '/api/izy/ton';
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    return isToneView(body) ? body : null;
  } catch {
    return null;
  }
}
