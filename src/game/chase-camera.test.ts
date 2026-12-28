import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import { CAMERA_SWING_END, ChaseCamera, type Chased } from './chase-camera';

const dt = 1 / 60;

/**
 * Someone to chase.
 * @param position - Where they are.
 * @param speed - How fast they're going down the slope.
 * @param lateral - How fast they're going across it.
 * @returns Them.
 */
const at = (position = new Vector3(), speed = 0, lateral = 0): Chased => ({
	position,
	speed,
	lateral,
});

/**
 * A chase camera on a flat slope, fitted to a stage 900 high.
 * @param width - Stage width.
 * @param isShakeless - Whether to keep it steady.
 * @returns The camera.
 */
const setUp = (width = 1600, isShakeless = false) => {
	const camera = new ChaseCamera(new Group(), isShakeless);
	camera.resize(width, 900);
	return camera;
};

describe('ChaseCamera', () => {
	it('opens framed on my face, looking straight at me', () => {
		const chase = setUp();
		chase.update(dt, 1, at(), false);
		const { position } = chase.camera;
		expect(position.x).toBe(0);
		expect(position.y).toBeGreaterThan(1.5);
		expect(position.z).toBeGreaterThan(0);
		expect(chase.camera.fov).toBe(38);
	});

	it('swings round to chase me once the intro is over', () => {
		const chase = setUp();
		const player = new Vector3(3, 0, -40);
		// Once round, it eases in behind me.
		for (let i = 0; i < 120; i++) {
			chase.update(dt, CAMERA_SWING_END + 1, at(player), false);
		}
		expect(chase.camera.fov).toBe(48);
		expect(
			chase.camera.position.distanceTo(player.clone().add(chase.offset)),
		).toBeLessThan(0.01);
	});

	it('sits further behind me on portrait screens', () => {
		const landscape = setUp(1600);
		const portrait = setUp(400);
		expect(portrait.offset.z).toBeGreaterThan(landscape.offset.z);
		expect(Math.abs(portrait.offset.x)).toBeLessThan(landscape.offset.x);
	});

	it('moves in closer once I am caught', () => {
		const chase = setUp();
		const player = new Vector3();
		let time = CAMERA_SWING_END + 1;
		for (let i = 0; i < 240; i++) {
			time += dt;
			chase.update(dt, time, at(player), true);
		}
		const distance = chase.camera.position.distanceTo(player);
		expect(distance).toBeLessThan(chase.offset.length() * 0.85);
	});

	it('shakes, up to a limit, then settles', () => {
		const chase = setUp();
		chase.shake(0.18, 0.35);
		chase.shake(0.18, 0.35);
		chase.shake(0.18, 0.35);
		expect(chase.shakiness).toBe(0.35);
		for (let i = 0; i < 60; i++) {
			chase.update(dt, CAMERA_SWING_END + 1, at(), false);
		}
		expect(chase.shakiness).toBe(0);
	});

	it('stays steady for reduced motion', () => {
		const chase = setUp(1600, true);
		chase.shake(0.6);
		expect(chase.shakiness).toBe(0);
	});

	it('shakes without drifting off me', () => {
		const chase = setUp();
		const still = setUp();
		chase.update(dt, CAMERA_SWING_END + 1, at(), false);
		still.update(dt, CAMERA_SWING_END + 1, at(), false);
		chase.shake(0.6);
		chase.update(dt, CAMERA_SWING_END + 1, at(), false);
		still.update(dt, CAMERA_SWING_END + 1, at(), false);
		const { position, quaternion } = chase.camera;
		expect(position.distanceTo(still.camera.position)).toBeCloseTo(0);
		expect(quaternion.angleTo(still.camera.quaternion)).toBeGreaterThan(
			0.005,
		);
	});

	it('sees wider as I speed up, but not for reduced motion', () => {
		const chase = setUp();
		const steady = setUp(1600, true);
		for (let i = 0; i < 240; i++) {
			chase.update(dt, CAMERA_SWING_END + 1, at(undefined, 38, 8), false);
			steady.update(
				dt,
				CAMERA_SWING_END + 1,
				at(undefined, 38, 8),
				false,
			);
		}
		expect(chase.camera.fov).toBeCloseTo(57, 0);
		expect(steady.camera.fov).toBe(48);
	});

	it('jumps wider on a big hit, then springs back', () => {
		const chase = setUp();
		chase.punch(90);
		let widest = 0;
		for (let i = 0; i < 180; i++) {
			chase.update(dt, CAMERA_SWING_END + 1, at(), false);
			widest = Math.max(widest, chase.camera.fov);
		}
		expect(widest).toBeGreaterThan(50);
		expect(widest).toBeLessThan(56);
		expect(chase.camera.fov).toBeCloseTo(48, 1);
	});

	it('chases from the other side when mirrored, for right-to-left pages', () => {
		const chase = setUp();
		const mirrored = new ChaseCamera(new Group(), false, -1);
		mirrored.resize(1600, 900);
		expect(mirrored.offset.x).toBeCloseTo(-chase.offset.x);
		expect(mirrored.offset.z).toBeCloseTo(chase.offset.z);

		const player = new Vector3(3, 0, -40);
		for (let i = 0; i < 120; i++) {
			mirrored.update(dt, CAMERA_SWING_END + 1, at(player), false);
		}
		expect(mirrored.camera.position.x).toBeLessThan(player.x);
	});
});
