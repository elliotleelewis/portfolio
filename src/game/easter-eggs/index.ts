import { type KeptFolds, foldPaper } from '../look/paper';
import { shuffle } from '../shuffle';

import { BATTLESTATION } from './battlestation';
import { JAILBREAK } from './jailbreak';
import { KEEPY_UPPIES } from './keepy-uppies';
import { MONEY_RAIN } from './money-rain';
import { OUTHOUSE } from './outhouse';
import { TAHOE_READER } from './tahoe-reader';
import type { EasterEgg } from './types';
import { WOOD_STOVE } from './wood-stove';

export { type MergedEasterEgg, type Shattered, mergeParts } from './merge';
export { disposeObject } from './parts';
export type { EasterEgg, EasterEggInstance, EasterEggShowcase } from './types';

/**
 * An easter egg, folded as paper each time it's made, like the rest of the
 * world (`foldPaper`). Its folds are kept, so the next copy's quick to make.
 * @param egg - The easter egg.
 * @returns It, folded.
 */
const folded = (egg: EasterEgg): EasterEgg => {
	const kept: KeptFolds = [];
	return {
		...egg,
		create: () => {
			const instance = egg.create();
			foldPaper(instance.object, 1, kept);
			return instance;
		},
	};
};

// Landmarks from the stag do, in gallery order. Add new ones here.
export const ALL_EASTER_EGGS: readonly EasterEgg[] = [
	OUTHOUSE,
	JAILBREAK,
	TAHOE_READER,
	MONEY_RAIN,
	KEEPY_UPPIES,
	BATTLESTATION,
	WOOD_STOVE,
].map((egg) => folded(egg));

// Shuffled once per page load, then placed down the mountain in that order
// and round again, so every run in a visit shares the order.
export const EASTER_EGGS: readonly EasterEgg[] = shuffle(ALL_EASTER_EGGS);
