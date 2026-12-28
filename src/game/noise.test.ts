import { describe, expect, it } from 'vitest';

import { patchyNoise, smoothNoise } from './noise';

describe('noise', () => {
	it('is the same every time for the same spot', () => {
		expect(patchyNoise(3.2, -1400.5, 20)).toBe(
			patchyNoise(3.2, -1400.5, 20),
		);
	});

	it('stays from 0 to 1, and uses most of that', () => {
		const values = Array.from({ length: 4000 }, (_value, i) =>
			patchyNoise((i % 63) * 3.7 - 100, -i * 1.3, 20),
		);
		expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
		expect(Math.max(...values)).toBeLessThanOrEqual(1);
		expect(Math.min(...values)).toBeLessThan(0.3);
		expect(Math.max(...values)).toBeGreaterThan(0.7);
	});

	it('is smooth, with no steps between one spot and the next', () => {
		for (let x = -5; x < 5; x += 0.01) {
			const step = Math.abs(
				smoothNoise(x, -7.3) - smoothNoise(x + 0.01, -7.3),
			);
			expect(step).toBeLessThan(0.02);
		}
	});
});
