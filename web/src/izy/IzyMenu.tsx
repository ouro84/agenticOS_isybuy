// Menu d'iZy (M4, lot G ; plan M4, section 1, « La faire taire » et section 2, « Le son ») : panneau non modal
// ouvert au clic sur iZy, sous lui. Avatar (cinq vignettes : #83, ADR-0049), réglage des bulles, son (activé / coupé,
// volume, test), thème (clair, sombre, système : sorti de la barre haute par ADR-0059), « Tenue de Noël »
// (activée / coupée, seulement en décembre : #82, ADR-0035), et « Ce que j'ai dit » (les 10 dernières répliques,
// effacées au rechargement).
//
// Clavier : à l'ouverture, le focus va sur le réglage des bulles (geste d'Arnaud, pas un vol) ; Échap ferme et rend
// le focus à iZy ; sortir du panneau au Tab ou cliquer ailleurs le ferme. Les réglages sont des groupes de boutons
// radio natifs (flèches pour changer), le volume un curseur natif au pas de 0,05.
//
// Structure (#101, D175) : cadre à coins coupés sans overflow, en-tête fixe, et une seule zone qui défile
// (`izy-menu__scroll`, focalisable pour défiler au clavier).
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { isSoundUnlocked, subscribeSoundUnlocked, testSound } from '../finish/sound.ts';
import { BUBBLE_LEVELS, getPrefs, setAvatar, setBubbles, setSeason, setSound, setVolume, subscribePrefs, VOLUME_STEP } from '../prefs.ts';
import type { BubbleLevel } from '../prefs.ts';
import { clockLabel } from '../signals.ts';
import { setTheme, useTheme } from '../theme.ts';
import type { ThemeChoice } from '../theme.ts';
import { AVATAR_IDS, AVATAR_NAMES } from './avatar.ts';
import { IzyFigure } from './IzyFigure.tsx';
import { useSeason } from './useSeason.ts';
import { startTour } from '../tour/tourState.ts';

export interface SaidLine {
  id: number;
  at: number;
  text: string;
}

interface IzyMenuProps {
  id: string;
  /** Mine en clair (« un compte rendu attend votre décision »). */
  mood: string;
  said: readonly SaidLine[];
  /** Erreurs de persona.yaml (niveau error) ; 0 : rien à dire. */
  personaErrors: number;
  /** Aucune réplique chargée : iZy change de mine mais se tait. */
  silent: boolean;
  /** Le bouton d'iZy : un clic dessus n'est pas « ailleurs ». */
  anchor: RefObject<HTMLElement | null>;
  onClose: (refocus: boolean) => void;
}

const BUBBLE_TEXT: Record<BubbleLevel, string> = { toutes: 'Toutes', importantes: 'Importantes', aucune: 'Aucune' };
const THEME_CHOICES: ReadonlyArray<readonly [ThemeChoice, string]> = [['light', 'Clair'], ['dark', 'Sombre'], [null, 'Système']];

export function IzyMenu({ id, mood, said, personaErrors, silent, anchor, onClose }: IzyMenuProps) {
  const prefs = useSyncExternalStore(subscribePrefs, getPrefs);
  const theme = useTheme();
  const { inSeason } = useSeason();
  const unlocked = useSyncExternalStore(subscribeSoundUnlocked, isSoundUnlocked, () => false);
  const panel = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const [testFailed, setTestFailed] = useState(false);
  const titleId = useId();
  const name = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    first.current?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node;
      if (panel.current?.contains(target) || anchor.current?.contains(target)) return;
      closeRef.current(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [anchor]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeRef.current(true);
  };

  const volume = Math.round(prefs.son.volume * 100);
  const recent = [...said].reverse();

  return (
    <div
      ref={panel}
      id={id}
      className="izy-menu"
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && !event.currentTarget.contains(next) && !anchor.current?.contains(next)) closeRef.current(false);
      }}
    >
      <header className="izy-menu__head">
        <h2 className="izy-menu__title" id={titleId}>
          iZy
        </h2>
        <p className="izy-menu__mood">{mood.charAt(0).toUpperCase() + mood.slice(1)}.</p>
      </header>

      <div className="izy-menu__scroll" tabIndex={0} aria-label="Réglages d’iZy" role="region">
        {/* Avatar (D263, D269) : vignettes portrait, sans texte ; le nom est le libellé du radio et l'infobulle. Le focus
            d'ouverture reste sur « Bulles ». */}
        <fieldset className="izy-menu__group">
          <legend className="izy-menu__label">Avatar</legend>
          <div className="izy-avatars">
            {AVATAR_IDS.map((id) => (
              <label key={id} className="izy-avatars__item" title={AVATAR_NAMES[id]}>
                <input
                  type="radio"
                  name={`${name}-avatar`}
                  value={id}
                  checked={prefs.avatar === id}
                  aria-label={AVATAR_NAMES[id]}
                  onChange={() => setAvatar(id)}
                />
                <span className="izy-avatars__frame" aria-hidden="true">
                  <IzyFigure avatar={id} state="calme" hat={false} size="var(--izy-avatar-figure)" className="izy-avatars__figure" />
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="izy-menu__group">
          <legend className="izy-menu__label">Bulles</legend>
          <div className="izy-seg">
            {BUBBLE_LEVELS.map((level, i) => (
              <label key={level} className="izy-seg__item">
                <input
                  ref={prefs.bulles === level || (i === 0 && !BUBBLE_LEVELS.includes(prefs.bulles)) ? first : undefined}
                  type="radio"
                  name={`${name}-bulles`}
                  value={level}
                  checked={prefs.bulles === level}
                  onChange={() => setBubbles(level)}
                />
                <span>{BUBBLE_TEXT[level]}</span>
              </label>
            ))}
          </div>
          {prefs.bulles === 'importantes' ? (
            <p className="izy-menu__hint">Fins hors OK, décisions, CR en attente, serveur injoignable.</p>
          ) : null}
          {silent ? <p className="izy-menu__hint">Aucune réplique chargée : persona.yaml est vide ou illisible.</p> : null}
          {!silent && personaErrors > 0 ? (
            <p className="izy-menu__hint">
              persona.yaml : {personaErrors} {personaErrors > 1 ? 'répliques écartées' : 'réplique écartée'}, détail dans le bandeau des problèmes du serveur.
            </p>
          ) : null}
        </fieldset>

        <fieldset className="izy-menu__group">
          <legend className="izy-menu__label">Son</legend>
          <div className="izy-seg">
            {[true, false].map((on) => (
              <label key={String(on)} className="izy-seg__item">
                <input type="radio" name={`${name}-son`} checked={prefs.son.actif === on} onChange={() => setSound(on)} />
                <span>{on ? 'Activé' : 'Coupé'}</span>
              </label>
            ))}
          </div>
          <div className="izy-menu__volume">
            <label className="izy-menu__volume-label" htmlFor={`${name}-volume`}>
              Volume
            </label>
            <input
              id={`${name}-volume`}
              className="izy-menu__range"
              type="range"
              min={0}
              max={1}
              step={VOLUME_STEP}
              value={prefs.son.volume}
              disabled={!prefs.son.actif}
              aria-valuetext={`${volume} %`}
              onChange={(event) => setVolume(Number(event.currentTarget.value))}
            />
            <output className="izy-menu__volume-value num" htmlFor={`${name}-volume`}>
              {volume}&nbsp;%
            </output>
          </div>
          <div className="izy-menu__test">
            <button
              type="button"
              className="btn"
              disabled={!prefs.son.actif}
              onClick={() => setTestFailed(!testSound('OK'))}
            >
              Tester le son
            </button>
            {prefs.son.actif && !unlocked ? <span className="izy-menu__hint">En attente d’un clic dans la page.</span> : null}
            {testFailed ? <span className="izy-menu__hint">Son indisponible dans ce navigateur.</span> : null}
          </div>
        </fieldset>

        {/* Thème (ADR-0059) : quitte la barre haute pour ce menu. « Système » suit Windows ; les deux autres le forcent. */}
        <fieldset className="izy-menu__group">
          <legend className="izy-menu__label">Thème</legend>
          <div className="izy-seg">
            {THEME_CHOICES.map(([choice, text]) => (
              <label key={text} className="izy-seg__item">
                <input type="radio" name={`${name}-theme`} checked={theme.choice === choice} onChange={() => setTheme(choice)} />
                <span>{text}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {inSeason ? (
          <fieldset className="izy-menu__group">
            <legend className="izy-menu__label">Tenue de Noël</legend>
            <div className="izy-seg">
              {[true, false].map((on) => (
                <label key={String(on)} className="izy-seg__item">
                  <input type="radio" name={`${name}-saison`} checked={prefs.saison === on} onChange={() => setSeason(on)} />
                  <span>{on ? 'Activée' : 'Coupée'}</span>
                </label>
              ))}
            </div>
            <p className="izy-menu__hint">
              {prefs.saison
                ? 'Bonnet, guirlande, neige à l’inbox zero et répliques de saison, jusqu’au 31 décembre.'
                : 'iZy reprend sa tenue habituelle. Rien d’autre ne change.'}
            </p>
          </fieldset>
        ) : null}

        {/* Tour guidé (#226, D522) : se rejoue d'ici, qu'il ait été vu, passé ou refusé. */}
        <div className="izy-menu__group">
          <p className="izy-menu__label">Tour guidé</p>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => {
              onClose(false);
              startTour();
            }}
          >
            Refaire le tour
          </button>
          <p className="izy-menu__hint">Les écrans d’iZy OS en neuf arrêts, deux minutes.</p>
        </div>

        <section className="izy-menu__group" aria-labelledby={`${name}-said`}>
          <h3 className="izy-menu__label" id={`${name}-said`}>
            Ce que j’ai dit
          </h3>
          {recent.length === 0 ? (
            <p className="izy-menu__hint">Rien encore depuis l’ouverture de la page.</p>
          ) : (
            <ol className="izy-said">
              {recent.map((line) => (
                <li key={line.id} className="izy-said__item">
                  <time className="izy-said__time num" dateTime={new Date(line.at).toISOString()}>
                    {clockLabel(line.at)}
                  </time>
                  <span className="izy-said__text">{line.text}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
