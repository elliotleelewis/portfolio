import type { Mesh, MeshLambertMaterial } from 'three';

import { withBudget } from './draw-budget';
import {
	APPEAR_AHEAD,
	CHUNK_LENGTH,
	GROUND_CHUNKS,
	GROUND_RECYCLE_DISTANCE,
	createGroundChunk,
	finishGroundChunk,
	shapeGroundChunk,
	shapeGroundFolds,
} from './world';

// How many steps a strip's folds are reshaped over. All at once, it's long
// enough to drop a frame on a phone.
const slices = 10;

interface Reshaping {
	// Where the strip's going, and how many slices of it are done.
	centerZ: number;
	done: number;
}

/**
 * The strips of mountainside that leapfrog each other as I roll: once one's
 * far enough behind me, it's reshaped to go on the far end. There's room to
 * spare past the haze, so that's done a slice at a time, out of sight behind
 * me, and it moves once it's finished.
 */
export class GroundStrips {
	private readonly _reshaping = new Map<Mesh, Reshaping>();

	// To add to the slope, and to free.
	public readonly strips: readonly Mesh[];

	/**
	 * @param material - The ground's material, shared by them all.
	 */
	public constructor(material: MeshLambertMaterial) {
		this.strips = Array.from({ length: GROUND_CHUNKS }, (_value, i) => {
			const strip = withBudget(createGroundChunk(material), 'ground');
			shapeGroundChunk(strip, -CHUNK_LENGTH / 2 - i * CHUNK_LENGTH);
			return strip;
		});
	}

	/**
	 * Reshapes the next slice of a strip, and moves it if that's the last.
	 * @param strip - The strip.
	 * @param centerZ - Where it's going.
	 */
	private reshape(strip: Mesh, centerZ: number): void {
		const current = this._reshaping.get(strip);
		// Started again if I've jumped on past where it was going.
		const done = current?.centerZ === centerZ ? current.done : 0;
		if (done < slices) {
			shapeGroundFolds(
				strip,
				centerZ,
				done / slices,
				(done + 1) / slices,
			);
			this._reshaping.set(strip, { centerZ, done: done + 1 });
			return;
		}
		finishGroundChunk(strip, centerZ);
		this._reshaping.delete(strip);
	}

	/**
	 * Keeps the ground going ahead of me.
	 * @param playerZ - How far down the slope I am.
	 */
	public update(playerZ: number): void {
		for (const strip of this.strips) {
			let centerZ = strip.position.z;
			// A loop, not an if, so it keeps up even after a big jump.
			while (
				centerZ - CHUNK_LENGTH / 2 >
				playerZ + GROUND_RECYCLE_DISTANCE
			) {
				centerZ -= CHUNK_LENGTH * GROUND_CHUNKS;
			}
			if (centerZ === strip.position.z) {
				continue;
			}
			// Already where I could see it's missing: no time to spread it out.
			if (centerZ + CHUNK_LENGTH / 2 > playerZ - APPEAR_AHEAD) {
				shapeGroundChunk(strip, centerZ);
				this._reshaping.delete(strip);
			} else {
				this.reshape(strip, centerZ);
			}
		}
	}
}
