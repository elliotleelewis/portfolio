import { patchShader } from './shader-patch';

// The tone mapping three.js leaves to us, for CustomToneMapping.
const ungraded = 'vec3 CustomToneMapping( vec3 color ) { return color; }';

// The film's own tone mapping (ACES), then the grade. Shadows lift a little
// towards blue, so nothing's ever solid black and the lantern's amber stands
// out against them; what's lit warms. The haze comes after tone mapping, so
// it keeps the site's own colour, and still matches the sky behind it.
const graded = `vec3 CustomToneMapping( vec3 color ) {
	vec3 film = ACESFilmicToneMapping( color );
	float light = dot( film, vec3( 0.2126, 0.7152, 0.0722 ) );
	float shadow = 1.0 - smoothstep( 0.0, 0.18, light );
	vec3 lifted = film + shadow * vec3( 0.0028, 0.0042, 0.0068 );
	vec3 warmth = mix( vec3( 1.0 ), vec3( 1.04, 1.0, 0.94 ), smoothstep( 0.12, 0.6, light ) );
	return saturate( lifted * warmth );
}`;

/**
 * Grades the scene's colours, like a film's: cooler, softer shadows and
 * warmer light. Changes three.js's CustomToneMapping, which the hero's canvas
 * draws with, so call it before anything is drawn. It's part of each
 * material's own shader, so it costs no extra pass.
 */
export const gradeColours = (): void => {
	patchShader('tonemapping_pars_fragment', ungraded, graded);
};
