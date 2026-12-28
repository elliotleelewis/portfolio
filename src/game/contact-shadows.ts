import {
	BufferGeometry,
	Float32BufferAttribute,
	InstancedMesh,
	Matrix4,
	MeshBasicMaterial,
	Quaternion,
	Vector3,
} from 'three';

// How far past an easter egg's footprint its dark reaches, as a share of it.
export const EGG_CONTACT = 1.4;
// How dark it is right under something, and part of the way out.
const darkest = 0.5;
const middle = { reach: 0.5, dark: 0.3 };
// Its sides: few, like everything folded from paper.
const sides = 6;
// How far above the ground they lie, so its folds don't poke through.
const lift = 0.05;
// How far apart the ground's height is measured, for its tilt.
const step = 0.5;

/**
 * A disc, darkest in the middle and fading out to its edge, 1 across from
 * middle to edge.
 * @returns The disc, lying flat.
 */
const createDisc = (): BufferGeometry => {
	const positions: number[] = [];
	const colours: number[] = [];
	const corner = (k: number, reach: number, dark: number): void => {
		const angle = (k / sides) * Math.PI * 2;
		positions.push(Math.cos(angle) * reach, 0, -Math.sin(angle) * reach);
		colours.push(0, 0, 0, dark);
	};
	for (let k = 0; k < sides; k++) {
		corner(k, 0, darkest);
		corner(k, middle.reach, middle.dark);
		corner(k + 1, middle.reach, middle.dark);

		corner(k, middle.reach, middle.dark);
		corner(k, 1, 0);
		corner(k + 1, 1, 0);

		corner(k, middle.reach, middle.dark);
		corner(k + 1, 1, 0);
		corner(k + 1, middle.reach, middle.dark);
	}
	return new BufferGeometry()
		.setAttribute('position', new Float32BufferAttribute(positions, 3))
		.setAttribute('color', new Float32BufferAttribute(colours, 4));
};

/**
 * The soft dark where things meet the ground, which the sky's light can't
 * get into: a see-through disc under each, all drawn in one go. Without it,
 * things look placed on the ground rather than standing in it.
 */
export class ContactShadows {
	private readonly _capacity: number;
	private readonly _heightAt: (x: number, z: number) => number;
	private readonly _up = new Vector3(0, 1, 0);
	private readonly _normal = new Vector3();
	private readonly _position = new Vector3();
	private readonly _scale = new Vector3();
	private readonly _tilt = new Quaternion();
	private readonly _turn = new Quaternion();
	private readonly _matrix = new Matrix4();

	// The discs, in the ground's space.
	public readonly mesh: InstancedMesh<BufferGeometry, MeshBasicMaterial>;

	/**
	 * @param capacity - The most there will ever be at once.
	 * @param heightAt - The ground's height at a spot.
	 */
	public constructor(
		capacity: number,
		heightAt: (x: number, z: number) => number,
	) {
		this._capacity = capacity;
		this._heightAt = heightAt;
		this.mesh = new InstancedMesh(
			createDisc(),
			new MeshBasicMaterial({
				vertexColors: true,
				transparent: true,
				depthWrite: false,
				// Always just in front of the ground, even edge on.
				polygonOffset: true,
				polygonOffsetFactor: -2,
				polygonOffsetUnits: -2,
				toneMapped: false,
			}),
			capacity,
		);
		this.mesh.count = 0;
		// They're all over the ground, so never culled as a whole.
		this.mesh.frustumCulled = false;
		// Under anything else that's see-through.
		this.mesh.renderOrder = -1;
	}

	/**
	 * Clears them all, to put them where things are now.
	 */
	public clear(): void {
		this.mesh.count = 0;
	}

	/**
	 * Puts one under something.
	 * @param x - Where it is, across the ground.
	 * @param z - Where it is, along the ground.
	 * @param width - How far it reaches either side.
	 * @param depth - How far it reaches in front and behind.
	 * @param yaw - Which way it's turned.
	 */
	public add(
		x: number,
		z: number,
		width: number,
		depth = width,
		yaw = 0,
	): void {
		if (width <= 0 || depth <= 0 || this.mesh.count >= this._capacity) {
			return;
		}
		const y = this._heightAt(x, z);
		this._normal
			.set(
				y - this._heightAt(x + step, z),
				step,
				y - this._heightAt(x, z + step),
			)
			.normalize();
		this._tilt.setFromUnitVectors(this._up, this._normal);
		this._turn.setFromAxisAngle(this._up, yaw);
		this._matrix.compose(
			this._position.set(x, y, z).addScaledVector(this._normal, lift),
			this._tilt.multiply(this._turn),
			this._scale.set(width, 1, depth),
		);
		this.mesh.setMatrixAt(this.mesh.count, this._matrix);
		this.mesh.count++;
		this.mesh.instanceMatrix.needsUpdate = true;
	}

	public dispose(): void {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.mesh.dispose();
	}
}
