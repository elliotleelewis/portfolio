import { BoxGeometry, Group, Mesh } from 'three';
import { describe, expect, it } from 'vitest';

import { type KeptFolds, foldPaper } from './paper';
import { surface } from './surfaces';

/**
 * A box, folded as paper.
 * @param width - How wide it is.
 * @param kept - Where its folds are kept.
 * @returns Its folded shape.
 */
const foldBox = (width: number, kept: KeptFolds) => {
	const box = new Mesh(
		new BoxGeometry(width, 1, 1),
		surface('#ffffff', 'matte'),
	);
	foldPaper(new Group().add(box), 1, kept);
	return box.geometry;
};

describe('foldPaper', () => {
	it('uses the folds it kept for another copy, each free to change', () => {
		const kept: KeptFolds = [];
		const first = foldBox(1, kept);
		const [{ paper }] = kept;
		const second = foldBox(1, kept);
		expect(kept[0].paper).toBe(paper);
		expect(second).not.toBe(first);
		for (const name of ['position', 'color', 'crease']) {
			expect(second.getAttribute(name).array).toEqual(
				first.getAttribute(name).array,
			);
		}
	});

	it("folds it afresh if it isn't the same shape", () => {
		const kept: KeptFolds = [];
		foldBox(1, kept);
		const wide = foldBox(2, kept);
		wide.computeBoundingBox();
		expect(wide.boundingBox?.max.x).toBeCloseTo(1);
	});
});
