import {
	BufferAttribute,
	type BufferGeometry,
	Color,
	PlaneGeometry,
} from 'three';

import { creaseFolds } from './look/creases';
import { steadyRandom } from './look/paper';
import { patchyNoise, smoothNoise } from './noise';

const grass = new Color('#6d8448');
const scrub = new Color('#51683a');
const dirt = new Color('#8a7a5a');

// How big the patches of scrub, and of bare dirt, are in metres.
const scrubSize = 26;
const dirtSize = 34;
// How wide its creases are, in metres.
const creaseWidth = 0.016;
// How far its corners are scattered, as a share of a square, so its folds
// don't line up in a grid.
const scatter = 0.62;
// How much lighter or darker a fold can be than its paper (models/README.md).
const folds = 0.06;

/**
 * How far one number is between two others, eased at both ends.
 * @param value - The number.
 * @param from - Where it starts.
 * @param to - Where it ends.
 * @returns From 0 to 1.
 */
const between = (value: number, from: number, to: number): number => {
	const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
	return t * t * (3 - 2 * t);
};

/**
 * The colour of the meadow at a spot: grass, with patches of scrub and dirt.
 * @param x - Across the slope.
 * @param z - Down the slope.
 * @param into - Where to put the colour.
 * @returns `into`.
 */
export const meadowColour = (x: number, z: number, into: Color): Color =>
	into
		.copy(grass)
		.lerp(scrub, between(patchyNoise(x, z, scrubSize), 0.35, 0.65))
		.lerp(
			dirt,
			0.6 * between(patchyNoise(x + 500, z, dirtSize), 0.62, 0.74),
		);

/**
 * A flat sheet of ground, each of its triangles a fold of its own, so it can
 * have its own colour (see {@link paintFolds}).
 * @param width - How wide it is.
 * @param length - How long it is.
 * @param across - How many squares across.
 * @param along - How many squares along.
 * @param isScattered - Whether its folds are scattered, all but its edges',
 * so sheets still meet.
 * @returns The sheet, lying flat.
 */
export const createSheet = (
	width: number,
	length: number,
	across: number,
	along: number,
	isScattered = true,
): BufferGeometry => {
	const plane = new PlaneGeometry(width, length, across, along);
	plane.rotateX(-Math.PI / 2);
	if (isScattered) {
		const position = plane.getAttribute('position');
		const random = steadyRandom(17);
		for (let row = 1; row < along; row++) {
			for (let column = 1; column < across; column++) {
				const i = row * (across + 1) + column;
				const x = (random() - 0.5) * scatter * (width / across);
				const z = (random() - 0.5) * scatter * (length / along);
				position.setX(i, position.getX(i) + x);
				position.setZ(i, position.getZ(i) + z);
			}
		}
	}
	const sheet = plane.toNonIndexed();
	plane.dispose();
	// Untextured, so it needs none.
	sheet.deleteAttribute('uv');
	const { count } = sheet.getAttribute('position');
	sheet.setAttribute(
		'color',
		new BufferAttribute(new Float32Array(count * 3), 3),
	);
	creaseFolds(sheet, creaseWidth, true);
	return sheet;
};

/**
 * Paints a sheet as folded paper: each triangle one flat colour, a little
 * lighter or darker than its paper.
 * @param sheet - The sheet, from {@link createSheet}.
 * @param offsetZ - How far down the slope the sheet is.
 * @param colourAt - The ground's colour at a spot.
 * @param from - The first corner to paint, at the start of a triangle.
 * @param to - The corner to stop before.
 */
export const paintFolds = (
	sheet: BufferGeometry,
	offsetZ: number,
	colourAt: (x: number, z: number, into: Color) => Color,
	from = 0,
	to = sheet.getAttribute('position').count,
): void => {
	const position = sheet.getAttribute('position');
	const color = sheet.getAttribute('color');
	const c = new Color();
	for (let i = from; i < to; i += 3) {
		const x =
			(position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) /
			3;
		const z =
			(position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) /
				3 +
			offsetZ;
		// Spread out, so neighbouring folds' shades have nothing to do with
		// each other.
		const shade = 1 + (smoothNoise(x * 7.3, z * 7.3) * 2 - 1) * folds;
		colourAt(x, z, c).multiplyScalar(shade);
		for (let corner = i; corner < i + 3; corner++) {
			color.setXYZ(corner, c.r, c.g, c.b);
		}
	}
	// Sent to the graphics card once it's all painted.
	if (to === position.count) {
		color.needsUpdate = true;
	}
};
