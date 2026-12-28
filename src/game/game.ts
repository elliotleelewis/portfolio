import {
	Group,
	MathUtils,
	type Object3D,
	type PerspectiveCamera,
	Scene,
	Vector3,
	type WebGLRenderer,
} from 'three';

import { type BearActor, Bears, MAX_BEARS } from './bears';
import { ChaseCamera } from './chase-camera';
import { ContactShadows } from './contact-shadows';
import { bearChance } from './difficulty';
import { type Mirror, type ReadingDirection, mirrorFor } from './direction';
import { withBudget } from './draw-budget';
import { EasterEggTrail, type PlacedEasterEgg } from './easter-egg-trail';
import type { Shattered } from './easter-eggs';
import { Effects } from './effects';
import { type Forest, type ForestHooks, TREE_COUNT, type Tree } from './forest';
import { GameAudio } from './game-audio';
import { gradeColours } from './grade';
import { fadeIntoHaze } from './haze';
import { HitStop } from './hit-stop';
import { makePaper } from './look/grain';
import {
	LOOK_START,
	Player,
	type PlayerControls,
	STAR_END,
	STAR_START,
} from './player';
import { bearBlastPoints, nextCombo } from './scoring';
import type { Sound } from './sound';
import type { StageScene } from './stage-scene';
import { SYSTEM_ORDER, Systems } from './systems';
import { isBlockingChaseView, isInChaseCameraWay } from './view';
import { SLOPE_ANGLE, terrainHeight } from './world';

export interface GameCallbacks {
	// The intro is over and the player now has control.
	onRolling: () => void;
	onScore: (score: number, combo: number) => void;
	// I've smashed an easter egg, so found it.
	onEasterEgg: (id: string) => void;
	// Smashing an easter egg sent bears flying, for bonus points.
	onBearBlast: (bears: number, points: number) => void;
	onDistance: (metres: number) => void;
	// A bear got me.
	onGameOver: (score: number, metres: number) => void;
}

export interface GameOptions {
	// Skip straight to the star pose, for a quick restart.
	skipIntro?: boolean;
	// Hold me at the start, looking around, until release() is called.
	isHeld?: boolean;
	// Which way the page reads, which way I roll across the screen.
	direction?: ReadingDirection;
}

export interface GameInput {
	left: boolean;
	right: boolean;
	faster: boolean;
	slower: boolean;
	// The on-screen joystick: -1 (left) to 1 (right), and -1 (slower) to 1
	// (faster).
	steer: number;
	throttle: number;
}

// How far past an easter egg's clearing a smash reaches bears.
const blastReach = 12;
// How far ahead things darken the ground under them: past this, the haze
// hides it.
const contactReach = 110;
// How far the dark under me reaches.
const myContact = 0.75;
// Room for the dark under me and the easter eggs.
const contactSpare = 8;
// How far off trees rock as one goes over, or an easter egg goes up, and how
// hard.
const treeRock = { reach: 6, strength: 1.8 };
const smashRock = { reach: 30, strength: 3 };
// How fast hitting a tree, or an easter egg, sends me up.
const treeHop = 2.4;
const smashHop = 6;
// The softest landing that throws up turf.
const thud = 3;
// How long time's held as an easter egg goes up, and as a bear gets me.
const smashHold = 0.14;
const caughtHold = 0.22;
// How long after being caught before the game-over screen shows.
const gameOverDelay = 1.6;
// How much faster I finish looking around once released from the start, so
// I set off promptly without snapping my head round.
const hurry = 4;

/**
 * A little mountain-rolling game: I look around, strike a star pose, then
 * cartwheel down the mountain flattening trees.
 */
// Loads what each run needs before it starts: my model.

export class Game implements StageScene {
	private readonly _callbacks: GameCallbacks;
	private readonly _scene = new Scene();
	private readonly _slope = new Group();
	private readonly _camera: ChaseCamera;
	private readonly _player: Player;
	private _forest: Forest<BearActor> | undefined;
	private readonly _effects = new Effects();
	private readonly _hitStop = new HitStop();
	// Under every tree, bear and easter egg, and me.
	private readonly _contact = new ContactShadows(
		TREE_COUNT + MAX_BEARS + contactSpare,
		terrainHeight,
	);
	private readonly _bears: Bears;
	private readonly _trail: EasterEggTrail;
	// What I hear, once the page has sound.
	private _audio: GameAudio | undefined;

	private _time = 0;
	private _isHeld: boolean;
	// Released while still looking around: hurry on to the star pose.
	private _isHurrying = false;
	private _score = 0;
	private _combo = 0;
	private _lastHit = -10;
	private _caughtAt: number | undefined;
	private _isGameOverReported = false;

	private readonly _v = new Vector3();
	private readonly _v2 = new Vector3();

	// Everything that moves on each step, in order.
	public readonly systems = new Systems();
	// Whether the scene is mirrored for a right-to-left page.
	public readonly mirror: Mirror;

	// How the trees ask the game where they can go.
	public readonly forestHooks: ForestHooks<BearActor> = {
		isInClearing: (x, z) => this._trail.isInClearing(x, z),
		isBlockingView: (x, z) => this.blocksView(x, z),
		onPlace: (tree, isInLane) => {
			this.placeBear(tree, isInLane);
		},
	};

	public readonly input: GameInput = {
		left: false,
		right: false,
		faster: false,
		slower: false,
		steer: 0,
		throttle: 0,
	};

	public constructor(callbacks: GameCallbacks, options: GameOptions = {}) {
		this._callbacks = callbacks;
		withBudget(this._contact.mesh, 'contact shadows');
		// Before anything is drawn, so every material picks it up.
		fadeIntoHaze();
		gradeColours();
		makePaper();
		if (options.skipIntro) {
			this._time = STAR_END - 0.4;
		}
		this._isHeld = options.isHeld ?? false;

		// The sky, light, mountains and ground are components (see
		// ./components/world.tsx); everything else lives on the slope.
		this._slope.rotation.x = -SLOPE_ANGLE;
		this._scene.add(this._slope);
		this.mirror = mirrorFor(options.direction ?? 'ltr');
		this._camera = new ChaseCamera(
			this._slope,
			globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches,
			this.mirror,
		);

		this._player = new Player({
			onRolling: () => {
				this._callbacks.onRolling();
			},
			onMove: () => {
				this._callbacks.onDistance(this._player.distance);
				this.checkHits();
			},
			onLand: (impact) => {
				this.land(impact);
			},
		});
		this._trail = new EasterEggTrail(this._player, {
			canSmash: () =>
				this._player.isRolling && this._caughtAt === undefined,
			onSmash: (placed, shattered) => {
				this.smash(placed, shattered);
			},
		});
		this._bears = new Bears(this._player, {
			isCaught: () => this._caughtAt !== undefined,
			onCatch: (bear) => {
				this.caught(bear);
			},
			onSpot: (bear) => {
				this._audio?.spot(bear.rig.root);
			},
			isInTheWay: (x, z) =>
				isInChaseCameraWay(
					{ x, z },
					this._player.position,
					this._camera.offset,
				),
		});

		this.systems.add(SYSTEM_ORDER.character, (dt) => {
			this.updatePlayer(dt);
		});
		this.systems.add(SYSTEM_ORDER.bears, (dt) => {
			this._bears.update(dt, this._time);
		});
		this.systems.add(SYSTEM_ORDER.easterEggs, (dt) => {
			this._trail.update(dt, this._time);
		});
		this.systems.add(SYSTEM_ORDER.effects, (dt) => {
			this._effects.update(dt);
		});
		this.systems.add(SYSTEM_ORDER.camera, (dt) => {
			this._camera.update(
				dt,
				this._time,
				this._player,
				this._caughtAt !== undefined,
			);
		});
		this.systems.add(SYSTEM_ORDER.follow, () => {
			// Once everything that moves the bears has.
			this._bears.draw();
			this.darkenGround();
			this._bears.pinAlerts(this.camera);
		});
		this.systems.add(SYSTEM_ORDER.sound, () => {
			this._audio?.roll(this._player.speed);
		});
	}

	/**
	 * Now and then, sends a bear up a newly placed tree: more of them the
	 * further down I get.
	 * @param tree - The tree that has just been placed.
	 * @param isInLane - Whether it's in the lane I roll down.
	 */
	private placeBear(tree: Tree<BearActor>, isInLane: boolean): void {
		if (tree.occupant) {
			this._bears.release(tree.occupant);
		}
		if (
			isInLane &&
			tree.body.position.z < -70 &&
			Math.random() < bearChance(this._player.distance)
		) {
			this._bears.climb(tree);
		}
	}

	private updatePlayer(dt: number): void {
		const { left, right, faster, slower, steer, throttle } = this.input;
		const controls: PlayerControls = {
			turn: MathUtils.clamp(steer + Number(right) - Number(left), -1, 1),
			push: MathUtils.clamp(
				throttle + Number(faster) - Number(slower),
				-1,
				1,
			),
		};
		this._player.update(
			dt,
			this._time,
			controls,
			this._caughtAt !== undefined,
		);
		if (
			this._player.isRolling &&
			this._player.height === 0 &&
			this._caughtAt === undefined
		) {
			this._effects.kickUp(this._player.position, this._player.speed, dt);
		}
	}

	/**
	 * Darkens the ground under everything that's standing on it.
	 */
	private darkenGround(): void {
		const { x, z } = this._player.position;
		this._contact.clear();
		// Fainter, by getting smaller, the higher I've hopped.
		this._contact.add(x, z, myContact / (1 + this._player.height));
		this._bears.ground(this._contact);
		this._trail.ground(this._contact);
		this._forest?.ground(this._contact, z - contactReach);
	}

	/**
	 * Comes down from a hop, throwing up turf and jolting the camera if it's a
	 * hard one.
	 * @param impact - How hard, in metres a second.
	 */
	private land(impact: number): void {
		if (impact < thud) {
			return;
		}
		this._camera.shake(impact * 0.04, 0.35);
		this._effects.burst({
			origin: this._player.position,
			count: Math.round(impact * 2),
			lift: [0, 0.1],
			spread: { x: 6, z: 6 },
			upward: [1.5, 4.5],
			drift: { x: 0, z: -this._player.speed * 0.4 },
			size: 0.6,
		});
	}

	private checkHits(): void {
		const forest = this._forest;
		if (!forest) {
			return;
		}
		const player = this._player.position;
		for (const tree of forest.hits(player)) {
			this.topple(forest, tree, tree.body.position.x - player.x);
		}
	}

	private topple(
		forest: Forest<BearActor>,
		tree: Tree<BearActor>,
		dx: number,
	): void {
		// Knocking a bear out of its tree is a bad idea.
		const { occupant: bear } = tree;
		if (bear && this._bears.isTreeBound(bear)) {
			this.caught(bear);
		}

		const side = Math.sign(dx) || (Math.random() < 0.5 ? -1 : 1);
		const direction = this._v
			.set(
				side * (0.8 + Math.abs(dx)) + this._player.lateral * 0.08,
				0,
				-1.4,
			)
			.normalize();
		forest.fell(tree, direction, this._player.speed);
		forest.rock(tree.body.position, treeRock.reach, treeRock.strength);
		this._player.knock(treeHop, side);

		this._combo = nextCombo(this._combo, this._time - this._lastHit);
		this._lastHit = this._time;
		this._score += this._combo;
		this._callbacks.onScore(this._score, this._combo);
		this._audio?.fell(this._combo);
		this._camera.shake(0.18, 0.35);

		// A burst of needles and bark.
		this._effects.burst({
			origin: tree.body.position,
			count: 22,
			lift: [0.5, 5],
			spread: { x: 8, z: 6 },
			upward: [2, 9],
			drift: { x: side * 3, z: -this._player.speed * 0.3 },
		});
	}

	/**
	 * Whether a tree at (x, z) would sit between the chase camera and me.
	 * @param x - Tree position across the slope.
	 * @param z - Tree position down the slope.
	 * @returns True if the tree would block the view.
	 */
	private blocksView(x: number, z: number): boolean {
		return (
			this._player.isRolling &&
			isBlockingChaseView(
				{ x, z },
				this._player.position,
				this._camera.offset,
			)
		);
	}

	/**
	 * Blows an easter egg apart as I roll through it.
	 * @param placed - The easter egg.
	 * @param shattered - It, in its pieces.
	 */
	private smash(placed: PlacedEasterEgg, shattered: Shattered): void {
		const centre = this._v2.set(
			placed.x,
			terrainHeight(placed.x, placed.z) + 1,
			placed.z,
		);
		this._effects.shatter(shattered, centre, this._player.speed);
		this._effects.explode(centre);
		this._audio?.smash();
		this.blastBears(placed);
		// Plus a spray of dirt and needles.
		this._effects.burst({
			origin: centre,
			count: 40,
			lift: [0, 0],
			spread: { x: 14, z: 14 },
			upward: [4, 12],
			drift: { x: 0, z: -this._player.speed * 0.3 },
		});
		this._player.knock(smashHop);
		this._forest?.rock(centre, smashRock.reach, smashRock.strength);
		this._hitStop.hold(smashHold);
		this._camera.punch(90);
		this._camera.shake(0.6);
		this._callbacks.onEasterEgg(placed.egg.id);
	}

	/**
	 * Sends any bears around a smashed easter egg flying, for bonus points:
	 * the more at once, the bigger the multiplier.
	 * @param placed - The smashed easter egg.
	 */
	private blastBears(placed: PlacedEasterEgg): void {
		const count = this._bears.blast(
			placed,
			placed.egg.clearingRadius + blastReach,
		);
		if (count === 0) {
			return;
		}
		this._audio?.blast(count);
		const points = bearBlastPoints(count);
		this._score += points;
		this._callbacks.onScore(this._score, this._combo);
		this._callbacks.onBearBlast(count, points);
	}

	private caught(bear: BearActor): void {
		if (this._caughtAt !== undefined) {
			return;
		}
		this._caughtAt = this._time;
		// The bear stands on the far side of me from the camera, so we're both
		// in shot.
		this._bears.maul(bear, this._v.copy(this._camera.offset).negate());
		this._hitStop.hold(caughtHold);
		this._camera.shake(0.5);
		this._audio?.caught();
	}

	/**
	 * Moves the game on, by its own time.
	 * @param dt - Seconds since the last step.
	 */
	private move(dt: number): void {
		this._isHurrying &&= this._time < STAR_START;
		this._time += this._isHurrying ? dt * hurry : dt;
		// Held at the start: keep looking around, rather than strike the pose.
		if (this._isHeld && this._time >= STAR_START) {
			this._time -= STAR_START - LOOK_START;
		}
		this.systems.run(dt);

		if (
			this._caughtAt === undefined ||
			this._isGameOverReported ||
			this._time - this._caughtAt <= gameOverDelay
		) {
			return;
		}
		this._isGameOverReported = true;
		this._callbacks.onGameOver(this._score, this._player.distance);
	}

	public get scene(): Scene {
		return this._scene;
	}

	// The mountainside everything rolls down, tilted to the slope's angle.
	public get slope(): Group {
		return this._slope;
	}

	// Where I am, in the slope's space.
	public get player(): Vector3 {
		return this._player.position;
	}

	// My rig, to add to the slope.
	public get character(): Object3D {
		return this._player.root;
	}

	// The bears, to add to the slope.
	public get bears(): Object3D {
		return this._bears.group;
	}

	// Bears' "!"s pinned to the edge of the view, to add to the scene.
	public get alertPins(): Object3D {
		return this._bears.pins;
	}

	// The easter eggs, to add to the slope.
	public get easterEggs(): Object3D {
		return this._trail.group;
	}

	// Debris, flying pieces and the smash's fireball, to add to the slope.
	public get effects(): Object3D {
		return this._effects.group;
	}

	// The dark under everything on the ground, to add to the slope.
	public get contactShadows(): Object3D {
		return this._contact.mesh;
	}

	public get camera(): PerspectiveCamera {
		return this._camera.camera;
	}

	/**
	 * Runs the game forward without waiting for real time, or being held on a
	 * hit. Lets tests skip
	 * the intro or play out a crash quickly.
	 * @param seconds - How much game time to simulate.
	 */
	public advance(seconds: number): void {
		const steps = Math.ceil(seconds * 60);
		for (let i = 0; i < steps; i++) {
			this.move(1 / 60);
		}
	}

	/**
	 * Lets a held game go: on from looking around to the star pose, and away.
	 */
	public release(): void {
		this._isHurrying = this._isHeld && this._time < STAR_START;
		this._isHeld = false;
	}

	/**
	 * Whether the game is holding me at the start.
	 * @returns True until released.
	 */
	public get isHeld(): boolean {
		return this._isHeld;
	}

	/**
	 * Ends the run as though a bear had got me.
	 */
	public catchPlayer(): void {
		this.caught(this._bears.spawnBesideMe());
	}

	/**
	 * Puts me in the middle of the next easter egg, so the next step smashes
	 * it (for tests that need one smashed).
	 */
	public rollIntoEasterEgg(): void {
		const egg = this._trail.eggs.find(({ isSmashed }) => !isSmashed);
		if (!egg) {
			return;
		}
		this._player.position.set(egg.x, terrainHeight(egg.x, egg.z), egg.z);
	}

	/**
	 * Hands the game its trees, and plants them for the start of the run.
	 * @param forest - The trees.
	 */
	public attachForest(forest: Forest<BearActor>): void {
		this._forest = forest;
		forest.plant();
	}

	/**
	 * Gives the game the page's sound, so I can hear the run. Before it has
	 * one (until a press lets sound start), the run is silent.
	 * @param sound - The page's sound.
	 */
	public attachSound(sound: Sound): void {
		this._audio ??= new GameAudio(sound, this.camera);
	}

	/**
	 * Gets ready to be drawn: compiling shaders up front, so nothing
	 * stutters the first time it's needed.
	 * @param renderer - The renderer that will draw the game.
	 */
	public prepare(renderer: WebGLRenderer): void {
		if (this._forest) {
			this._forest.prepare(renderer, this._scene, this.camera);
		} else {
			renderer.compile(this._scene, this.camera);
		}
		// A bear fading out, and the easter eggs, which aren't built until
		// they're far down the slope ahead.
		this._bears.prepare(renderer, this._scene, this.camera);
		this._trail.prepare(renderer, this._scene, this.camera);
	}

	/**
	 * Fits the camera to the stage's size.
	 * @param width - Stage width, in CSS pixels.
	 * @param height - Stage height, in CSS pixels.
	 */
	public resize(width: number, height: number): void {
		this._camera.resize(width, height);
	}

	/**
	 * Moves the game on, held for a moment on a big hit.
	 * @param dt - Seconds since the last step.
	 */
	public step(dt: number): void {
		this.move(this._hitStop.pass(dt));
	}

	public dispose(): void {
		// Each part frees what it made; the world's components free theirs.
		this._player.dispose();
		this._bears.dispose();
		this._trail.dispose();
		this._effects.dispose();
		this._contact.dispose();
		this._audio?.dispose();
	}
}
