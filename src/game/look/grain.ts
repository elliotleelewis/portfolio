import {
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	RepeatWrapping,
	ShaderLib,
} from 'three';

import { steadyRandom } from './paper';

// The grain's size, in texels each way.
const size = 256;
// Lumps in the pulp: how many across, and how strong.
const pulp = [
	{ cells: 16, strength: 0.5 },
	{ cells: 64, strength: 0.35 },
	{ cells: 128, strength: 0.3 },
];
// Fibres lying in it: how many, and how long and strong.
const fibres = { count: 520, shortest: 14, longest: 54, strength: 0.42 };
// How steep its bumps are.
const steepness = 1.6;

/**
 * Wraps a number round the grain's edges, so it repeats without a seam.
 * @param value - The number.
 * @returns It, from 0 to the grain's size.
 */
const wrap = (value: number): number => ((value % size) + size) % size;

/**
 * How high each spot on a sheet of paper is: lumpy pulp with fibres in it.
 * Always the same sheet, and it repeats without a seam.
 * @returns The heights, row by row, about 0 on average.
 */
const createHeights = (): Float32Array => {
	const random = steadyRandom(41);
	const heights = new Float32Array(size * size);
	for (const { cells, strength } of pulp) {
		const lumps = Array.from({ length: cells * cells }, () => random());
		const lump = (x: number, y: number): number =>
			lumps[(y % cells) * cells + (x % cells)];
		for (let i = 0; i < heights.length; i++) {
			const x = ((i % size) / size) * cells;
			const y = (Math.floor(i / size) / size) * cells;
			const [left, top] = [Math.floor(x), Math.floor(y)];
			const [u, v] = [x - left, y - top];
			const above = lump(left, top) * (1 - u) + lump(left + 1, top) * u;
			const below =
				lump(left, top + 1) * (1 - u) + lump(left + 1, top + 1) * u;
			heights[i] += (above * (1 - v) + below * v - 0.5) * strength;
		}
	}
	for (let i = 0; i < fibres.count; i++) {
		let [x, y, turn] = [
			random() * size,
			random() * size,
			random() * Math.PI * 2,
		];
		const bend = (random() - 0.5) * 0.08;
		const length =
			fibres.shortest + random() * (fibres.longest - fibres.shortest);
		const strength = (random() - 0.35) * fibres.strength;
		for (let step = 0; step < length; step++) {
			const at = Math.floor(wrap(y)) * size + Math.floor(wrap(x));
			heights[at] += strength;
			x += Math.cos(turn);
			y += Math.sin(turn);
			turn += bend;
		}
	}
	return heights;
};

/**
 * Fits a number round 0 into a byte round its middle.
 * @param value - The number, from -1 to 1.
 * @returns The byte.
 */
const pack = (value: number): number =>
	Math.round(Math.min(1, Math.max(0, value * 0.5 + 0.5)) * 255);

/**
 * Paper's grain, close up: which way each spot tilts (red and green) and how
 * light it is (blue). Made here, so there's nothing to download.
 * @returns The grain.
 */
export const createGrain = (): DataTexture => {
	const heights = createHeights();
	const data = new Uint8Array(size * size * 4);
	const heightAt = (x: number, y: number): number =>
		heights[wrap(y) * size + wrap(x)];
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const across = heightAt(x - 1, y) - heightAt(x + 1, y);
			const along = heightAt(x, y - 1) - heightAt(x, y + 1);
			data.set(
				[
					pack(across * steepness),
					pack(along * steepness),
					pack(heightAt(x, y)),
					255,
				],
				(y * size + x) * 4,
			);
		}
	}
	const grain = new DataTexture(data, size, size);
	grain.wrapS = RepeatWrapping;
	grain.wrapT = RepeatWrapping;
	grain.magFilter = LinearFilter;
	// Smooths away with distance, rather than shimmer.
	grain.minFilter = LinearMipmapLinearFilter;
	grain.generateMipmaps = true;
	grain.anisotropy = 4;
	grain.needsUpdate = true;
	// three.js copies a shader's uniforms for each material. Every material
	// shares this one grain, so it's only sent to the graphics card once.
	grain.clone = () => grain;
	return grain;
};

const vertexStart = `#include <common>
attribute vec4 crease;
varying vec3 vPaper;
varying vec4 vCrease;`;

// Where it is on its own paper, before it's moved, so the grain stays put on
// it as it bends and rolls.
const vertexPlace = `#include <begin_vertex>
	vPaper = position;
	vCrease = crease;`;

const fragmentStart = `#include <common>
uniform sampler2D paperGrain;
varying vec3 vPaper;
varying vec4 vCrease;`;

// How far from the camera the fibres start to fade, and where they're gone, in
// metres.
const fibresFade = { from: 12, to: 20 };

// The grain, in two sizes: fibres to see up close, and mottling to see from
// the chase camera. Then the creases, where the paper's worn pale. Only matte
// things are paper: the shinier a finish, the less it shows.
const fragmentPaper = `#include <normal_fragment_maps>
	float paperRim = 0.35;
	{
		#ifdef STANDARD
			float paper = smoothstep( 0.5, 0.85, roughnessFactor ) * ( 1.0 - metalnessFactor );
		#else
			float paper = 1.0;
		#endif
		// Laid flat on each fold, from whichever side it faces most. The
		// sides are weighted a little apart, so one facing between two
		// doesn't flicker from one to the other.
		vec3 side = abs( cross( dFdx( vPaper ), dFdy( vPaper ) ) ) * vec3( 1.0, 1.07, 1.03 );
		vec2 sheet = side.y >= max( side.x, side.z ) ? vPaper.xz : side.x >= side.z ? vPaper.zy : vPaper.xy;
		vec4 mottle = texture2D( paperGrain, sheet * 0.25 );
		float light = ( mottle.z - 0.5 ) * 0.22;
		float fibres = 0.5;

		// The fibres, and the light tilting on them, only up close: further
		// off they're too fine to see, and most of the screen is far off, so
		// it would cost a phone a lot for nothing.
		vec2 sheetX = dFdx( sheet );
		vec2 sheetY = dFdy( sheet );
		vec3 eyeX = dFdx( - vViewPosition );
		vec3 eyeY = dFdy( - vViewPosition );
		float close = paper * ( 1.0 - smoothstep( ${fibresFade.from.toFixed(1)}, ${fibresFade.to.toFixed(1)}, length( vViewPosition ) ) );
		if ( close > 0.0 ) {
			vec4 fibre = textureGrad( paperGrain, sheet * 2.5, sheetX * 2.5, sheetY * 2.5 );
			fibres = mix( 0.5, fibre.z, close );
			light += ( fibres - 0.5 ) * 0.3;
			// Tilt the light on it, along the sheet's own directions.
			vec3 acrossY = cross( eyeY, normal );
			vec3 acrossX = cross( normal, eyeX );
			vec3 along = acrossY * sheetX.x + acrossX * sheetY.x;
			vec3 up = acrossY * sheetX.y + acrossX * sheetY.y;
			float longest = max( dot( along, along ), dot( up, up ) );
			vec2 tilt = ( fibre.xy - 0.5 ) * 0.7 + ( mottle.xy - 0.5 ) * 0.25;
			if ( longest > 0.0 ) {
				normal = normalize( normal + ( along * tilt.x + up * tilt.y ) * inversesqrt( longest ) * close * faceDirection );
			}
		}
		diffuseColor.rgb *= 1.0 + paper * light;

		if ( vCrease.w < 0.5 ) {
			float away = min( vCrease.x, min( vCrease.y, vCrease.z ) );
			float pixel = max( fwidth( away ), 1e-6 );
			// Thinner than a pixel, it fades rather than breaks up.
			float worn = ( 1.0 - smoothstep( 0.0, max( vCrease.w, pixel ), away ) ) * min( 1.0, vCrease.w / pixel );
			// Worn more in some places than others.
			worn *= paper * smoothstep( 0.3, 0.7, mottle.z * 0.6 + fibres * 0.4 );
			diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.3 + 0.035, worn );
			paperRim += worn;
		}
	}`;

// With the sun behind something, its light creeps round the folds that turn
// away from me, and comes through thin, worn creases. The sun's always the
// first light, as it's the one with shadows.
const fragmentRim = `#include <lights_fragment_end>
	#if NUM_DIR_LIGHTS > 0
	{
		vec3 eye = normalize( vViewPosition );
		float against = saturate( - dot( eye, directionalLights[ 0 ].direction ) );
		float turned = pow( 1.0 - saturate( dot( eye, nonPerturbedNormal ) ), 3.0 );
		float lit = saturate( dot( nonPerturbedNormal, directionalLights[ 0 ].direction ) * 0.5 + 0.5 );
		reflectedLight.directDiffuse += directionalLights[ 0 ].color * diffuseColor.rgb * RECIPROCAL_PI * against * lit * ( turned * 3.2 + paperRim * 0.5 );
	}
	#endif`;

/**
 * Swaps one line of a shader for more. Doing it again changes nothing.
 * @param code - The shader.
 * @param from - The line.
 * @param to - What goes there, starting with that line.
 * @returns The shader.
 */
const swap = (code: string, from: string, to: string): string => {
	if (code.includes(to)) {
		return code;
	}
	if (!code.includes(from)) {
		throw new Error("three.js's shaders have changed: update grain.ts");
	}
	return code.replace(from, () => to);
};

const shared: { grain?: DataTexture } = {};

/**
 * Makes everything matte in the world out of paper: grain, and creases along
 * its folds (`creaseFolds`), edged with light when the sun's behind it. Changes three.js's own standard and Lambert
 * shaders, so it's in every material and takes no extra draw calls. Call it
 * before anything is drawn.
 */
export const makePaper = (): void => {
	shared.grain ??= createGrain();
	for (const shader of [ShaderLib.physical, ShaderLib.lambert]) {
		shader.uniforms.paperGrain = { value: shared.grain };
		shader.vertexShader = swap(
			swap(shader.vertexShader, '#include <common>', vertexStart),
			'#include <begin_vertex>',
			vertexPlace,
		);
		shader.fragmentShader = swap(
			swap(
				swap(shader.fragmentShader, '#include <common>', fragmentStart),
				'#include <normal_fragment_maps>',
				fragmentPaper,
			),
			'#include <lights_fragment_end>',
			fragmentRim,
		);
	}
};
