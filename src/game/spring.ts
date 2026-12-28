/**
 * Something that springs back to rest, wobbling past it a little less each
 * time. Knock it, and it swings away and back.
 */
export class Spring {
	private readonly _stiffness: number;
	private readonly _damping: number;
	private _velocity = 0;
	private _value = 0;

	/**
	 * @param frequency - How many times a second it wobbles.
	 * @param damping - How quickly it settles, from 0 (never) to 1 (without
	 * wobbling at all).
	 */
	public constructor(frequency: number, damping: number) {
		const omega = frequency * Math.PI * 2;
		this._stiffness = omega ** 2;
		this._damping = 2 * damping * omega;
	}

	// How far from rest it is.
	public get value(): number {
		return this._value;
	}

	/**
	 * Knocks it.
	 * @param velocity - How fast it sets off, a second.
	 */
	public knock(velocity: number): void {
		this._velocity += velocity;
	}

	/**
	 * Puts it back at rest.
	 */
	public settle(): void {
		this._value = 0;
		this._velocity = 0;
	}

	/**
	 * Moves it on.
	 * @param dt - Seconds since the last step.
	 */
	public update(dt: number): void {
		// The speed first, then the move it makes: that way round, long steps
		// can't shake it apart.
		this._velocity -=
			(this._stiffness * this._value + this._damping * this._velocity) *
			dt;
		this._value += this._velocity * dt;
	}
}
