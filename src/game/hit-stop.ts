import { MathUtils } from 'three';

// How slowly time goes at the moment of a hit.
const slowest = 0.06;

/**
 * Holds time almost still for a moment on a big hit, so it lands with
 * weight, then lets it run on.
 */
export class HitStop {
	private _duration = 0;
	private _left = 0;

	/**
	 * Holds time, from now. A longer hold already going carries on.
	 * @param seconds - For how long, in real time.
	 */
	public hold(seconds: number): void {
		if (!(seconds > this._left)) {
			return;
		}

		this._duration = seconds;
		this._left = seconds;
	}

	/**
	 * How far the game moves on in some real time.
	 * @param dt - Seconds of real time.
	 * @returns Seconds of the game's.
	 */
	public pass(dt: number): number {
		if (this._left <= 0) {
			return dt;
		}
		// Held for the first half, then eased back up to speed.
		const eased =
			1 - MathUtils.smoothstep(this._left / this._duration, 0, 0.5);
		this._left -= dt;
		return dt * MathUtils.lerp(slowest, 1, eased);
	}
}
