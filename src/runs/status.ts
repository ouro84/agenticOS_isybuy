// Statuts d'un run (ADR-0005) et codes de sortie de `agenticos run` (ADR-0009).

export const VERDICTS = ['OK', 'PARTIEL', 'PANNE', 'A_VALIDER', 'A_REPONDRE', 'INCONNU'] as const;
export const TECHNICAL_STATES = ['EN_COURS', 'ECHEC', 'TIMEOUT', 'ARRETE'] as const;
export type Verdict = (typeof VERDICTS)[number];
export type RunStatus = Verdict | (typeof TECHNICAL_STATES)[number];

/**
 * États techniques après lesquels un geste peut être redonné (ADR-0015, ADR-0031) : suite autorisée, réponses envoyées,
 * envoi de questions rouvert. Seule définition de la liste (#197).
 */
export const RETRYABLE: readonly RunStatus[] = ['ECHEC', 'TIMEOUT', 'ARRETE'];

export function isFinal(status: RunStatus): boolean {
  return status !== 'EN_COURS';
}

/**
 * Code de sortie de `agenticos run` pour un doublon refusé (ADR-0011) : un run local non final a la même action et
 * les mêmes paramètres résolus ; aucun run n'est créé, stdout porte `Doublon <id existant>`. Ne vient jamais d'un run.
 */
export const EXIT_DUPLICATE = 4;

/** 0 OK, 1 état technique, 3 verdict non OK. Les codes 2 (usage) et 4 (doublon) ne viennent jamais d'un run. */
export function exitCodeFor(status: RunStatus): number {
  if (status === 'OK') return 0;
  if (status === 'ECHEC' || status === 'TIMEOUT' || status === 'ARRETE' || status === 'EN_COURS') return 1;
  return 3;
}

const STATUS_LINE = /^\W*STATUT\s*:\s*(OK|PARTIEL|PANNE|A_VALIDER|A_REPONDRE)\b\s*(?:[—–-]+\s*(.*?))?[\s*_]*$/;

/** Longueur lue d'une ligne candidate : le motif ci-dessus est quadratique sur un long blanc (revue #9, 80 000 espaces = 16 s). */
export const STATUS_SCAN = 4000;

/**
 * Cherche la ligne `STATUT: <verdict> — <cause>` dans les premières lignes non vides :
 * 5 pour un script (ADR-0009), 1 pour un agent (R13).
 */
export function parseStatusLine(lines: string[], maxLines = 5): { status: Verdict; cause: string | null } | null {
  const candidates = lines.filter((line) => line.trim() !== '').slice(0, maxLines);
  for (const line of candidates) {
    const match = STATUS_LINE.exec(line.slice(0, STATUS_SCAN));
    if (match) return { status: match[1] as Verdict, cause: match[2] ? match[2] : null };
  }
  return null;
}
