// Transport HTTP du front (#199, W2) : le seul endroit où le contrat d'erreur de l'API est écrit. GET/POST/PUT/DELETE,
// garde `X-AgenticOS` sur toute requête non GET, panne réseau (ApiError status 0) distinguée d'un abandon, lecture du corps
// d'erreur, garde de forme facultative. `fetch` est reçu en paramètre : les tests injectent un faux, sans toucher au global.

export const UNREACHABLE = 'Le serveur iZy OS ne répond pas. Vérifier que « agenticos serve » tourne.';

export class ApiError extends Error {
  readonly status: number;
  /** Run en cause : le run EN_COURS d'un doublon (409) ou le run créé dont le worker n'a pas démarré (500). */
  readonly runId: string | null;
  /** Statut réel du run quand le serveur le donne (409 d'un arrêt : « run déjà terminé »). */
  readonly runStatus: string | null;
  /** Raison d'un refus de Continuer ou d'Autoriser (409) : la précondition non remplie, en français. */
  readonly reason: string | null;
  /** Code stable d'un refus 409 (`authorizable.code`, ou `cli-refused` quand c'est le CLI qui refuse) ; null sinon. */
  readonly code: string | null;
  /** État du panneau Notion donné par un 409 `wrong-state` des routes propose et link (`en-cours`, `a-decider`…) ; null sinon. */
  readonly kind: string | null;
  constructor(
    status: number, message: string, runId: string | null = null, runStatus: string | null = null, reason: string | null = null,
    code: string | null = null, kind: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.runId = runId;
    this.runStatus = runStatus;
    this.reason = reason;
    this.code = code;
    this.kind = kind;
  }
}

/** Lecteur d'une réponse d'erreur (`!res.ok`) : rend l'`ApiError` à lever. */
export type ErrorReader = (res: Response) => Promise<ApiError>;

/** Lecteur par défaut : message `error`, puis `runId`, `status`, `reason`, `code` et `kind` quand ce sont des chaînes. */
export async function readApiError(res: Response): Promise<ApiError> {
  let message = `Erreur ${res.status}`;
  let runId: string | null = null;
  let runStatus: string | null = null;
  let reason: string | null = null;
  let code: string | null = null;
  let kind: string | null = null;
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object') {
      if ('error' in body && typeof body.error === 'string') message = body.error;
      if ('runId' in body && typeof body.runId === 'string') runId = body.runId;
      if ('status' in body && typeof body.status === 'string') runStatus = body.status;
      if ('reason' in body && typeof body.reason === 'string') reason = body.reason;
      if ('code' in body && typeof body.code === 'string') code = body.code;
      if ('kind' in body && typeof body.kind === 'string') kind = body.kind;
    }
  } catch {
    // corps non JSON : on garde le code HTTP
  }
  return new ApiError(res.status, message, runId, runStatus, reason, code, kind);
}

/**
 * Lecteur des écrans qui ne gardent que le message : `error` non vide, suivi de « : reason » quand `withReason` (refus
 * motivé du CLI, 409 `cli-refused`, ou échec du Planificateur, 503).
 */
export function messageOnlyReader(withReason: boolean): ErrorReader {
  return async (res) => {
    let message = `Erreur ${res.status}`;
    try {
      const body: unknown = await res.json();
      const rec = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
      if (rec && typeof rec.error === 'string' && rec.error !== '') message = rec.error;
      if (withReason && rec && typeof rec.reason === 'string' && rec.reason !== '') message = `${message} : ${rec.reason}`;
    } catch {
      // corps illisible : le message générique reste
    }
    return new ApiError(res.status, message);
  };
}

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface RequestOptions {
  signal?: AbortSignal;
  /** Corps JSON ; absent : ni corps ni `Content-Type`. */
  body?: unknown;
  /** Statuts non 2xx rendus tels quels, sans lever (ex. 404 d'une transcription absente). */
  passStatus?: readonly number[];
  /** `false` : pas d'en-tête `Accept` (lecture de texte brut). */
  accept?: boolean;
  /**
   * Garde le comportement d'avant l'unification (écart E8) : une panne réseau remonte telle quelle (`TypeError`) au lieu
   * d'une `ApiError(0)`. Réservé à `markRead`, `markUnread` et `fetchTranscript`.
   */
  rawNetworkFailure?: boolean;
}

/** Garde de forme d'un corps JSON : `unreadable` (corps non JSON) et `unexpected` (mauvaise forme) sont les messages du 502. */
export interface Guard<T> {
  check: (value: unknown) => value is T;
  unexpected: string;
  /** Absent : un corps non JSON lève l'erreur brute de `res.json()`. */
  unreadable?: string;
}

export interface Transport {
  /** Requête dont la réponse est `ok` (ou dont le statut est dans `passStatus`) ; sinon lève l'erreur lue. */
  request(method: Method, url: string, options?: RequestOptions): Promise<Response>;
  /** Corps JSON non validé : `as T`. Un corps non JSON lève l'erreur brute de `res.json()`. */
  json<T>(method: Method, url: string, options?: RequestOptions): Promise<T>;
  /** Corps JSON, ou null s'il n'est pas lisible. */
  jsonOrNull(method: Method, url: string, options?: RequestOptions): Promise<unknown>;
  /** Corps JSON validé par `guard` ; mauvaise forme : `ApiError(502)`. */
  guarded<T>(method: Method, url: string, guard: Guard<T>, options?: RequestOptions): Promise<T>;
}

export interface TransportConfig {
  fetch: typeof fetch;
  readError?: ErrorReader;
}

export function createTransport(config: TransportConfig): Transport {
  const readError = config.readError ?? readApiError;

  async function request(method: Method, url: string, options: RequestOptions = {}): Promise<Response> {
    const { signal, body } = options;
    const headers: Record<string, string> = {};
    if (options.accept !== false) headers.Accept = 'application/json';
    if (method !== 'GET') headers['X-AgenticOS'] = '1';
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const init: RequestInit = { ...(method !== 'GET' && { method }), signal, headers, ...(body !== undefined && { body: JSON.stringify(body) }) };
    let res: Response;
    try {
      res = await config.fetch(url, init);
    } catch (err) {
      if (options.rawNetworkFailure) throw err;
      // Seul l'échec de fetch lui-même dit « serveur injoignable » (status 0) ; un abandon reste un abandon.
      if (signal?.aborted) throw err;
      throw new ApiError(0, UNREACHABLE);
    }
    if (!res.ok && !options.passStatus?.includes(res.status)) throw await readError(res);
    return res;
  }

  return {
    request,
    async json<T>(method: Method, url: string, options?: RequestOptions): Promise<T> {
      return (await (await request(method, url, options)).json()) as T;
    },
    async jsonOrNull(method, url, options) {
      const res = await request(method, url, options);
      return res.json().catch(() => null);
    },
    async guarded<T>(method: Method, url: string, guard: Guard<T>, options?: RequestOptions): Promise<T> {
      const res = await request(method, url, options);
      let body: unknown;
      if (guard.unreadable === undefined) {
        body = await res.json();
      } else {
        try {
          body = await res.json();
        } catch {
          if (options?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          throw new ApiError(502, guard.unreadable);
        }
      }
      if (!guard.check(body)) throw new ApiError(502, guard.unexpected);
      return body;
    },
  };
}

/** Transport de production : `fetch` lu à chaque appel, pour qu'un test qui remplace le global reste servi. */
export const defaultTransport: Transport = createTransport({ fetch: (input, init) => globalThis.fetch(input, init) });
