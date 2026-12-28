import {
	BufferGeometry,
	Color,
	DoubleSide,
	Float32BufferAttribute,
	MathUtils,
	Mesh,
	MeshBasicMaterial,
	SphereGeometry,
	Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import type { Atmosphere } from './atmosphere';
import { oval, steadyRandom } from './look/paper';

// How far off the sky is: past the stars (STAR_DISTANCE in world.ts), and
// inside what the camera can see (1200).
const skyDistance = 1100;
// How far off the clouds, and the sun or moon, are: past the farthest
// mountain, and in front of the stars.
const cloudDistance = 960;
// How high up the haze starts to clear, and where the sky's its own colour,
// as a share of straight up.
const hazeTop = 0.02;
const clearSky = 0.6;
// How much of the sun's colour the sky round it catches.
const sunGlow = 0.55;
const cloudCount = 13;
// How big across the sun or moon is, from its middle.
const sunSize = 42;

/**
 * Paints every corner of a shape one colour.
 * @param geometry - The shape.
 * @param color - The colour.
 * @returns The shape.
 */
const paint = (geometry: BufferGeometry, color: Color): BufferGeometry => {
	const { count } = geometry.getAttribute('position');
	const colours = Array.from({ length: count }, () => color.toArray()).flat();
	return geometry.setAttribute(
		'color',
		new Float32BufferAttribute(colours, 3),
	);
};

/**
 * The dome of the sky: the haze's own colour at the horizon and below, so
 * what fades into the haze fades into the sky, and clear overhead.
 * @param fog - The haze's colour.
 * @param zenith - The sky's colour, overhead.
 * @param sun - The sun's colour, which the sky round it catches.
 * @param sunDirection - Which way the sun is.
 * @returns The dome.
 */
const createDome = (
	fog: Color,
	zenith: Color,
	sun: Color,
	sunDirection: Vector3,
): BufferGeometry => {
	const sphere = new SphereGeometry(skyDistance, 16, 20);
	const dome = sphere.toNonIndexed();
	sphere.dispose();
	dome.deleteAttribute('uv');
	dome.deleteAttribute('normal');
	const position = dome.getAttribute('position');
	const colours: number[] = [];
	const point = new Vector3();
	const towards = sunDirection.clone().normalize();
	const colour = new Color();
	for (let i = 0; i < position.count; i++) {
		point.fromBufferAttribute(position, i);
		const up = point.y / skyDistance;
		colour
			.copy(fog)
			.lerp(zenith, MathUtils.smoothstep(up, hazeTop, clearSky))
			.lerp(
				sun,
				sunGlow *
					Math.max(0, towards.dot(point) / skyDistance) ** 5 *
					MathUtils.smoothstep(up, hazeTop, 0.3),
			);
		colours.push(...colour);
	}
	return dome.setAttribute('color', new Float32BufferAttribute(colours, 3));
};

/**
 * A flat shape cut from paper, hung in the sky facing the camera.
 * @param outline - Its outline, as (across, up) points round its middle.
 * @param direction - Which way it is from the camera.
 * @returns The shape.
 */
const hang = (
	outline: readonly (readonly [number, number])[],
	direction: Vector3,
): BufferGeometry => {
	const middle = direction.clone().setLength(cloudDistance);
	const across = new Vector3(0, 1, 0).cross(middle).normalize();
	const up = middle.clone().cross(across).normalize();
	const at = ([x, y]: readonly [number, number]): number[] =>
		middle
			.clone()
			.addScaledVector(across, x)
			.addScaledVector(up, y)
			.toArray();
	return new BufferGeometry().setAttribute(
		'position',
		new Float32BufferAttribute(
			outline.flatMap((point, i) => [
				...middle,
				...at(outline[(i + 1) % outline.length] ?? point),
				...at(point),
			]),
			3,
		),
	);
};

/**
 * Clouds cut from paper, low round the sky: each a few flat-bottomed puffs.
 * Always the same ones.
 * @param color - Their colour.
 * @returns The clouds.
 */
const createClouds = (color: Color): BufferGeometry[] => {
	const random = steadyRandom(23);
	return Array.from({ length: cloudCount }, (_cloud, i) => {
		const angle = ((i + random() * 0.7) / cloudCount) * Math.PI * 2;
		const height = 0.2 + random() * 0.26;
		const size = 26 + random() * 26;
		const puffs = 3 + Math.floor(random() * 3);
		return Array.from({ length: puffs }, (_puff, k) => {
			// Biggest in the middle.
			const off = k - (puffs - 1) / 2;
			const radius = size * (1.1 - Math.abs(off) * 0.24);
			const turn = angle + (off * size * 1.15) / cloudDistance;
			const outline = oval(radius * 1.35, radius * 0.75).map(
				([x, y]): [number, number] => [x, Math.max(-size * 0.2, y)],
			);
			const direction = new Vector3(
				Math.cos(turn),
				height,
				Math.sin(turn),
			);
			return paint(hang(outline, direction), color);
		});
	}).flat();
};

/**
 * The sky behind everything: clear overhead and hazy at the horizon, with
 * paper clouds, and the sun (or the moon) where its light comes from. One
 * mesh, so one draw call, painted in the scene's own colours.
 * @param atmosphere - The scene's atmosphere.
 * @param atmosphere.fog - The haze.
 * @param atmosphere.zenith - The sky overhead.
 * @param atmosphere.sky - The sky's light, which the clouds catch.
 * @param atmosphere.sun - The sun or moon.
 * @param sunDirection - Which way the sun or moon is.
 * @returns The sky, centred on the camera.
 */
export const createSky = (
	{ fog, zenith, sky, sun }: Atmosphere,
	sunDirection: Vector3,
): Mesh<BufferGeometry, MeshBasicMaterial> => {
	const parts = [
		createDome(fog, zenith, sun, sunDirection),
		...createClouds(fog.clone().lerp(sky, 0.35)),
		paint(hang(oval(sunSize, sunSize), sunDirection), sun),
	];
	const geometry = mergeGeometries(parts);
	for (const part of parts) {
		part.dispose();
	}
	return new Mesh(
		geometry,
		new MeshBasicMaterial({
			vertexColors: true,
			// Seen from inside.
			side: DoubleSide,
			// Its colours are the haze's, which aren't tone mapped either.
			fog: false,
			toneMapped: false,
		}),
	);
};
