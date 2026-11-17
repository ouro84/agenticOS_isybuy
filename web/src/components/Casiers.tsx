import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { InboxGroup, InboxItem, RunStatus, RunSummary } from '../api.ts';
import { groupLabel } from '../format.ts';
import { StatusGlyph } from './StatusGlyph.tsx';

/** Ordre de la loge (R26) : En cours s'il y en a, puis les quatre groupes de la boîte, toujours présents. */
export const CASIER_GROUPS: readonly InboxGroup[] = ['a-valider', 'echecs', 'partiels', 'ok'];

/** Forme du glyphe de chaque casier : celle du statut le plus parlant du groupe. */
const GROUP_GLYPH: Record<InboxGroup, RunStatus> = {
  'a-valider': 'A_VALIDER',
  echecs: 'PANNE',
  partiels: 'PARTIEL',
  ok: 'OK',
};

export const RUNNING_ANCHOR = 'band-title';
export const groupAnchor = (group: InboxGroup): string => `group-${group}`;

const NEW_SINCE_VISIT = 'Nouveau depuis votre dernier passage';

/** Instant d'arrivée d'un CR dans la boîte : sa fin, à défaut sa création. */
export const arrivedAt = (run: RunSummary): number => Date.parse(run.endedAt ?? run.createdAt);

/**
 * Lampe laiton (disque de 8 px). `ignite` est lu au montage seulement : une lampe qui s'allume sous les yeux joue
 * « allumer » une fois (fondu, puis un anneau qui s'étend et s'éteint) ; une lampe déjà allumée au chargement, non.
 */
export function Lamp({ ignite = false, label }: { ignite?: boolean; label?: string }) {
  const [play] = useState(ignite);
  return (
    <span
      className="lamp"
      data-ignite={play ? '' : undefined}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={label}
    />
  );
}

/**
 * Défile jusqu'au titre d'un groupe (doux, ou instantané en mouvement réduit), sous le bandeau collant, puis y pose
 * le focus sans faire défiler une seconde fois.
 */
export function goToAnchor(id: string): boolean {
  const target = document.getElementById(id);
  if (!target) return false;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const header = document.querySelector('.topbar')?.getBoundingClientRect().height ?? 0;
  const gap = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const top = target.getBoundingClientRect().top + window.scrollY - header - gap;
  window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
  return true;
}

interface CasierProps {
  kind: InboxGroup | 'en-cours';
  label: string;
  glyph: RunStatus;
  count: number;
  /** Libellé du pli le plus récent du casier. */
  latest: string | null;
  /** Le casier a reçu un CR depuis la dernière ouverture de la Boîte. */
  lit: boolean;
  /** La boîte était déjà affichée quand la lampe s'est allumée. */
  live: boolean;
  anchor: string;
}

function Casier({ kind, label, glyph, count, latest, lit, live, anchor }: CasierProps) {
  const empty = count === 0;
  const content = (
    <>
      <span className="casier__head">
        <span className="casier__label label">
          <StatusGlyph status={glyph} still />
          {label}
        </span>
        {lit ? <Lamp ignite={live} label={NEW_SINCE_VISIT} /> : null}
      </span>
      <span className="casier__count num">{count}</span>
      <span className="casier__latest">{latest ?? (kind === 'en-cours' ? '' : 'Rien en attente')}</span>
    </>
  );

  // Un casier vide reste à sa place, mais ne mène nulle part : ce n'est pas un lien.
  if (empty) {
    return (
      <li className="casier" data-group={kind} data-empty="true">
        {content}
      </li>
    );
  }
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (goToAnchor(anchor)) event.preventDefault();
  };
  return (
    <li className="casier" data-group={kind} data-lit={lit ? 'true' : undefined}>
      <a className="casier__link" href={`#${anchor}`} onClick={onClick}>
        {content}
      </a>
    </li>
  );
}

interface CasiersProps {
  items: InboxItem[] | null;
  /** Runs EN_COURS (actifs et en file), même source que la bande En cours. */
  running: RunSummary[];
  /** Dernière ouverture de la Boîte avant celle-ci (ms), null à la toute première. */
  visit: number | null;
}

/**
 * Tableau des casiers (DESIGN.md, la signature de la loge) : un casier par groupe, son chiffre, le pli le plus récent,
 * et la lampe laiton s'il a reçu du nouveau depuis le dernier passage. Les chiffres changent sans décompte ; seul le
 * casier concerné joue « allumer ».
 */
export function Casiers({ items, running, visit }: CasiersProps) {
  const ready = useRef(false);
  useEffect(() => {
    if (items !== null) ready.current = true;
  }, [items]);
  const live = ready.current;

  const casiers: CasierProps[] = [];
  if (running.length > 0) {
    const active = running.filter((run) => !run.queued);
    casiers.push({
      kind: 'en-cours',
      label: 'En cours',
      glyph: 'EN_COURS',
      count: running.length,
      latest: (active[0] ?? running[0]).label,
      lit: false,
      live,
      anchor: RUNNING_ANCHOR,
    });
  }
  for (const group of CASIER_GROUPS) {
    const inGroup = (items ?? []).filter((item) => item.group === group);
    const lit = visit !== null && inGroup.some((item) => item.readAt === null && arrivedAt(item) > visit);
    casiers.push({
      kind: group,
      label: groupLabel(group),
      glyph: GROUP_GLYPH[group],
      count: inGroup.length,
      latest: inGroup[0]?.label ?? null,
      lit,
      live,
      anchor: groupAnchor(group),
    });
  }

  return (
    <nav className="casiers" aria-label="Casiers de la boîte">
      <ul className="casiers__list" data-count={casiers.length}>
        {casiers.map((casier) => (
          <Casier key={casier.kind} {...casier} />
        ))}
      </ul>
    </nav>
  );
}
