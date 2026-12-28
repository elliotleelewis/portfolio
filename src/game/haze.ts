import {
	CustomBlending,
	type Material,
	OneFactor,
	OneMinusSrcAlphaFactor,
	SrcAlphaFactor,
	ZeroFactor,
} from 'three';

import { patchShader } from './shader-patch';

// How three.js measures the haze: depth straight ahead of the camera.
const depth = 'vFogDepth = - mvPosition.z;';
// ...and how far it actually is. Otherwise things off to the side of a wide
// view count as nearer than they are, and show through the haze.
const distance = 'vFogDepth = length( mvPosition.xyz );';

// What three.js does with the haze: tint towards the haze colour.
const tint = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';

// What a material defines in its shader to fade smoothly.
const smoothHaze = 'SMOOTH_HAZE';
// How hazed something has to be before it starts fading out altogether. The
// same for the ground and what stands on it, or far trees outlast the ground
// and show as pale ghosts against the mountains.
const hazeFadeFrom = 0.94;

// As well as the tint, fade out (with a fine, fixed stipple) whatever the
// haze has all but swallowed. The far mountains ignore the haze, so they
// show through, rather than a haze-coloured shape in front of them: the far
// end of the ground, or a tree just planted, would otherwise stand out
// against the mountains and pop in. The ground's edge is long and bright
// enough for the stipple to show, so it fades smoothly (`fadeSmoothly`).
const fade = `${tint}
	float hazeFade = smoothstep( ${hazeFadeFrom.toFixed(2)}, 1.0, fogFactor );
	#ifdef ${smoothHaze}
	if ( hazeFade >= 1.0 ) discard;
	gl_FragColor.a = 1.0 - hazeFade;
	#else
	if ( hazeFade > 0.0 && fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) < hazeFade ) discard;
	#endif`;

/**
 * Makes the haze thicken with distance, and swallow things whole rather than
 * turning them haze-coloured, so what's behind shows through. Changes
 * three.js's fog shaders for every material that uses fog, so call it before
 * anything is drawn.
 */
export const fadeIntoHaze = (): void => {
	patchShader('fog_vertex', depth, distance);
	patchShader('fog_fragment', tint, fade);
};

// When something that fades smoothly is drawn: after everything solid, so
// the mountains are there to see through it.
export const SMOOTH_HAZE_ORDER = 1;

/**
 * Has a material fade into the haze smoothly, blending with what's behind,
 * rather than by stipple. It costs a phone more, so it's only for the ground.
 * It's still solid otherwise, so draw it at `SMOOTH_HAZE_ORDER`.
 * @param material - The material.
 * @returns It.
 */
export const fadeSmoothly = <M extends Material>(material: M): M => {
	material.defines = { ...material.defines, [smoothHaze]: '' };
	material.blending = CustomBlending;
	material.blendSrc = SrcAlphaFactor;
	material.blendDst = OneMinusSrcAlphaFactor;
	// The canvas stays solid, or the page would show through it.
	material.blendSrcAlpha = ZeroFactor;
	material.blendDstAlpha = OneFactor;
	return material;
};
