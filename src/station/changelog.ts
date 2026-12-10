// Journal des versions (#50, D421, D509, D511) : un CHANGELOG.md par dépôt, une entrée `## …` par livraison, la plus
// récente en haut, avec une rubrique « Migration » quand un geste est nécessaire. Le texte est une donnée relue (ADR-0015) :
// rendu borné, sans caractère de contrôle, jamais passé à une commande.

/** Longueur rendue au plus du texte d'une entrée, et de sa rubrique « Migration ». */
export const ENTRY_TEXT_MAX = 4000;

export interface ChangelogEntry {
  /** Titre de l'entrée, sans `## ` (ex. `2026-12-10 (#50)`). */
  titre: string;
  /** Noms des rubriques `### …`, dans l'ordre. */
  rubriques: string[];
  /** Corps de l'entrée, sous son titre. */
  texte: string;
  /** Corps de la rubrique « Migration », ou null. */
  migration: string | null;
}

/** Caractères de contrôle retirés d'un texte relu : tous sauf la tabulation et le saut de ligne. */
const CONTROL = new RegExp('[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]', 'g');

function clean(text: string): string {
  // Tabulation et saut de ligne gardés ; tout autre caractère de contrôle (dont les séquences d'échappement) retiré.
  const flat = text.replace(CONTROL, '').trim();
  return flat.length > ENTRY_TEXT_MAX ? `${flat.slice(0, ENTRY_TEXT_MAX - 1)}…` : flat;
}

/** Entrées d'un CHANGELOG, dans l'ordre du fichier. Le préambule (avant le premier `## `) est ignoré. */
export function parseChangelog(text: string): ChangelogEntry[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const entries: ChangelogEntry[] = [];
  let current: { titre: string; lines: string[] } | null = null;
  const close = () => {
    if (current === null) return;
    const body = current.lines.join('\n');
    const rubriques: string[] = [];
    let migration: string[] | null = null;
    let inMigration = false;
    for (const line of current.lines) {
      const heading = /^###\s+(.+?)\s*$/.exec(line);
      if (heading) {
        rubriques.push(heading[1]!);
        inMigration = heading[1]!.toLowerCase() === 'migration';
        if (inMigration) migration = [];
        continue;
      }
      if (inMigration) migration!.push(line);
    }
    entries.push({ titre: clean(current.titre), rubriques: rubriques.map(clean), texte: clean(body), migration: migration === null ? null : clean(migration.join('\n')) });
  };
  for (const line of lines) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading && !line.startsWith('###')) {
      close();
      current = { titre: heading[1]!, lines: [] };
    } else if (current !== null) {
      current.lines.push(line);
    }
  }
  close();
  return entries;
}

/**
 * Entrées publiées depuis le commit installé : celles dont le titre apparaît plus souvent dans l'amont que dans le
 * CHANGELOG installé (null : le commit installé n'en avait pas). Les plus récentes sont en haut : les premières
 * occurrences d'un titre répété sont les nouvelles.
 */
export function newEntries(installed: string | null, upstream: string): ChangelogEntry[] {
  const seen = new Map<string, number>();
  for (const entry of installed === null ? [] : parseChangelog(installed)) seen.set(entry.titre, (seen.get(entry.titre) ?? 0) + 1);
  const upstreamEntries = parseChangelog(upstream);
  const total = new Map<string, number>();
  for (const entry of upstreamEntries) total.set(entry.titre, (total.get(entry.titre) ?? 0) + 1);
  const taken = new Map<string, number>();
  const out: ChangelogEntry[] = [];
  for (const entry of upstreamEntries) {
    const fresh = (total.get(entry.titre) ?? 0) - (seen.get(entry.titre) ?? 0);
    const count = taken.get(entry.titre) ?? 0;
    if (count < fresh) {
      out.push(entry);
      taken.set(entry.titre, count + 1);
    }
  }
  return out;
}
