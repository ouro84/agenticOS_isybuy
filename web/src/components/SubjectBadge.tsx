import type { SubjectAttachment } from '../api.ts';
import { attachmentTarget } from '../subjectModel.ts';
import { subjectPath } from '../routes.ts';
import { FolderIcon } from './SubjectIcons.tsx';
import { Link } from './Link.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Phrase du survol et du lecteur d'écran : le mode de rattachement dit en clair. */
function describe(attachment: SubjectAttachment): string {
  switch (attachment.kind) {
    case 'explicite':
      if (attachment.unreadable) return `Sujet ${attachment.id} : sujet.yaml illisible`;
      return attachment.missing || attachment.title === null ? `Sujet introuvable : ${attachment.id}` : `Sujet ${attachment.title}`;
    case 'deduit':
      return `Sujet ${attachment.title}, rattachement déduit de la clé ${attachment.key}`;
    case 'ambigu':
      return `Sujet ambigu : la clé ${attachment.keys.join(', ')} est portée par plusieurs sujets`;
  }
}

/**
 * Badge du sujet d'un run (ADR-0029, maquette #36 « run »). Forme de la pastille de statut mais casse normale. Explicite :
 * plaque sarcelle à filet plein ; déduit : cadre pointillé et le mot « déduit » écrit ; ambigu, introuvable ou illisible :
 * plaque TIMEOUT et sablier. Chaque cas se lit en mots, jamais à la seule couleur. Lien vers la page du sujet, sauf
 * ambigu et introuvable (rien vers où mener).
 */
export function SubjectBadge({ attachment, large = false }: { attachment: SubjectAttachment; large?: boolean }) {
  const classes = ['subj-badge', large ? 'subj-badge--lg' : null].filter(Boolean).join(' ');
  const aria = describe(attachment);
  const target = attachmentTarget(attachment);

  if (attachment.kind === 'ambigu') {
    return (
      <span className={classes} data-mode="ambigu" title={aria}>
        <StatusGlyph status="TIMEOUT" />
        <span className="subj-badge__title">Sujet ambigu</span>
        <span className="subj-badge__mode mono">{attachment.keys.join(', ')}</span>
      </span>
    );
  }
  if (target === null) {
    const unreadable = attachment.kind === 'explicite' && attachment.unreadable === true;
    return (
      <span className={classes} data-mode="introuvable" title={aria}>
        <StatusGlyph status="TIMEOUT" />
        <span className="subj-badge__title">{unreadable ? 'Sujet illisible' : 'Sujet introuvable'}</span>
        <span className="subj-badge__mode mono">{attachment.kind === 'explicite' ? attachment.id : ''}</span>
      </span>
    );
  }
  const deduced = attachment.kind === 'deduit';
  return (
    <Link to={subjectPath(target)} className={classes} data-mode={attachment.kind} aria-label={aria} title={aria}>
      <FolderIcon />
      <span className="subj-badge__title">{attachment.title ?? attachment.id}</span>
      {deduced ? <span className="subj-badge__mode">déduit</span> : null}
    </Link>
  );
}
