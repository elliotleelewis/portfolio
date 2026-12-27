import { ShaderChunk } from 'three';

/**
 * Swaps one piece of three.js's shader code for another, in every material
 * compiled from then on. Doing it again changes nothing.
 * @param chunk - The shader chunk's name.
 * @param from - The code to replace.
 * @param to - What to replace it with.
 */
export const patchShader = (
	chunk: 'fog_fragment' | 'fog_vertex' | 'tonemapping_pars_fragment',
	from: string,
	to: string,
): void => {
	if (ShaderChunk[chunk].includes(to)) {
		return;
	}
	if (!ShaderChunk[chunk].includes(from)) {
		throw new Error(
			`three.js's ${chunk} shader has changed: update its patch`,
		);
	}
	ShaderChunk[chunk] = ShaderChunk[chunk].replace(from, () => to);
};
