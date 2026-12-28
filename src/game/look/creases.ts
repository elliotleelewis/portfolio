import { type BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';

// What each corner of a shape says about its creases: how far it is, in
// metres, from each side of its triangle that's a fold, then how wide the
// folds are. In between corners, the first three are exactly how far that
// spot is from each fold. A shape without them gets WebGL's own (0, 0, 0, 1),
// so a width of 1 means none.
const none = 1;
// Further than anything's creases reach, for sides that aren't folds.
const farOff = 1000;

/**
 * Gives a shape no creases, so it can be merged with ones that have them.
 * @param geometry - The shape.
 */
export const leaveUncreased = (geometry: BufferGeometry): void => {
	const { count } = geometry.getAttribute('position');
	geometry.setAttribute(
		'crease',
		new Float32BufferAttribute(
			Array.from({ length: count }, () => [0, 0, 0, none]).flat(),
			4,
		),
	);
};

/**
 * How far each corner of a triangle is from the side across from it.
 * @param corners - Its corners.
 * @returns The three distances, in the corners' order.
 */
const heightsOf = (
	corners: readonly [Vector3, Vector3, Vector3],
): [number, number, number] => {
	const [p, q, r] = corners;
	const area = q.clone().sub(p).cross(r.clone().sub(p)).length();
	return [
		area / q.distanceTo(r),
		area / r.distanceTo(p),
		area / p.distanceTo(q),
	];
};

/**
 * Creases a shape along its folds: the sides where two of its triangles meet
 * at an angle. Sides within one flat fold, and the cut edges of flat shapes
 * (an eye, a mouth), aren't creased.
 * @param geometry - The shape, unindexed.
 * @param width - How wide its creases are, in metres.
 * @param isSheet - Whether every triangle is a fold of its own, even where
 * the shape lies flat (the ground, which is shaped later).
 */
export const creaseFolds = (
	geometry: BufferGeometry,
	width: number,
	isSheet = false,
): void => {
	const position = geometry.getAttribute('position');
	// Each different corner's number, to tell which triangles share a side.
	const numbers = new Map<string, number>();
	const corners: number[] = [];
	const v = new Vector3();
	for (let i = 0; i < position.count; i++) {
		v.fromBufferAttribute(position, i);
		const key = `${String(Math.round(v.x * 1e4))},${String(Math.round(v.y * 1e4))},${String(Math.round(v.z * 1e4))}`;
		const number = numbers.get(key) ?? numbers.size;
		numbers.set(key, number);
		corners.push(number);
	}
	const sideOf = (i: number, j: number): number =>
		Math.min(corners[i], corners[j]) * numbers.size +
		Math.max(corners[i], corners[j]);

	// Which way the triangles on each side face.
	const facing = new Map<number, Vector3[]>();
	const [p, q, r] = [new Vector3(), new Vector3(), new Vector3()];
	const normals: Vector3[] = [];
	for (let i = 0; i < position.count; i += 3) {
		p.fromBufferAttribute(position, i);
		q.fromBufferAttribute(position, i + 1);
		r.fromBufferAttribute(position, i + 2);
		const normal = q.clone().sub(p).cross(r.clone().sub(p)).normalize();
		normals.push(normal);
		for (const side of [
			sideOf(i + 1, i + 2),
			sideOf(i + 2, i),
			sideOf(i, i + 1),
		]) {
			const others = facing.get(side);
			if (others) {
				others.push(normal);
			} else {
				facing.set(side, [normal]);
			}
		}
	}

	const creases: number[] = [];
	for (let i = 0; i < position.count; i += 3) {
		p.fromBufferAttribute(position, i);
		q.fromBufferAttribute(position, i + 1);
		r.fromBufferAttribute(position, i + 2);
		const normal = normals[i / 3];
		const folded = [
			sideOf(i + 1, i + 2),
			sideOf(i + 2, i),
			sideOf(i, i + 1),
		].map(
			(side) =>
				isSheet ||
				facing.get(side)?.some((other) => other.dot(normal) < 0.999) ===
					true,
		);
		const heights = heightsOf([p, q, r]);
		for (let corner = 0; corner < 3; corner++) {
			for (let side = 0; side < 3; side++) {
				creases.push(
					folded[side]
						? corner === side
							? heights[side]
							: 0
						: farOff,
				);
			}
			creases.push(width);
		}
	}
	geometry.setAttribute('crease', new Float32BufferAttribute(creases, 4));
};
