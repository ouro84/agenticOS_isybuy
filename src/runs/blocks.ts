// Analyseur générique d'un bloc clôturé d'un compte rendu dont le contenu est un tableau JSON (issues #46 et #77,
// D285 : blocs `evenements` et `pieces`, sur le modèle du bloc `questions` d'ADR-0025).
// Le texte analysé est une donnée NON FIABLE : même discipline que `proposals.ts` (pur, sans entrée/sortie, sans
// exception, balayage ligne à ligne, bloc ouvert en colonne 0 seulement). Ce module ne connaît pas le sens des
// entrées : il rend les objets bruts, les appelants valident champ par champ.

import { isRecord, scanFencedBlocks } from './proposals.ts';
import { stripBom } from '../util/guards.ts';

export interface BlockLimits {
  maxBytes: number;
  maxItems: number;
}

export interface ParsedArrayBlock {
  /** Aucun bloc de ce nom dans le compte rendu : ce n'est pas une erreur. */
  absent: boolean;
  /** Entrées objets, dans l'ordre, au plus `maxItems`. Vide si `error` n'est pas nul. */
  items: Record<string, unknown>[];
  /** Raison de l'échec du bloc entier (français court), `null` sinon. */
  error: string | null;
  warnings: string[];
}

function failure(error: string): ParsedArrayBlock {
  return { absent: false, items: [], error, warnings: [] };
}

/** Extrait le bloc ```<name> d'un compte rendu et rend ses entrées objets. Ne lève jamais. */
export function parseArrayBlock(report: string, name: string, limits: BlockLimits): ParsedArrayBlock {
  try {
    if (typeof report !== 'string') return failure('Compte rendu illisible.');
    const { blocks, lines } = scanFencedBlocks(report, name);
    if (blocks.length === 0) return { absent: true, items: [], error: null, warnings: [] };
    if (blocks.length > 1) {
      return failure(`${blocks.length} blocs \`\`\`${name} trouvés : un seul est accepté.`);
    }
    const block = blocks[0];
    if (block.close < 0) return failure(`Le bloc \`\`\`${name} n'est pas fermé.`);

    let content = lines
      .slice(block.open + 1, block.close)
      .map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l))
      .join('\n');
    if (Buffer.byteLength(content, 'utf8') > limits.maxBytes) {
      return failure(`Le bloc ${name} dépasse ${Math.floor(limits.maxBytes / 1024)} Ko.`);
    }
    content = stripBom(content);

    let data: unknown;
    try {
      data = JSON.parse(content);
    } catch {
      return failure(`Le bloc ${name} n'est pas un JSON valide.`);
    }
    if (!Array.isArray(data)) return failure(`Le bloc ${name} doit être un tableau JSON.`);

    const warnings: string[] = [];
    const items: Record<string, unknown>[] = [];
    let skipped = 0;
    for (const [index, raw] of data.entries()) {
      if (items.length >= limits.maxItems) break;
      if (isRecord(raw)) items.push(raw);
      else {
        skipped++;
        warnings.push(`Entrée ${index + 1} écartée : un objet est attendu.`);
      }
    }
    if (data.length - skipped > limits.maxItems) {
      warnings.push(`${data.length} entrées : seules les ${limits.maxItems} premières sont gardées.`);
    }
    return { absent: false, items, error: null, warnings };
  } catch {
    return failure(`Analyse du bloc ${name} impossible.`);
  }
}

/** Avertissements affichés au transcript avant « … et N autres » : un bloc de 50 entrées fautives ne noie pas le journal. */
export const MAX_BLOCK_WARNINGS = 20;

export function capWarnings(warnings: string[], max: number = MAX_BLOCK_WARNINGS): string[] {
  if (warnings.length <= max) return warnings;
  const more = warnings.length - max;
  return [...warnings.slice(0, max), `… et ${more} ${more === 1 ? 'autre' : 'autres'}`];
}
