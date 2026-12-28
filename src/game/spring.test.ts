import { describe, expect, it } from 'vitest';

import { Spring } from './spring';

describe('Spring', () => {
	it('swings away when knocked, past rest on its way back, then settles', () => {
		const spring = new Spring(2, 0.3);
		spring.knock(5);
		const values: number[] = [];
		for (let i = 0; i < 180; i++) {
			spring.update(1 / 60);
			values.push(spring.value);
		}
		expect(Math.max(...values)).toBeGreaterThan(0.2);
		expect(Math.min(...values)).toBeLessThan(-0.05);
		expect(spring.value).toBeCloseTo(0);
	});

	it('stays in hand over the longest steps', () => {
		const spring = new Spring(2.8, 0.3);
		spring.knock(5);
		for (let i = 0; i < 60; i++) {
			spring.update(1 / 20);
			expect(Math.abs(spring.value)).toBeLessThan(1);
		}
		expect(spring.value).toBeCloseTo(0);
	});
});
