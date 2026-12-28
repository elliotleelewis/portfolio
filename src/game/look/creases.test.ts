import {
	BoxGeometry,
	type BufferGeometry,
	PlaneGeometry,
	ShapeGeometry,
} from 'three';
import { describe, expect, it } from 'vitest';

import { creaseFolds } from './creases';

/**
 * How many sides of a shape's triangles are creased.
 * @param geometry - The shape.
 * @returns How many.
 */
const countCreases = (geometry: BufferGeometry): number => {
	const crease = geometry.getAttribute('crease');
	let sides = 0;
	for (let i = 0; i < crease.count; i += 3) {
		for (const at of [crease.getX(i), crease.getY(i), crease.getZ(i)]) {
			sides += Number(at < 100);
		}
	}
	return sides;
};

describe('creaseFolds', () => {
	it("creases a box's edges, but not across its flat sides", () => {
		const box = new BoxGeometry(1, 2, 3).toNonIndexed();
		creaseFolds(box, 0.01);
		// Two of each of its twelve triangles' three sides.
		expect(countCreases(box)).toBe(24);
	});

	it('says how far each corner is from the fold across from it', () => {
		const box = new BoxGeometry(1, 1, 1).toNonIndexed();
		creaseFolds(box, 0.01);
		const crease = box.getAttribute('crease');
		const distances = Array.from({ length: crease.count }, (_value, i) =>
			[crease.getX(i), crease.getY(i), crease.getZ(i)].filter(
				(distance) => distance < 100,
			),
		).flat();
		expect(Math.max(...distances)).toBeCloseTo(1);
		expect(crease.getW(0)).toBeCloseTo(0.01);
	});

	it('leaves the cut edges of flat shapes alone', () => {
		const eye = new ShapeGeometry().toNonIndexed();
		creaseFolds(eye, 0.01);
		expect(countCreases(eye)).toBe(0);
	});

	it('creases every triangle of a sheet, even lying flat', () => {
		const sheet = new PlaneGeometry(4, 4, 2, 2).toNonIndexed();
		creaseFolds(sheet, 0.01, true);
		expect(countCreases(sheet)).toBe(24);
	});
});
