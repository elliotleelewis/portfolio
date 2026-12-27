/**
 * A steady "random" number for a whole-numbered spot.
 * @param x - Across.
 * @param z - Along.
 * @returns A number from 0 to 1, the same every time for the same spot.
 */
const scatter = (x: number, z: number): number => {
	const mixed = Math.imul(x, 374_761_393) + Math.imul(z, 668_265_263);
	const stirred = Math.imul(mixed ^ (mixed >>> 13), 1_274_126_177);
	return ((stirred ^ (stirred >>> 16)) >>> 0) / 4_294_967_295;
};

/**
 * Smooth noise: random numbers a metre apart, blended in between.
 * @param x - Across.
 * @param z - Along.
 * @returns A number from 0 to 1, the same every time for the same spot.
 */
export const smoothNoise = (x: number, z: number): number => {
	const left = Math.floor(x);
	const back = Math.floor(z);
	const across = x - left;
	const along = z - back;
	const u = across * across * (3 - 2 * across);
	const v = along * along * (3 - 2 * along);
	const near = scatter(left, back) * (1 - u) + scatter(left + 1, back) * u;
	const far =
		scatter(left, back + 1) * (1 - u) + scatter(left + 1, back + 1) * u;
	return near * (1 - v) + far * v;
};

// How many layers of noise, each half the size and strength of the last.
const layers = 3;

/**
 * Noise with detail at a few sizes, like the patches in a meadow.
 * @param x - Across.
 * @param z - Along.
 * @param size - How big the biggest patches are, in metres.
 * @returns A number from 0 to 1, mostly near the middle.
 */
export const patchyNoise = (x: number, z: number, size: number): number => {
	let sum = 0;
	let total = 0;
	for (let i = 0; i < layers; i++) {
		const scale = 2 ** i;
		// Each layer from somewhere else, so they don't line up.
		sum +=
			smoothNoise((x / size) * scale + i * 37, (z / size) * scale) /
			scale;
		total += 1 / scale;
	}
	return sum / total;
};
