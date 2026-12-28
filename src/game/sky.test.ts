import { Color, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import type { Atmosphere } from './atmosphere';
import { createSky } from './sky';
import { STAR_DISTANCE } from './world';

const atmosphere: Atmosphere = {
	timeOfDay: 'day',
	fog: new Color(0.8, 0.8, 0.8),
	zenith: new Color(0.2, 0.4, 0.8),
	sun: new Color(1, 0.9, 0.7),
	sunIntensity: 1,
	sky: new Color(1, 1, 1),
	ground: new Color(0, 0, 0),
	skyIntensity: 1,
	fillIntensity: 1,
	environmentIntensity: 1,
	lantern: new Color(1, 0.5, 0),
	lanternIntensity: 0,
	stars: false,
};

describe('createSky', () => {
	// Low, so its glow stays clear of the sky overhead.
	const sunDirection = new Vector3(20, 0, 15);

	it("is the haze's own colour at the horizon, and clear overhead", () => {
		const { geometry } = createSky(atmosphere, sunDirection);
		const position = geometry.getAttribute('position');
		const color = geometry.getAttribute('color');
		const point = new Vector3();
		let overhead = 0;
		for (let i = 0; i < position.count; i++) {
			point.fromBufferAttribute(position, i);
			// The dome alone, past the clouds and the sun.
			if (point.length() < STAR_DISTANCE) {
				continue;
			}
			if (point.y <= 0) {
				expect(color.getX(i)).toBeCloseTo(atmosphere.fog.r);
				expect(color.getZ(i)).toBeCloseTo(atmosphere.fog.b);
			} else if (point.y > 1000) {
				overhead++;
				expect(color.getX(i)).toBeCloseTo(atmosphere.zenith.r);
			}
		}
		expect(overhead).toBeGreaterThan(0);
		geometry.dispose();
	});

	it('is all past the farthest mountain, and within sight', () => {
		const { geometry } = createSky(atmosphere, sunDirection);
		const position = geometry.getAttribute('position');
		const point = new Vector3();
		for (let i = 0; i < position.count; i++) {
			const distance = point.fromBufferAttribute(position, i).length();
			expect(distance).toBeGreaterThan(900);
			expect(distance).toBeLessThan(1200);
		}
		geometry.dispose();
	});
});
