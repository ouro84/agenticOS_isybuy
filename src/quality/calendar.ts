// Calendrier local de la mesure de qualité (ADR-0039) : jours civils du poste, bornes [from, to[ en ms.
// Tout passe par le constructeur Date local : un jour dure 23, 24 ou 25 h selon les changements d'heure,
// jamais de calcul en multiples de 86 400 000 ms.

export type Range = { from: number; to: number };

export interface Windows {
  today: Range;
  week: Range;
  last7: Range;
  usual: Range;
  period: Range;
  days7: Range[];
}

const two = (n: number): string => String(n).padStart(2, '0');

/** Jour local 'AAAA-MM-JJ'. */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Minuit local du jour de `ms`, décalé de `offsetDays` jours civils. */
export function dayStart(ms: number, offsetDays = 0): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offsetDays).getTime();
}

/** Semaine civile du lundi 00:00 au lundi suivant 00:00 (exclu). */
export function weekOf(ms: number): Range {
  const sinceMonday = (new Date(ms).getDay() + 6) % 7;
  const from = dayStart(ms, -sinceMonday);
  return { from, to: dayStart(from, 7) };
}

/** Fenêtres de lecture à l'instant `now` ; `days` est la période choisie (1, 7 ou 30 jours). */
export function windowsAt(now: number, days: 1 | 7 | 30): Windows {
  const todayStart = dayStart(now);
  const tomorrow = dayStart(now, 1);
  const last7From = dayStart(now, -6);
  const days7: Range[] = [];
  for (let i = -6; i <= 0; i++) days7.push({ from: dayStart(now, i), to: dayStart(now, i + 1) });
  return {
    today: { from: todayStart, to: tomorrow },
    week: weekOf(now),
    last7: { from: last7From, to: now },
    usual: { from: dayStart(now, -34), to: last7From },
    period: { from: dayStart(now, 1 - days), to: now },
    days7,
  };
}
