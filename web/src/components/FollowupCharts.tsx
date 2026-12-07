// Graphes du suivi post-livraison (#159, ADR-0057) : SVG maison rendus à la largeur réelle de leur conteneur (viewBox en
// pixels réels : le texte ne change jamais d'échelle), carte de chaleur, mini-courbes, ligne de lecture et tableaux.
// Toute la géométrie vient de followupModel.ts ; ces composants ne calculent aucun chiffre affiché.

import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react';
import {
  COLS, MEP_COL, NARROW_PX, axisCols, axisStep, colAtX, colX, dayLabel, fmtNum, heatLevel, linePaths, marginsFor, niceAxis, readoutOf, rowLabel, sparkOf, startCol, stepCol, tickText,
} from '../followupModel.ts';
import type { GestureRow, Slot, Week } from '../followupModel.ts';

/** Largeur du conteneur, mesurée et suivie (ResizeObserver) ; 0 avant la première mesure. */
export function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = (): void => setWidth(Math.round(el.getBoundingClientRect().width));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

// --- Ligne de lecture --------------------------------------------------------------------------------------------

/** Ligne fixe sous un graphe : la semaine pointée, ses valeurs. `live` : annoncée aux lecteurs d'écran (un seul graphe à la fois). */
export function Readout({ slots, cur, last, live }: { slots: readonly Slot[]; cur: number | null; last: number; live: boolean }) {
  const readout = readoutOf(cur === null ? null : (slots[cur] ?? null), last);
  return (
    <div className="fu-read" aria-live={live ? 'polite' : 'off'} data-idle={cur === null ? '' : undefined}>
      {readout.head ? <span className="fu-read__week">{readout.head}</span> : null}
      {readout.parts.map((part) => (
        <span key={`${part.strong ?? ''}${part.text}`}>
          {part.strong ? <b>{part.strong}</b> : null}
          {part.text}
        </span>
      ))}
    </div>
  );
}

// --- Tableau accessible ------------------------------------------------------------------------------------------

export interface TableColumn {
  head: string;
  cell: (week: Week) => string;
}

/** « Voir les chiffres » : les valeurs du graphe, une ligne par semaine relevée (référence comprise). */
export function ChartTable({ slots, columns, caption }: { slots: readonly Slot[]; columns: readonly TableColumn[]; caption: string }) {
  const rows = slots.filter((slot) => slot.week);
  return (
    <details className="fu-table">
      <summary>Voir les chiffres</summary>
      <div className="fu-scroll" tabIndex={0} role="region" aria-label={caption}>
        <table>
          <caption className="visually-hidden">{caption}</caption>
          <thead>
            <tr>
              <th scope="col">Semaine</th>
              {columns.map((column) => (
                <th scope="col" key={column.head}>
                  {column.head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((slot) => (
              <tr key={slot.col}>
                <th scope="row">{rowLabel(slot)}</th>
                {slot.week ? columns.map((column) => <td key={column.head}>{column.cell(slot.week as Week)}</td>) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// --- Légende -----------------------------------------------------------------------------------------------------

export type LegendKind = 'sessions' | 'users' | 'refband' | 'mep' | 'other' | 'refline';

function LegendGlyph({ kind }: { kind: LegendKind }) {
  return (
    <svg viewBox="0 0 26 12" aria-hidden="true" focusable="false" className="fu-lg" data-kind={kind}>
      {kind === 'refband' ? <rect x="1" y="0" width="24" height="12" /> : kind === 'mep' ? <path d="M13 0v12" /> : kind === 'other' ? <path d="M13 0l6 6-6 6-6-6z" /> : <path d="M1 6h24" />}
    </svg>
  );
}

export interface LegendItem {
  kind: LegendKind;
  label: string;
}

export function Legend({ items }: { items: readonly LegendItem[] }) {
  return (
    <ul className="fu-legend">
      {items.map((item) => (
        <li key={item.kind}>
          <LegendGlyph kind={item.kind} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

// --- Graphe temporel ---------------------------------------------------------------------------------------------

export interface ChartSeries {
  key: string;
  /** `a` : trait plein, encre ; `b` : pointillé, encre atténuée. */
  tone: 'a' | 'b';
  /** Valeurs des 21 colonnes (null : semaine absente ou masquée). */
  values: (number | null)[];
}

export interface TimeChartProps {
  label: string;
  slots: readonly Slot[];
  series: readonly ChartSeries[];
  /** Moyenne de référence tracée en tirets ; null : pas de ligne. */
  refMean: number | null;
  /** Texte de la moyenne de référence (« moyenne de référence 310 ») ; sur un écran étroit, il passe dans la légende. */
  refText: string | null;
  /** Colonnes des jalons « autre livraison ». */
  others: readonly { col: number; nom: string }[];
  mepText: string;
  legend: readonly LegendItem[];
  /** Légende toujours visible ; sinon seulement sur un écran étroit, avec la moyenne de référence. */
  legendAlways: boolean;
  height: number;
  /** Unité des graduations : « % » pour une part (précision suivant le pas), null pour un compte (pas entier). */
  tickUnit: '%' | null;
  cur: number | null;
  onCursor: (col: number | null) => void;
}

/** Courbe sur 21 colonnes : bande de référence, ligne de MEP, jalons, pointage souris et flèches (le curseur est partagé par l'écran). */
export function TimeChart(props: TimeChartProps) {
  const { label, slots, series, refMean, refText, others, mepText, legend, legendAlways, height, tickUnit, cur, onCursor } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const width = useWidth(wrap);
  const focused = useRef(false);
  const narrow = width > 0 && width < NARROW_PX;

  const items = narrow && refMean !== null && refText ? [...legend, { kind: 'refline' as const, label: refText }] : legend;
  const showLegend = items.length > 0 && (legendAlways || narrow);

  const body = width > 0 ? (() => {
    const m = marginsFor(width);
    const x = (col: number): number => colX(col, width, m);
    const peak = Math.max(0, refMean ?? 0, ...series.flatMap((s) => s.values.map((v) => v ?? 0)));
    const axis = niceAxis(peak * 1.05, 5, tickUnit === null ? 1 : 0);
    const y = (v: number): number => m.top + (height - m.top - m.bottom) * (1 - v / axis.max);
    const step = axisStep(width);
    const left = x(0) - 6;
    const bandRight = x(MEP_COL - 1) + 6;
    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        role="img"
        tabIndex={0}
        aria-label={label}
        className="fu-svg"
        onFocus={() => {
          focused.current = true;
          onCursor(cur ?? startCol(slots));
        }}
        onBlur={() => {
          focused.current = false;
          onCursor(null);
        }}
        onPointerMove={(event) => onCursor(pointerCol(event, width, m.left, m.right) ?? cur)}
        onPointerDown={(event) => onCursor(pointerCol(event, width, m.left, m.right) ?? cur)}
        onPointerLeave={(event) => {
          if (!focused.current && event.pointerType === 'mouse') onCursor(null);
        }}
        onKeyDown={(event) => onArrow(event, cur, startCol(slots), onCursor)}
      >
        <g className="fu-grid">
          {axis.ticks.map((t) => (
            <line key={t} x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        <rect className="fu-refband" x={left} width={bandRight - left} y={m.top} height={height - m.top - m.bottom} />
        <line className="fu-mepline" x1={x(MEP_COL)} x2={x(MEP_COL)} y1={m.top} y2={height - m.bottom} />
        {others.map((o) => (
          <g key={`${o.col}-${o.nom}`}>
            <line className="fu-otherline" x1={x(o.col)} x2={x(o.col)} y1={m.top} y2={height - m.bottom} />
            <path className="fu-other" d={`M${x(o.col)} ${height - m.bottom - 14} l7 7 -7 7 -7 -7z`} />
          </g>
        ))}
        <g className="fu-ax">
          {axis.ticks.map((t) => (
            <text key={t} x={m.left - 8} y={y(t) + 4} textAnchor="end">
              {tickText(t, axis.step, tickUnit)}
            </text>
          ))}
          {axisCols(step).map((col) => {
            const slot = slots[col];
            return slot ? (
              <text key={col} x={x(col)} y={height - 12} textAnchor="middle">
                {dayLabel(slot.debut)}
              </text>
            ) : null;
          })}
          <text className="fu-ax__mep" x={x(MEP_COL)} y={m.top - 6} textAnchor="middle">
            {mepText}
          </text>
        </g>
        {refMean !== null ? (
          <g>
            <line className="fu-refline" x1={x(0)} x2={x(COLS - 1)} y1={y(refMean)} y2={y(refMean)} />
            {!narrow && refText ? (
              <text className="fu-reftext" x={x(COLS - 1)} y={y(refMean) - 7} textAnchor="end">
                {refText}
              </text>
            ) : null}
          </g>
        ) : null}
        {series.map((s) => {
          const { paths, points } = linePaths(s.values, x, y);
          const lastPoint = points[points.length - 1];
          const lastIsPost = lastPoint !== undefined && lastPoint.col > MEP_COL;
          return (
            <g key={s.key}>
              {paths.map((d) => (
                <path key={d} className={`fu-ser fu-ser--${s.tone}`} d={d} />
              ))}
              {lastIsPost && lastPoint.col < COLS - 1 ? <path className="fu-ser fu-ser--future" d={`M${lastPoint.x} ${lastPoint.y} L${x(COLS - 1)} ${lastPoint.y}`} /> : null}
              {points.map((p) => {
                const isLast = lastIsPost && p === lastPoint && s.tone === 'a';
                return <circle key={p.col} className={isLast ? 'fu-dot--last' : `fu-dot--${s.tone}`} cx={p.x} cy={p.y} r={isLast ? 5.5 : s.tone === 'a' ? 3.2 : 3} />;
              })}
            </g>
          );
        })}
        {cur !== null && cur !== MEP_COL ? <line className="fu-cursor" x1={x(cur)} x2={x(cur)} y1={m.top} y2={height - m.bottom} /> : null}
      </svg>
    );
  })() : null;

  return (
    <>
      {showLegend ? <Legend items={items} /> : null}
      <div className="fu-chart" ref={wrap} style={{ minHeight: height } as CSSProperties}>
        {body}
      </div>
    </>
  );
}

function pointerCol(event: ReactPointerEvent<SVGSVGElement>, width: number, left: number, right: number): number | null {
  const rect = event.currentTarget.getBoundingClientRect();
  if (rect.width <= 0) return null;
  return colAtX(((event.clientX - rect.left) * width) / rect.width, width, left, right);
}

function onArrow(event: KeyboardEvent<SVGSVGElement>, cur: number | null, start: number, onCursor: (col: number | null) => void): void {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    onCursor(stepCol(cur, event.key === 'ArrowRight' ? 1 : -1, start));
  } else if (event.key === 'Home') {
    event.preventDefault();
    onCursor(0);
  } else if (event.key === 'End') {
    event.preventDefault();
    onCursor(COLS - 1);
  }
}

// --- Carte de chaleur --------------------------------------------------------------------------------------------

/** Gestes × semaines : une rampe d'encre (jamais la sarcelle), colonne des noms collante, défilement horizontal interne. */
export function Heat({ rows, slots, max, label, cur, onCursor }: { rows: readonly GestureRow[]; slots: readonly Slot[]; max: number; label: string; cur: number | null; onCursor: (col: number | null) => void }) {
  const refSlots = slots.filter((s) => s.kind === 'ref');
  const postSlots = slots.filter((s) => s.kind === 'post');
  const cell = (row: GestureRow, slot: Slot): ReactNode => {
    const value = row.values[slot.col] ?? null;
    const level = heatLevel(value, max);
    const masked = row.masked[slot.col] === true;
    const title = masked ? `${row.nom}, ${rowLabel(slot)} : masqué (moins de 5 sessions)` : value === null ? `${rowLabel(slot)} : pas relevée ou geste absent` : `${row.nom}, ${rowLabel(slot)} : ${fmtNum(value)} sessions`;
    return (
      <span
        key={slot.col}
        className="fu-heat__cell"
        data-empty={level === null && !masked ? '' : undefined}
        data-masked={masked ? '' : undefined}
        data-cur={cur === slot.col ? '' : undefined}
        style={level === null ? undefined : ({ '--v': level.toFixed(3) } as CSSProperties)}
        title={title}
        onPointerEnter={() => onCursor(slot.col)}
      />
    );
  };
  return (
    <div className="fu-scroll" tabIndex={0} role="img" aria-label={label} onPointerLeave={() => onCursor(null)}>
      <div className="fu-heat" aria-hidden="true">
        <span />
        <span className="fu-heat__band" style={{ gridColumn: 'span 8' }}>
          Référence
        </span>
        <span />
        <span className="fu-heat__band" style={{ gridColumn: 'span 12' }}>
          Après la MEP
        </span>
        <span />
        {refSlots.map((slot, i) =>
          i % 2 === 0 ? (
            <span key={slot.col} className="fu-heat__head" style={{ gridColumn: 'span 2' }}>
              {dayLabel(slot.debut)}
            </span>
          ) : null,
        )}
        <span className="fu-heat__head" data-mep="" title="Semaine de la MEP, exclue">
          │
        </span>
        {postSlots.map((slot) => (
          <span key={slot.col} className="fu-heat__head">
            {`S${slot.k}`}
          </span>
        ))}
        {rows.map((row) => (
          <HeatRow key={row.nom} row={row} refSlots={refSlots} postSlots={postSlots} cell={cell} />
        ))}
      </div>
    </div>
  );
}

function HeatRow({ row, refSlots, postSlots, cell }: { row: GestureRow; refSlots: readonly Slot[]; postSlots: readonly Slot[]; cell: (row: GestureRow, slot: Slot) => ReactNode }) {
  return (
    <>
      <span className="fu-heat__name" title={row.nom}>
        <span className="fu-heat__text">{row.nom}</span>
        {row.spec ? <span className="fu-spec">spec</span> : null}
      </span>
      {refSlots.map((slot) => cell(row, slot))}
      <span className="fu-heat__gap" />
      {postSlots.map((slot) => cell(row, slot))}
    </>
  );
}

/** Échelle de la carte de chaleur : quatre crans de la rampe, 0 à la valeur maximale. */
export function HeatScale({ max }: { max: number }) {
  return (
    <span className="fu-heat-scale">
      0
      {[0, 25, 50, 78].map((p) => (
        <i key={p} style={{ background: `color-mix(in oklch, var(--color-text) ${p}%, var(--color-surface-hover))` }} />
      ))}
      {fmtNum(max)} sessions
    </span>
  );
}

// --- Mini-courbes ------------------------------------------------------------------------------------------------

/** Mini-courbe sans texte : bande de référence, ligne de MEP, courbe, point de la dernière semaine. `stretch` : s'étire à la largeur de la case. */
export function Spark({ values, width, height, stretch = false }: { values: readonly (number | null)[]; width: number; height: number; stretch?: boolean }) {
  const spark = sparkOf(values, width, height);
  return (
    <svg
      className="fu-spark"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio={stretch ? 'none' : undefined}
      width={stretch ? undefined : width}
      height={height}
      aria-hidden="true"
      focusable="false"
      data-stretch={stretch ? '' : undefined}
    >
      {spark.band ? <rect className="fu-refband" x={spark.band.x} y={0} width={spark.band.width} height={height} /> : null}
      {spark.mepX !== null ? <line className="fu-mepline fu-mepline--thin" x1={spark.mepX} x2={spark.mepX} y1={0} y2={height} /> : null}
      <path className="fu-ser fu-ser--a fu-ser--mini" d={spark.path} />
      {spark.last && !stretch ? <circle className="fu-dot--last" cx={spark.last.x} cy={spark.last.y} r={3.5} /> : null}
    </svg>
  );
}

