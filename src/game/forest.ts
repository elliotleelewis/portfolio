import {
	type BufferGeometry,
	type Camera,
	Color,
	Group,
	InstancedMesh,
	MathUtils,
	Matrix4,
	Mesh,
	type MeshLambertMaterial,
	Object3D,
	Quaternion,
	type Scene,
	Vector3,
	type WebGLRenderer,
} from 'three';

import type { ContactShadows } from './contact-shadows';
import type { Mirror } from './direction';
import { withBudget } from './draw-budget';
import {
	PINE_CONTACT,
	createPineMaterial,
	createPines,
	pineTint,
} from './pines';
import { Spring } from './spring';
import {
	APPEAR_AHEAD,
	LANE_HALF_WIDTH,
	slopeSurfaceHeight,
	terrainHeight,
} from './world';

// How far behind me a tree goes before it's recycled.
const recycleDistance = 25;
// How far ahead of me the trees reach: far enough that a recycled tree is
// replanted out of sight, in the haze.
export const TREE_WINDOW = APPEAR_AHEAD + recycleDistance;
// Trees in the pool, recycled from behind me to ahead of me: about two for
// every three metres of slope.
export const TREE_COUNT = Math.round((TREE_WINDOW + recycleDistance) * 0.67);
// How long a tree in the camera's way takes to fade out, in seconds.
const fadeDuration = 0.3;
// How far over a felled tree ends up, and how much of its fall it bounces
// back up with, if it's falling faster than the slowest that does.
const flat = Math.PI / 2 - 0.05;
const bounce = 0.28;
const slowestBounce = 2;
// How long a tree rocks after something goes over near it, in seconds.
const rockDuration = 2.5;

export interface Tree<Occupant> {
	// Where it stands, which way it leans and how big it is. Not drawn
	// itself: the forest draws all the trees of each kind in one go.
	body: Object3D;
	// Which kind of tree it is (its shape and tint), and its place among them.
	kind: number;
	slot: number;
	// Fading out of the way of the camera, and how opaque it still is.
	isFading: boolean;
	opacity: number;
	// Whoever is up the tree (a bear), if anyone.
	occupant: Occupant | undefined;
	state: 'standing' | 'falling';
	yaw: number;
	axis: Vector3;
	angle: number;
	angularVelocity: number;
	velocity: Vector3;
	hitRadius: number;
	// How it rocks when something goes over near it, about `axis`, and how
	// much longer it will.
	rock: Spring;
	rockingFor: number;
}

/**
 * How the forest asks the rest of the game about where trees can go.
 */
export interface ForestHooks<Occupant> {
	// Whether (x, z) is in an easter egg's clearing, which trees keep out of.
	isInClearing: (x: number, z: number) => boolean;
	// Whether a tree at (x, z) would block the camera's view of me.
	isBlockingView: (x: number, z: number) => boolean;
	// A tree has just been stood up somewhere new.
	onPlace: (tree: Tree<Occupant>, isInLane: boolean) => void;
}

type Ghost = Mesh<BufferGeometry, MeshLambertMaterial>;

/**
 * A see-through stand-in for a tree fading out of the camera's way. Its
 * shape and tint are set when it's used.
 * @returns The stand-in.
 */
const createGhost = (): Ghost => {
	const ghost = new Mesh(
		undefined,
		createPineMaterial({ transparent: true }),
	);
	// Placed straight from its tree's body.
	ghost.matrixAutoUpdate = false;
	return ghost;
};

/**
 * The trees down the mountainside: where they stand, how they fade out of
 * the camera's way, and how they topple when I roll into them.
 */
export class Forest<Occupant> {
	private readonly _hooks: ForestHooks<Occupant>;
	private readonly _geometries: BufferGeometry[];
	private readonly _materials: MeshLambertMaterial[];
	// Every tree of each kind, drawn in one go.
	private readonly _batches: InstancedMesh[];
	// The trees framing the opening shot, likewise.
	private readonly _framing: InstancedMesh[];
	// For placing them.
	private readonly _body = new Object3D();
	private readonly _tint = new Color();
	// See-through stand-ins for the trees fading out of the camera's way,
	// which can't fade within a batch, and spare ones to reuse.
	private readonly _ghosts = new Map<Tree<Occupant>, Ghost>();
	private readonly _spareGhosts: Ghost[] = [];
	private readonly _hidden = new Matrix4().makeScale(0, 0, 0);
	private readonly _up = new Vector3(0, 1, 0);
	private readonly _q = new Quaternion();
	private readonly _q2 = new Quaternion();

	// The trees down the slope, in the slope's space.
	public readonly group = withBudget(new Group(), 'trees');
	// A few trees framing the opening shot, on the flat ledge.
	public readonly framing = withBudget(new Group(), 'trees');
	public readonly trees: readonly Tree<Occupant>[];

	/**
	 * @param hooks - How it asks the game where trees can go.
	 * @param mirror - -1 if the camera swings round the other side of me.
	 */
	public constructor(hooks: ForestHooks<Occupant>, mirror: Mirror = 1) {
		this._hooks = hooks;
		const pines = createPines();
		this._geometries = pines.geometries;
		this._materials = pines.materials;

		const kinds = this._geometries.length;
		this._batches = this._geometries.map((geometry, kind) => {
			const batch = new InstancedMesh(
				geometry,
				this._materials[kind],
				Math.ceil((TREE_COUNT - kind) / kinds),
			);
			// Each tree its own tint, kept wherever it's replanted.
			for (let slot = 0; slot < batch.count; slot++) {
				batch.setColorAt(
					slot,
					pineTint(slot * kinds + kind, this._tint),
				);
			}
			batch.castShadow = true;
			// The trees move about too much to cull the batch as a whole.
			batch.frustumCulled = false;
			this.group.add(batch);
			return batch;
		});

		this.trees = Array.from({ length: TREE_COUNT }, (_value, i) => {
			const body = new Object3D();
			body.matrixAutoUpdate = false;
			return {
				body,
				kind: i % kinds,
				slot: Math.floor(i / kinds),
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
				rock: new Spring(1.6, 0.14),
				rockingFor: 0,
			};
		});

		// Where each stands, and how big. Those on the right are out past where
		// the camera swings round me (`ChaseCamera`), so it never goes through
		// one.
		const framing: [number, number, number][] = [
			[-3.2, -1.5, 1.1],
			[-5, 3, 1.3],
			[-7.5, -4, 1.4],
			[9.5, -4, 1.2],
			[10, 2, 1],
			[10, -10, 1.5],
			[-11, 1, 1.2],
			[12.5, 6, 1.3],
			[-2, 12, 1.1],
			[4, 16, 1],
		];
		// Each kind drawn in one go, like the rest.
		this._framing = this._geometries.map((geometry, kind) => {
			const trees = framing.filter(
				(_tree, index) => index % kinds === kind,
			);
			const batch = new InstancedMesh(
				geometry,
				this._materials[kind],
				trees.length,
			);
			for (const [i, [x, z, scale]] of trees.entries()) {
				const index = i * kinds + kind;
				this._body.position.set(
					x * mirror,
					(z < 0
						? slopeSurfaceHeight(x * mirror, z)
						: terrainHeight(x * mirror, z)) - 0.1,
					z,
				);
				this._body.rotation.set(0, index, 0);
				this._body.scale.setScalar(scale);
				this._body.updateMatrix();
				batch.setMatrixAt(i, this._body.matrix);
				batch.setColorAt(i, pineTint(index, this._tint));
			}
			batch.castShadow = true;
			this.framing.add(batch);
			return batch;
		});
	}

	/**
	 * Stands a tree back up at a random spot around `z`.
	 * @param tree - The tree to place.
	 * @param z - Where along the slope to place it.
	 * @param isInitial - Whether this is the first placement.
	 */
	private place(tree: Tree<Occupant>, z: number, isInitial = false): void {
		const isInLane = Math.random() < 0.72;
		const pickX = (): number =>
			isInLane
				? MathUtils.randFloatSpread(LANE_HALF_WIDTH * 2)
				: Math.sign(Math.random() - 0.5) *
					MathUtils.randFloat(LANE_HALF_WIDTH, 70);
		let x = pickX();
		// Keep the first stretch clear so the roll gets going.
		if (isInitial && z > -14 && Math.abs(x) < 4) {
			x += Math.sign(x || 1) * 5;
		}
		// Leave a clearing around each easter egg.
		for (let i = 0; i < 6 && this._hooks.isInClearing(x, z); i++) {
			x = pickX();
		}
		if (this._hooks.isInClearing(x, z)) {
			x = Math.sign(x || 1) * (LANE_HALF_WIDTH + 8);
		}
		const scale = MathUtils.randFloat(0.75, 1.25);
		tree.state = 'standing';
		tree.isFading = false;
		tree.opacity = 1;
		this.releaseGhost(tree);
		tree.yaw = Math.random() * Math.PI * 2;
		tree.angle = 0;
		tree.angularVelocity = 0;
		tree.velocity.set(0, 0, 0);
		tree.rock.settle();
		tree.rockingFor = 0;
		tree.hitRadius = 1 + scale * 0.35;
		tree.body.scale.setScalar(scale);
		tree.body.position.set(x, terrainHeight(x, z) - 0.15, z);
		tree.body.quaternion.setFromAxisAngle(this._up, tree.yaw);
		this._hooks.onPlace(tree, isInLane);
	}

	/**
	 * Takes a tree out of its batch and draws it on its own, see-through, so
	 * it can fade out of the camera's way.
	 * @param tree - The tree.
	 */
	private startFading(tree: Tree<Occupant>): void {
		tree.isFading = true;
		const ghost = this._spareGhosts.pop() ?? createGhost();
		ghost.geometry = this._geometries[tree.kind];
		// Tinted like the tree it stands in for.
		ghost.material.color
			.copy(this._materials[tree.kind].color)
			.multiply(
				pineTint(
					tree.slot * this._geometries.length + tree.kind,
					this._tint,
				),
			);
		ghost.material.opacity = tree.opacity;
		this._ghosts.set(tree, ghost);
		this.group.add(ghost);
	}

	/**
	 * Puts away a tree's see-through stand-in, if it has one.
	 * @param tree - The tree.
	 */
	private releaseGhost(tree: Tree<Occupant>): void {
		const ghost = this._ghosts.get(tree);
		if (!ghost) {
			return;
		}
		this._ghosts.delete(tree);
		ghost.removeFromParent();
		this._spareGhosts.push(ghost);
	}

	/**
	 * Moves a rocking tree on.
	 * @param tree - The tree.
	 * @param dt - Seconds since the last step.
	 */
	private sway(tree: Tree<Occupant>, dt: number): void {
		tree.rockingFor -= dt;
		if (tree.rockingFor <= 0) {
			tree.rock.settle();
		} else {
			tree.rock.update(dt);
		}
		this.tilt(tree, tree.rock.value);
	}

	/**
	 * Tips a tree over about its axis.
	 * @param tree - The tree.
	 * @param angle - How far, in radians.
	 */
	private tilt(tree: Tree<Occupant>, angle: number): void {
		this._q.setFromAxisAngle(tree.axis, angle);
		this._q2.setFromAxisAngle(this._up, tree.yaw);
		tree.body.quaternion.multiplyQuaternions(this._q, this._q2);
	}

	/**
	 * Hands every tree's latest position on to the batches that draw them.
	 */
	private draw(): void {
		for (const tree of this.trees) {
			const { body } = tree;
			body.updateMatrix();
			const ghost = this._ghosts.get(tree);
			if (ghost) {
				ghost.matrix.copy(body.matrix);
			}
			this._batches[tree.kind].setMatrixAt(
				tree.slot,
				// A fading tree is drawn by its stand-in, or not at all once gone.
				tree.isFading ? this._hidden : body.matrix,
			);
		}
		for (const batch of this._batches) {
			batch.instanceMatrix.needsUpdate = true;
		}
	}

	/**
	 * Stands every tree up for the start of a run.
	 */
	public plant(): void {
		for (const tree of this.trees) {
			this.place(tree, 20 - Math.random() * TREE_WINDOW, true);
		}
		this.draw();
	}

	/**
	 * Compiles the see-through tree shader up front, so the first tree to
	 * fade out doesn't stutter.
	 * @param renderer - The renderer that will draw the trees.
	 * @param scene - The scene they're in.
	 * @param camera - The camera looking at them.
	 */
	public prepare(
		renderer: WebGLRenderer,
		scene: Scene,
		camera: Camera,
	): void {
		const ghost = this._spareGhosts.pop() ?? createGhost();
		ghost.geometry = this._geometries[0];
		this.group.add(ghost);
		renderer.compile(scene, camera);
		ghost.removeFromParent();
		this._spareGhosts.push(ghost);
	}

	/**
	 * The standing trees I'm rolling into.
	 * @param player - Where I am, in the slope's space.
	 * @returns The trees I've hit.
	 */
	public hits(player: Vector3): Tree<Occupant>[] {
		return this.trees.filter(({ state, body, hitRadius }) => {
			if (state !== 'standing') {
				return false;
			}
			const dx = body.position.x - player.x;
			const dz = body.position.z - player.z;
			return Math.abs(dz) < 1 && Math.abs(dx) < hitRadius;
		});
	}

	/**
	 * Sends a tree toppling over and flying down the slope.
	 * @param tree - The tree.
	 * @param direction - Which way it goes, along the ground.
	 * @param speed - How fast I hit it.
	 */
	public fell(tree: Tree<Occupant>, direction: Vector3, speed: number): void {
		tree.state = 'falling';
		tree.axis.crossVectors(this._up, direction).normalize();
		tree.angularVelocity = MathUtils.randFloat(2.5, 4.5);
		tree.velocity
			.copy(direction)
			.multiplyScalar(speed * 0.45 + 3)
			.setY(MathUtils.randFloat(3, 7));
	}

	/**
	 * Rocks the trees standing round something that's just gone over, the
	 * nearest the most. One with a bear up it stays still, so the bear does.
	 * @param from - Where it was, in the slope's space.
	 * @param reach - How far off trees feel it.
	 * @param strength - How hard it rocks the nearest.
	 */
	public rock(from: Vector3, reach: number, strength: number): void {
		for (const tree of this.trees) {
			const dx = tree.body.position.x - from.x;
			const dz = tree.body.position.z - from.z;
			const distance = Math.hypot(dx, dz);
			if (
				distance === 0 ||
				distance > reach ||
				tree.occupant ||
				tree.state !== 'standing'
			) {
				continue;
			}
			// Over away from it.
			tree.axis.set(dz / distance, 0, -dx / distance);
			tree.rock.knock(strength * (1 - distance / reach));
			tree.rockingFor = rockDuration;
		}
	}

	/**
	 * Moves the trees on: recycling ones I've passed, fading ones in the
	 * camera's way, and toppling the ones I've hit.
	 * @param dt - Seconds since the last step.
	 * @param playerZ - How far down the slope I am.
	 */
	public update(dt: number, playerZ: number): void {
		for (const tree of this.trees) {
			const p = tree.body.position;
			if (p.z > playerZ + recycleDistance) {
				this.place(tree, p.z - TREE_WINDOW);
				continue;
			}
			// Once a tree is in the way it fades out and stays hidden until it's
			// recycled, so it can't flicker in and out as the camera sways.
			if (
				tree.state === 'standing' &&
				!tree.isFading &&
				this._hooks.isBlockingView(p.x, p.z)
			) {
				this.startFading(tree);
			}
			const ghost = this._ghosts.get(tree);
			if (ghost) {
				tree.opacity = Math.max(0, tree.opacity - dt / fadeDuration);
				ghost.material.opacity = tree.opacity;
				if (tree.opacity === 0) {
					this.releaseGhost(tree);
				}
			}
			if (tree.state !== 'falling') {
				if (tree.rockingFor > 0) {
					this.sway(tree, dt);
				}
				continue;
			}
			// Topple over while being flung down the slope.
			tree.angularVelocity += 7 * dt;
			tree.angle += tree.angularVelocity * dt;
			if (tree.angle >= flat) {
				tree.angle = flat;
				tree.angularVelocity =
					tree.angularVelocity > slowestBounce
						? -tree.angularVelocity * bounce
						: 0;
			}
			tree.velocity.y -= 22 * dt;
			p.addScaledVector(tree.velocity, dt);
			const ground = terrainHeight(p.x, p.z) - 0.15;
			if (p.y < ground) {
				p.y = ground;
				tree.velocity.y = 0;
				tree.velocity.multiplyScalar(Math.exp(-4 * dt));
			}
			this.tilt(tree, tree.angle);
		}
		this.draw();
	}

	/**
	 * Darkens the ground at the foot of each tree still standing.
	 * @param shadows - What darkens it.
	 * @param from - How far down the slope to stop.
	 */
	public ground(shadows: ContactShadows, from: number): void {
		for (const { body, opacity, state } of this.trees) {
			const { x, z } = body.position;
			// Those above the slope's top are off the ledge's edge, unseen.
			if (state === 'standing' && z < 0 && z > from) {
				shadows.add(x, z, PINE_CONTACT * body.scale.x * opacity);
			}
		}
	}

	public dispose(): void {
		for (const geometry of this._geometries) {
			geometry.dispose();
		}
		for (const material of this._materials) {
			material.dispose();
		}
		for (const batch of [...this._batches, ...this._framing]) {
			batch.dispose();
		}
		for (const ghost of [...this._ghosts.values(), ...this._spareGhosts]) {
			ghost.material.dispose();
		}
	}
}
