import { useThree } from '@react-three/fiber';
import {
	type FC,
	useEffect,
	useLayoutEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from 'react';
import {
	type Color,
	DirectionalLight,
	HemisphereLight,
	PointLight,
	Vector3,
} from 'three';

import {
	type Atmosphere,
	readAtmosphere,
	setLights,
	setStars,
} from '../atmosphere';
import type { Mirror } from '../direction';
import { withBudget } from '../draw-budget';
import { disposeObject } from '../easter-eggs';
import { LightShafts } from '../light-shafts';
import { lightWithEnvironment } from '../look/environment';
import { Motes } from '../motes';
import { createSky } from '../sky';
import { SYSTEM_ORDER } from '../systems';
import { createMountains, createStars } from '../world';

import { useStage, useSystem } from './game-context';

// Where the fill light comes from: the camera's side, and low, so it
// reaches under chins and branches.
const fillOffset = new Vector3(0, 5, 30);
// How soft the edges of shadows are, in the shadow map's texels. Only a
// little: cut paper's are crisp, and much more turns grainy.
const shadowSoftness = 3;
// Where my lantern hangs, above what it lights.
const lanternOffset = new Vector3(0, 5, 0);

const dark = '(prefers-color-scheme: dark)';

/**
 * Whether the site's in dark mode: the theme picked with the theme picker
 * (data-theme on the page), or else the device's.
 * @returns True in dark mode.
 */
const isDark = (): boolean => {
	const { theme } = document.documentElement.dataset;
	return theme === undefined ? matchMedia(dark).matches : theme === 'dark';
};

/**
 * Listens for the site switching between light and dark mode, whether the
 * device switches or a theme's picked.
 * @param onChange - Called when it might have.
 * @returns Stops listening.
 */
const subscribe = (onChange: () => void): (() => void) => {
	const query = matchMedia(dark);
	query.addEventListener('change', onChange);
	const picked = new MutationObserver(onChange);
	picked.observe(document.documentElement, {
		attributeFilter: ['data-theme'],
	});
	return () => {
		query.removeEventListener('change', onChange);
		picked.disconnect();
	};
};

/**
 * The atmosphere from the site's theme: day in light mode, and night in
 * dark mode. It changes with the site's mode, even mid-run.
 * @returns The atmosphere.
 */
const useAtmosphere = (): Atmosphere => {
	const isNight = useSyncExternalStore(subscribe, isDark, () => false);
	return useMemo(() => {
		const style = getComputedStyle(document.documentElement);
		return readAtmosphere(
			(name) => style.getPropertyValue(name),
			isNight ? 'night' : 'day',
		);
	}, [isNight]);
};

interface SkyProps {
	fog: Color;
	// Where the haze starts, and where it hides everything.
	near: number;
	far: number;
}

/**
 * The hazy sky, which everything far off fades into.
 * @param props - Component props.
 * @param props.fog - The haze's colour.
 * @param props.near - Where the haze starts.
 * @param props.far - Where it hides everything.
 * @returns The sky.
 */
const Sky: FC<SkyProps> = ({ fog, near, far }) => (
	<>
		<color attach="background" args={[fog]} />
		<fog attach="fog" args={[fog, near, far]} />
	</>
);

interface LightingProps {
	atmosphere: Atmosphere;
	// How far either side of the focus the sun's shadows reach.
	reach: number;
	// How far the sun's shadows go.
	depth: number;
	/**
	 * Where the light falls, each step.
	 * @param into - Where to put it, in world space.
	 * @returns `into`.
	 */
	focus: (into: Vector3) => Vector3;
	// Which way the sun (or moon) is, in world space, from as far off as its
	// shadows start.
	sunDirection: Vector3;
}

/**
 * Soft mountain light, and a sun (or moon) that follows the action so its
 * shadows stay sharp where it matters. By night, my lantern lights the way.
 * @param props - Component props.
 * @param props.atmosphere - The atmosphere.
 * @param props.reach - How far either side of the focus shadows reach.
 * @param props.depth - How far the sun's shadows go.
 * @param props.focus - Where the light falls.
 * @param props.sunDirection - Which way the sun is.
 * @returns The lights.
 */
const Lighting: FC<LightingProps> = ({
	atmosphere,
	reach,
	depth,
	focus,
	sunDirection,
}) => {
	const sun = useMemo(() => {
		const light = new DirectionalLight();
		light.position.copy(sunDirection);
		light.castShadow = true;
		light.shadow.mapSize.set(2048, 2048);
		const shadow = light.shadow.camera;
		shadow.left = -reach;
		shadow.right = reach;
		shadow.top = reach;
		shadow.bottom = -reach;
		shadow.far = depth;
		light.shadow.radius = shadowSoftness;
		light.shadow.bias = -0.0005;
		light.shadow.normalBias = 0.03;
		return light;
	}, [reach, depth, sunDirection]);
	const [sky] = useState(() => new HemisphereLight());
	// Without it, the side of me the camera sees is lost in shade when the
	// sun's behind me.
	const [fill] = useState(() => {
		const light = new DirectionalLight();
		light.position.copy(fillOffset);
		return light;
	});
	// No shadows: the moon's are enough, and they'd cost six renders a frame.
	const [lantern] = useState(() => new PointLight(undefined, 0, 30, 1.6));
	const [point] = useState(() => new Vector3());

	useLayoutEffect(() => {
		setLights({ sun, sky, fill, lantern }, atmosphere);
	}, [atmosphere, sun, sky, fill, lantern]);

	useEffect(
		() => () => {
			sun.dispose();
		},
		[sun],
	);

	useEffect(
		() => () => {
			sky.dispose();
			fill.dispose();
			lantern.dispose();
		},
		[sky, fill, lantern],
	);

	useSystem(SYSTEM_ORDER.follow, () => {
		focus(point);
		sun.target.position.copy(point);
		sun.position.copy(point).add(sunDirection);
		lantern.position.copy(point).add(lanternOffset);
	});

	return (
		<>
			<primitive object={sky} />
			<primitive object={fill} />
			<primitive object={sun} />
			<primitive object={sun.target} />
			<primitive object={lantern} />
		</>
	);
};

interface ReflectionsProps {
	atmosphere: Atmosphere;
	// Which way the sun (or moon) is, in world space, from as far off as its
	// shadows start.
	sunDirection: Vector3;
}

/**
 * The sky that shiny things reflect, and that lights everything a little
 * from all round, with the sun (or moon) in it. Remade when the theme
 * changes, never each frame.
 * @param props - Component props.
 * @param props.atmosphere - The atmosphere.
 * @param props.sunDirection - Which way the sun is.
 * @returns Nothing drawn.
 */
const Reflections: FC<ReflectionsProps> = ({ atmosphere, sunDirection }) => {
	const renderer = useThree((state) => state.gl);
	const scene = useThree((state) => state.scene);

	useLayoutEffect(
		() =>
			lightWithEnvironment(
				scene,
				renderer,
				atmosphere,
				sunDirection,
				atmosphere.environmentIntensity,
			),
		[renderer, scene, atmosphere, sunDirection],
	);

	return null;
};

interface HorizonProps {
	atmosphere: Atmosphere;
	// Which way the sun (or moon) is, in world space, from as far off as its
	// shadows start.
	sunDirection: Vector3;
}

/**
 * A ring of distant peaks that stays on the horizon, the sky behind them, and
 * by night the stars.
 * @param props - Component props.
 * @param props.atmosphere - The atmosphere.
 * @param props.sunDirection - Which way the sun is.
 * @returns The horizon.
 */
const Horizon: FC<HorizonProps> = ({ atmosphere, sunDirection }) => {
	const stage = useStage();
	// The peaks fade into the haze, so they're rebuilt when it changes.
	const mountains = useMemo(
		() => withBudget(createMountains(atmosphere.fog), 'horizon'),
		[atmosphere.fog],
	);
	const sky = useMemo(
		() => withBudget(createSky(atmosphere, sunDirection), 'horizon'),
		[atmosphere, sunDirection],
	);
	const [stars] = useState(() =>
		withBudget(createStars(atmosphere.sun), 'horizon'),
	);

	useEffect(
		() => () => {
			disposeObject(mountains);
		},
		[mountains],
	);

	useEffect(
		() => () => {
			disposeObject(sky);
		},
		[sky],
	);

	useEffect(
		() => () => {
			disposeObject(stars);
		},
		[stars],
	);

	useLayoutEffect(() => {
		setStars(stars, atmosphere);
	}, [atmosphere, stars]);

	useSystem(SYSTEM_ORDER.follow, () => {
		mountains.position.copy(stage.camera.position);
		stars.position.copy(stage.camera.position);
		sky.position.copy(stage.camera.position);
	});

	return (
		<>
			<primitive object={mountains} />
			<primitive object={stars} />
			<primitive object={sky} />
		</>
	);
};

interface AirProps extends Omit<LightingProps, 'reach' | 'depth'> {
	// How steep the ground is, in radians.
	tilt: number;
}

/**
 * What's in the air around the action: flecks of paper by day, fireflies by
 * night, and shafts of light.
 * @param props - Component props.
 * @param props.atmosphere - The atmosphere.
 * @param props.focus - Where the action is.
 * @param props.sunDirection - Which way the sun is.
 * @param props.tilt - How steep the ground is.
 * @returns What's in the air.
 */
const Air: FC<AirProps> = ({ atmosphere, focus, sunDirection, tilt }) => {
	const stage = useStage();
	const motes = useMemo(() => {
		const made = new Motes(
			tilt,
			matchMedia('(prefers-reduced-motion: reduce)').matches,
		);
		withBudget(made.mesh, 'effects');
		return made;
	}, [tilt]);
	const shafts = useMemo(() => {
		const made = new LightShafts(tilt, sunDirection);
		withBudget(made.mesh, 'light shafts');
		return made;
	}, [tilt, sunDirection]);
	const [point] = useState(() => new Vector3());

	useLayoutEffect(() => {
		motes.light(atmosphere);
		shafts.light(atmosphere);
	}, [atmosphere, motes, shafts]);

	useEffect(
		() => () => {
			motes.dispose();
		},
		[motes],
	);

	useEffect(
		() => () => {
			shafts.dispose();
		},
		[shafts],
	);

	useSystem(SYSTEM_ORDER.follow, (dt) => {
		focus(point);
		motes.update(dt, point, stage.camera.position);
		shafts.update(point, stage.camera.position);
	});

	return (
		<>
			<primitive object={motes.mesh} />
			<primitive object={shafts.mesh} />
		</>
	);
};

interface Props extends Omit<LightingProps, 'atmosphere' | 'sunDirection'> {
	// Which way the sun (or moon) is, before it's mirrored.
	sun: Vector3;
	// -1 to put the sun on the other side, for a mirrored scene.
	mirror: Mirror;
	// How steep the ground is, in radians.
	tilt: number;
	// Where the haze starts, and where it hides everything.
	near: number;
	far: number;
}

/**
 * Everything around a scene that comes from the site's theme: the sky and
 * haze, the light, and the horizon. Day in light mode, night in dark.
 * @param props - Component props.
 * @param props.near - Where the haze starts.
 * @param props.far - Where it hides everything.
 * @param props.reach - How far either side of the focus shadows reach.
 * @param props.depth - How far the sun's shadows go.
 * @param props.focus - Where the light falls.
 * @param props.sun - Which way the sun is, before it's mirrored.
 * @param props.mirror - -1 to put the sun on the other side.
 * @param props.tilt - How steep the ground is.
 * @returns The surroundings.
 */
export const Surroundings: FC<Props> = ({
	near,
	far,
	tilt,
	sun,
	mirror,
	...lighting
}) => {
	const atmosphere = useAtmosphere();
	const sunDirection = useMemo(
		() => sun.clone().setX(sun.x * mirror),
		[sun, mirror],
	);
	return (
		<>
			<Sky fog={atmosphere.fog} near={near} far={far} />
			<Lighting
				atmosphere={atmosphere}
				sunDirection={sunDirection}
				{...lighting}
			/>
			<Reflections atmosphere={atmosphere} sunDirection={sunDirection} />
			<Horizon atmosphere={atmosphere} sunDirection={sunDirection} />
			<Air
				atmosphere={atmosphere}
				focus={lighting.focus}
				sunDirection={sunDirection}
				tilt={tilt}
			/>
		</>
	);
};
