import { ShaderLib } from 'three';
import { describe, expect, it } from 'vitest';

import { createGrain, makePaper } from './grain';

describe('createGrain', () => {
	it('is level and mid-toned on average, so paper keeps its colour', () => {
		const { data } = createGrain().image;
		const sums = [0, 0, 0];
		const count = (data?.length ?? 0) / 4;
		for (let i = 0; i < count; i++) {
			for (const channel of [0, 1, 2]) {
				sums[channel] += data?.[i * 4 + channel] ?? 0;
			}
		}
		for (const sum of sums) {
			expect(sum / count / 255).toBeGreaterThan(0.46);
			expect(sum / count / 255).toBeLessThan(0.54);
		}
	});

	it('is shared, not copied, by each material', () => {
		const grain = createGrain();
		expect(grain.clone()).toBe(grain);
	});
});

describe('makePaper', () => {
	it('puts grain in every matte material, only once', () => {
		makePaper();
		const once = ShaderLib.physical.fragmentShader;
		expect(once).toContain('uniform sampler2D paperGrain;');
		expect(ShaderLib.lambert.vertexShader).toContain('vCrease = crease;');
		makePaper();
		expect(ShaderLib.physical.fragmentShader).toBe(once);
	});

	it('only works out the fibres close up, as they cost a phone a lot', () => {
		makePaper();
		for (const { fragmentShader } of [
			ShaderLib.physical,
			ShaderLib.lambert,
		]) {
			const [everywhere, closeUp] = fragmentShader.split(
				'if ( close > 0.0 ) {',
				2,
			);
			expect(everywhere).not.toContain('sheet * 2.5');
			expect(closeUp).toContain('sheet * 2.5');
		}
	});
});
