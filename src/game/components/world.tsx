import { createPortal } from '@react-three/fiber';
import { type FC, useEffect, useMemo } from 'react';
import { type Mesh, MeshLambertMaterial, Vector3 } from 'three';

import { withBudget } from '../draw-budget';
import { disposeObject } from '../easter-eggs';
import type { Game } from '../game';
import { GroundStrips } from '../ground-strips';
import { fadeSmoothly } from '../haze';
import { SYSTEM_ORDER } from '../systems';
import { FOG_FAR, FOG_NEAR, SLOPE_ANGLE, createLedge } from '../world';

import { GameContext, StageContext, useGame, useSystem } from './game-context';
import { OnSlope } from './on-slope';
import { Surroundings } from './scenery';
import { Trees } from './trees';

// Where the sun (or moon) sits: low, ahead of me and off to one side, so
// shadows stretch back towards the camera and everything's edged with light.
const sunAhead = new Vector3(-24, 26, -32);

interface GroundPieces {
	// The flat ledge I start on.
	ledge: Mesh;
	// Strips of mountainside that leapfrog each other as I roll.
	strips: GroundStrips;
}

/**
 * The ground: a flat ledge to start on, then the mountainside.
 * @returns The ground.
 */
const Ground: FC = () => {
	const game = useGame();
	const ground = useMemo((): GroundPieces => {
		const material = fadeSmoothly(
			new MeshLambertMaterial({
				vertexColors: true,
				flatShading: true,
			}),
		);
		const ledge = withBudget(createLedge(material, 60), 'ground');
		return { ledge, strips: new GroundStrips(material) };
	}, []);

	useEffect(
		() => () => {
			disposeObject(ground.ledge);
			for (const strip of ground.strips.strips) {
				disposeObject(strip);
			}
		},
		[ground],
	);

	useSystem(SYSTEM_ORDER.follow, () => {
		ground.strips.update(game.player.z);
	});

	return (
		<>
			<primitive object={ground.ledge} />
			{createPortal(
				<>
					{ground.strips.strips.map((strip) => (
						<primitive key={strip.uuid} object={strip} />
					))}
				</>,
				game.slope,
			)}
		</>
	);
};

interface Props {
	game: Game;
}

/**
 * The world around the game: sky, light, mountains and ground, added to the
 * game's own scene.
 * @param props - Component props.
 * @param props.game - The game to build the world for.
 * @returns The world.
 */
export const GameWorld: FC<Props> = ({ game }) => {
	// The sun and my lantern follow me down the mountain.
	const focus = (into: Vector3): Vector3 =>
		game.slope.localToWorld(into.copy(game.player));
	return (
		<StageContext value={game}>
			<GameContext value={game}>
				{createPortal(
					<>
						<Surroundings
							near={FOG_NEAR}
							far={FOG_FAR}
							reach={30}
							depth={120}
							tilt={SLOPE_ANGLE}
							sun={sunAhead}
							focus={focus}
							mirror={game.mirror}
						/>
						<Ground />
						<Trees />
						<OnSlope object={game.contactShadows} />
						<OnSlope object={game.character} />
						<OnSlope object={game.bears} />
						<OnSlope object={game.easterEggs} />
						<OnSlope object={game.effects} />
						<primitive object={game.alertPins} />
					</>,
					game.scene,
				)}
			</GameContext>
		</StageContext>
	);
};
