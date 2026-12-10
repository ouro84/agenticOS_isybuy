// Avis de mise à jour (#225, ADR-0069) : pastille de la barre haute et panneau. La pastille ne s'allume que pour une mise à
// jour à tirer ou un redémarrage en attente (D537) ; sobre, sans animation, elle ne prend l'accent PARTIEL que lorsqu'une
// rubrique « Migration » est annoncée (D538). Le panneau dit, par dépôt, ce qui arrive (titre et phrase d'en-tête de chaque
// entrée du CHANGELOG), met les migrations en avant et donne la phrase à coller dans Claude Code (D531, D533). Il s'ouvre
// aussi depuis la palette (« Vérifier les mises à jour », D536), même pastille éteinte.
import * as Dialog from '@radix-ui/react-dialog';
import { lazy, Suspense, useEffect, useState } from 'react';
import { CopierBlock } from '../copierBlock.ts';
import { checkedLine, depotDetail, depotHeadline, panelTitle, pendingDepots, pillOf, resteAFinir, shortSha } from '../updateModel.ts';
import type { UpdateDepot, UpdateView } from '../updateModel.ts';
import { checkNow, closeUpdates, openUpdates, restoreFocus, useUpdatePolling, useUpdateState } from '../updateState.ts';
import { CloseIcon, Spinner, UpdateIcon } from './Icons.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';

// Rendu Markdown chargé à part, comme ailleurs : le panneau ne grossit pas le premier chargement.
const Markdown = lazy(() => import('./Markdown.tsx').then((module) => ({ default: module.Markdown })));

/** Pastille de la barre haute ; rien quand aucune mise à jour n'attend. Monte aussi le panneau et la lecture périodique. */
export function UpdateNotice() {
  useUpdatePolling();
  const { view } = useUpdateState();
  const pill = pillOf(view);
  return (
    <>
      {pill ? (
        <button type="button" className="btn btn--sm topbar__update" data-tone={pill.tone} onClick={openUpdates} title={pill.title} aria-label={pill.title} aria-haspopup="dialog">
          <UpdateIcon />
          <span className="topbar__update-label">{pill.label}</span>
        </button>
      ) : null}
      <UpdatePanel />
    </>
  );
}

/** Minute courante, pour « vérifié il y a 12 min » tant que le panneau est ouvert. */
function useMinute(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

function UpdatePanel() {
  const { view, open, notice } = useUpdateState();
  const now = useMinute(open);
  const pending = view ? pendingDepots(view) : [];
  const others = view ? view.depots.filter((depot) => !pending.includes(depot)) : [];
  const busy = view?.enCours ?? false;
  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? openUpdates() : closeUpdates())}>
      <Dialog.Portal>
        <Dialog.Overlay className="sdlg-scrim" />
        <Dialog.Content
          className="sdlg updlg"
          data-etat={view?.etat ?? 'inconnu'}
          aria-busy={busy}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
        >
          <header className="sdlg__head">
            <Dialog.Title className="sdlg__title">{view ? panelTitle(view) : 'Mises à jour'}</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="btn btn--ghost btn--sm btn--icon sdlg__close" aria-label="Fermer">
                <CloseIcon />
              </button>
            </Dialog.Close>
          </header>
          <div className="updlg__check">
            <span className="updlg__checked">{view ? checkedLine(view, now) : 'Lecture…'}</span>
            {view?.etat !== 'coupe' ? (
              <button type="button" className="btn btn--sm btn-soft" onClick={() => (busy ? undefined : void checkNow())} aria-disabled={busy || undefined}>
                {busy ? <Spinner /> : null}
                Vérifier maintenant
              </button>
            ) : null}
            <span className="updlg__notice" role="status">{notice ?? ''}</span>
          </div>
          <div className="sdlg__body updlg__body">
            {view === null ? (
              <Dialog.Description className="sdlg__lede">Lecture de l’avis de mise à jour…</Dialog.Description>
            ) : view.etat === 'coupe' ? (
              <Dialog.Description className="sdlg__lede">
                Ce serveur ne vérifie pas les mises à jour (<span className="mono">updateCheckHours: 0</span> dans config.yaml, ou serveur de test).
              </Dialog.Description>
            ) : (
              <Dialog.Description className="sdlg__lede">{lede(view)}</Dialog.Description>
            )}
            {pending.map((depot) => <DepotBlock key={depot.nom} depot={depot} />)}
            {others.length > 0 ? (
              <ul className="updlg__others" aria-label={pending.length > 0 ? 'Autres dépôts' : 'Dépôts'}>
                {others.map((depot) => (
                  <li key={depot.nom} className="updlg__other">
                    <span className="updlg__name">{depot.nom}</span>
                    <span className="updlg__chip" data-etat={depot.etat}>{depotHeadline(depot)}</span>
                    {depotDetail(depot).map((line) => <p key={line} className="updlg__detail">{line}</p>)}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          {view && pending.length > 0 ? (
            <footer className="updlg__how">
              <h3 className="updlg__how-title">Mettre à jour</h3>
              <p className="updlg__how-lede">
                Colle cette phrase dans une session Claude Code. Elle montre ce qui change, demande ton accord, fait les migrations, puis met à jour iZy OS
                et ses fournisseurs sans toucher à tes runs ni à tes sujets.
              </p>
              <CopierBlock text={view.phrase} />
            </footer>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function lede(view: UpdateView): string {
  if (view.etat === 'disponible') return 'De nouvelles versions sont publiées. Rien ne change sur ce poste tant que tu ne lances pas la mise à jour.';
  if (view.etat === 'redemarrage') {
    return resteAFinir(view)
      ? 'Le serveur sert déjà la nouvelle version, mais la procédure de mise à jour n’est pas allée au bout : migrations ou procédures à finir.'
      : 'La mise à jour est tirée, mais le serveur sert encore l’ancienne version : la procédure n’est pas allée au bout.';
  }
  if (view.etat === 'a-jour') return 'iZy OS et ses fournisseurs sont à la dernière version connue. Le serveur revérifie une fois par jour.';
  return 'Le serveur vérifie les mises à jour peu après son démarrage, puis une fois par jour.';
}

function DepotBlock({ depot }: { depot: UpdateDepot }) {
  return (
    <section className="updlg__depot" aria-label={depot.nom}>
      <header className="updlg__depot-head">
        <h3 className="updlg__name">{depot.nom}</h3>
        <span className="updlg__chip" data-etat={depot.etat}>{depotHeadline(depot)}</span>
        {depot.etat === 'disponible' ? (
          <span className="updlg__commits mono" title={`Installé ${depot.commitInstalle ?? '—'}, distant ${depot.commitDistant ?? '—'} (${depot.amont ?? '—'})`}>
            {shortSha(depot.commitInstalle)} → {shortSha(depot.commitDistant)}
          </span>
        ) : null}
      </header>
      {depotDetail(depot).map((line) => <p key={line} className="updlg__detail">{line}</p>)}
      {depot.migrations.map((migration, index) => (
        <div key={`${migration.titre}:${index}`} className="updlg__migration">
          <p className="updlg__migration-head">
            <StatusGlyph status="PARTIEL" />
            <strong>Migration</strong>
            <span className="mono">{migration.titre}</span>
          </p>
          <p className="updlg__migration-lede">Des gestes à faire sur ce poste : la procédure les annonce un par un et attend ton accord.</p>
          <div className="updlg__migration-text">
            <Suspense fallback={<p className="updlg__migration-raw">{migration.texte}</p>}>
              <Markdown source={migration.texte} variant="document" />
            </Suspense>
          </div>
        </div>
      ))}
      {depot.entrees.length > 0 ? (
        <ol className="updlg__entries">
          {depot.entrees.map((entry, index) => (
            <li key={`${entry.titre}:${index}`} className="updlg__entry">
              <span className="updlg__entry-title mono">{entry.titre}</span>
              {entry.resume !== '' ? <span className="updlg__entry-summary">{entry.resume}</span> : null}
            </li>
          ))}
        </ol>
      ) : depot.etat === 'disponible' ? (
        <p className="updlg__detail">Aucune entrée nouvelle au journal des versions.</p>
      ) : null}
    </section>
  );
}
