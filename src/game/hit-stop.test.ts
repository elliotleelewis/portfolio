import { describe, expect, it } from 'vitest';

import { HitStop } from './hit-stop';

describe('HitStop', () => {
	it('lets time run as normal until something is hit', () => {
		expect(new HitStop().pass(1 / 60)).toBe(1 / 60);
	});

	it('holds time almost still, then lets it run on', () => {
		const stop = new HitStop();
		stop.hold(0.2);
		expect(stop.pass(0.05)).toBeLessThan(0.005);
		let passed = 0;
		for (let i = 0; i < 20; i++) {
			passed += stop.pass(0.01);
		}
		expect(passed).toBeGreaterThan(0.05);
		expect(passed).toBeLessThan(0.15);
		expect(stop.pass(0.01)).toBe(0.01);
	});

	it('keeps to the longer of two holds', () => {
		const stop = new HitStop();
		stop.hold(0.2);
		stop.hold(0.05);
		stop.pass(0.06);
		expect(stop.pass(0.01)).toBeLessThan(0.005);
	});
});
