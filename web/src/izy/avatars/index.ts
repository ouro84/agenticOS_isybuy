// Dessins des avatars d'iZy (#83, ADR-0049), un module par avatar. La coquille commune (`figureView.ts`) pose le corps
// de l'avatar choisi dans `iz-body`, puis le bonnet à l'ancre de sa table.
import type { AvatarId } from '../avatar.ts';
import type { AvatarDrawing } from '../avatarKit.ts';
import { axolotl } from './axolotl.ts';
import { claude } from './claude.ts';
import { ours } from './ours.ts';
import { renard } from './renard.ts';
import { robot } from './robot.ts';

export const AVATAR_DRAWINGS: Readonly<Record<AvatarId, AvatarDrawing>> = Object.freeze({ robot, renard, ours, claude, axolotl });
