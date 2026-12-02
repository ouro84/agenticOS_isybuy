// Avatars d'iZy (#83, ADR-0049) : les clés, l'ordre d'affichage et les noms. Module pur, sans DOM ni React :
// `prefs.ts` (lecture défensive de la préférence), la palette et les tests l'importent.
//
// iZy reste le nom du personnage ; l'avatar n'est que son apparence. Le robot est le défaut et le premier de la liste.

export type AvatarId = 'robot' | 'renard' | 'ours' | 'claude' | 'axolotl';

/** Ordre d'affichage (menu d'iZy, palette). */
export const AVATAR_IDS: readonly AvatarId[] = Object.freeze(['robot', 'renard', 'ours', 'claude', 'axolotl']);

export const DEFAULT_AVATAR: AvatarId = 'robot';

/** Nom affiché (D269). */
export const AVATAR_NAMES: Readonly<Record<AvatarId, string>> = Object.freeze({
  robot: 'Robot',
  renard: 'Renard',
  ours: 'Ours',
  claude: 'Claude',
  axolotl: 'Axolotl',
});

/** Complément de « iZy prend les traits … » (palette). */
export const AVATAR_TRAITS: Readonly<Record<AvatarId, string>> = Object.freeze({
  robot: 'du robot',
  renard: 'du renard',
  ours: 'de l’ours',
  claude: 'de Claude',
  axolotl: 'de l’axolotl',
});

/** Vrai pour une clé connue seulement : ni casse différente, ni clé héritée d'`Object.prototype`. */
export function isAvatarId(value: unknown): value is AvatarId {
  return typeof value === 'string' && (AVATAR_IDS as readonly string[]).includes(value);
}
