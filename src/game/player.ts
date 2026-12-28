import { MathUtils, type Object3D, Vector3 } from 'three';

import { type Character, createCharacter } from './character';
import { damp } from './easing';
import { disposeObject } from './easter-eggs';
import { Tumble } from './tumble';
import { LANE_HALF_WIDTH, terrainHeight } from './world';

// Intro timeline, in seconds. I look around from LOOK_START to STAR_START,
// starting and ending facing the camera, so it can loop while the game
// waits to start.
export const LOOK_START = 1.5;
export const STAR_START = 5;
// When I've struck the star pose (a restart skips to just before this).
export const STAR_END = 5.8;
// When I've turned side-on and start to roll.
export const TURN_END = 6.5;

// How much longer I get, flat out.
const speedStretch = 0.08;
// How fast a bear sends me up, in metres a second.
const caughtHop = 6;
// The least a landing after being caught throws me on: to the next time I'm
// upright that's at least this far round, in radians.
const leastTurn = Math.PI * 0.9;

// How far my lowest hand or foot sits above the ground.
const contactOffset = 0.05;

// Head yaw/pitch keyframes while looking around: [time, yaw, pitch].
const lookKeys: [number, number, number][] = [
	[LOOK_START, 0, 0],
	[2.1, 0.8, 0.05],
	[2.8, 0.8, 0.1],
	[3.4, -0.8, 0.02],
	[4.1, -0.8, -0.05],
	[4.5, 0, 0.3],
	[5, 0, 0],
];

const lookAround = (t: number): [yaw: number, pitch: number] => {
	for (let i = 1; i < lookKeys.length; i++) {
		const [t1, yaw1, pitch1] = lookKeys[i] ?? [0, 0, 0];
		if (t <= t1) {
			const [t0, yaw0, pitch0] = lookKeys[i - 1] ?? [0, 0, 0];
			const k = MathUtils.smootherstep(t, t0, t1);
			return [
				MathUtils.lerp(yaw0, yaw1, k),
				MathUtils.lerp(pitch0, pitch1, k),
			];
		}
	}
	return [0, 0];
};

export interface PlayerControls {
	// -1 (left) to 1 (right).
	turn: number;
	// -1 (slower) to 1 (faster).
	push: number;
}

export interface PlayerHooks {
	// The intro is over and I've started rolling.
	onRolling: () => void;
	// I've rolled on a step.
	onMove: () => void;
	// I've come down from a hop, this hard (in metres a second).
	onLand?: (impact: number) => void;
}

/**
 * Me: the intro (looking around, then a star pose), then cartwheeling down
 * the mountain, steering, and skidding to a stop if a bear gets me.
 */
export class Player {
	private readonly _hooks: PlayerHooks;
	private readonly _character: Character = createCharacter();
	private readonly _tumble = new Tumble();
	private readonly _heights = [0, 0, 0, 0];
	private readonly _v = new Vector3();
	private _speed = 0;
	private _lateral = 0;
	private _distance = 0;
	private _isRolling = false;
	// How far I've flopped, once caught, from 0 to 1.
	private _flop = 0;
	// How far round I end up, once caught.
	private _rest: number | undefined;

	public constructor(hooks: PlayerHooks) {
		this._hooks = hooks;
	}

	private roll(dt: number, { turn, push }: PlayerControls): void {
		const c = this._character;

		let target = MathUtils.clamp(10 + this._distance / 40, 10, 28);
		target *= 1 + push * (push > 0 ? 0.35 : 0.45);
		this._speed = MathUtils.lerp(this._speed, target, damp(0.8, dt));

		const maxLateral = 7 + this._speed * 0.3;
		this._lateral = MathUtils.lerp(
			this._lateral,
			turn * maxLateral,
			damp(5, dt),
		);

		const root = c.root.position;
		root.x += this._lateral * dt;
		if (Math.abs(root.x) > LANE_HALF_WIDTH) {
			root.x = Math.sign(root.x) * LANE_HALF_WIDTH;
			this._lateral *= -0.3;
		}
		root.z -= this._speed * dt;
		root.y = terrainHeight(root.x, root.z);
		this._distance = -root.z;

		// Cartwheel: the spin matches the ground speed for the average reach
		// of my hands and feet.
		c.roller.rotation.x -= (this._speed / 1.2) * dt;
		c.lean.rotation.z = -this._lateral * 0.03;
		c.root.rotation.y =
			-Math.atan2(this._lateral, this._speed) * 0.8 + this._tumble.twist;
		this.flex();

		this._hooks.onMove();
	}

	// Gives as I roll: whatever's on the ground bends under my weight, and a
	// knock flings my arms, legs and head about.
	private flex(): void {
		const c = this._character;
		const { flail, weights, isWincing } = this._tumble;
		const [leftHand, rightHand, leftFoot, rightFoot] = weights;
		c.leftForearm.rotation.x = -0.12 - 0.4 * leftHand;
		c.rightForearm.rotation.x = -0.12 - 0.4 * rightHand;
		c.leftLeg.rotation.x = -0.35 * leftFoot;
		c.rightLeg.rotation.x = -0.35 * rightFoot;
		c.leftShin.rotation.x = 0.1 + 0.8 * leftFoot;
		c.rightShin.rotation.x = 0.1 + 0.8 * rightFoot;
		// Not quite alike, or I'd look like a star on a stick.
		c.leftArm.rotation.z += flail * 0.7;
		c.rightArm.rotation.z += flail;
		c.leftLeg.rotation.z -= flail * 0.8;
		c.rightLeg.rotation.z -= flail * 0.5;
		c.chest.rotation.x = flail * 0.5;
		c.head.rotation.x = 0.12 - flail * 0.6;
		if (isWincing) {
			for (const eye of c.eyes) {
				eye.scale.y = 0.15;
			}
		}
	}

	// Caught: thrown up, tumbling, to skid to a stop and flop onto my back.
	private crash(dt: number): void {
		const c = this._character;
		this._speed = MathUtils.lerp(this._speed, 0, damp(3, dt));
		this._lateral = MathUtils.lerp(this._lateral, 0, damp(3, dt));
		const root = c.root.position;
		root.x += this._lateral * dt;
		root.z -= this._speed * dt;
		root.y = terrainHeight(root.x, root.z);

		if (this._rest === undefined) {
			const fullTurn = Math.PI * 2;
			this._rest =
				Math.floor((c.roller.rotation.x - leastTurn) / fullTurn) *
				fullTurn;
			this._tumble.hit(caughtHop);
		}
		c.roller.rotation.x = MathUtils.lerp(
			c.roller.rotation.x,
			this._rest,
			damp(4, dt),
		);
		c.lean.rotation.z = MathUtils.lerp(
			c.lean.rotation.z,
			Math.PI / 2,
			damp(3, dt),
		);
		c.head.rotation.set(0, -0.6, 0);
		// Flopped: bent at the chest, elbows and knees, and out cold.
		this._flop = MathUtils.lerp(this._flop, 1, damp(3, dt));
		c.face.knockedOut = 1;
		for (const eye of c.eyes) {
			eye.scale.y = 1;
		}
		c.chest.rotation.x = 0.25 * this._flop;
		c.leftForearm.rotation.x = -0.9 * this._flop;
		c.rightForearm.rotation.x = c.leftForearm.rotation.x;
		// Knees up, feet on the ground.
		c.leftLeg.rotation.x = -0.4 * this._flop;
		c.rightLeg.rotation.x = c.leftLeg.rotation.x;
		c.leftShin.rotation.x = 0.6 * this._flop;
		c.rightShin.rotation.x = c.leftShin.rotation.x;
	}

	/**
	 * Where part of me is, from where I'm standing.
	 * @param part - The part.
	 * @returns Where, until the next time it's asked.
	 */
	private within(part: Object3D): Vector3 {
		return this._character.root.worldToLocal(
			part.getWorldPosition(this._v),
		);
	}

	/**
	 * Puts me on the ground, squashed or stretched, by my lowest hand or foot.
	 * @param dt - Seconds since the last step.
	 */
	private land(dt: number): void {
		const c = this._character;
		const { stretch } = this._tumble;
		// Drawn out along the way I'm going, the faster I go, and always about
		// as much of me as ever.
		const tall = 1 + stretch;
		const wide = 1 / Math.sqrt(tall);
		const long =
			1 + speedStretch * MathUtils.smoothstep(this._speed, 10, 38);
		c.squash.scale.set(wide, tall, wide * long);
		c.squash.position.set(0, 0, 0);
		c.root.updateMatrixWorld(true);
		for (const [i, extremity] of c.extremities.entries()) {
			this._heights[i] = this.within(extremity).y;
		}
		const lowest = Math.min(...this._heights, this.within(c.crown).y);
		c.squash.position.y =
			contactOffset +
			Math.abs(c.lean.rotation.z) * 0.08 +
			this._tumble.height -
			lowest;
		// Falling over, I go down about my middle, not my feet, so I'm still
		// where the camera's looking.
		c.squash.position.x = -this._flop * this.within(c.roller).x;
		this._tumble.bear(this._heights, dt);
	}

	// My rig, to add to the slope.
	public get root(): Object3D {
		return this._character.root;
	}

	// Where I am, in the slope's space.
	public get position(): Vector3 {
		return this._character.root.position;
	}

	// How fast I'm rolling down the slope.
	public get speed(): number {
		return this._speed;
	}

	// How fast I'm moving across the slope (positive is right).
	public get lateral(): number {
		return this._lateral;
	}

	// How far down the mountain I've rolled.
	public get distance(): number {
		return this._distance;
	}

	// How far I've hopped off the ground: only for show, as I still hit what's
	// under me.
	public get height(): number {
		return this._tumble.height;
	}

	public get isRolling(): boolean {
		return this._isRolling;
	}

	/**
	 * Knocks me as I hit something, so I squash, hop and flail. It doesn't
	 * slow me or turn me aside.
	 * @param hop - How fast it sends me up, in metres a second.
	 * @param side - Which side it's on: 1 (right), -1 (left) or 0 (dead ahead).
	 */
	public knock(hop: number, side = 0): void {
		this._tumble.hit(hop, side);
	}

	/**
	 * Moves me on: through the intro, then rolling (or crashing, once caught).
	 * @param dt - Seconds since the last step.
	 * @param time - Seconds since the game began.
	 * @param controls - How I'm steering.
	 * @param isCaught - Whether a bear has got me.
	 */
	public update(
		dt: number,
		time: number,
		controls: PlayerControls,
		isCaught: boolean,
	): void {
		const t = time;
		const c = this._character;

		// Breathing and blinking.
		c.body.position.y = -1.05 + Math.sin(t * 2.2) * 0.004;
		const blink = t % 3.7 < 0.12 ? 0.15 : 1;
		for (const eye of c.eyes) {
			eye.scale.y = blink;
		}

		// Look at the camera, then look around.
		const [yaw, pitch] = lookAround(t);
		c.head.rotation.set(-pitch, yaw * 0.75, 0);
		c.chest.rotation.y = yaw * 0.25;

		// Hands up in the air, legs out: a star. Standing, my elbows and knees
		// are relaxed; in the star, they straighten.
		const star = MathUtils.smootherstep(t, STAR_START, STAR_END);
		c.leftArm.rotation.z = MathUtils.lerp(0.08, 2.35, star);
		c.rightArm.rotation.z = -c.leftArm.rotation.z;
		c.leftLeg.rotation.z = MathUtils.lerp(0, 0.5, star);
		c.rightLeg.rotation.z = -c.leftLeg.rotation.z;
		const relaxed = 1 - star;
		c.leftForearm.rotation.x = -0.25 * relaxed;
		c.rightForearm.rotation.x = c.leftForearm.rotation.x;
		c.leftShin.rotation.x = 0.08 * relaxed;
		c.rightShin.rotation.x = c.leftShin.rotation.x;

		// Turn side-on, ready to cartwheel.
		c.facing.rotation.y =
			MathUtils.smootherstep(t, STAR_END, TURN_END) * (Math.PI / 2);

		if (t >= TURN_END) {
			if (!this._isRolling) {
				this._isRolling = true;
				this._hooks.onRolling();
			}
			if (isCaught) {
				this.crash(dt);
			} else {
				this.roll(dt, controls);
			}
		}

		const impact = this._tumble.update(dt);
		this.land(dt);
		if (impact > 0) {
			this._hooks.onLand?.(impact);
		}
		c.keepUp();
	}

	public dispose(): void {
		disposeObject(this._character.root);
	}
}
