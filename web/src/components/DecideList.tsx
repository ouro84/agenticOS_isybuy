// Liste de la file « À décider » (#41) : un groupe par nature dans l'ordre de DECIDE_ORDER, une case par groupe et par ligne.
// Un élément décidé se replie et s'efface en 200 ms (hauteur et opacité, ease-out, sans rebond) et les suivants remontent ;
// en mouvement réduit le repli est instantané. Sous 820 px, le corps de l'élément ouvert se déplie sous sa ligne.

import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'motion/react';
import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import type { DecideItem } from '../decideApi.ts';
import { checkState, echeanceLabel, lateDays, localDayOf } from '../decideView.ts';
import type { DecideGroup } from '../decideView.ts';
import { DecideRow } from './DecideItem.tsx';

const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;
const FOLD_S = 0.2;

interface ListProps {
  groups: readonly DecideGroup[];
  checked: ReadonlySet<string>;
  onCheckItem: (item: DecideItem, checked: boolean) => void;
  onToggleGroup: (items: readonly DecideItem[]) => void;
  /** Run affiché de l'élément ouvert. */
  openId: string | null;
  /** Deux volets : le corps vit dans le volet de droite, la liste n'en déplie aucun. */
  wide: boolean;
  onToggle: (item: DecideItem) => void;
  renderBody: (item: DecideItem) => ReactNode;
  now: number;
  oubliJours: number;
  /** Éléments d'un lot en cours d'envoi : inertes jusqu'à leur résultat. */
  busy: ReadonlySet<string>;
}

function GroupCheckbox({ group, checked, onToggle }: { group: DecideGroup; checked: ReadonlySet<string>; onToggle: () => void }) {
  const state = checkState(group.items, checked);
  return (
    <label className="dbox__wrap">
      <input
        type="checkbox"
        className="dbox"
        checked={state === 'all'}
        ref={(el) => {
          if (el) el.indeterminate = state === 'some';
        }}
        onChange={onToggle}
        aria-label={`Sélectionner : ${group.title.toLowerCase()} (${group.items.length})`}
      />
    </label>
  );
}

/**
 * Rendu dans la ligne : dès que l'élément sort (décidé, masqué), la ligne devient inerte pendant son repli. Si la ligne revient
 * avant la fin du repli (la file relue la contient encore), l'attribut posé ici est retiré, sauf si la ligne est busy (lot en cours).
 */
function InertWhenLeaving({ busy }: { busy: boolean }) {
  const present = useIsPresent();
  const anchor = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const row = anchor.current?.closest('li');
    if (!row) return;
    if (!present) row.setAttribute('inert', '');
    else row.toggleAttribute('inert', busy);
  }, [present, busy]);
  return <span ref={anchor} hidden />;
}

export function DecideList({ groups, checked, onCheckItem, onToggleGroup, openId, wide, onToggle, renderBody, now, oubliJours, busy }: ListProps) {
  const reduce = useReducedMotion() === true;
  const uid = useId();
  const today = localDayOf(new Date(now));
  const fold = reduce ? { duration: 0 } : { duration: FOLD_S, ease: EASE_OUT };
  return (
    <section className="panel dq" data-tick="A_VALIDER" aria-label="File à décider">
      {groups.map((group) => {
        const titleId = `${uid}-${group.kind}`;
        return (
          <section className="dgroup" key={group.kind} data-tick={group.kind === 'question' || group.kind === 'proposition' ? 'A_VALIDER' : 'accent'} aria-labelledby={titleId}>
            <h2 className="dgroup__head">
              <GroupCheckbox group={group} checked={checked} onToggle={() => onToggleGroup(group.items)} />
              <span className="dgroup__title" id={titleId}>
                {group.title}
              </span>
              <b className="dgroup__count num">{group.items.length}</b>
            </h2>
            <ul className="dgroup__rows" role="list">
              <AnimatePresence initial={false}>
                {group.items.map((item) => {
                  const id = item.run.id;
                  const open = openId === id;
                  const late = lateDays(item, now, oubliJours);
                  const bodyId = wide ? 'decide-pane' : `${uid}-body-${id}`;
                  const controls = wide || open ? bodyId : undefined;
                  return (
                    <motion.li
                      key={id}
                      className="ditem"
                      data-late={late !== null ? '' : undefined}
                      data-past={echeanceLabel(item.echeance, today)?.when === 'past' ? '' : undefined}
                      data-open={open ? '' : undefined}
                      exit={{ height: 0, opacity: 0, marginBottom: -6, overflow: 'hidden' }}
                      transition={fold}
                      inert={busy.has(id)}
                    >
                      <InertWhenLeaving busy={busy.has(id)} />
                      <DecideRow
                        item={item}
                        checked={checked.has(id)}
                        onCheck={(value) => onCheckItem(item, value)}
                        open={open}
                        onToggle={() => onToggle(item)}
                        controls={controls}
                        late={late}
                        now={now}
                      />
                      <AnimatePresence initial={false}>
                        {open && !wide ? (
                          <motion.div
                            key="body"
                            id={bodyId}
                            initial={{ height: 0, opacity: 0, overflow: 'hidden' }}
                            animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }}
                            exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                            transition={fold}
                          >
                            <div className="dbody">{renderBody(item)}</div>
                          </motion.div>
                        ) : null}
                      </AnimatePresence>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          </section>
        );
      })}
    </section>
  );
}
