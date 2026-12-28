import {
	AdditiveBlending,
	BufferGeometry,
	Color,
	DoubleSide,
	Float32BufferAttribute,
	InstancedMesh,
	MathUtils,
	Matrix4,
	MeshBasicMaterial,
	Quaternion,
	Vector3,
} from 'three';

import type { Atmosphere } from './atmosphere';
import { smoothNoise } from './noise';

// The mountainside in squares, each with a shaft of light in it or not: how
// big they are in metres, and how many there are either side of me and
// ahead (and one behind).
const cell = { x: 17, z: 15 };
const beside = 1;
const ahead = 6;
// The most shafts there can be.
export const SHAFT_CAPACITY = (beside * 2 + 1) * (ahead + 2);
// How many of the squares have none.
const gaps = 0.4;
// How long a shaft is, and how wide, from its middle, in metres.
const reach = 11;
const width = { min: 0.7, max: 1.7 };
// How bright they are in the middle, over what's behind them.
const brightness = { day: 0.06, night: 0.045 };
// Closer to the camera than this they fade away, so I never look through
// one, and further ahead than this the haze hides them.
const nearest = 5;
const clear = 13;
const farthest = 85;
const sides = 10;

/**
 * A disc of light, brightest in the middle and fading to nothing at its
 * edge. Stretched out, it's a shaft.
 * @returns The disc, upright, 1 from middle to edge.
 */
const createLight = (): BufferGeometry => {
	const rings = [
		{ at: 0, light: 1 },
		{ at: 0.35, light: 0.62 },
		{ at: 0.7, light: 0.18 },
		{ at: 1, light: 0 },
	];
	const positions: number[] = [];
	const colours: number[] = [];
	const corner = (k: number, { at, light }: (typeof rings)[number]): void => {
		const angle = (k / sides) * Math.PI * 2;
		positions.push(Math.cos(angle) * at, Math.sin(angle) * at, 0);
		colours.push(light, light, light);
	};
	for (const [i, outer] of rings.entries()) {
		if (i === 0) {
			continue;
		}
		const inner = rings[i - 1];
		for (let k = 0; k < sides; k++) {
			corner(k, inner);
			corner(k, outer);
			corner(k + 1, outer);
			if (!(i > 1)) {
				continue;
			}

			corner(k, inner);
			corner(k + 1, outer);
			corner(k + 1, inner);
		}
	}
	return new BufferGeometry()
		.setAttribute('position', new Float32BufferAttribute(positions, 3))
		.setAttribute('color', new Float32BufferAttribute(colours, 3));
};

/**
 * Light caught in the mist: shafts of sun (or moonlight) slanting down
 * between the trees. Each stays where it is on the mountain as I roll past.
 * All drawn in one go.
 */
export class LightShafts {
	private readonly _direction: Vector3;
	private readonly _focus = new Vector3();
	private readonly _eye = new Vector3();
	private readonly _middle = new Vector3();
	private readonly _towards = new Vector3();
	private readonly _side = new Vector3();
	private readonly _scale = new Vector3();
	private readonly _q = new Quaternion();
	private readonly _basis = new Matrix4();
	private readonly _m = new Matrix4();
	private readonly _color = new Color();
	private readonly _shaft = new Color();

	public readonly mesh: InstancedMesh<BufferGeometry, MeshBasicMaterial>;

	/**
	 * @param tilt - How steep the ground is, in radians.
	 * @param sunDirection - Which way the sun is, in world space.
	 */
	public constructor(tilt: number, sunDirection: Vector3) {
		this.mesh = new InstancedMesh(
			createLight(),
			new MeshBasicMaterial({
				vertexColors: true,
				side: DoubleSide,
				transparent: true,
				// Light only ever adds to what's behind it.
				blending: AdditiveBlending,
				depthWrite: false,
				fog: false,
				toneMapped: false,
			}),
			SHAFT_CAPACITY,
		);
		this.mesh.count = 0;
		this.mesh.frustumCulled = false;
		// Lies along the ground, as the shafts are placed on it.
		this.mesh.rotation.x = -tilt;
		this._q.copy(this.mesh.quaternion).invert();
		this._direction = sunDirection
			.clone()
			.normalize()
			.applyQuaternion(this._q);
		// So its shader has a colour for each from the first.
		this.mesh.setColorAt(0, this._color);
	}

	/**
	 * Adds a shaft, turned to face the camera about its own length.
	 * @param across - How wide it is, from its middle.
	 * @param color - Its colour, as bright as it is.
	 */
	private add(across: number, color: Color): void {
		const along = this._direction;
		this._towards.subVectors(this._eye, this._middle);
		this._side.crossVectors(along, this._towards).normalize();
		this._towards.crossVectors(this._side, along);
		this._basis.makeBasis(this._side, along, this._towards);
		this._m.compose(
			this._middle,
			this._q.setFromRotationMatrix(this._basis),
			this._scale.set(across, reach, 1),
		);
		this.mesh.setMatrixAt(this.mesh.count, this._m);
		this.mesh.setColorAt(this.mesh.count, color);
		this.mesh.count++;
	}

	/**
	 * Adds the shaft of light in one square of the mountainside, if it has
	 * one.
	 * @param column - Which square, across.
	 * @param row - Which square, along.
	 */
	private addShaft(column: number, row: number): void {
		// Whole numbers in, so each square's are nothing like the next's.
		if (smoothNoise(column, row) < gaps) {
			return;
		}
		const x = (column + smoothNoise(column + 100, row)) * cell.x;
		const z = (row + smoothNoise(column + 200, row)) * cell.z;
		const size = smoothNoise(column + 300, row);
		// Its foot fades out just as it meets the ground.
		this._middle
			.set(x, 0, z)
			.addScaledVector(this._direction, reach * 0.96);
		// Gone by the edges of the squares there are, so none pops in.
		const strength =
			(1 -
				MathUtils.smoothstep(
					Math.abs(x - this._focus.x),
					cell.x * 0.5,
					cell.x * beside,
				)) *
			(1 -
				MathUtils.smoothstep(
					this._focus.z - z,
					farthest * 0.5,
					farthest,
				)) *
			MathUtils.smoothstep(
				this._middle.distanceTo(this._eye),
				nearest,
				clear,
			);
		if (strength <= 0) {
			return;
		}
		this.add(
			MathUtils.lerp(width.min, width.max, size),
			this._color.copy(this._shaft).multiplyScalar(strength),
		);
	}

	/**
	 * Lights them: the sun's colour by day, the moon's by night.
	 * @param atmosphere - The scene's atmosphere.
	 * @param atmosphere.timeOfDay - Whether it's day or night.
	 * @param atmosphere.sun - The sun's or moon's colour.
	 */
	public light({ timeOfDay, sun }: Atmosphere): void {
		this._shaft.copy(sun).multiplyScalar(brightness[timeOfDay]);
	}

	/**
	 * Puts them where they are around me, facing the camera.
	 * @param focus - Where I am, in world space.
	 * @param camera - Where the camera is, in world space.
	 */
	public update(focus: Readonly<Vector3>, camera: Readonly<Vector3>): void {
		this._q.copy(this.mesh.quaternion).invert();
		this._focus.copy(focus).applyQuaternion(this._q);
		this._eye.copy(camera).applyQuaternion(this._q);
		this.mesh.count = 0;

		const column = Math.floor(this._focus.x / cell.x);
		const row = Math.floor(this._focus.z / cell.z);
		for (let i = -beside; i <= beside; i++) {
			for (let k = -ahead; k <= 1; k++) {
				this.addShaft(column + i, row + k);
			}
		}

		this.mesh.instanceMatrix.needsUpdate = true;
		if (this.mesh.instanceColor) {
			this.mesh.instanceColor.needsUpdate = true;
		}
	}

	public dispose(): void {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.mesh.dispose();
	}
}
