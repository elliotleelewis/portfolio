import { Color, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import { type Atmosphere, readAtmosphere } from './atmosphere';
import { LightShafts } from './light-shafts';

const sun = new Vector3(20, 40, 15);
const day: Atmosphere = readAtmosphere(() => 'oklch(80% 0.1 80)', 'day');
const night: Atmosphere = readAtmosphere(() => 'oklch(80% 0.1 80)', 'night');

/**
 * Where each light is, and how bright.
 * @param shafts - The lights.
 * @returns Each one's middle, in world space, and brightness.
 */
const read = (shafts: LightShafts): { at: Vector3; light: number }[] => {
	shafts.mesh.updateMatrixWorld();
	return Array.from({ length: shafts.mesh.count }, (_value, i) => {
		const matrix = new Matrix4();
		const color = new Color();
		shafts.mesh.getMatrixAt(i, matrix);
		shafts.mesh.getColorAt(i, color);
		return {
			at: new Vector3()
				.setFromMatrixPosition(matrix)
				.applyMatrix4(shafts.mesh.matrixWorld),
			light: color.r,
		};
	});
};

describe('LightShafts', () => {
	it('stay where they are on the mountain as I roll past', () => {
		const shafts = new LightShafts(0.24, sun);
		shafts.light(day);
		const camera = new Vector3(6, 4, 30);
		shafts.update(new Vector3(0, 0, 0), camera);
		const before = read(shafts);
		shafts.update(new Vector3(0, -0.24, -1), camera);
		const after = read(shafts);
		expect(before.length).toBeGreaterThan(2);
		const stayed = before.filter(({ at }) =>
			after.some((other) => other.at.distanceTo(at) < 0.001),
		);
		expect(stayed.length).toBeGreaterThanOrEqual(before.length - 1);
		shafts.dispose();
	});

	it('come and go gently, never popping in, however far I roll', () => {
		const shafts = new LightShafts(0, sun);
		shafts.light(day);
		let last: { at: Vector3; light: number }[] | undefined;
		for (let z = 0; z > -300; z -= 0.5) {
			const x = Math.sin(z / 20) * 20;
			shafts.update(new Vector3(x, 0, z), new Vector3(x + 6, 4, z + 6));
			const now = read(shafts);
			for (const { at, light } of now) {
				const was =
					last?.find((other) => other.at.distanceTo(at) < 0.001)
						?.light ?? 0;
				if (last) {
					expect(Math.abs(light - was)).toBeLessThan(0.025);
				}
			}
			last = now;
		}
		shafts.dispose();
	});

	it('are fainter by night', () => {
		const shafts = new LightShafts(0, sun);
		const brightest = (atmosphere: Atmosphere): number => {
			shafts.light(atmosphere);
			shafts.update(new Vector3(3, 0, -40), new Vector3(9, 4, -34));
			return Math.max(...read(shafts).map(({ light }) => light));
		};
		expect(brightest(night)).toBeLessThan(brightest(day));
		shafts.dispose();
	});
});
