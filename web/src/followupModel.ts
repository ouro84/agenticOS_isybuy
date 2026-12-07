// Modèle du suivi post-livraison d'un sujet (#159, ADR-0057, R206 à R209) : types du contrat d'API, formatage des chiffres,
// ton des écarts, calendrier des 21 colonnes (8 semaines de référence, la semaine de MEP, 12 semaines suivies), géométrie
// des graphes. Fonctions pures, testées sous `node --test` (test/followup-model.test.ts) : aucun import d'API ni de DOM.
//
// Règle de fond : les écarts (pourcentages, points) viennent du serveur. Le front ne calcule que des positions de graphe,
// un ton (mieux, moins bien, comme d'habitude) déduit d'un écart déjà reçu, et des libellés.

const NBSP = ' ';
const MINUS = '−';

// --- Contrat d'API -----------------------------------------------------------------------------------------------

export type FollowupState = 'ouvert' | 'attente' | 'clos';
export type Verdict = 'succes' | 'mitige' | 'echec' | 'indetermine';
export type Trend = 'good' | 'bad' | 'flat' | 'none';

export interface WeekGesture {
  nom: string;
  /** `null` : geste masqué (moins de 5 sessions). */
  sessions: number | null;
}

export interface WeekQuality {
  erreurs: number;
  frustration: number;
  chargement_p75_ms: number;
}

/** Une semaine relevée : `debut` est le lundi (AAAA-MM-JJ). `null` : valeur masquée (moins de 5) ou absente. */
export interface Week {
  debut: string;
  sessions: number;
  utilisateurs: number | null;
  part: number | null;
  clients: number | null;
  gestes: WeekGesture[];
  qualite: WeekQuality | null;
}

export interface Fig {
  ref: number | null;
  depuisMep: number | null;
  pct: number | null;
  dernier: number | null;
  dernierVsRefPct: number | null;
  dernierVsPrecPct: number | null;
}

export interface FigPts {
  ref: number | null;
  depuisMep: number | null;
  ptsDepuisMep: number | null;
  dernier: number | null;
  dernierVsRefPts: number | null;
  dernierVsPrecPts: number | null;
}

export interface Q {
  ref: number | null;
  apres: number | null;
  pct: number | null;
}

export interface GestureGap {
  nom: string;
  spec: boolean;
  ref: number;
  apres: number;
  pct: number | null;
  nouveau: boolean;
  serie: (number | null)[];
}

export interface Ecarts {
  tendance: Trend;
  sessions: Fig;
  utilisateurs: Fig;
  part: FigPts;
  clients: { ref: number | null; dernier: number | null };
  qualite: { erreurs: Q; frustration: Q; chargement: Q } | null;
  gestes: GestureGap[];
}

export interface FollowupView {
  version: { id: string; nom: string; mep: string };
  etat: FollowupState;
  ouvertLe: string;
  perimetre: { pages: string[]; gestes: string[]; source: string | null } | null;
  reference: Week[];
  semaines: Week[];
  autresLivraisons: { nom: string; mep: string }[];
  resume: string | null;
  dernierReleve: string | null;
  runs: string[];
  attente: { texte: string; runId: string } | null;
  clotureDemandeeLe: string | null;
  bilan: { verdict: Verdict; texte: string; le: string; runId: string } | null;
  ecarts: Ecarts | null;
  closing: { runId: string; status: string } | null;
}

/** `GET /api/subjects/:id/suivi`. */
export interface FollowupResponse {
  subjectId: string;
  title: string;
  actionId: string | null;
  livraisons: FollowupView[];
  warnings: string[];
  unreadable: boolean;
}

/** Une ligne de l'encart de la fiche (`followup.livraisons` de `GET /api/subjects/:id`). */
export interface FollowupCardRow {
  versionId: string;
  nom: string;
  mep: string;
  etat: FollowupState;
  semaines: number;
  resume: string | null;
  dernierSessions: number | null;
  dernierVsRefPct: number | null;
  sparkline: (number | null)[];
  verdict: string | null;
  attenteRunId: string | null;
}

export interface FollowupCard {
  livraisons: FollowupCardRow[];
}

/** Pastille « Suivi · écart » d'une ligne de la liste des sujets (`followup` de `GET /api/subjects`, #131). */
export interface FollowupBadge {
  versionId: string;
  nom: string;
  etat: FollowupState;
  dernierVsRefPct: number | null;
}

/** Bloc `releves` de `GET /api/runs/:id` (R209). */
export interface RunReleves {
  enregistres: number;
  ecartes: number;
  avertissements: string[];
  bilans: number;
  suivis: { sujet: string; version: string; semaines: number; ouvert: boolean; bilan: boolean; attente: boolean }[];
}

export const TOTAL_WEEKS = 12;
export const REF_WEEKS = 8;
/** 8 semaines de référence, la semaine de MEP (exclue), 12 semaines suivies. */
export const COLS = REF_WEEKS + 1 + TOTAL_WEEKS;
export const MEP_COL = REF_WEEKS;

// --- Nombres et écarts ------------------------------------------------------------------------------------------

const numberFormats = new Map<number, Intl.NumberFormat>();
function formatter(decimals: number): Intl.NumberFormat {
  let f = numberFormats.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    numberFormats.set(decimals, f);
  }
  return f;
}

/** « 1 234 », « 3,9 » ; « — » sans valeur. */
export function fmtNum(value: number | null | undefined, decimals = 0): string {
  return value === null || value === undefined || !Number.isFinite(value) ? '—' : formatter(decimals).format(value);
}

/** « 3,9 % » avec espace insécable. */
export const fmtPercent = (value: number | null | undefined, decimals = 1): string => (value === null || value === undefined ? '—' : `${fmtNum(value, decimals)}${NBSP}%`);

/** Part d'écran (0 à 100) : une décimale, deux sous 1 % pour qu'une part de 0,03 % ne s'écrive pas « 0,0 % » (#131). */
export const shareDecimals = (value: number | null | undefined): number => (value !== null && value !== undefined && value !== 0 && Math.abs(value) < 1 ? 2 : 1);
export const shareText = (value: number | null | undefined): string => fmtPercent(value, shareDecimals(value));

/** Écart en pourcentage : « +39 % », « −4,2 % », une décimale sous 10 %. Le signe disparaît quand l'arrondi donne zéro. */
export function deltaText(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
  const decimals = Math.abs(pct) < 10 ? 1 : 0;
  const rounded = Number(Math.abs(pct).toFixed(decimals));
  const sign = rounded === 0 ? '' : pct > 0 ? '+' : MINUS;
  return `${sign}${fmtNum(rounded, decimals)}${NBSP}%`;
}

/** Écart en points de pourcentage : « +0,8 pt » ; deux décimales sous 0,1 pt (« −0,02 pt », #131), sinon il lirait 0. */
export function ptsText(pts: number | null | undefined): string {
  if (pts === null || pts === undefined || !Number.isFinite(pts)) return '—';
  const decimals = pts !== 0 && Math.abs(pts) < 0.1 ? 2 : 1;
  const rounded = Number(Math.abs(pts).toFixed(decimals));
  const sign = rounded === 0 ? '' : pts > 0 ? '+' : MINUS;
  return `${sign}${fmtNum(rounded, decimals)}${NBSP}pt`;
}

/** Seuil de « comme d'habitude » : celui de la qualité (D214), 10 %. */
export const FLAT_BELOW_PCT = 10;

/** Ton d'un écart (plus haut, c'est mieux) : jamais rouge, une baisse prend l'ocre (D376). `none` sans écart ni recul. */
export function toneOfPct(pct: number | null | undefined, enough = true): Trend {
  if (!enough || pct === null || pct === undefined || !Number.isFinite(pct)) return 'none';
  if (Math.abs(pct) < FLAT_BELOW_PCT) return 'flat';
  return pct > 0 ? 'good' : 'bad';
}

/** Ton d'un écart quand plus bas, c'est mieux (erreurs, frustration, chargement). */
export function toneLowerBetter(pct: number | null | undefined, enough = true): Trend {
  const tone = toneOfPct(pct, enough);
  return tone === 'good' ? 'bad' : tone === 'bad' ? 'good' : tone;
}

/** Ton de la part d'écran : écart relatif de la dernière valeur à sa référence, tous deux reçus du serveur. */
export function toneOfShare(fig: FigPts, enough = true): Trend {
  if (fig.dernier === null || fig.ref === null || fig.ref === 0) return 'none';
  return toneOfPct(((fig.dernier - fig.ref) / fig.ref) * 100, enough);
}

export const TREND_WORDS: Record<Trend, string> = {
  good: 'Ça prend',
  bad: 'Moins qu’avant',
  flat: 'Comme avant',
  none: 'Pas assez de recul',
};

export type TrendGlyphKind = 'up' | 'down' | 'flat' | null;
export const trendGlyph = (trend: Trend): TrendGlyphKind => (trend === 'good' ? 'up' : trend === 'bad' ? 'down' : trend === 'flat' ? 'flat' : null);

/** Tracé 24×24 des flèches de tendance (maquette #159). */
export const TREND_PATHS: Record<Exclude<TrendGlyphKind, null>, string> = {
  up: 'M5 17 10 11l4 3 6-7M14 7h6v6',
  down: 'M5 7l5 6 4-3 6 7M14 17h6v-6',
  flat: 'M4 12h16M15 7l5 5-5 5',
};

/** Couleur d'angle du bandeau : le statut qui double le mot. */
export const heroTick = (trend: Trend): 'OK' | 'PARTIEL' | 'accent' => (trend === 'good' ? 'OK' : trend === 'bad' ? 'PARTIEL' : 'accent');

export const VERDICT_LABELS: Record<Verdict, string> = { succes: 'Succès', mitige: 'Mitigé', echec: 'Échec', indetermine: 'Indéterminé' };
/** Famille de statut du tampon : succès OK, mitigé PARTIEL, échec ECHEC, indéterminé INCONNU (pictogramme de la même famille). */
export const VERDICT_STATUS: Record<Verdict, 'OK' | 'PARTIEL' | 'ECHEC' | 'INCONNU'> = { succes: 'OK', mitige: 'PARTIEL', echec: 'ECHEC', indetermine: 'INCONNU' };
export const verdictLabel = (verdict: string | null | undefined): string | null => (verdict ? ((VERDICT_LABELS as Record<string, string>)[verdict] ?? verdict) : null);
/** En minuscules, dans une ligne (« clos, bilan : succès »). */
export const verdictWord = (verdict: string | null | undefined): string | null => verdictLabel(verdict)?.toLowerCase() ?? null;

// --- Calendrier --------------------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;

/** Millisecondes UTC d'un jour `AAAA-MM-JJ` (ou du début d'un horodatage) ; NaN sinon. */
export function dayMs(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : Number.NaN;
}

export const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Lundi de la semaine qui contient le jour donné. */
export function mondayOf(iso: string): string {
  const ms = dayMs(iso);
  if (Number.isNaN(ms)) return iso;
  const weekday = (new Date(ms).getUTCDay() + 6) % 7;
  return isoDay(ms - weekday * DAY_MS);
}

export const addDays = (iso: string, days: number): string => isoDay(dayMs(iso) + days * DAY_MS);

const shortDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/** « 7 sept. » */
export const dayLabel = (iso: string): string => (Number.isNaN(dayMs(iso)) ? iso : shortDay.format(dayMs(iso)));
/** « mer. 4 nov. » */
export const dayLabelLong = (iso: string): string => (Number.isNaN(dayMs(iso)) ? iso : longDay.format(dayMs(iso)));

// --- Colonnes ----------------------------------------------------------------------------------------------------

export interface Slot {
  /** Colonne 0 à 20 : 0-7 référence, 8 semaine de MEP (exclue), 9-20 semaines suivies S1 à S12. */
  col: number;
  kind: 'ref' | 'mep' | 'post';
  /** Numéro de semaine suivie (1 à 12) ; null hors des semaines suivies. */
  k: number | null;
  /** Lundi de la semaine. */
  debut: string;
  week: Week | null;
}

/**
 * Les 21 colonnes d'une livraison, placées d'après le lundi de la semaine de MEP : une semaine manquante laisse sa
 * colonne vide au lieu de décaler les suivantes. Une semaine hors des 20 lundis attendus est ignorée.
 */
export function buildSlots(view: Pick<FollowupView, 'version' | 'reference' | 'semaines'>): Slot[] {
  const mepMonday = mondayOf(view.version.mep);
  const byDay = new Map<string, Week>();
  for (const week of [...view.reference, ...view.semaines]) byDay.set(week.debut, week);
  const slots: Slot[] = [];
  for (let col = 0; col < COLS; col++) {
    const debut = addDays(mepMonday, (col - MEP_COL) * 7);
    const kind = col < MEP_COL ? 'ref' : col === MEP_COL ? 'mep' : 'post';
    slots.push({ col, kind, k: kind === 'post' ? col - MEP_COL : null, debut, week: kind === 'mep' ? null : (byDay.get(debut) ?? null) });
  }
  return slots;
}

/** Dernière semaine suivie relevée ; null sans relevé. */
export function lastPost(slots: readonly Slot[]): Slot | null {
  for (let i = slots.length - 1; i > MEP_COL; i--) {
    const slot = slots[i];
    if (slot?.week) return slot;
  }
  return null;
}

/** Numéro N de « semaine N sur 12 » : la plus récente relevée ; 0 sans relevé. */
export const weekNumber = (slots: readonly Slot[]): number => lastPost(slots)?.k ?? 0;

export function weekLabel(slot: Slot): string {
  if (slot.kind === 'ref') return `semaine du ${dayLabel(slot.debut)} (référence)`;
  if (slot.kind === 'mep') return `semaine de la MEP du ${dayLabel(slot.debut)} (exclue)`;
  return `S${slot.k} · semaine du ${dayLabel(slot.debut)}`;
}

/** Libellé court d'une ligne de tableau : « 7 sept. (réf.) », « S1 · 9 nov. ». */
export function rowLabel(slot: Slot): string {
  return slot.kind === 'ref' ? `${dayLabel(slot.debut)} (réf.)` : `S${slot.k} · ${dayLabel(slot.debut)}`;
}

/** Colonne où le pointage commence au focus : la dernière semaine relevée, sinon la dernière de référence. */
export function startCol(slots: readonly Slot[]): number {
  return lastPost(slots)?.col ?? MEP_COL - 1;
}

/** Colonne atteinte par une flèche ; la semaine de MEP est sautée. `null` : le pointage part de `startCol`. */
export function stepCol(current: number | null, dir: 1 | -1, start: number): number {
  let col = current === null ? start : current + dir;
  if (col === MEP_COL) col += dir;
  return Math.max(0, Math.min(COLS - 1, col));
}

/** Colonne pointée à l'abscisse `x` du graphe (pixels du viewBox) ; la semaine de MEP n'est pas pointable (null). */
export function colAtX(x: number, width: number, left: number, right: number): number | null {
  const colW = (width - left - right) / COLS;
  if (colW <= 0 || x < left || x > width - right) return null;
  const col = Math.min(COLS - 1, Math.floor((x - left) / colW));
  return col === MEP_COL ? null : col;
}

// --- Ligne de lecture --------------------------------------------------------------------------------------------

export interface ReadoutPart {
  /** Valeur en gras ; null : texte seul. */
  strong: string | null;
  text: string;
}

export interface Readout {
  head: string | null;
  parts: ReadoutPart[];
}

/** Ce que la ligne de lecture écrit pour une colonne (null : aucune semaine pointée). */
export function readoutOf(slot: Slot | null, last: number): Readout {
  if (!slot) return { head: null, parts: [{ strong: null, text: 'Pointez une semaine : ses valeurs s’écrivent ici.' }] };
  const head = weekLabel(slot);
  if (slot.kind === 'mep') return { head, parts: [{ strong: null, text: 'pas relevée, la semaine de la MEP est exclue' }] };
  const week = slot.week;
  if (!week) return { head, parts: [{ strong: null, text: slot.k !== null && slot.k > last ? 'pas encore relevée' : 'pas relevée' }] };
  return {
    head,
    parts: [
      { strong: fmtNum(week.sessions), text: ' sessions' },
      week.utilisateurs === null ? { strong: null, text: 'utilisateurs masqués (moins de 5)' } : { strong: fmtNum(week.utilisateurs), text: ' utilisateurs' },
      { strong: null, text: `part d’écran ${shareText(week.part)}` },
    ],
  };
}

export const readoutText = (readout: Readout): string =>
  [readout.head, ...readout.parts.map((p) => `${p.strong ?? ''}${p.text}`.trim())].filter(Boolean).join(', ');

// --- Géométrie des graphes ---------------------------------------------------------------------------------------

export interface Margins {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Marges d'un graphe temporel ; l'axe de gauche rétrécit quand le conteneur est étroit. */
export const marginsFor = (width: number): Margins => ({ left: width < 520 ? 38 : 46, right: width < 520 ? 10 : 14, top: 18, bottom: 34 });

export const NARROW_PX = 600;

/** Abscisse du centre de la colonne. */
export const colX = (col: number, width: number, m: Margins): number => m.left + ((col + 0.5) * (width - m.left - m.right)) / COLS;

/**
 * Axe vertical « rond » : 5 intervalles au plus, de 1, 2, 5 ou 10 fois une puissance de dix, de zéro au premier multiple
 * au-dessus du maximum. `minStep` : pas plancher (1 pour un compte, qui n'a pas de graduation fractionnaire). `step` sert
 * à choisir la précision des étiquettes (`tickDecimals`).
 */
export function niceAxis(maxValue: number, count = 5, minStep = 0): { max: number; step: number; ticks: number[] } {
  const top = Number.isFinite(maxValue) && maxValue > 0 ? maxValue : 1;
  const raw = top / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = Math.max(minStep, (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag);
  const n = Math.ceil(top / step - 1e-9);
  return { max: Number((step * n).toFixed(6)), step: Number(step.toFixed(6)), ticks: Array.from({ length: n + 1 }, (_, i) => Number((step * i).toFixed(6))) };
}

/**
 * Décimales d'une étiquette d'axe : juste assez pour que deux graduations voisines ne s'écrivent jamais pareil (pas de 0,01 :
 * deux décimales ; pas de 5 : aucune). Avant #131, la part d'écran gardait une décimale fixe et affichait « 0,0 » cinq fois.
 */
export function tickDecimals(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  return Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-9)));
}

/** Étiquette d'une graduation : « 0,02 % » pour une part, « 12 » pour un compte. */
export const tickText = (value: number, step: number, unit: '%' | null): string =>
  unit === '%' ? fmtPercent(value, tickDecimals(step)) : fmtNum(value, tickDecimals(step));

export interface Point {
  x: number;
  y: number;
}

/**
 * Segments d'une courbe : les semaines relevées se suivent (la colonne de la MEP est enjambée), une semaine manquante
 * coupe la ligne. Un segment d'un seul point reste un point (il porte sa pastille).
 */
export function linePaths(values: readonly (number | null)[], x: (col: number) => number, y: (value: number) => number): { paths: string[]; points: (Point & { col: number })[] } {
  const points: (Point & { col: number })[] = [];
  const paths: string[] = [];
  let current: string[] = [];
  let previous = -1;
  const flush = (): void => {
    if (current.length > 1) paths.push(current.join(' '));
    current = [];
  };
  values.forEach((value, col) => {
    if (col === MEP_COL) return;
    if (value === null || value === undefined || !Number.isFinite(value)) {
      flush();
      previous = -1;
      return;
    }
    const px = Number(x(col).toFixed(1));
    const py = Number(y(value).toFixed(1));
    points.push({ x: px, y: py, col });
    const adjacent = previous === col - 1 || (previous === MEP_COL - 1 && col === MEP_COL + 1);
    if (!adjacent) flush();
    current.push(`${current.length === 0 ? 'M' : 'L'}${px} ${py}`);
    previous = col;
  });
  flush();
  return { paths, points };
}

/** Graduations de l'axe des semaines : une sur `step`, la colonne de la MEP en plus (son libellé est « MEP … »). */
export function axisCols(step: number): number[] {
  const cols: number[] = [];
  for (let col = 0; col < COLS; col++) {
    if (col === MEP_COL) continue;
    const offset = col < MEP_COL ? col : col - MEP_COL - 1;
    if (offset % step === 0) cols.push(col);
  }
  return cols;
}

export const axisStep = (width: number): number => (width < 700 ? 4 : 2);

/** Valeurs des 21 colonnes pour une série. */
export function seriesOf(slots: readonly Slot[], pick: (week: Week) => number | null): (number | null)[] {
  return slots.map((slot) => (slot.week ? pick(slot.week) : null));
}

/** Maximum des valeurs connues (0 sans valeur). */
export const maxOf = (...lists: readonly (readonly (number | null)[])[]): number => {
  let max = 0;
  for (const list of lists) for (const v of list) if (v !== null && Number.isFinite(v) && v > max) max = v;
  return max;
};

// --- Gestes ------------------------------------------------------------------------------------------------------

export interface GestureRow {
  nom: string;
  spec: boolean;
  /** Sessions par colonne ; null : semaine non relevée, geste absent de la semaine ou geste masqué. */
  values: (number | null)[];
  /** Par colonne : vrai si la semaine est relevée et le geste masqué (moins de 5 sessions), distinct d'une case vide. */
  masked: boolean[];
  gap: GestureGap | null;
}

/** Lignes de gestes : celles des écarts (ordre du serveur), à défaut les gestes figés du périmètre et ceux vus dans les semaines. */
export function gestureRows(view: FollowupView, slots: readonly Slot[]): GestureRow[] {
  const valuesFor = (nom: string): (number | null)[] => slots.map((slot) => slot.week?.gestes.find((g) => g.nom === nom)?.sessions ?? null);
  const maskedFor = (nom: string): boolean[] => slots.map((slot) => {
    const gesture = slot.week?.gestes.find((g) => g.nom === nom);
    return gesture !== undefined && gesture.sessions === null;
  });
  if (view.ecarts && view.ecarts.gestes.length > 0) {
    return view.ecarts.gestes.map((gap) => ({ nom: gap.nom, spec: gap.spec, values: valuesFor(gap.nom), masked: maskedFor(gap.nom), gap }));
  }
  const names: { nom: string; spec: boolean }[] = (view.perimetre?.gestes ?? []).map((nom) => ({ nom, spec: true }));
  for (const slot of slots) {
    for (const g of slot.week?.gestes ?? []) if (!names.some((n) => n.nom === g.nom)) names.push({ nom: g.nom, spec: false });
  }
  return names.map(({ nom, spec }) => ({ nom, spec, values: valuesFor(nom), masked: maskedFor(nom), gap: null }));
}

/** Intensité 0 à 1 d'une case de la carte de chaleur ; null : semaine absente. */
export const heatLevel = (value: number | null, max: number): number | null => (value === null ? null : max > 0 ? Math.min(1, Math.max(0, value / max)) : 0);

/** Largeur en pourcent d'une barre d'un couple avant / après (la plus longue des deux prend 100 %). */
export function barWidths(a: number, b: number): [number, number] {
  const top = Math.max(a, b, 0);
  return top > 0 ? [(a / top) * 100, (b / top) * 100] : [0, 0];
}

// --- Mini-courbes (encart de la fiche, petit multiple d'un geste) -------------------------------------------------

export interface Spark {
  /** Rectangle de la bande de référence ; null sans référence. */
  band: { x: number; width: number } | null;
  /** Abscisse de la ligne de MEP ; null sans semaine suivie. */
  mepX: number | null;
  path: string;
  last: Point | null;
}

/**
 * Mini-courbe : les 8 premières valeurs sont la référence (bande), puis la ligne de MEP, puis les 12 semaines suivies ;
 * `null` : semaine non relevée, sautée. `values` peut être plus court que 20 : l'échelle de temps reste celle des 21 colonnes.
 */
export function sparkOf(values: readonly (number | null)[], width: number, height: number, pad = 3): Spark {
  const colW = width / COLS;
  const max = maxOf(values) * 1.1 || 1;
  const y = (v: number): number => pad + (height - 2 * pad) * (1 - v / max);
  const spread: (number | null)[] = [];
  values.forEach((v, i) => {
    spread[i < REF_WEEKS ? i : i + 1] = v;
  });
  const { paths, points } = linePaths(Array.from({ length: COLS }, (_, i) => spread[i] ?? null), (col) => (col + 0.5) * colW, y);
  const hasRef = values.length > 0;
  // Les cases sans relevé (null) sont sautées : la courbe se coupe, elle ne les tire pas à zéro.
  const hasPost = values.slice(REF_WEEKS).some((v) => v !== null && v !== undefined);
  const lastPoint = hasPost ? (points[points.length - 1] ?? null) : null;
  return {
    band: hasRef ? { x: 0, width: Math.min(values.length, REF_WEEKS) * colW } : null,
    mepX: hasPost ? MEP_COL * colW + colW / 2 : null,
    path: paths.join(' '),
    last: lastPoint,
  };
}

// --- Phrases et libellés -----------------------------------------------------------------------------------------

export const STATE_LABELS: Record<FollowupState, string> = { ouvert: 'ouvert', attente: 'en attente', clos: 'clos' };

/** « S5/12 », « clos », « en attente » : le petit mot du sélecteur de livraison. */
export function selectorWord(view: FollowupView, slots: readonly Slot[]): string {
  if (view.etat === 'attente') return 'en attente';
  if (view.etat === 'clos') return 'clos';
  return `S${weekNumber(slots)}/${TOTAL_WEEKS}`;
}

/** Ligne de la fiche : « semaine 5 sur 12 », « clos, bilan : succès », « périmètre à donner ». */
export function cardStateText(row: Pick<FollowupCardRow, 'etat' | 'semaines' | 'verdict'>): string {
  if (row.etat === 'attente') return 'périmètre à donner';
  if (row.etat === 'clos') {
    const word = verdictWord(row.verdict);
    return word ? `clos, bilan : ${word}` : 'clos';
  }
  return row.semaines > 0 ? `semaine ${row.semaines} sur ${TOTAL_WEEKS}` : 'ouvert, aucune semaine relevée';
}

/** Phrase de la ligne de l'encart : celle du dernier relevé, à défaut une phrase d'état. */
export function cardPhrase(row: Pick<FollowupCardRow, 'etat' | 'resume'>): string {
  const phrase = (row.resume ?? '').trim();
  if (phrase !== '') return phrase;
  if (row.etat === 'attente') return 'Le premier relevé attend les pages à suivre.';
  if (row.etat === 'clos') return 'Suivi clos.';
  return 'Pas encore de phrase de relevé.';
}

export const cardCountUnit = (n: number): string => (n > 1 ? 'livraisons suivies' : 'livraison suivie');

/** Résumé en une phrase d'un graphe pour son `aria-label`. */
export function adoptionLabel(view: FollowupView, slots: readonly Slot[]): string {
  const n = slots.filter((s) => s.kind === 'post' && s.week).length;
  const base = `Sessions et utilisateurs par semaine, ${REF_WEEKS} semaines avant la MEP et ${n} après`;
  const fig = view.ecarts?.sessions;
  return fig && fig.depuisMep !== null && fig.ref !== null ? `${base}. Sessions : ${fmtNum(fig.depuisMep)} par semaine depuis la MEP, ${fmtNum(fig.ref)} avant.` : `${base}.`;
}

export function shareLabel(view: FollowupView): string {
  const fig = view.ecarts?.part;
  const base = 'Part des sessions de l’application qui touchent la page, par semaine';
  return fig && fig.depuisMep !== null && fig.ref !== null ? `${base}. ${fmtPercent(fig.depuisMep, 1)} depuis la MEP, ${fmtPercent(fig.ref, 1)} avant.` : `${base}.`;
}

export function heatLabel(rows: readonly GestureRow[], slots: readonly Slot[]): string {
  const n = slots.filter((s) => s.kind === 'post' && s.week).length;
  return `Carte de chaleur : sessions par semaine pour ${rows.length} ${rows.length > 1 ? 'gestes' : 'geste'}, ${REF_WEEKS} semaines de référence et ${n} après la MEP.`;
}

/** « 2 suivis ouverts, 3 semaines enregistrées, 1 bilan, 1 entrée écartée » (page du run). */
export function relevesSummary(r: RunReleves): string {
  const open = r.suivis.filter((s) => s.ouvert).length;
  const count = (n: number, one: string, many: string): string => `${n}${NBSP}${n > 1 ? many : one}`;
  const parts: string[] = [];
  parts.push(count(open, 'suivi ouvert', 'suivis ouverts'));
  parts.push(`${count(r.enregistres, 'semaine enregistrée', 'semaines enregistrées')}`);
  if (r.bilans > 0) parts.push(count(r.bilans, 'bilan', 'bilans'));
  if (r.ecartes > 0) parts.push(count(r.ecartes, 'entrée écartée', 'entrées écartées'));
  return parts.join(', ');
}

/** Vrai quand le bloc `releves` d'un run a quelque chose à montrer. */
export const hasReleves = (r: RunReleves | null | undefined): r is RunReleves =>
  r !== null && r !== undefined && (r.suivis.length > 0 || r.enregistres > 0 || r.ecartes > 0 || r.bilans > 0 || r.avertissements.length > 0);

/** État d'un suivi sur la page du run : « ouvert, 5 semaines », « bilan rendu », « périmètre à donner ». */
export function relevesLineState(s: RunReleves['suivis'][number]): string {
  if (s.attente) return 'périmètre à donner';
  if (s.bilan) return 'bilan rendu';
  if (!s.ouvert) return 'clos';
  return `ouvert, ${s.semaines} ${s.semaines > 1 ? 'semaines' : 'semaine'}`;
}

/** Livraison affichée : celle de `?livraison=`, à défaut le suivi ouvert le plus récent, à défaut la première. */
export function pickLivraison(livraisons: readonly FollowupView[], wanted: string | null): FollowupView | null {
  if (livraisons.length === 0) return null;
  if (wanted !== null) {
    const hit = livraisons.find((l) => l.version.id === wanted);
    if (hit) return hit;
  }
  return livraisons.find((l) => l.etat === 'ouvert') ?? livraisons.find((l) => l.etat === 'attente') ?? livraisons[0] ?? null;
}

// --- Jalons d'autres livraisons ----------------------------------------------------------------------------------

export interface OtherMark {
  col: number;
  nom: string;
  mep: string;
}

/**
 * Autres livraisons qui ont touché la page, posées sur la colonne de leur MEP ; seules celles qui tombent dans la
 * fenêtre déjà relevée (de la référence à la dernière semaine) se voient, les suivantes ne disent rien encore.
 */
export function otherMarks(view: Pick<FollowupView, 'version' | 'autresLivraisons'>, slots: readonly Slot[]): OtherMark[] {
  const mepMonday = dayMs(mondayOf(view.version.mep));
  const horizon = lastPost(slots)?.col ?? MEP_COL;
  const marks: OtherMark[] = [];
  for (const other of view.autresLivraisons) {
    const ms = dayMs(mondayOf(other.mep));
    if (Number.isNaN(ms) || Number.isNaN(mepMonday)) continue;
    const col = MEP_COL + Math.round((ms - mepMonday) / (7 * DAY_MS));
    if (col >= 0 && col <= horizon && col !== MEP_COL) marks.push({ col, nom: other.nom, mep: other.mep });
  }
  return marks.sort((a, b) => a.col - b.col);
}

/** Phrase de prudence sous la courbe : vide sans autre livraison dans la fenêtre. */
export function caveatText(marks: readonly OtherMark[]): string {
  if (marks.length === 0) return '';
  const tail = 'Corrélation n’est pas causalité.';
  const first = marks[0];
  if (marks.length === 1 && first) {
    const day = dayLabel(first.mep);
    return `${first.nom} a aussi touché cette page le ${day}${day.endsWith('.') ? '' : '.'} ${tail}`;
  }
  const names = marks.map((m) => `${m.nom} (${dayLabel(m.mep)})`);
  const last = names.pop();
  return `${names.join(', ')} et ${last} ont aussi touché cette page. ${tail}`;
}
