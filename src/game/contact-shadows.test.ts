import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import { ContactShadows } from './contact-shadows';

/**
 * Where a disc is, and how big.
 * @param shadows - The discs.
 * @param index - Which one.
 * @returns Its place and size.
 */
const read = (
	shadows: ContactShadows,
	index: number,
): { position: Vector3; scale: Vector3 } => {
	const matrix = new Matrix4();
	shadows.mesh.getMatrixAt(index, matrix);
	return {
		position: new Vector3().setFromMatrixPosition(matrix),
		scale: new Vector3().setFromMatrixScale(matrix),
	};
};

describe('ContactShadows', () => {
	it('lies just above the ground, tilted with it', () => {
		const shadows = new ContactShadows(4, (x) => x * 0.5);
		shadows.add(2, -10, 1.5, 0.5);
		const { position, scale } = read(shadows, 0);
		expect(position.y).toBeGreaterThan(position.x * 0.5);
		expect(position.distanceTo(new Vector3(2, 1, -10))).toBeLessThan(0.1);
		expect(scale.x).toBeCloseTo(1.5);
		expect(scale.z).toBeCloseTo(0.5);
		// Its own up is square to the ground.
		const matrix = new Matrix4();
		shadows.mesh.getMatrixAt(0, matrix);
		const up = new Vector3().setFromMatrixColumn(matrix, 1);
		expect(up.dot(new Vector3(1, 0.5, 0))).toBeCloseTo(0);
		shadows.dispose();
	});

	it('leaves out anything too small to see, and stops when full', () => {
		const shadows = new ContactShadows(2, () => 0);
		shadows.add(0, 0, 0);
		expect(shadows.mesh.count).toBe(0);
		for (let i = 0; i < 5; i++) {
			shadows.add(i, 0, 1);
		}
		expect(shadows.mesh.count).toBe(2);
		shadows.clear();
		expect(shadows.mesh.count).toBe(0);
		shadows.dispose();
	});
});
