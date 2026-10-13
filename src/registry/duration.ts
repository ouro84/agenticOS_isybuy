const UNITS: Record<string, number> = { s: 1_000, m: 60_000, h: 3_600_000 };

/** Convertit "90s", "15m" ou "1h" en millisecondes ; null si la forme est illisible. */
export function parseDuration(text: string): number | null {
  const match = /^\s*(\d+)\s*([smh])\s*$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  if (value <= 0) return null;
  return value * UNITS[match[2]];
}

export const DEFAULT_TIMEOUT_MS = 15 * UNITS.m;
