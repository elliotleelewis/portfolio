import {
	Color,
	DoubleSide,
	Mesh,
	MeshBasicMaterial,
	type Object3D,
	Raycaster,
	Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';

import * as cast from './cast';
import { type PersonPart, createPerson, personParts } from './person';

const everyone = Object.entries(cast);
const middle = new Vector3(0, 1.52, 0);

/**
 * How far a part's paper is from a colour, however light or dark its folds.
 * @param part - The part.
 * @param part.geometry - Its shape, painted.
 * @param colour - The colour.
 * @returns How far: 0 if it's the same.
 */
const farFrom = (part: PersonPart, colour: string): number => {
	const paper = part.geometry.getAttribute('color');
	const { r, g, b } = new Color(colour);
	const shade = paper.getX(0) / r;
	return (
		Math.abs(shade - 1) +
		Math.abs(paper.getY(0) - g * shade) +
		Math.abs(paper.getZ(0) - b * shade)
	);
};

const isOf = (part: PersonPart, colour: string): boolean =>
	farFrom(part, colour) < 0.09;

describe('personParts', () => {
	it.each(everyone)(
		'covers the top of %s, with no scalp showing',
		(_name, spec) => {
			const parts = personParts(spec).filter(
				({ bone }) => bone === 'Head',
			);
			const paper = new MeshBasicMaterial({ side: DoubleSide });
			const skinParts = parts.map((part) => isOf(part, spec.skin));
			expect(skinParts).toContain(true);
			const meshes = parts.map(
				({ geometry }) => new Mesh(geometry, paper),
			);
			const ray = new Raycaster();
			let bare = 0;
			// From all round, and above the hairline.
			for (let turn = 0; turn < Math.PI * 2; turn += 0.13) {
				for (let up = 0.85; up < Math.PI / 2; up += 0.08) {
					const from = new Vector3(
						Math.sin(turn) * Math.cos(up),
						Math.sin(up),
						Math.cos(turn) * Math.cos(up),
					);
					ray.set(
						middle.clone().add(from),
						from.clone().negate().normalize(),
					);
					const [first] = ray.intersectObjects(meshes);
					if (
						skinParts[
							meshes.findIndex((mesh) => mesh === first.object)
						]
					) {
						bare++;
					}
				}
			}
			expect(bare).toBe(0);
		},
	);

	it.each(everyone.filter(([, { stubble }]) => stubble))(
		'keeps the stubble of %s flush with the jaw',
		(_name, spec) => {
			const stubble = personParts(spec).filter(
				(part) =>
					part.bone === 'Head' && isOf(part, spec.stubble ?? ''),
			);
			expect(stubble.length).toBeGreaterThan(0);
			for (const { geometry } of stubble) {
				const position = geometry.getAttribute('position');
				for (let i = 0; i < position.count; i++) {
					const v = new Vector3()
						.fromBufferAttribute(position, i)
						.sub(middle)
						.divide(new Vector3(0.92, 1, 0.9));
					expect(v.length()).toBeCloseTo(0.26);
				}
			}
		},
	);
});

const isMesh = (object: Object3D): object is Mesh => object instanceof Mesh;

describe('createPerson', () => {
	it('gives each copy of someone a shape of their own, all alike', () => {
		const shapes = [0, 1].map(() => {
			const { root } = createPerson(cast.READER, new MeshBasicMaterial());
			const meshes: Mesh[] = [];
			root.traverse((child) => {
				if (isMesh(child)) {
					meshes.push(child);
				}
			});
			return meshes.map(({ geometry }) => geometry);
		});
		const [first, second] = shapes;
		expect(first.length).toBeGreaterThan(0);
		expect(second).toHaveLength(first.length);
		for (const [i, geometry] of first.entries()) {
			expect(second[i]).not.toBe(geometry);
			expect(second[i].getAttribute('position').array).toEqual(
				geometry.getAttribute('position').array,
			);
		}
	});
});
