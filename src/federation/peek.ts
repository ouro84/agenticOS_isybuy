// Aperçu d'un manifeste découvert non accepté (#11, D389, D391) : seul le manifeste lui-même est lu, 256 Ko au plus.
// Aucun include suivi, aucun chemin déclaré signé ni lu (prompt_file, skill_file, command, drift) : un dossier que
// personne n'a accepté ne fait toucher au poste aucun autre fichier, ni partage réseau. Le résumé se tire du texte des
// actions, sans les valider ; il n'est qu'affiché. Ne lève jamais.

import path from 'node:path';
import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { MAX_PROVIDER_SUMMARY_ACTIONS } from '../contract/providers.ts';
import type { ProviderActionSummary } from '../contract/providers.ts';
import type { FileSignature } from '../registry/schema.ts';
import { providerDir } from './discover.ts';

export const MAX_PEEK_BYTES = 256 * 1024;

export interface ManifestPeek {
  /** Clé `provider:`, sinon le dossier qui porte `.agenticos` (D394). */
  name: string;
  /** Raison pour laquelle le manifeste ne se résume pas (illisible, trop gros, YAML invalide, pas un objet). */
  reason?: string;
  actions: ProviderActionSummary[];
  /** Le manifeste déclare `include:` : les manifestes inclus ne sont lus qu'après l'accord. */
  includes: boolean;
}

const text = (node: unknown): string | undefined =>
  isScalar(node) && typeof node.value === 'string' && node.value.trim() ? node.value.trim() : undefined;
const texts = (node: unknown): string[] => (isSeq(node) ? node.items.map(text).filter((item): item is string => item !== undefined) : []);

export function peekManifest(file: string, signature: FileSignature, read: (file: string) => string): ManifestPeek {
  const base: ManifestPeek = { name: path.basename(providerDir(file)), actions: [], includes: false };
  if (signature.state === 'error') return { ...base, reason: `lecture impossible de ${file} : ${signature.code}` };
  if (signature.state === 'file' && signature.size > MAX_PEEK_BYTES) {
    return { ...base, reason: `manifeste de plus de ${MAX_PEEK_BYTES / 1024} Ko : il n'est lu qu'après accord` };
  }
  let source: string;
  try {
    source = read(file);
  } catch (error) {
    return { ...base, reason: `lecture impossible de ${file} : ${(error as Error).message}` };
  }
  if (source.length > MAX_PEEK_BYTES) return { ...base, reason: `manifeste de plus de ${MAX_PEEK_BYTES / 1024} Ko : il n'est lu qu'après accord` };
  const doc = parseDocument(source);
  if (doc.errors.length > 0) return { ...base, reason: `YAML invalide : ${doc.errors[0]!.message.split('\n')[0]}` };
  if (doc.contents === null) return base;
  if (!isMap(doc.contents)) return { ...base, reason: 'le manifeste doit être un objet (provider, include, actions)' };
  const root = doc.contents;
  const name = text(root.get('provider', true)) ?? base.name;
  const includes = root.has('include');
  const dir = path.dirname(file);
  const actions: ProviderActionSummary[] = [];
  const list = root.get('actions', true);
  for (const item of isSeq(list) ? list.items : []) {
    if (actions.length >= MAX_PROVIDER_SUMMARY_ACTIONS) break;
    if (!isMap(item)) continue;
    const id = text(item.get('id', true));
    if (id === undefined) continue;
    actions.push({
      id, label: text(item.get('label', true)) ?? id,
      allowedTools: texts(item.get('allowedTools', true)),
      proposableTools: texts(item.get('proposable_tools', true)),
      // Résolu comme au chargement (dossier du manifeste) ; un {{paramètre}} reste tel quel. Aucun stat.
      addDirs: texts(item.get('add_dirs', true)).map((entry) => (entry.includes('{{') ? entry : path.resolve(dir, entry))),
    });
  }
  return { name, actions, includes };
}
