import { MathUtils } from 'three';

import { damp } from './easing';
import { Spring } from './spring';

const gravity = 22;
// How much of a fall I bounce back up with, and the softest landing that
// bounces at all.
const bounce = 0.3;
const softest = 3;
// The most I squash or stretch, as a share of my height.
const mostSquash = 0.28;
// How long I screw my eyes up after a knock, in seconds.
const winceDuration = 0.25;
// How near the ground a hand or foot starts to take my weight, in metres, and
// how quickly it does.
const weightHeight = 0.5;
const weightRate = 22;

/**
 * How my body gives as I tumble: hopping off what I hit, squashing as I land,
 * limbs flailing, and elbows and knees bending as they take my weight. It's
 * only for show: where I am on the slope, and so what I hit, never changes.
 */
export class Tumble {
	private readonly _squash = new Spring(2.8, 0.3);
	private readonly _flail = new Spring(2.2, 0.25);
	private readonly _twist = new Spring(1.8, 0.35);
	private readonly _weights = [0, 0, 0, 0];
	private _height = 0;
	private _climb = 0;
	private _wince = 0;

	// How far I've hopped off the ground.
	public get height(): number {
		return this._height;
	}

	// How stretched I am, from squashed (below 0) to stretched (above it).
	public get stretch(): number {
		return MathUtils.clamp(this._squash.value, -mostSquash, mostSquash);
	}

	// How far my limbs are flung about, in radians.
	public get flail(): number {
		return this._flail.value;
	}

	// How far I'm knocked round, in radians.
	public get twist(): number {
		return this._twist.value;
	}

	// Whether my eyes are screwed up from a knock.
	public get isWincing(): boolean {
		return this._wince > 0;
	}

	// How much of my weight each hand and foot is taking, from 0 to 1, in the
	// order of `Character.extremities`.
	public get weights(): readonly number[] {
		return this._weights;
	}

	/**
	 * Hits something: I squash against it and hop off.
	 * @param hop - How fast I'm sent up, in metres a second.
	 * @param side - Which side it's on: 1 (right), -1 (left) or 0 (dead ahead).
	 */
	public hit(hop: number, side = 0): void {
		this._climb = Math.max(this._climb, hop);
		this._squash.knock(-hop * 0.9);
		this._flail.knock(hop * 1.8);
		// Spun away from it, like clipping a post.
		this._twist.knock(side * hop * 1.1);
		this._wince = winceDuration;
	}

	/**
	 * Shares my weight out between my hands and feet: whichever is lowest
	 * takes the most.
	 * @param heights - How high each is.
	 * @param dt - Seconds since the last step.
	 */
	public bear(heights: readonly number[], dt: number): void {
		const lowest = Math.min(...heights);
		const isDown = this._height === 0;
		for (const [i, height] of heights.entries()) {
			const weight = isDown
				? 1 - Math.min(1, (height - lowest) / weightHeight)
				: 0;
			this._weights[i] = MathUtils.lerp(
				this._weights[i],
				weight,
				damp(weightRate, dt),
			);
		}
	}

	/**
	 * Moves it all on.
	 * @param dt - Seconds since the last step.
	 * @returns How hard I landed, in metres a second, or 0 if I didn't.
	 */
	public update(dt: number): number {
		this._squash.update(dt);
		this._flail.update(dt);
		this._twist.update(dt);
		this._wince = Math.max(0, this._wince - dt);
		if (this._height === 0 && this._climb <= 0) {
			return 0;
		}
		this._climb -= gravity * dt;
		this._height += this._climb * dt;
		if (this._height > 0) {
			return 0;
		}
		const impact = -this._climb;
		this._height = 0;
		this._climb = impact > softest ? impact * bounce : 0;
		this._squash.knock(-impact * 0.6);
		return impact;
	}
}
