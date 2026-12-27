import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import { MOTE_COUNT, Motes } from './motes';

/**
 * Where every mote is in the world, and how big.
 * @param motes - The motes.
 * @returns Their places and sizes.
 */
const read = (motes: Motes): { at: Vector3; size: number }[] =>
	Array.from({ length: MOTE_COUNT }, (_value, i) => {
		const matrix = new Matrix4();
		motes.mesh.getMatrixAt(i, matrix);
		const size = new Vector3().setFromMatrixScale(matrix).x;
		return {
			at: new Vector3()
				.setFromMatrixPosition(matrix)
				.applyMatrix4(motes.mesh.matrixWorld),
			size,
		};
	});

describe('Motes', () => {
	it('stays around me, however far I roll', () => {
		const motes = new Motes(0.24);
		const me = new Vector3(4, -240, -1000);
		motes.update(1 / 60, me, me.clone().add(new Vector3(6, 4, 6)));
		for (const { at } of read(motes)) {
			expect(at.distanceTo(me)).toBeLessThan(40);
		}
		motes.dispose();
	});

	it('hangs still in the air as I roll past, for reduced motion', () => {
		const motes = new Motes(0.24, true);
		const camera = new Vector3(0, 0, 100);
		motes.update(1, new Vector3(), camera);
		const before = read(motes);
		motes.update(1, new Vector3(0, 0, -0.5), camera);
		const after = read(motes);
		const moved = before.filter(
			({ at }, i) => at.distanceTo(after[i].at) > 0.01,
		);
		// All but the few that wrapped round the edge of the box.
		expect(moved.length).toBeLessThan(MOTE_COUNT / 4);
		motes.dispose();
	});

	it('shrinks away from the camera, rather than loom in front of it', () => {
		const motes = new Motes(0);
		const camera = new Vector3(0, 3, 0);
		for (let i = 0; i < 200; i++) {
			motes.update(0.5, new Vector3(), camera);
			for (const { at, size } of read(motes)) {
				if (at.distanceTo(camera) < 3) {
					expect(size).toBeCloseTo(0);
				}
			}
		}
		motes.dispose();
	});
});
