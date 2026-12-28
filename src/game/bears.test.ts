// The bears' alert badge is drawn on a canvas, so these need a DOM.
// @vitest-environment happy-dom
import {
	Box3,
	InstancedMesh,
	Matrix4,
	Mesh,
	Object3D,
	PerspectiveCamera,
	Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';

import { type BearActor, Bears, MAX_BEARS } from './bears';
import type { Tree } from './forest';
import { Player, TURN_END } from './player';
import { Spring } from './spring';
import { terrainHeight } from './world';

const dt = 1 / 60;

const treeAt = (x: number, z: number): Tree<BearActor> => {
	const body = new Object3D();
	body.position.set(x, terrainHeight(x, z), z);
	return {
		body,
		kind: 0,
		slot: 0,
		isFading: false,
		opacity: 1,
		occupant: undefined,
		state: 'standing',
		yaw: 0,
		axis: new Vector3(),
		angle: 0,
		angularVelocity: 0,
		velocity: new Vector3(),
		hitRadius: 1,
		rock: new Spring(1, 1),
		rockingFor: 0,
	};
};

/**
 * A player that has finished the intro and is rolling.
 * @returns The player and the game time.
 */
const rollingPlayer = (): { player: Player; time: number } => {
	const player = new Player({
		onRolling: () => {
			// Not needed here.
		},
		onMove: () => {
			// Not needed here.
		},
	});
	let time = TURN_END - dt;
	for (let i = 0; i < 2; i++) {
		time += dt;
		player.update(dt, time, { turn: 0, push: 0 }, false);
	}
	return { player, time };
};

const setup = (isInTheWay: (x: number, z: number) => boolean = () => false) => {
	const { player, time } = rollingPlayer();
	const catches: BearActor[] = [];
	const spots: BearActor[] = [];
	const bears = new Bears(player, {
		isCaught: () => catches.length > 0,
		onCatch: (bear) => {
			catches.push(bear);
		},
		onSpot: (bear) => {
			spots.push(bear);
		},
		isInTheWay,
	});
	const run = (seconds: number): void => {
		for (let i = 0; i < Math.round(seconds / dt); i++) {
			bears.update(dt, time);
		}
	};
	return { player, bears, catches, spots, run };
};

/**
 * Sends a bear up a tree, failing the test if none is free.
 * @param bears - The bears.
 * @param tree - The tree.
 * @returns The bear.
 */
const climbOrFail = (bears: Bears, tree: Tree<BearActor>): BearActor => {
	const bear = bears.climb(tree);
	if (!bear) {
		throw new Error('No free bear');
	}
	return bear;
};

/**
 * What's showing under an object: its instanced meshes (the batch) and its
 * plain meshes (a bear's own).
 * @param object - The object.
 * @returns The two kinds, apart.
 */
const showing = (
	object: Object3D,
): { batched: Object3D[]; counts: number[]; own: Object3D[] } => {
	const batched: Object3D[] = [];
	const counts: number[] = [];
	const own: Object3D[] = [];
	object.traverseVisible((child) => {
		if (child instanceof InstancedMesh) {
			batched.push(child);
			counts.push(child.count);
		} else if (child instanceof Mesh) {
			own.push(child);
		}
	});
	return { batched, counts, own };
};

describe('Bears', () => {
	it('builds each bear with one mesh per material in each part that moves', () => {
		const { bears } = setup();
		const [bear] = bears.actors;
		const meshes: Object3D[] = [];
		bear.rig.root.traverse((child) => {
			if (child instanceof Mesh) {
				meshes.push(child);
			}
		});
		// Body; head, snout, nose and eyes; four legs.
		expect(meshes).toHaveLength(9);
		expect(bear.rig.head.children).toHaveLength(4);
		for (const leg of bear.rig.legs) {
			expect(leg.children).toHaveLength(1);
		}
		// Still the same bear: from its tail to its nose, and its paws to its
		// ears.
		bear.rig.root.updateMatrixWorld(true);
		const box = new Box3().setFromObject(bear.rig.pose);
		expect(box.min.z).toBeCloseTo(-0.78, 3);
		expect(box.max.z).toBeCloseTo(1.303, 3);
		expect(box.min.y).toBeCloseTo(-0.75, 3);
		expect(box.max.y).toBeCloseTo(0.5, 3);
		expect(box.max.x).toBeCloseTo(0.42, 3);
		bears.dispose();
	});

	it('draws every bear in one go, with a draw call per part however many there are', () => {
		const { player, bears } = setup();
		const climbed = [0, 1, 2].map((i) =>
			climbOrFail(bears, treeAt(i * 5, player.position.z - 100)),
		);
		bears.draw();
		const { batched, counts, own } = showing(bears.group);
		expect(own).toEqual([]);
		// Body, head, snout, nose, eyes and legs.
		expect(counts).toEqual([3, 3, 3, 3, 3, 12]);
		expect(batched.every(({ castShadow }) => castShadow)).toBe(true);

		// Each where its bear's joints are.
		const [, second] = climbed;
		second.rig.head.rotation.set(0.5, 0.2, 0);
		bears.draw();
		bears.group.updateMatrixWorld(true);
		const placed = new Matrix4();
		const [, heads] = batched;
		if (!(heads instanceof InstancedMesh)) {
			throw new TypeError('Expected the heads');
		}
		heads.getMatrixAt(1, placed);
		for (const [
			i,
			value,
		] of second.rig.head.matrixWorld.elements.entries()) {
			expect(placed.elements[i]).toBeCloseTo(value, 6);
		}
		bears.dispose();
	});

	it('draws a bear fading out on its own, without shadows', () => {
		let isInTheWay = false;
		const { player, bears, run } = setup(() => isInTheWay);
		const bear = climbOrFail(bears, treeAt(0, player.position.z - 100));
		bear.state = 'leaving';
		bear.rig.root.position.set(0, 0, player.position.z + 4);
		isInTheWay = true;
		run(0.1);
		bears.draw();
		const fading = showing(bear.rig.root).own;
		expect(fading).toHaveLength(9);
		expect(
			fading.some((mesh) => mesh instanceof Mesh && mesh.castShadow),
		).toBe(false);
		expect(showing(bears.group).batched).toEqual([]);

		// Back in the batch for its next outing.
		run(0.3);
		climbOrFail(bears, treeAt(0, player.position.z - 100));
		bears.draw();
		expect(showing(bear.rig.root).own).toEqual([]);
		expect(showing(bears.group).batched).toHaveLength(6);
		bears.dispose();
	});

	it('sends a bear up a tree, adding bears until the pool is full', () => {
		const { bears } = setup();
		const trees = Array.from({ length: MAX_BEARS + 1 }, (_value, i) =>
			treeAt(0, -100 - i * 10),
		);
		const climbed = trees.map((tree) => bears.climb(tree));
		expect(climbed.at(0)?.state).toBe('clinging');
		expect(trees[0].occupant).toBe(climbed[0]);
		expect(climbed.at(-2)?.state).toBe('clinging');
		expect(climbed.at(-1)).toBeUndefined();
		expect(bears.actors).toHaveLength(MAX_BEARS);
	});

	it('stays up its tree until I come near', () => {
		const { player, bears, spots, run } = setup();
		const bear = climbOrFail(bears, treeAt(0, player.position.z - 200));
		run(1);
		expect(bear.state).toBe('clinging');
		expect(bears.isTreeBound(bear)).toBe(true);
		expect(spots).toEqual([]);
	});

	it('says once when a bear spots me', () => {
		const { player, bears, spots, run } = setup();
		const bear = climbOrFail(
			bears,
			treeAt(player.position.x + 2, player.position.z - 6),
		);
		run(1);
		expect(spots).toEqual([bear]);
	});

	it('climbs down, charges and catches me when I come close', () => {
		const { player, bears, catches, run } = setup();
		// Close enough to spot me at the crawl I'm at just after the intro.
		const tree = treeAt(player.position.x + 2, player.position.z - 6);
		const bear = bears.climb(tree);
		run(4);
		expect(catches).toEqual([bear]);
		expect(tree.occupant).toBeUndefined();
	});

	it('gives up on bears I have left behind', () => {
		const { player, bears, run } = setup();
		const bear = bears.climb(treeAt(0, player.position.z + 40));
		run(dt);
		expect(bear?.state).toBe('free');
		expect(bear?.rig.root.visible).toBe(false);
	});

	it('carries on past me once it has missed, rather than turning away', () => {
		const { player, bears, run } = setup();
		const bear = climbOrFail(bears, treeAt(0, player.position.z - 100));
		bear.state = 'charging';
		bear.heading = 0.3;
		bear.rig.root.position.set(0, 0, player.position.z + 4);
		run(dt);
		expect(bear.state).toBe('leaving');
		expect(bear.heading).toBe(0.3);
	});

	it("fades out a bear in the camera's way, then brings it back solid", () => {
		let isInTheWay = false;
		const { player, bears, run } = setup(() => isInTheWay);
		const bear = climbOrFail(bears, treeAt(0, player.position.z - 100));
		bear.state = 'leaving';
		bear.rig.root.position.set(0, 0, player.position.z + 4);
		run(0.1);
		expect(bear.isFading).toBe(false);

		isInTheWay = true;
		run(0.1);
		expect(bear.isFading).toBe(true);
		expect(bear.opacity).toBeLessThan(1);
		expect(bear.materials.every(({ transparent }) => transparent)).toBe(
			true,
		);
		run(0.3);
		expect(bear.state).toBe('free');

		const again = climbOrFail(bears, treeAt(0, player.position.z - 100));
		expect(again).toBe(bear);
		expect(again.opacity).toBe(1);
		expect(again.materials.every(({ transparent }) => !transparent)).toBe(
			true,
		);
	});

	it('never fades a bear that is still after me', () => {
		const { player, bears, run } = setup(() => true);
		const bear = climbOrFail(bears, treeAt(0, player.position.z - 100));
		run(0.5);
		expect(bear.state).toBe('clinging');
		expect(bear.isFading).toBe(false);
	});

	it('pins the "!" of a bear coming down out of shot to the edge of the view', () => {
		const { player, bears, run } = setup();
		const camera = new PerspectiveCamera(48, 16 / 9, 0.05, 1200);
		camera.position.set(0, 3, player.position.z + 8);
		camera.lookAt(0, 0, player.position.z);
		// Off to the right, just ahead of me, so it spots me.
		const bear = climbOrFail(
			bears,
			treeAt(player.position.x + 20, player.position.z - 4),
		);
		run(0.1);
		expect(bear.rig.alert.visible).toBe(true);
		bears.pinAlerts(camera);
		expect(bear.pin.visible).toBe(true);
		const spot = bear.pin.position.clone().project(camera);
		// Just inside the right-hand edge.
		expect(spot.x).toBeCloseTo(1 - 0.1 / camera.aspect, 2);
		expect(Math.abs(spot.y)).toBeLessThan(0.9);
		// As big as the "!" over the bear looks from the camera.
		const distance = bear.rig.alert
			.getWorldPosition(new Vector3())
			.distanceTo(camera.position);
		expect(
			bear.pin.scale.x / bear.pin.position.distanceTo(camera.position),
		).toBeCloseTo(bear.rig.alert.scale.x / distance, 5);

		// Once it's in shot, the "!" over it is enough.
		camera.lookAt(bear.rig.root.position);
		bears.pinAlerts(camera);
		expect(bear.pin.visible).toBe(false);
	});

	it('keeps a pinned "!" for a far-off bear big enough to notice', () => {
		const { player, bears, run } = setup();
		const camera = new PerspectiveCamera(48, 16 / 9, 0.05, 1200);
		camera.position.set(0, 3, player.position.z + 8);
		camera.lookAt(0, 0, player.position.z);
		const near = climbOrFail(
			bears,
			treeAt(player.position.x + 20, player.position.z - 4),
		);
		const far = climbOrFail(
			bears,
			treeAt(player.position.x - 120, player.position.z - 4),
		);
		run(0.1);
		// The far one hasn't spotted me, so show its "!" as if it had.
		far.rig.alert.visible = true;
		bears.pinAlerts(camera);
		expect(near.pin.visible).toBe(true);
		expect(far.pin.visible).toBe(true);
		expect(far.pin.scale.x).toBeLessThan(near.pin.scale.x);
		expect(far.pin.scale.x).toBeCloseTo((0.9 * 2) / 45);
	});

	it('sends the bears near a blast flying, and lands them out cold', () => {
		const { player, bears, run } = setup();
		const near = bears.climb(treeAt(0, player.position.z - 300));
		const far = bears.climb(treeAt(0, player.position.z - 400));
		const blasted = bears.blast({ x: 0, z: player.position.z - 305 }, 20);
		expect(blasted).toBe(1);
		expect(near?.state).toBe('blasted');
		expect(far?.state).toBe('clinging');
		run(3);
		const { x, y, z } = near?.rig.root.position ?? new Vector3();
		expect(y).toBeCloseTo(terrainHeight(x, z) + 0.6);
	});

	it('frees a bear and its tree when released', () => {
		const { player, bears } = setup();
		const tree = treeAt(0, player.position.z - 100);
		const bear = climbOrFail(bears, tree);
		bears.release(bear);
		expect(bear.state).toBe('free');
		expect(tree.occupant).toBeUndefined();
	});
});
