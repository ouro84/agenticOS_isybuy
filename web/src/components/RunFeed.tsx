import { useState } from 'react';
import { formatHm, timeOf } from '../runLive.ts';
import type { FeedItem } from '../runDetailModel.ts';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Messages visibles d'emblée ; les plus anciens se déplient. */
const VISIBLE = 8;

interface RunFeedProps {
  feed: FeedItem[];
  /** Le run tourne : le dernier message est mis en avant. */
  live: boolean;
  /** « Approfondir » : ouvre les détails techniques sur l'appel visé. */
  onDeepen: (key: string) => void;
}

/**
 * « Ce que dit Claude » (#131, decisions.md) : seuls les messages de l'agent, en bulles vertes et en fil compact, les plus
 * récents en bas. Un appel en erreur reste dans le fil, en une ligne, avec « Approfondir ». Texte brut partout.
 */
export function RunFeed({ feed, live, onDeepen }: RunFeedProps) {
  const [all, setAll] = useState(false);
  const says = feed.filter((item) => item.kind === 'say').length;
  const hidden = all ? 0 : Math.max(0, feed.length - VISIBLE);
  const shown = feed.slice(hidden);
  const lastSay = [...feed].reverse().find((item) => item.kind === 'say')?.key ?? null;
  return (
    <section className="panel run-feedpanel" aria-labelledby="run-feed-title">
      <header className="zone-head">
        <h2 className="zone-head__title" id="run-feed-title">
          Ce que dit Claude
        </h2>
        <span className="zone-head__count">
          <span className="zone-head__unit">
            {says === 0 ? 'aucun message pour l’instant' : `${says} message${says > 1 ? 's' : ''}, les plus récents en bas`}
          </span>
        </span>
      </header>
      {hidden > 0 ? (
        <button type="button" className="run-linkbtn run-feed__older" onClick={() => setAll(true)}>
          Afficher les {hidden} lignes plus anciennes
        </button>
      ) : null}
      {feed.length === 0 ? (
        <p className="run-empty">{live ? 'Claude n’a encore rien écrit : ses appels d’outils sont dans les détails techniques.' : 'Claude n’a rien écrit pendant ce run.'}</p>
      ) : (
        <ol className="run-feed" aria-live="polite" aria-relevant="additions">
          {shown.map((item) => (
            <li key={item.key} className="run-feed__item" data-kind={item.kind} data-now={live && item.key === lastSay ? 'true' : undefined}>
              <time className="run-feed__time num" dateTime={item.at}>
                {formatHm(timeOf(item.at))}
              </time>
              {item.kind === 'say' ? (
                <p className="run-feed__say">{item.text}</p>
              ) : (
                <p className="run-feed__err">
                  <StatusGlyph status="PANNE" />
                  <b>{item.label}</b>
                  <span>{item.text}</span>
                  <button type="button" className="run-linkbtn" onClick={() => onDeepen(item.targetKey ?? item.key)}>
                    Approfondir<span className="visually-hidden"> : ouvrir l’appel dans les détails techniques</span>
                  </button>
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
