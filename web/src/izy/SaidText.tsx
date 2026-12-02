// Réplique d'iZy qui cite la phrase de l'agent (ADR-0048, maquette docs/design/resume-9) : la phrase passe à la ligne,
// en gras (`.izy-said`). Texte React seulement, jamais d'insertion HTML. Sans phrase, ou si la réplique ne la cite pas,
// la réplique s'affiche telle quelle.

import { splitSaid } from './said.ts';

export function SaidText({ text, said }: { text: string; said?: string | null }) {
  const parts = splitSaid(text, said);
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts.before}
      <span className="izy-said">{parts.said}</span>
      {parts.after !== '' ? <span className="izy-said__after">{parts.after}</span> : null}
    </>
  );
}

/** Ligne secondaire d'une liste (boîte CR, « À décider », historique) : le résumé, coupé par une ellipse, entier au survol. */
export function RunResume({ resume }: { resume?: string | null }) {
  if (!resume) return null;
  return (
    <span className="runsum" title={resume}>
      {resume}
    </span>
  );
}
