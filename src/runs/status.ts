// Statuts d'un run (ADR-0005) et codes de sortie de `agenticos run` (ADR-0009).

export const VERDICTS = ['OK', 'PARTIEL', 'PANNE', 'A_VALIDER', 'INCONNU'] as const;
export const TECHNICAL_STATES = ['EN_COURS', 'ECHEC', 'TIMEOUT', 'ARRETE'] as const;
export type Verdict = (typeof VERDICTS)[number];
export type RunStatus = Verdict | (typeof TECHNICAL_STATES)[number];

export function isFinal(status: RunStatus): boolean {
  return status !== 'EN_COURS';
}

/** 0 OK, 1 état technique, 3 verdict non OK. Le code 2 (usage) ne vient jamais d'un run. */
export function exitCodeFor(status: RunStatus): number {
  if (status === 'OK') return 0;
  if (status === 'ECHEC' || status === 'TIMEOUT' || status === 'ARRETE' || status === 'EN_COURS') return 1;
  return 3;
}

const STATUS_LINE = /^\W*STATUT\s*:\s*(OK|PARTIEL|PANNE|A_VALIDER)\b\s*(?:[—–-]+\s*(.*?))?[\s*_]*$/;

/** Cherche la ligne `STATUT: <verdict> — <cause>` dans les 5 premières lignes non vides. */
export function parseStatusLine(lines: string[]): { status: Verdict; cause: string | null } | null {
  const candidates = lines.filter((line) => line.trim() !== '').slice(0, 5);
  for (const line of candidates) {
    const match = STATUS_LINE.exec(line);
    if (match) return { status: match[1] as Verdict, cause: match[2] ? match[2] : null };
  }
  return null;
}
