import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchHealth } from '../api.ts';
import type { HealthError } from '../api.ts';
import { formatAgo, plural } from '../format.ts';
import {
  bannerErrors, classifyHealthFailure, failuresBeforeBanner, fixIsCommand, HEALTH_RECHECK_MS, healthMessage, healthSource, showsIssueBanner,
  splitIssues,
} from '../health.ts';
import type { IssueView } from '../health.ts';
import { registerHealthReader, setServerUnreachable } from '../healthState.ts';
import { useLiveQuery } from '../liveStore.ts';
import type { LiveQuerySpec } from '../liveStore.ts';
import { runPath, useRoute } from '../routes.ts';
import { Link } from './Link.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Sondage de /api/health tant que l'onglet est visible : une panne de claude se voit sans recharger la page. */
export const HEALTH_POLL_MS = 20_000;
/** Au-delà, « et N autres » : le bandeau ne doit pas pousser l'écran hors de vue. */
const MAX_SHOWN = 4;

/** Clé du store des lectures : pas celle de `useHealth` (« Ce qui bloque »), dont la politique de relecture diffère. */
const BANNER_KEY = 'health-banner';
const NO_ERRORS: HealthError[] = [];

/**
 * Erreurs de /api/health : relues toutes les 20 s (onglet visible), à chaque (re)connexion du flux, quand un run du
 * bandeau change (orphelin lu ailleurs) et sur demande. `unreachableSince` : heure du premier d'au moins 2 échecs
 * d'affilée réseau, 502, 503 ou 504 (le second vient 1,5 s après le premier, #63) ; `unreadableSince` : idem pour les
 * autres erreurs serveur (500…).
 * Remis à null dès qu'une lecture aboutit (#34, D13). La lecture passe par le store (`liveStore.ts`, #198), sans
 * plafond de 500 ms ni nouvel essai à 10 s : le sondage et la relecture rapide en tiennent lieu.
 */
function useHealthErrors(): { errors: HealthError[]; unreachableSince: string | null; unreadableSince: string | null; lastReadAt: string | null; reload: () => void } {
  const [unreachableSince, setUnreachableSince] = useState<string | null>(null);
  const [unreadableSince, setUnreadableSince] = useState<string | null>(null);
  /** Dernière lecture réussie : figée tant que le serveur est tombé, elle date le « écran périmé » du bandeau. */
  const lastReadRef = useRef<string | null>(null);
  /** Runs cités par le bandeau : un événement sur l'un d'eux (marqué lu) relit /api/health sans attendre le sondage. */
  const runIdsRef = useRef<Set<string>>(new Set());
  /** Série d'échecs en cours : un raté isolé (veille, rechargement) ne montre rien. */
  const streakRef = useRef<{ kind: 'down' | 'unreadable'; count: number; since: string } | null>(null);
  const aliveRef = useRef(false);
  const reloadRef = useRef<() => void>(() => undefined);
  const spec = useMemo<LiveQuerySpec<HealthError[]>>(
    () => ({
      load: async (signal) => {
        const health = await fetchHealth(signal);
        return Array.isArray(health.errors) ? health.errors : [];
      },
      // tick : repli hors connexion du flux (toutes les 10 s), qui fait voir un serveur tombé sans attendre le sondage.
      relevant: (event) =>
        event.type === 'hello' ||
        event.type === 'rescan' ||
        event.type === 'persona' ||
        event.type === 'tick' ||
        ((event.type === 'run' || event.type === 'removed') && runIdsRef.current.has(event.id)),
      throttleMs: 0,
      retry: 'never',
      onSuccess: () => {
        if (!aliveRef.current) return;
        streakRef.current = null;
        lastReadRef.current = new Date().toISOString();
        setUnreachableSince(null);
        setUnreadableSince(null);
      },
      onError: (error) => {
        // Serveur tombé (réseau, 502-504) ou santé illisible (500…) : le bandeau le dit après 2 échecs d'affilée (un
        // raté isolé, retour de veille, ne clignote pas), jusqu'à la prochaine lecture réussie. La liste lue reste en
        // mémoire mais n'est plus montrée. Un abandon ou un refus 4xx ne change rien.
        if (!aliveRef.current) return;
        const kind = classifyHealthFailure(error);
        if (kind === 'ignore') return;
        const prev = streakRef.current;
        const streak = prev?.kind === kind ? { ...prev, count: prev.count + 1 } : { kind, count: 1, since: new Date().toISOString() };
        streakRef.current = streak;
        if (streak.count < failuresBeforeBanner(kind)) {
          // Premier raté « serveur tombé » : relecture rapide (sous le sondage de 10 s) pour trancher.
          if (kind === 'down') setTimeout(() => { if (aliveRef.current) reloadRef.current(); }, HEALTH_RECHECK_MS);
          return;
        }
        const since = streak.since;
        if (kind === 'down') {
          setUnreadableSince(null);
          setUnreachableSince((current) => current ?? since);
        } else {
          setUnreachableSince(null);
          setUnreadableSince((current) => current ?? since);
        }
      },
    }),
    [],
  );
  const { data, reload } = useLiveQuery<HealthError[]>(BANNER_KEY, spec);
  reloadRef.current = reload;
  const errors = data ?? NO_ERRORS;
  useEffect(() => {
    runIdsRef.current = new Set(errors.flatMap((error) => (error.runId ? [error.runId] : [])));
  }, [errors]);
  useEffect(() => {
    aliveRef.current = true;
    registerHealthReader(reload);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, HEALTH_POLL_MS);
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      aliveRef.current = false;
      streakRef.current = null;
      registerHealthReader(null);
      setServerUnreachable(false);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [reload]);
  return { errors, unreachableSince, unreadableSince, lastReadAt: lastReadRef.current, reload };
}

/** Commande de réparation, avec un bouton pour la copier (le presse-papiers peut être refusé : on le dit). */
function FixCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  useEffect(() => {
    if (copied === 'idle') return undefined;
    const timer = setTimeout(() => setCopied('idle'), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <span className="health__fix">
      <span className="health__fixlabel">Pour réparer, dans PowerShell :</span>
      <code className="health__command">{command}</code>
      <button
        type="button"
        className="btn health__copy"
        onClick={() => {
          void navigator.clipboard?.writeText(command).then(() => setCopied('ok'), () => setCopied('failed'));
        }}
      >
        Copier
      </button>
      <span className="health__copied" role="status">
        {copied === 'ok' ? 'Copiée.' : copied === 'failed' ? 'Copie refusée par le navigateur.' : ''}
      </span>
    </span>
  );
}

/** Réparation : commande à copier, ou geste en phrase, avec le lien vers le run pour un orphelin. */
function Fix({ error }: { error: HealthError }) {
  if (!error.fix) return null;
  if (fixIsCommand(error)) return <FixCommand command={error.fix} />;
  return (
    <span className="health__fix">
      <span className="health__fixlabel">Pour réparer :</span>
      <span>{error.fix}</span>
      {error.runId ? (
        <Link to={runPath(error.runId)} className="btn health__open">
          Ouvrir le run
        </Link>
      ) : null}
    </span>
  );
}

/** Message brut du serveur, sa source et son âge : ce qui ne se lit qu'une fois le bandeau déplié. */
function TechDetail({ error }: { error: HealthError }) {
  return (
    <p className="health__tech">
      Détail technique · <span className="health__source">{healthSource(error.id)}</span> : {healthMessage(error)}{' '}
      <time className="num" dateTime={error.at} title={error.at}>
        ({formatAgo(error.at)})
      </time>
    </p>
  );
}

/** Une entrée dépliée : la phrase de PO (quand la ligne repliée ne la porte pas déjà), la réparation, le détail technique. */
function IssueItem({ issue, showHead }: { issue: IssueView; showHead: boolean }) {
  return (
    <li className="health__item" data-blocking={issue.blocking ? 'true' : undefined}>
      {showHead ? (
        <p className="health__itemhead">
          <b>{issue.headline}</b> {issue.effect}
        </p>
      ) : null}
      <Fix error={issue.error} />
      <TechDetail error={issue.error} />
    </li>
  );
}

/**
 * Bandeau des problèmes côté serveur (#21, refondu par ADR-0059) : une ligne en langage de PO, sous la barre haute,
 * sur tous les écrans sauf l'Accueil (« Ce qui bloque » y porte les mêmes entrées). Il ne s'affiche que si un problème
 * bloque un geste ; replié, il dit ce qui ne va pas et ce que ça empêche. Déplié (`<details>`), il donne la réparation,
 * le détail technique (outil, chemin, commande), puis les points à surveiller. Même plaque « Erreur » que le registre
 * (DESIGN.md) : fond PANNE, liseré, triangle. Les messages du serveur s'affichent en texte brut.
 */
export function ServerIssues() {
  const { errors: read, unreachableSince, unreadableSince, lastReadAt, reload } = useHealthErrors();
  const onHome = useRoute().name === 'home';
  const split = splitIssues(bannerErrors(read, unreachableSince, unreadableSince, lastReadAt));
  const shows = showsIssueBanner(split, onHome);
  const down = unreachableSince !== null;
  // Les écrans se taisent sur une panne réseau seulement quand ce bandeau l'annonce (#63) : pas sur l'Accueil, où il est masqué.
  useEffect(() => setServerUnreachable(down && !onHome), [down, onHome]);
  const { blocking, watch } = split;
  const first = blocking[0];
  const others = blocking.length - 1;
  const shown = blocking.slice(0, MAX_SHOWN);
  const more = blocking.length - shown.length;
  const announce = shows && first ? `${first.headline} ${first.effect}${others > 0 ? ` Et ${plural(others, 'autre problème', 'autres problèmes')}.` : ''}` : '';
  return (
    <>
      {/* Région live toujours montée : une région insérée déjà remplie n'est pas annoncée par les lecteurs d'écran. */}
      <div className="visually-hidden" role="status">
        {announce}
      </div>
      {!shows || !first ? null : (
        <div className="health">
          <details className="regerr health__panel">
            <summary className="health__line">
              <StatusGlyph status="PANNE" />
              <span className="health__summary">
                <b className="health__headline">{first.headline}</b> <span className="health__effect">{first.effect}</span>
                {others > 0 ? <span className="health__others"> Et {plural(others, 'autre problème', 'autres problèmes')}.</span> : null}
              </span>
              <span className="health__toggle health__toggle--closed">
                Comment réparer
                <svg className="icon health__chev" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                  <path d="m7.5 5 5 5-5 5" />
                </svg>
              </span>
              <span className="health__toggle health__toggle--open">
                Replier
                <svg className="icon health__chev" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                  <path d="m5 7.5 5 5 5-5" />
                </svg>
              </span>
            </summary>
            <div className="health__body">
              <ul className="health__list">
                {shown.map((issue, n) => (
                  <IssueItem key={issue.error.id} issue={issue} showHead={n > 0} />
                ))}
              </ul>
              {more > 0 ? <p className="regerr__more">Et {plural(more, 'autre problème', 'autres problèmes')}, détail dans /api/health.</p> : null}
              {watch.length > 0 ? (
                <section className="health__watch" aria-label="À surveiller">
                  <h3 className="health__watchtitle">À surveiller</h3>
                  <ul className="health__list">
                    {watch.slice(0, MAX_SHOWN).map((issue) => (
                      <IssueItem key={issue.error.id} issue={issue} showHead />
                    ))}
                  </ul>
                  {watch.length > MAX_SHOWN ? (
                    <p className="regerr__more">Et {plural(watch.length - MAX_SHOWN, 'autre point', 'autres points')}, détail dans /api/health.</p>
                  ) : null}
                </section>
              ) : null}
              <p className="health__foot">
                <button type="button" className="btn health__retry" onClick={reload}>
                  Relire
                </button>
                <span className="health__note">
                  {down ? 'iZy OS retente seul ; la ligne disparaît dès que le serveur répond.' : 'La ligne se met à jour seule et disparaît une fois réparé.'}
                </span>
              </p>
            </div>
          </details>
        </div>
      )}
    </>
  );
}
