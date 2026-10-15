// Client de l'API du serveur. Types recopiés du contrat : le front n'importe rien de src/.

export type RunStatus =
  | 'OK'
  | 'PARTIEL'
  | 'PANNE'
  | 'A_VALIDER'
  | 'INCONNU'
  | 'EN_COURS'
  | 'ECHEC'
  | 'TIMEOUT'
  | 'ARRETE';

export interface RunSummary {
  id: string;
  legacy: boolean;
  actionId: string;
  label: string;
  provider: string;
  runner: 'claude' | 'script' | 'cloud-trigger' | null;
  status: RunStatus;
  cause: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  durationMs: number | null;
  costUsd: number | null;
  sessionId: string | null;
  parentRunId: string | null;
  readAt: string | null;
  hasTranscript: boolean;
  outputsCount: number;
}

export interface RunOutput {
  n: number;
  name: string;
  path: string;
}

export interface RunDetail extends RunSummary {
  meta: Record<string, unknown> | null;
  marks: { readAt: string | null };
  report: { frontmatter: Record<string, unknown>; body: string } | null;
  /** Entrée héritée dont le rapport n'a pas pu être lu ; null sinon. */
  reportError: 'absent' | 'hors du dossier du journal' | null;
  outputs: RunOutput[];
  permissionDenials: unknown[] | null;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const runUrl = (id: string): string => `/api/runs/${encodeURIComponent(id)}`;

export const outputUrl = (id: string, n: number): string => `${runUrl(id)}/outputs/${n}`;
export const transcriptUrl = (id: string): string => `${runUrl(id)}/transcript`;

async function failure(res: Response): Promise<ApiError> {
  let message = `Erreur ${res.status}`;
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
      message = body.error;
    }
  } catch {
    // corps non JSON : on garde le code HTTP
  }
  return new ApiError(res.status, message);
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

export const fetchRuns = (signal?: AbortSignal): Promise<RunSummary[]> =>
  getJson<RunSummary[]>('/api/runs', signal);

export const fetchRun = (id: string, signal?: AbortSignal): Promise<RunDetail> =>
  getJson<RunDetail>(runUrl(id), signal);

export async function fetchTranscript(id: string, signal?: AbortSignal): Promise<string | null> {
  const res = await fetch(transcriptUrl(id), { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw await failure(res);
  return res.text();
}
