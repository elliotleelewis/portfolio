import { describe, expect, it } from 'vitest';

import { Tumble } from './tumble';

const dt = 1 / 60;

describe('Tumble', () => {
	it('squashes as I hit something, hops, and lands', () => {
		const tumble = new Tumble();
		tumble.hit(6);
		tumble.update(dt);
		expect(tumble.stretch).toBeLessThan(0);
		expect(tumble.height).toBeGreaterThan(0);
		expect(tumble.isWincing).toBe(true);
		const landings: number[] = [];
		for (let i = 0; i < 240; i++) {
			const impact = tumble.update(dt);
			if (impact > 0) {
				landings.push(impact);
			}
		}
		// A bounce, then down for good.
		expect(landings).toHaveLength(2);
		expect(landings[1]).toBeLessThan(landings[0]);
		expect(tumble.height).toBe(0);
		expect(tumble.stretch).toBeCloseTo(0);
		expect(tumble.isWincing).toBe(false);
	});

	it('never squashes me flat, however many things I hit', () => {
		const tumble = new Tumble();
		for (let i = 0; i < 60; i++) {
			tumble.hit(6);
			tumble.update(dt);
			expect(Math.abs(tumble.stretch)).toBeLessThan(0.3);
		}
	});

	it('puts my weight on whatever is on the ground, and none in the air', () => {
		const tumble = new Tumble();
		for (let i = 0; i < 60; i++) {
			tumble.bear([0, 0.25, 2, 2], dt);
		}
		const [lowest, near, ...raised] = tumble.weights;
		expect(lowest).toBeCloseTo(1);
		expect(near).toBeCloseTo(0.5);
		expect(raised).toEqual([0, 0]);
		tumble.hit(20);
		for (let i = 0; i < 60; i++) {
			tumble.update(dt);
			tumble.bear([0, 0.25, 2, 2], dt);
		}
		expect(tumble.weights[0]).toBeCloseTo(0);
	});
});
