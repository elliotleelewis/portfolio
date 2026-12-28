import {
	BufferAttribute,
	BufferGeometry,
	Color,
	ConeGeometry,
	Float32BufferAttribute,
	Group,
	MathUtils,
	Mesh,
	MeshLambertMaterial,
	Points,
	PointsMaterial,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { createSheet, meadowColour, paintFolds } from './ground';
import { SMOOTH_HAZE_ORDER } from './haze';
import { patchyNoise } from './noise';

// Steepness of the mountainside, in radians.
export const SLOPE_ANGLE = 0.24;

// Half-width of the part of the slope the player can roll over.
export const LANE_HALF_WIDTH = 24;

// The haze on the mountain: where it starts, and where it hides everything,
// in metres from the camera.
export const FOG_NEAR = 35;
export const FOG_FAR = 240;

// How far ahead of me anything new (ground, trees, easter eggs) is put, so
// it's already lost in the haze when it appears rather than popping in. The
// camera sits behind me, but the haze thins towards the edges of the view,
// so this leaves some room past FOG_FAR.
export const APPEAR_AHEAD = 270;

// Length of each recycled strip of ground.
export const CHUNK_LENGTH = 120;
// How many strips there are, leapfrogging each other as I roll.
export const GROUND_CHUNKS = 4;
// A strip leapfrogs ahead once it's this far behind me.
export const GROUND_RECYCLE_DISTANCE = 30;

const chunkWidth = 200;

/**
 * Height of the terrain at a point, in slope-local coordinates. Gentle bumps
 * in the middle, rising into banks on either side.
 * @param x - Lateral position.
 * @param z - Position down the slope (negative is further down).
 * @returns The terrain height.
 */
export const terrainHeight = (x: number, z: number): number => {
	const bumps =
		0.12 * Math.sin(x * 0.21 + z * 0.13) +
		0.08 * Math.sin(x * 0.47 - z * 0.31) +
		0.06 * Math.sin(z * 0.73 + x * 0.11);
	const bank = Math.max(0, Math.abs(x) - LANE_HALF_WIDTH - 2);
	const rough =
		bank > 0
			? Math.sin(x * 0.17 + z * 0.09) * 1.5 + Math.sin(z * 0.23) * 1.2
			: 0;
	return (
		bumps +
		bank * bank * 0.035 +
		bank * 0.25 +
		rough * Math.min(1, bank / 8)
	);
};

const rock = new Color('#8b8f8c');

/**
 * The colour of the mountainside at a spot: the meadow, turning to rock up
 * the banks.
 * @param x - Across the slope.
 * @param z - Down the slope.
 * @param into - Where to put the colour.
 * @returns `into`.
 */
const mountainsideColour = (x: number, z: number, into: Color): Color => {
	meadowColour(x, z, into);
	const bank = Math.max(0, Math.abs(x) - LANE_HALF_WIDTH - 2);
	return bank > 0
		? into.lerp(
				rock,
				MathUtils.clamp(
					bank / 30 + (patchyNoise(x, z, 12) - 0.5) * 0.5,
					0,
					0.7,
				),
			)
		: into;
};

/**
 * Shapes and colours some of a ground chunk's folds for around `centerZ`,
 * without showing them yet: {@link finishGroundChunk} does, once they're all
 * done.
 * @param mesh - The chunk to re-shape.
 * @param centerZ - The chunk's new centre along the slope.
 * @param from - How far through its folds to start, from 0 to 1.
 * @param to - How far through its folds to stop.
 */
export const shapeGroundFolds = (
	mesh: Mesh,
	centerZ: number,
	from: number,
	to: number,
): void => {
	const { geometry } = mesh;
	const position = geometry.getAttribute('position');
	const folds = position.count / 3;
	const [first, last] = [from, to].map((k) => Math.round(folds * k) * 3);
	for (let i = first; i < last; i++) {
		position.setY(
			i,
			terrainHeight(position.getX(i), position.getZ(i) + centerZ),
		);
	}
	paintFolds(geometry, centerZ, mountainsideColour, first, last);
};

/**
 * Moves a ground chunk to where its folds have been shaped for.
 * @param mesh - The chunk.
 * @param centerZ - The chunk's new centre along the slope.
 */
export const finishGroundChunk = (mesh: Mesh, centerZ: number): void => {
	const { geometry } = mesh;
	mesh.position.z = centerZ;
	geometry.getAttribute('position').needsUpdate = true;
	geometry.computeVertexNormals();
	geometry.computeBoundingSphere();
};

/**
 * Re-shapes a ground chunk so it continues the terrain around `centerZ`, all
 * in one go.
 * @param mesh - The chunk to re-shape.
 * @param centerZ - The chunk's new centre along the slope.
 */
export const shapeGroundChunk = (mesh: Mesh, centerZ: number): void => {
	shapeGroundFolds(mesh, centerZ, 0, 1);
	finishGroundChunk(mesh, centerZ);
};

/**
 * Creates a strip of ground. Its shape is set with {@link shapeGroundChunk}.
 * @param material - Shared ground material.
 * @param length - Length of the strip.
 * @param isScattered - Whether its folds are scattered (`createSheet`).
 * @returns The ground mesh.
 */
export const createGroundChunk = (
	material: MeshLambertMaterial,
	length = CHUNK_LENGTH,
	isScattered = true,
): Mesh => {
	const geometry = createSheet(
		chunkWidth,
		length,
		50,
		Math.round(length / 4),
		isScattered,
	);
	const mesh = new Mesh(geometry, material);
	mesh.receiveShadow = true;
	mesh.renderOrder = SMOOTH_HAZE_ORDER;
	return mesh;
};

// How far the flat ledge I start on reaches under the top of the slope, so
// there's never a crack between the two to see the sky through.
const ledgeOverlap = 4;
// How far below the slope the ledge's hidden edge sits.
const ledgeTuck = 0.15;

/**
 * The height of the mountainside's surface, in the ledge's (world) space.
 * @param x - Lateral position.
 * @param z - Position down the mountain, below the ledge's edge (z < 0).
 * @returns The slope's height there.
 */
export const slopeSurfaceHeight = (x: number, z: number): number => {
	const cos = Math.cos(SLOPE_ANGLE);
	const sin = Math.sin(SLOPE_ANGLE);
	// Find the point on the slope that lands at z once tilted.
	let slopeZ = z / cos;
	for (let i = 0; i < 4; i++) {
		slopeZ = (z + terrainHeight(x, slopeZ) * sin) / cos;
	}
	return terrainHeight(x, slopeZ) * cos + slopeZ * sin;
};

/**
 * Creates the flat ledge I start on. Its far edge tucks just under the top
 * of the slope, so the two always meet without a gap.
 * @param material - Shared ground material.
 * @param length - How far back from the slope the ledge goes.
 * @returns The ledge mesh.
 */
export const createLedge = (
	material: MeshLambertMaterial,
	length: number,
): Mesh => {
	// Unscattered, so a row of its corners is exactly where the slope starts.
	const ledge = createGroundChunk(material, length + ledgeOverlap, false);
	shapeGroundChunk(ledge, (length - ledgeOverlap) / 2);
	const position = ledge.geometry.getAttribute('position');
	for (let i = 0; i < position.count; i++) {
		const z = position.getZ(i) + ledge.position.z;
		if (z >= 0) {
			continue;
		}
		const x = position.getX(i);
		const tuck = ledgeTuck * Math.min(1, -z / ledgeOverlap);
		position.setY(i, slopeSurfaceHeight(x, z) - tuck);
	}
	position.needsUpdate = true;
	ledge.geometry.computeVertexNormals();
	ledge.geometry.computeBoundingSphere();
	return ledge;
};

/**
 * Builds a ring of hazy, snow-capped peaks that stays on the horizon.
 * @param fogColor - Colour the peaks fade toward with distance.
 * @returns A group of mountains centred on the origin.
 */
export const createMountains = (fogColor: Color): Group => {
	const group = new Group();
	const material = new MeshLambertMaterial({
		color: '#aeb6ba',
		vertexColors: true,
		flatShading: true,
		fog: false,
	});
	const rock = new Color('#59636b');
	const forest = new Color('#2c4631');
	const snow = new Color('#f4f6f7');
	const c = new Color();
	let seed = 7;
	const random = (): number => {
		seed = (seed * 16_807) % 2_147_483_647;
		return (seed - 1) / 2_147_483_646;
	};

	const peaks: [angle: number, distance: number, height: number][] = [];
	for (let i = 0; i < 26; i++) {
		peaks.push([
			(i / 26) * Math.PI * 2 + random() * 0.2,
			480 + random() * 260,
			150 + random() * 150,
		]);
	}
	// Big ridges either side of the opening shot, like the photo.
	peaks.push([Math.PI * 0.64, 420, 330], [Math.PI * 0.36, 560, 300]);

	const createPeak = (
		radius: number,
		height: number,
		haze: number,
	): BufferGeometry => {
		const geometry = new ConeGeometry(radius, height, 14, 8);
		const position = geometry.getAttribute('position');
		const phase = random() * 10;
		const colors = new Float32Array(position.count * 3);
		for (let i = 0; i < position.count; i++) {
			const x = position.getX(i);
			const z = position.getZ(i);
			const t = position.getY(i) / height + 0.5;
			// Ridges and gullies; a function of angle so the seam stays closed.
			const theta = Math.atan2(z, x);
			const ridges =
				1 +
				0.14 * Math.sin(3 * theta + phase) +
				0.08 * Math.sin(7 * theta + phase * 2) * (1 - t);
			position.setX(i, x * ridges);
			position.setZ(i, z * ridges);
			const noise = Math.sin(theta * 5 + phase + t * 9) * 0.08;
			if (t + noise > 0.86) {
				c.copy(snow);
			} else if (t + noise < 0.55) {
				c.copy(forest);
			} else {
				c.copy(rock);
			}
			c.lerp(fogColor, haze + t * 0.15);
			colors.set([c.r, c.g, c.b], i * 3);
		}
		geometry.setAttribute('color', new BufferAttribute(colors, 3));
		geometry.rotateY(random() * Math.PI);
		return geometry;
	};

	// Each mountain is a massif: a main summit flanked by lower shoulders.
	const parts: BufferGeometry[] = [];
	for (const [angle, distance, height] of peaks) {
		const haze = Math.min(0.6, 0.1 + distance / 1800);
		const radius = Math.min(
			height * (0.8 + random() * 0.4),
			distance * 0.45,
		);
		const x = Math.cos(angle) * distance;
		const z = -Math.sin(angle) * distance;
		// Perpendicular to the line of sight, so shoulders widen the skyline.
		const sideX = Math.sin(angle);
		const sideZ = Math.cos(angle);
		for (const [offset, scale] of [
			[0, 1],
			[-0.6, 0.55 + random() * 0.2],
			[0.65, 0.5 + random() * 0.25],
		] as const) {
			const h = height * scale;
			parts.push(
				createPeak(radius * (0.6 + scale * 0.4), h, haze).translate(
					x + sideX * radius * offset,
					h / 2 - 150,
					z + sideZ * radius * offset,
				),
			);
		}
	}
	const geometry = mergeGeometries(parts);
	for (const part of parts) {
		part.dispose();
	}
	geometry.computeVertexNormals();
	group.add(new Mesh(geometry, material));
	return group;
};

// How far off the stars are: past the farthest mountain, and inside what
// the camera can see (1200).
export const STAR_DISTANCE = 1000;

/**
 * Scatters stars across the sky, above the mountains, as one draw call.
 * @param color - Their colour.
 * @param count - How many there are.
 * @returns The stars, centred on the origin.
 */
export const createStars = (
	color: Color,
	count = 600,
): Points<BufferGeometry, PointsMaterial> => {
	let seed = 11;
	const random = (): number => {
		seed = (seed * 16_807) % 2_147_483_647;
		return (seed - 1) / 2_147_483_646;
	};
	const positions: number[] = [];
	for (let i = 0; i < count; i++) {
		const angle = random() * Math.PI * 2;
		// Even across the dome, rather than bunched at the top.
		const height = 0.05 + random() * 0.95;
		const across = Math.sqrt(1 - height * height);
		positions.push(
			Math.cos(angle) * across * STAR_DISTANCE,
			height * STAR_DISTANCE,
			Math.sin(angle) * across * STAR_DISTANCE,
		);
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
	return new Points(
		geometry,
		new PointsMaterial({
			color,
			size: 1.5,
			sizeAttenuation: false,
			fog: false,
		}),
	);
};
