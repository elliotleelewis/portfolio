import {
	BufferGeometry,
	DoubleSide,
	Euler,
	Float32BufferAttribute,
	InstancedMesh,
	MathUtils,
	Matrix4,
	MeshBasicMaterial,
	Quaternion,
	Vector3,
} from 'three';

import type { Atmosphere } from './atmosphere';

// How many there are: enough to notice, too few to get in the way.
export const MOTE_COUNT = 70;
// The box of air around me they drift in, in metres: across, up and along,
// and where its middle is from me.
const box = new Vector3(30, 6, 40);
const middle = new Vector3(0, 3.4, -10);
// How big a fleck of paper and a firefly are.
const sizes = { day: 0.045, night: 0.035 };
// Closer to the camera than this they shrink away, rather than loom.
const nearest = 3;
const clear = 7;

interface Mote {
	// Where it is in the box, which the box's edges wrap round.
	place: Vector3;
	drift: Vector3;
	phase: number;
}

/**
 * A fleck of paper: a square, folded once down the middle.
 * @returns The fleck, 1 across.
 */
const createFleck = (): BufferGeometry =>
	new BufferGeometry().setAttribute(
		'position',
		new Float32BufferAttribute(
			[-1, 0, 0, 0, -1, 0.5, 0, 1, 0.5, 1, 0, 0, 0, 1, 0.5, 0, -1, 0.5],
			3,
		),
	);

/**
 * What drifts in the air: flecks of paper by day, fireflies by night. They
 * fill a box of air that follows me, wrapping round its edges, so there are
 * always some about however far I roll.
 */
export class Motes {
	private readonly _isStill: boolean;
	private readonly _motes: Mote[];
	private readonly _local = new Vector3();
	private readonly _eye = new Vector3();
	private readonly _p = new Vector3();
	private readonly _scale = new Vector3();
	private readonly _euler = new Euler();
	private readonly _q = new Quaternion();
	private readonly _m = new Matrix4();
	private _time = 0;
	private _isNight = false;

	public readonly mesh: InstancedMesh<BufferGeometry, MeshBasicMaterial>;

	/**
	 * @param tilt - How steep the ground under them is, in radians.
	 * @param isStill - Keep them where they are (for reduced motion).
	 */
	public constructor(tilt: number, isStill = false) {
		this._isStill = isStill;
		this.mesh = new InstancedMesh(
			createFleck(),
			new MeshBasicMaterial({ side: DoubleSide }),
			MOTE_COUNT,
		);
		this.mesh.frustumCulled = false;
		this.mesh.rotation.x = -tilt;
		this._motes = Array.from({ length: MOTE_COUNT }, () => ({
			place: new Vector3(
				Math.random() * box.x,
				Math.random() * box.y,
				Math.random() * box.z,
			),
			drift: new Vector3(
				MathUtils.randFloat(0.2, 0.7),
				MathUtils.randFloat(-0.25, 0.05),
				MathUtils.randFloatSpread(0.4),
			),
			phase: Math.random() * Math.PI * 2,
		}));
	}

	/**
	 * Makes them flecks of paper by day, or fireflies by night.
	 * @param atmosphere - The scene's atmosphere.
	 * @param atmosphere.timeOfDay - Whether it's day or night.
	 * @param atmosphere.sun - The sun's colour, for the flecks.
	 * @param atmosphere.lantern - My lantern's colour, for the fireflies.
	 */
	public light({ timeOfDay, sun, lantern }: Atmosphere): void {
		this._isNight = timeOfDay === 'night';
		this.mesh.material.color.copy(this._isNight ? lantern : sun);
		// Fireflies glow, brighter than anything lit by the moon.
		if (this._isNight) {
			this.mesh.material.color.multiplyScalar(3);
		}
	}

	/**
	 * Moves them on, and the air they're in to where I am.
	 * @param dt - Seconds since the last step.
	 * @param focus - Where I am, in world space.
	 * @param camera - Where the camera is, in world space.
	 */
	public update(
		dt: number,
		focus: Readonly<Vector3>,
		camera: Readonly<Vector3>,
	): void {
		if (!this._isStill) {
			this._time += dt;
		}
		this.mesh.position.copy(focus);
		this.mesh.updateMatrixWorld();
		// Where I am along the tilted ground, which they stay put against.
		this._q.copy(this.mesh.quaternion).invert();
		this._local.copy(focus).applyQuaternion(this._q);
		this._eye.copy(camera).sub(focus).applyQuaternion(this._q);

		const size = this._isNight ? sizes.night : sizes.day;
		for (const [i, { place, drift, phase }] of this._motes.entries()) {
			const p = this._p
				.copy(place)
				.addScaledVector(drift, this._time)
				.sub(this._local);
			p.x += Math.sin(this._time * 0.7 + phase) * 0.6;
			p.y += Math.sin(this._time * 0.9 + phase * 2) * 0.3;
			p.set(
				MathUtils.euclideanModulo(p.x, box.x),
				MathUtils.euclideanModulo(p.y, box.y),
				MathUtils.euclideanModulo(p.z, box.z),
			);
			// Gone by the edges of the box, so none's seen to wrap round.
			const inside = Math.min(
				p.x,
				box.x - p.x,
				p.y,
				box.y - p.y,
				p.z,
				box.z - p.z,
			);
			p.addScaledVector(box, -0.5).add(middle);
			const glow = this._isNight
				? 0.35 +
					0.65 * Math.max(0, Math.sin(this._time * 1.8 + phase * 3))
				: 1;
			this._scale.setScalar(
				size *
					glow *
					MathUtils.smoothstep(inside, 0, 0.6) *
					MathUtils.smoothstep(
						p.distanceTo(this._eye),
						nearest,
						clear,
					),
			);
			this._euler.set(
				this._time * 1.1 + phase,
				this._time * 0.8 + phase * 2,
				0,
			);
			this.mesh.setMatrixAt(
				i,
				this._m.compose(
					p,
					this._q.setFromEuler(this._euler),
					this._scale,
				),
			);
		}
		this.mesh.instanceMatrix.needsUpdate = true;
	}

	public dispose(): void {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.mesh.dispose();
	}
}
