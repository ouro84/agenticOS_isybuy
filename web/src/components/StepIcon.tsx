import type { StepKind } from '../api.ts';

/** Une forme par nature d'étape, tracée au même trait que les autres icônes (`.icon`). */
const SHAPES: Record<StepKind, string[]> = {
  init: ['M7 4.5v11l9-5.5z'],
  tool: ['M5 7l4 3-4 3', 'M11 14h4'],
  text: ['M4 5.5h12v8H9.5L6 16.5v-3H4z'],
  denied: ['M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z', 'M5.4 14.6l9.2-9.2'],
  end: ['M5 17V3.5', 'M5 4.5h9l-2 3.2 2 3.2H5'],
  line: ['M4 6h12', 'M4 10h8', 'M4 14h10'],
  result: ['M6 4v7h8', 'M11 8l3 3-3 3'],
};

export function StepIcon({ kind }: { kind: StepKind }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      {(SHAPES[kind] ?? SHAPES.line).map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
