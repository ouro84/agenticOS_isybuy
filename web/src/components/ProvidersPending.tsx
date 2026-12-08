// Encart « Fournisseurs à accepter » de l'écran Lancer (#11, ADR-0062, maquette docs/design/fournisseurs-11/). Un
// fournisseur découvert se présente comme la baie qu'il ajouterait au panneau : plaque en tête, corps en pointillés, ses
// actions en cases vides. « Accepter… » passe par un dialogue à deux clics qui rappelle les outils ; « Refuser » part en un
// clic, réversible. Une ligne discrète garde les refusés et les copies écartées. Toute décision passe par le serveur, qui
// lance `agenticos fournisseur` ; l'écran relit ensuite GET /api/actions.

import * as Dialog from '@radix-ui/react-dialog';
import { Fragment, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { plural } from '../format.ts';
import { decideProvider, providerGroups, providerSummary, splitProviderPath } from '../providersApi.ts';
import type { ProviderActionSummary, ProviderDecision, ProviderStatus } from '../providersApi.ts';
import { prettyTool } from '../runLive.ts';
import { Panel, Slot } from './Hud.tsx';
import { StatusGlyph } from './StatusGlyph.tsx';
import '../createSubject.css';

/** Chemin coupable à chaque séparateur : il se replie n'importe où sur un écran étroit. */
function Breakable({ text }: { text: string }) {
  const parts = text.split(/(?<=[\\/])/);
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 ? <wbr /> : null}
        </Fragment>
      ))}
    </>
  );
}

function ChevronIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M3 6.5h6l2 2.2h10V19H3z" />
    </svg>
  );
}

function LayersIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3.5 3 8.5l9 5 9-5z" />
      <path d="M3 13l9 5 9-5" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 7l10 10M17 7 7 17" />
    </svg>
  );
}

/** Outil d'une action : nom court, serveur MCP en retrait, nom complet au survol. */
function Tool({ name, ask = false }: { name: string; ask?: boolean }) {
  const { short, source } = prettyTool(name);
  return (
    <span className="prov-tool" data-kind={ask ? 'ask' : undefined} title={source ? name : undefined}>
      {source ? <span className="prov-tool__srv">{source}</span> : null}
      {short}
    </span>
  );
}

function ToolGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="prov-tgroup">
      <span className="prov-tgroup__k">{label}</span>
      <span className="prov-tgroup__v">{children}</span>
    </div>
  );
}

/** Ce qu'une action déclare : outils permis, outils sur demande, dossiers en plus ; les groupes vides se taisent. */
function ActionTools({ action }: { action: ProviderActionSummary }) {
  const none = action.allowedTools.length + action.proposableTools.length + action.addDirs.length === 0;
  return (
    <>
      {action.allowedTools.length > 0 ? (
        <ToolGroup label="Outils">
          {action.allowedTools.map((tool) => (
            <Tool key={tool} name={tool} />
          ))}
        </ToolGroup>
      ) : null}
      {action.proposableTools.length > 0 ? (
        <ToolGroup label="Sur demande">
          {action.proposableTools.map((tool) => (
            <Tool key={tool} name={tool} ask />
          ))}
        </ToolGroup>
      ) : null}
      {action.addDirs.length > 0 ? (
        <ToolGroup label="Dossier en plus">
          {action.addDirs.map((dir) => (
            <span className="prov-tool" data-kind="dir" key={dir}>
              <FolderIcon />
              <Breakable text={dir} />
            </span>
          ))}
        </ToolGroup>
      ) : null}
      {none ? <ToolGroup label="Outils">aucun</ToolGroup> : null}
    </>
  );
}

/** Manifeste illisible à l'aperçu (EBUSY sous OneDrive, YAML cassé) : rien à montrer, la raison du serveur en texte brut. */
const unreadable = (provider: ProviderStatus): boolean => provider.reason !== undefined;

function actionsCount(provider: ProviderStatus): ReactNode {
  if (unreadable(provider)) return 'actions inconnues';
  const n = provider.actions.length;
  if (n === 0) return 'aucune action';
  return (
    <>
      <b className="num">{n}</b> {n > 1 ? 'actions' : 'action'}
    </>
  );
}

interface CardProps {
  provider: ProviderStatus;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onRefuse: () => void;
  onAccept: () => void;
}

/** Un fournisseur en attente : plaque, chemin du manifeste, résumé, gestes, puis ses actions une fois déplié. */
function ProviderCard({ provider, open, busy, onToggle, onRefuse, onAccept }: CardProps) {
  const actsId = useId();
  const path = splitProviderPath(provider.dir, provider.manifest);
  const sum = providerSummary(provider);
  const broken = unreadable(provider);
  const listed = !broken && provider.actions.length > 0;
  return (
    <li className="prov">
      <div className="prov__head">
        <h3 className="prov__name">{provider.name}</h3>
        <span className="prov__src">découvert</span>
        <span className="prov__count">{actionsCount(provider)}</span>
      </div>
      <div className="prov__body">
        <div className="prov__top">
          <div className="prov__where">
            <p className="prov__path">
              {path.head ? (
                <span className="prov__dir">
                  <Breakable text={path.head} />
                </span>
              ) : null}
              {path.leaf ? <span className="prov__leaf">{path.leaf}</span> : null}
              <span className="prov__dir">
                <Breakable text={path.tail} />
              </span>
            </p>
            {!broken && sum.tools + sum.ask + sum.dirs > 0 ? (
              <p className="prov__sum">
                {sum.tools > 0 ? (
                  <span>
                    <b className="num">{sum.tools}</b>
                    {sum.tools > 1 ? 'outils' : 'outil'}
                  </span>
                ) : null}
                {sum.ask > 0 ? (
                  <span>
                    <b className="num">{sum.ask}</b>sur demande
                  </span>
                ) : null}
                {sum.dirs > 0 ? (
                  <span>
                    <b className="num">{sum.dirs}</b>
                    {sum.dirs > 1 ? 'dossiers en plus' : 'dossier en plus'}
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>
          {broken ? null : (
            <div className="prov__do">
              {listed ? (
                <button type="button" className="btn btn--ghost btn--sm prov__more" aria-expanded={open} aria-controls={actsId} onClick={onToggle}>
                  {open ? 'Masquer le détail' : 'Voir ce qu’il déclare'}
                  <ChevronIcon />
                </button>
              ) : null}
              <button type="button" className="btn prov__grow" disabled={busy} onClick={onRefuse}>
                Refuser
              </button>
              <button type="button" className="btn btn--primary prov__grow" disabled={busy} onClick={onAccept}>
                Accepter…
              </button>
            </div>
          )}
        </div>

        {broken ? (
          <>
            <p className="prov__note" data-tone="partiel">
              <StatusGlyph status="PARTIEL" />
              <span>
                <b>Manifeste illisible pour l’instant.</b> Rien à montrer tant qu’il n’est pas lu ; la carte se met à jour seule. Accepté quand même,
                il chargera tel qu’il sera, et une erreur s’affichera plus bas s’il reste cassé.
                <span className="prov__reason">
                  <Breakable text={provider.reason ?? ''} />
                </span>
              </span>
            </p>
            <div className="prov__do">
              <button type="button" className="btn prov__grow" disabled={busy} onClick={onRefuse}>
                Refuser
              </button>
              <button type="button" className="btn prov__grow" disabled={busy} onClick={onAccept}>
                Accepter quand même…
              </button>
            </div>
          </>
        ) : null}

        {provider.includesNotRead ? (
          <p className="prov__note">
            <LayersIcon />
            <span>
              <b>Il inclut d’autres manifestes.</b> Ils ne seront lus qu’après ton accord : il peut déclarer plus d’actions et d’outils que ceux listés ici.
            </span>
          </p>
        ) : null}

        {listed ? (
          <div id={actsId} hidden={!open}>
            <ul className="prov__acts">
              {provider.actions.map((action) => (
                <li className="prov-act" key={action.id}>
                  <Slot empty size={28} />
                  <p className="prov-act__label">
                    {action.label}
                    <span className="prov-act__id">{action.id}</span>
                  </p>
                  <div className="prov-act__tools">
                    <ActionTools action={action} />
                  </div>
                </li>
              ))}
            </ul>
            <p className="prov__legend">
              Outils : permis à chaque run. <span className="prov-tool" data-kind="ask">Sur demande</span> : seulement après ton « Autoriser et
              continuer ». Nom complet d’un outil au survol.
            </p>
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** Raison d'une copie écartée : la phrase du serveur, le dossier retenu en chasse fixe. */
function RuledOutReason({ reason }: { reason: string }) {
  const text = reason.charAt(0).toUpperCase() + reason.slice(1);
  const match = /^(.*? de )([A-Za-z]:[\\/].*|\/.*)$/.exec(text);
  return (
    <span className="provs-quiet__why">
      {match ? (
        <>
          {match[1]}
          <span className="provs-quiet__path">
            <Breakable text={match[2]!} />
          </span>
        </>
      ) : (
        text
      )}
      . Ses actions ne chargent pas.
    </span>
  );
}

interface QuietProps {
  refused: ProviderStatus[];
  ruledOut: ProviderStatus[];
  /** Bande seule (rien en attente) : libellés longs, puisque le titre de l'encart n'est plus là. */
  alone: boolean;
  busy: boolean;
  onAccept: (provider: ProviderStatus) => void;
  onRefuse: (provider: ProviderStatus) => void;
}

/** Ligne discrète : refusés (« Accepter… » les reprend) et copies écartées (« Refuser » les fait taire, D402). */
function QuietList({ refused, ruledOut, alone, busy, onAccept, onRefuse }: QuietProps) {
  return (
    <ul className="provs-quiet" aria-label="Fournisseurs refusés et écartés">
      {refused.map((provider) => (
        <li className="provs-quiet__row" key={`r:${provider.dir}`}>
          <span className="provs-quiet__k">{alone ? 'Fournisseur refusé' : 'Refusé'}</span>
          <span className="provs-quiet__name">{provider.name}</span>
          <span className="provs-quiet__path">
            <Breakable text={provider.dir} />
          </span>
          <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => onAccept(provider)}>
            Accepter…
          </button>
        </li>
      ))}
      {ruledOut.map((provider) => (
        <li className="provs-quiet__row" key={`e:${provider.dir}`}>
          <span className="provs-quiet__k">{alone ? 'Fournisseur écarté' : 'Écarté'}</span>
          <span className="provs-quiet__name">{provider.name}</span>
          <span className="provs-quiet__path">
            <Breakable text={provider.dir} />
          </span>
          <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => onRefuse(provider)}>
            Refuser
          </button>
          {provider.reason ? <RuledOutReason reason={provider.reason} /> : null}
        </li>
      ))}
    </ul>
  );
}

function AcceptDialog({ provider, busy, error, onCancel, onConfirm }: {
  provider: ProviderStatus | null;
  busy: boolean;
  /** Échec du dernier « J'accepte » : affiché dans le dialogue, que la surcouche modale ne cache pas. */
  error: string | null;
  onCancel: () => void;
  onConfirm: (provider: ProviderStatus) => void;
}) {
  // Le dernier fournisseur montré reste dans le dialogue pendant l'animation de fermeture.
  const [shown, setShown] = useState<ProviderStatus | null>(provider);
  if (provider !== null && provider !== shown) setShown(provider);
  const current = provider ?? shown;
  const n = current?.actions.length ?? 0;
  const broken = current !== null && unreadable(current);
  return (
    <Dialog.Root open={provider !== null} onOpenChange={(open) => { if (!open) onCancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="sdlg-scrim" />
        <Dialog.Content className="sdlg provdlg">
          <div className="provdlg__body">
            <Dialog.Title className="sdlg__title">Accepter {current?.name}</Dialog.Title>
            <p className="provdlg__path">
              <Breakable text={current?.dir ?? ''} />
            </p>
            <Dialog.Description className="provdlg__lede">
              {broken ? (
                <>Son manifeste n’a pas pu être lu : ses actions entreront au registre telles qu’il les déclarera, et une erreur s’affichera s’il reste cassé.</>
              ) : n === 0 ? (
                <>Il ne déclare encore aucune action. Celles qu’il ajoutera entreront au registre sans autre accord.</>
              ) : (
                <>
                  {n > 1 ? `Ses ${n} actions entrent` : 'Son action entre'} au registre : ici, dans la palette, pour{' '}
                  <span className="mono">agenticos run</span> et pour les tâches planifiées.
                </>
              )}
            </Dialog.Description>
            {!broken && n > 0 ? (
              <ul className="provdlg__acts">
                {current?.actions.map((action) => (
                  <li className="provdlg__act" key={action.id}>
                    <p className="prov-act__label">{action.label}</p>
                    <ActionTools action={action} />
                  </li>
                ))}
              </ul>
            ) : null}
            <ul className="provdlg__list">
              <li>
                <strong>Outils</strong> : chaque run de ces actions s’en sert sans te demander.
              </li>
              <li>
                <strong>Sur demande</strong> : rien ne part sans ton « Autoriser et continuer ».
              </li>
              {current?.includesNotRead ? <li>Il inclut d’autres manifestes : leurs actions et leurs outils ne seront lus qu’après ton accord.</li> : null}
              <li>
                L’accord vaut pour {current?.name} dans ce dossier. S’il ajoute plus tard des actions ou des outils, <strong>rien ne te sera redemandé</strong>.
              </li>
              <li>
                Pour revenir dessus : « Ne plus charger » en tête de ses actions (filtre par fournisseur), ou{' '}
                <span className="mono">agenticos fournisseur refuser</span>.
              </li>
            </ul>
            {error ? (
              <p className="provs__err" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <div className="provdlg__foot">
            <Dialog.Close asChild>
              <button type="button" className="btn">
                Annuler
              </button>
            </Dialog.Close>
            <button type="button" className="btn btn--primary" disabled={busy || provider === null} onClick={() => provider !== null && onConfirm(provider)}>
              <CheckIcon />
              J’accepte {current?.name}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const clock = (at: Date): string => at.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

interface Props {
  /** `providers` de GET /api/actions, non relu : `providerGroups` le garde. */
  providers: unknown;
  onChanged: () => void;
}

/**
 * Encart des fournisseurs découverts. Rien en attente mais des refusés ou des écartés : une bande d'une ligne, sans titre
 * ni compteur. Rien du tout : l'encart ne rend rien.
 */
export function ProvidersPending({ providers, onChanged }: Props) {
  const titleId = useId();
  const { pending, refused, ruledOut } = providerGroups(providers);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<ProviderStatus | null>(null);
  const [trace, setTrace] = useState<{ name: string; at: Date } | null>(null);
  // Dépliés : le premier en attente qui a des actions à montrer l'est d'office, tant qu'Arnaud n'a pas touché à sa carte.
  const [opened, setOpened] = useState<Record<string, boolean>>({});

  if (pending.length + refused.length + ruledOut.length === 0) return null;
  const firstListed = pending.find((provider) => !unreadable(provider) && provider.actions.length > 0)?.dir;

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onChanged();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const decide = (provider: ProviderStatus, decision: ProviderDecision) => act(() => decideProvider(provider.dir, decision));
  const refuse = async (provider: ProviderStatus) => {
    if (await decide(provider, 'refuser')) setTrace({ name: provider.name, at: new Date() });
  };
  const askAccept = (provider: ProviderStatus) => {
    setError(null);
    setAccepting(provider);
  };

  const quiet =
    refused.length + ruledOut.length > 0 ? (
      <QuietList refused={refused} ruledOut={ruledOut} alone={pending.length === 0} busy={busy} onAccept={askAccept} onRefuse={(p) => void refuse(p)} />
    ) : null;
  const inlineError =
    error && accepting === null ? (
      <p className="provs__err" role="alert">
        {error}
      </p>
    ) : null;
  const dialog = (
    <AcceptDialog
      provider={accepting}
      busy={busy}
      error={accepting !== null ? error : null}
      onCancel={() => {
        setAccepting(null);
        setError(null);
      }}
      onConfirm={async (provider) => {
        if (await decide(provider, 'accepter')) {
          setAccepting(null);
          setTrace(null);
        }
      }}
    />
  );

  if (pending.length === 0) {
    return (
      <section className="provs-band" aria-label="Fournisseurs refusés et écartés">
        {quiet}
        {inlineError}
        {dialog}
      </section>
    );
  }

  return (
    <Panel tick="accent" className="provs" aria-labelledby={titleId}>
      <header className="zone-head">
        <h2 className="zone-head__title" id={titleId}>
          Fournisseurs à accepter
          <span className="provs__n">
            <b className="num">{pending.length}</b> en attente
          </span>
        </h2>
      </header>
      <p className="provs__lead">
        Trouvés à côté du code. Tant que tu ne les acceptes pas, leurs actions n’existent pas : ni ici, ni dans la palette, ni pour une tâche planifiée.
      </p>
      {trace ? (
        <p className="provs__trace" role="status">
          <CrossIcon />
          <span>
            <b>{trace.name} refusé</b> à {clock(trace.at)}. Ses actions restent absentes. Il est dans la liste des refusés, en bas.
          </span>
        </p>
      ) : null}
      {inlineError}
      <ul className="provs__list">
        {pending.map((provider) => (
          <ProviderCard
            key={provider.dir}
            provider={provider}
            open={opened[provider.dir] ?? provider.dir === firstListed}
            busy={busy}
            onToggle={() => setOpened((current) => ({ ...current, [provider.dir]: !(current[provider.dir] ?? provider.dir === firstListed) }))}
            onRefuse={() => void refuse(provider)}
            onAccept={() => askAccept(provider)}
          />
        ))}
      </ul>
      {quiet}
      {dialog}
    </Panel>
  );
}

interface UnloadProps {
  /** Fournisseur découvert accepté et chargé dont les actions sont à l'écran (filtre par fournisseur). */
  provider: ProviderStatus;
  /** Actions de ce fournisseur au registre. */
  count: number;
  onChanged: () => void;
}

/**
 * Tête du groupe d'actions d'un fournisseur découvert accepté (D401) : « Ne plus charger » le refuse, après une
 * confirmation légère sur place, puisque le geste retire ses actions. « Accepter… », dans l'encart, le reprend.
 */
export function ProviderUnload({ provider, count, onChanged }: UnloadProps) {
  const titleId = useId();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unload = async () => {
    setBusy(true);
    setError(null);
    try {
      await decideProvider(provider.dir, 'refuser');
      setConfirm(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="provhead" aria-labelledby={titleId}>
      <div className="bay__head provhead__plate">
        <h3 className="bay__title" id={titleId}>
          {provider.name}
        </h3>
        <span className="bay__meta">découvert, accepté · {plural(count, 'action', 'actions')}</span>
        <button type="button" className="btn btn--sm provhead__off" aria-expanded={confirm} disabled={busy} onClick={() => setConfirm(!confirm)}>
          Ne plus charger
        </button>
      </div>
      {confirm ? (
        <div className="provhead__confirm" role="group" aria-label={`Confirmer : ne plus charger ${provider.name}`}>
          <p>
            {count > 1 ? `Ses ${count} actions quittent` : count === 1 ? 'Son action quitte' : 'Il quitte'} le registre : ici, dans la palette, pour{' '}
            <span className="mono">agenticos run</span> et pour les tâches planifiées. « Accepter… », dans la ligne des refusés, le reprend.
          </p>
          <div className="provhead__foot">
            <button type="button" className="btn btn--sm" onClick={() => setConfirm(false)}>
              Annuler
            </button>
            <button type="button" className="btn btn--sm btn--primary" disabled={busy} onClick={() => void unload()}>
              Ne plus charger {provider.name}
            </button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="provs__err" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
