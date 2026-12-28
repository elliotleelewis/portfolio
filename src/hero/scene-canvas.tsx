import { Canvas, useFrame } from '@react-three/fiber';
import { type FC, useRef } from 'react';
import { CustomToneMapping, type WebGLRenderer } from 'three';

import { GalleryWorld } from '../game/components/gallery-world';
import { GameWorld } from '../game/components/world';
import { RENDER_PRIORITY, STEP_PRIORITY } from '../game/frame-order';
import type { StageScene } from '../game/stage-scene';

import type { ShownScene } from './atoms';

// The longest step, so a pause (like a hidden tab) doesn't lurch the scene.
const maxStep = 1 / 20;

interface FrameProps {
	scene: StageScene;
	onFirstFrame: (scene: StageScene, renderer: WebGLRenderer) => void;
}

const Frame: FC<FrameProps> = ({ scene, onFirstFrame }) => {
	const prepared = useRef<StageScene | undefined>(undefined);
	const drawn = useRef<StageScene | undefined>(undefined);
	const fittedSize = useRef('');

	// First, move the scene on.
	useFrame(({ gl, size }, delta) => {
		if (prepared.current !== scene) {
			scene.prepare?.(gl);
			prepared.current = scene;
			fittedSize.current = '';
		}
		const sizeKey = `${String(size.width)}×${String(size.height)}`;
		if (sizeKey !== fittedSize.current) {
			scene.resize(size.width, size.height);
			fittedSize.current = sizeKey;
		}
		scene.step(Math.min(delta, maxStep));
	}, STEP_PRIORITY);

	// Last, once everything that follows it has caught up, draw it.
	useFrame(({ gl }) => {
		gl.render(scene.scene, scene.camera);
		if (drawn.current === scene) {
			return;
		}
		drawn.current = scene;
		onFirstFrame(scene, gl);
	}, RENDER_PRIORITY);

	return null;
};

interface Props {
	shown: ShownScene;
	// A scene has been drawn for the first time, by this renderer.
	onFirstFrame: (scene: StageScene, renderer: WebGLRenderer) => void;
}

/**
 * The WebGL canvas the hero's scenes draw into.
 * @param props - Component props.
 * @param props.shown - The scene to show.
 * @param props.onFirstFrame - Called once a scene has first been drawn.
 * @returns The canvas.
 */
export const SceneCanvas: FC<Props> = ({ shown, onFirstFrame }) => (
	// "percentage" is three's PCF shadow map.
	<Canvas
		shadows="percentage"
		dpr={[1, 2]}
		gl={{
			// Smoothing the edges costs a lot on high-density screens (most
			// phones), where the pixels are too small for jagged edges to show.
			antialias: globalThis.devicePixelRatio < 2,
			// Rolls off highlights (the sun on metal and snow, the fire) softly
			// instead of clipping them, and gives the light some depth. Of the
			// tone mappings, it keeps closest to the palette by day and night:
			// Neutral turns the night olive, and AgX washes the day out. Ours
			// is ACES, then a grade (src/game/grade.ts).
			toneMapping: CustomToneMapping,
		}}
	>
		<Frame scene={shown.scene} onFirstFrame={onFirstFrame} />
		{/* A fresh world for each scene. */}
		{shown.kind === 'game' ? (
			<GameWorld key={shown.scene.scene.uuid} game={shown.scene} />
		) : (
			<GalleryWorld key={shown.scene.scene.uuid} gallery={shown.scene} />
		)}
	</Canvas>
);
