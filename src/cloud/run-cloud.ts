// Champ `cloud` d'un run rapatrié (#7, ADR-0056) : forme et relecture. Module feuille (aucun import de l'OS) : store.ts
// le relit dans normalizeMeta, depot.ts le compose.

/** Id d'un document déposé par une routine : `<action>--<AAAAMMJJTHHMMSSZ>` (heure UTC du départ). */
export const DEPOT_DOC_PATTERN = /^([a-z0-9-]{1,80})--(\d{8}T\d{6}Z)$/;
/** Id de session d'un passage de routine sans dépôt (journal lu par `RemoteTrigger get_run_log`). */
export const PASSAGE_SESSION_PATTERN = /^[A-Za-z0-9_-]{6,100}$/;
export const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const RUN_ID = /^[^\\/:\u0000-\u001f\u007f.][^\\/:\u0000-\u001f\u007f]{0,199}$/;

export const isIsoInstant = (value: unknown): value is string => typeof value === 'string' && ISO_INSTANT.test(value) && !Number.isNaN(Date.parse(value));

export interface CloudPack {
  construitLe: string;
  sha256: string;
}

/**
 * Run rapatrié : `depot` (id du document déposé) ou `passage` (id de session d'un passage sans dépôt), jamais les deux.
 * Écrit par createRun seul, depuis `agenticos run --depot | --passage` ; absent de tout autre run.
 */
export interface RunCloud {
  depot?: string;
  passage?: string;
  /** Départ du travail dans le cloud (dépôt) ou création du passage. */
  debut: string | null;
  /** Heure du dépôt ; null pour un passage sans dépôt. */
  depose: string | null;
  /** Paquet utilisé par la routine ; null pour un passage sans dépôt. */
  paquet: CloudPack | null;
  /** Run de rapatriement (`cloud-rapatrier`) qui a relu le dépôt ou le passage. */
  rapatrieDe: string;
}

export function readCloudPack(raw: unknown): CloudPack | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const { construitLe, sha256 } = raw as Record<string, unknown>;
  if (!isIsoInstant(construitLe) || typeof sha256 !== 'string' || !SHA256_PATTERN.test(sha256)) return null;
  return { construitLe, sha256 };
}

/** Champ `cloud` d'un meta.json relu (donnée synchronisée) : forme stricte, sinon null. */
export function readRunCloud(raw: unknown): RunCloud | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const { depot, passage, debut, depose, paquet, rapatrieDe } = raw as Record<string, unknown>;
  const isDepot = typeof depot === 'string' && DEPOT_DOC_PATTERN.test(depot);
  const isPassage = typeof passage === 'string' && PASSAGE_SESSION_PATTERN.test(passage);
  if (isDepot === isPassage || depot !== undefined && !isDepot || passage !== undefined && !isPassage) return null;
  if (typeof rapatrieDe !== 'string' || !RUN_ID.test(rapatrieDe) || rapatrieDe.includes('..')) return null;
  if (debut !== null && !isIsoInstant(debut)) return null;
  if (depose !== null && !isIsoInstant(depose)) return null;
  const pack = paquet === null ? null : readCloudPack(paquet);
  if (paquet !== null && pack === null) return null;
  if (isDepot && (pack === null || depose === null)) return null;
  return {
    ...(isDepot ? { depot: depot as string } : { passage: passage as string }),
    debut: debut as string | null, depose: depose as string | null, paquet: pack, rapatrieDe,
  };
}

/** Clé de rapatriement : un dépôt ou un passage ne donne qu'un run (ADR-0056). */
export function cloudKey(cloud: Pick<RunCloud, 'depot' | 'passage'>): string {
  return cloud.depot !== undefined ? `depot:${cloud.depot}` : `passage:${cloud.passage}`;
}
