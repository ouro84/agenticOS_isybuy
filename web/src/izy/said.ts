// Découpe d'une réplique qui cite la phrase de l'agent (ADR-0048) : ce qui précède, la phrase, ce qui suit. Pur.

export interface SaidParts {
  before: string;
  said: string;
  after: string;
}

/** null sans phrase, ou si la réplique ne la cite pas : la réplique s'affiche alors telle quelle. */
export function splitSaid(text: string, said: string | null | undefined): SaidParts | null {
  if (!said) return null;
  const at = text.indexOf(said);
  if (at < 0) return null;
  return { before: text.slice(0, at).trimEnd(), said, after: text.slice(at + said.length).trim() };
}
