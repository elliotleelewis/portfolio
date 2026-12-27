import { ShaderChunk } from 'three';
import { describe, expect, it } from 'vitest';

import { gradeColours } from './grade';

describe('gradeColours', () => {
	it("grades on top of the film's tone mapping, and only once", () => {
		gradeColours();
		const once = ShaderChunk.tonemapping_pars_fragment;
		expect(once).toContain('vec3 film = ACESFilmicToneMapping( color );');
		gradeColours();
		expect(ShaderChunk.tonemapping_pars_fragment).toBe(once);
	});
});
