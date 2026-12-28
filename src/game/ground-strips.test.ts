import { type Mesh, MeshLambertMaterial } from 'three';
import { describe, expect, it } from 'vitest';

import { GroundStrips } from './ground-strips';
import {
	APPEAR_AHEAD,
	CHUNK_LENGTH,
	GROUND_CHUNKS,
	GROUND_RECYCLE_DISTANCE,
	createGroundChunk,
	shapeGroundChunk,
} from './world';

// Where I am as the first strip falls far enough behind me to leapfrog.
const leapAt = -CHUNK_LENGTH - GROUND_RECYCLE_DISTANCE - 0.1;
// Where that strip goes.
const leapTo = -CHUNK_LENGTH / 2 - CHUNK_LENGTH * GROUND_CHUNKS;

const numbers = (mesh: Mesh, name: string): number[] => [
	...mesh.geometry.getAttribute(name).array,
];

const furthest = ({ strips }: GroundStrips): number =>
	Math.min(...strips.map(({ position }) => position.z - CHUNK_LENGTH / 2));

describe('GroundStrips', () => {
	it('reshapes a strip a little each step, moving it once finished', () => {
		const ground = new GroundStrips(new MeshLambertMaterial());
		const [strip] = ground.strips;
		ground.update(leapAt);
		expect(strip.position.z).toBe(-CHUNK_LENGTH / 2);
		for (let i = 0; i < 20; i++) {
			ground.update(leapAt);
		}
		expect(strip.position.z).toBe(leapTo);

		// Just as if it had been shaped in one go.
		const whole = createGroundChunk(new MeshLambertMaterial());
		shapeGroundChunk(whole, leapTo);
		for (const name of ['position', 'color', 'normal']) {
			expect(numbers(strip, name)).toEqual(numbers(whole, name));
		}
	});

	it('always reaches past the haze, at my fastest and the slowest frames', () => {
		const ground = new GroundStrips(new MeshLambertMaterial());
		for (let z = 0; z > -1500; z -= 38 / 20) {
			ground.update(z);
			expect(furthest(ground)).toBeLessThanOrEqual(z - APPEAR_AHEAD);
		}
	});

	it('keeps up at once with a big jump', () => {
		const ground = new GroundStrips(new MeshLambertMaterial());
		ground.update(-5000);
		expect(furthest(ground)).toBeLessThanOrEqual(-5000 - APPEAR_AHEAD);
		const nearest = Math.max(
			...ground.strips.map(({ position }) => position.z),
		);
		expect(nearest + CHUNK_LENGTH / 2).toBeGreaterThanOrEqual(-5000);
	});
});
