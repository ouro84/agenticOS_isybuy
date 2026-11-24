import type { SubjectAttachment } from '../api.ts';
import { subjectPath } from '../routes.ts';
import { FolderIcon } from './SubjectIcons.tsx';
import { Link } from './Link.tsx';
import { SubjectBadge } from './SubjectBadge.tsx';

/** La raison du rattachement, en clair, sous le badge de la fiche : le run ne dit jamais seulement « sujet » sans pourquoi. */
function Why({ attachment, params }: { attachment: SubjectAttachment; params: { name: string; value: string }[] }) {
  switch (attachment.kind) {
    case 'explicite':
      if (attachment.unreadable) {
        return (
          <p className="subj-why">
            Le run porte le sujet <span className="mono">{attachment.id}</span>, dont le <span className="mono">sujet.yaml</span> est illisible. Le run reste lisible ; l’erreur se
            corrige dans le fichier du sujet.
          </p>
        );
      }
      if (attachment.missing) {
        return (
          <p className="subj-why">
            Le run porte le sujet <span className="mono">{attachment.id}</span>, absent du dossier des sujets (supprimé ou renommé). Le run reste lisible ; Rejouer le lancera sans
            sujet, avec un avertissement.
          </p>
        );
      }
      return <p className="subj-why">Rattaché au lancement : sujet choisi dans le formulaire.</p>;
    case 'deduit': {
      const named = params.find((param) => param.value === attachment.key);
      return (
        <p className="subj-why">
          Déduit : {named ? <>le paramètre <span className="mono">{named.name}</span> vaut </> : 'un paramètre vaut '}
          <span className="mono">{attachment.key}</span>, clé de ce sujet. Rien n’est écrit dans le run ; retirer la clé du sujet défait le lien.
        </p>
      );
    }
    case 'ambigu':
      return (
        <p className="subj-why">
          <span className="mono">{attachment.keys.join(', ')}</span> {attachment.keys.length > 1 ? 'sont portées' : 'est portée'} par {attachment.candidates.length} sujets :{' '}
          {attachment.candidates.map((candidate, index) => (
            <span key={candidate.id}>
              {index > 0 ? ' et ' : ''}
              <Link to={subjectPath(candidate.id)}>{candidate.title}</Link>
            </span>
          ))}
          . Aucun rattachement : lancer avec un sujet choisi, ou retirer la clé d’un des <span className="mono">sujet.yaml</span>.
        </p>
      );
  }
}

/** Ligne « Sujet » de la fiche d'un run : badge et raison du rattachement. */
export function RunSubjectRow({ attachment, params }: { attachment: SubjectAttachment; params: { name: string; value: string }[] }) {
  return (
    <>
      <dt>Sujet</dt>
      <dd>
        <SubjectBadge attachment={attachment} />
        <Why attachment={attachment} params={params} />
      </dd>
    </>
  );
}

/** Ce que Rejouer et Continuer font du sujet, sous les gestes du compte rendu ; rien pour un rattachement qui ne s'hérite pas. */
export function SubjectInherit({ attachment }: { attachment: SubjectAttachment | null | undefined }) {
  if (!attachment) return null;
  const text =
    attachment.kind === 'explicite' && !attachment.missing
      ? 'Rejouer et Continuer gardent ce sujet : la suite reste dans le même dossier.'
      : attachment.kind === 'deduit'
        ? 'Rejouer ne rattache pas la relance au sujet : un rattachement déduit ne s’hérite pas. La relance le retrouvera par sa propre clé.'
        : null;
  if (text === null) return null;
  return (
    <p className="subj-inherit">
      <FolderIcon />
      <span>{text}</span>
    </p>
  );
}
