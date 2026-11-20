import { useId } from 'react';
import type { ActionsResponse, RegistryError, UndeclaredPrompt } from '../api.ts';
import { formatDate, plural } from '../format.ts';
import { Panel, ZoneHeader } from './Hud.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Chemin relatif d'une consigne : dossier en retrait, nom du fichier en relief (les deux séparateurs de Windows). */
function SplitPath({ relative }: { relative: string }) {
  const cut = Math.max(relative.lastIndexOf('/'), relative.lastIndexOf('\\'));
  if (cut < 0) return <span className="drift__file">{relative}</span>;
  return (
    <>
      <span className="drift__dir">{relative.slice(0, cut + 1)}</span>
      <span className="drift__file">{relative.slice(cut + 1)}</span>
    </>
  );
}

function Location({ file, line }: { file: string; line: number }) {
  return (
    <code className="regerr__where">
      {file}
      {line > 0 ? `:${line}` : ''}
    </code>
  );
}

/**
 * Erreurs du registre (R4), en texte brut : un manifeste fautif a perdu ses actions jusqu'à sa réparation, comme le
 * CLI le verrait (ADR-0013). L'erreur s'efface d'elle-même au rechargement suivant.
 */
export function RegistryErrors({ data }: { data: ActionsResponse }) {
  const titleId = useId();
  const errors: RegistryError[] = data.registryErrors ?? [];
  const more = data.registryErrorsTruncated ?? 0;
  if (errors.length === 0) return null;
  return (
    <section className="regerr" aria-labelledby={titleId} role="status">
      <h2 className="regerr__title" id={titleId}>
        <StatusGlyph status="PANNE" />
        {plural(errors.length + more, 'erreur dans le registre', 'erreurs dans le registre')}
      </h2>
      <p className="regerr__lead">
        Les actions d’un manifeste en erreur n’apparaissent plus ici ni dans la palette, comme pour <code>agenticos run</code>.
        Après correction du fichier, la liste se met à jour seule.
      </p>
      <ul className="regerr__list">
        {errors.map((error) => (
          <li className="regerr__item" key={`${error.file}:${error.line}:${error.field ?? ''}:${error.message}`}>
            <Location file={error.file} line={error.line} />
            <span className="regerr__message">{error.message}</span>
            <time className="regerr__since num" dateTime={error.since}>
              depuis {formatDate(error.since)}
            </time>
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="regerr__more">et {plural(more, 'autre', 'autres')}</p> : null}
    </section>
  );
}

/** Consignes qu'aucune action valide ne déclare (R3) : visibles, jamais lançables. */
export function UndeclaredPrompts({ data }: { data: ActionsResponse }) {
  const titleId = useId();
  const items: UndeclaredPrompt[] = data.undeclared ?? [];
  if (items.length === 0 && !data.driftIncomplete) return null;
  return (
    <Panel className="drift" aria-labelledby={titleId}>
      <ZoneHeader title="Consignes non déclarées" id={titleId} count={items.length} unit={items.length > 1 ? 'consignes' : 'consigne'} />
      {data.driftIncomplete ? (
        <p className="drift__warn">
          <StatusGlyph status="PARTIEL" />
          Liste à confirmer : un manifeste est en erreur, ses consignes peuvent y figurer à tort.
        </p>
      ) : null}
      {items.length > 0 ? (
        <>
          <p className="drift__lead">Aucune action du registre ne les lance. À déclarer dans le manifeste de leur fournisseur pour les retrouver ici.</p>
          <ul className="drift__list">
            {items.map((item) => (
              <li className="drift__item" key={item.file}>
                <code className="drift__path" title={item.file}>
                  <SplitPath relative={item.relative} />
                </code>
                {item.state === 'action-invalide' ? (
                  <span className="drift__badge" data-state="invalid">
                    <StatusGlyph status="ECHEC" />
                    action invalide
                    {item.action ? (
                      <>
                        {' · '}
                        <Location file={item.action.file} line={item.action.line} />
                      </>
                    ) : null}
                  </span>
                ) : (
                  <span className="drift__badge">
                    <StatusGlyph status="INCONNU" />
                    non déclarée
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Panel>
  );
}
