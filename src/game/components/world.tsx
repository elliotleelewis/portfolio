import { createPortal } from '@react-three/fiber';
import { type FC, useEffect, useMemo } from 'react';
import { type Mesh, MeshLambertMaterial, Vector3 } from 'three';

import { withBudget } from '../draw-budget';
import { disposeObject } from '../easter-eggs';
import type { Game } from '../game';
import { fadeSmoothly } from '../haze';
import { SYSTEM_ORDER } from '../systems';
import {
	CHUNK_LENGTH,
	FOG_FAR,
	FOG_NEAR,
	GROUND_CHUNKS,
	GROUND_RECYCLE_DISTANCE,
	SLOPE_ANGLE,
	createGroundChunk,
	createLedge,
	shapeGroundChunk,
} from '../world';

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
	chunks: Mesh[];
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
		const chunks = Array.from({ length: GROUND_CHUNKS }, (_value, i) => {
			const chunk = withBudget(createGroundChunk(material), 'ground');
			shapeGroundChunk(chunk, -CHUNK_LENGTH / 2 - i * CHUNK_LENGTH);
			return chunk;
		});
		return { ledge, chunks };
	}, []);

	useEffect(
		() => () => {
			disposeObject(ground.ledge);
			for (const chunk of ground.chunks) {
				disposeObject(chunk);
			}
		},
		[ground],
	);

	useSystem(SYSTEM_ORDER.follow, () => {
		const playerZ = game.player.z;
		for (const chunk of ground.chunks) {
			// A loop, not an if, so it keeps up even after a big jump.
			while (
				chunk.position.z - CHUNK_LENGTH / 2 >
				playerZ + GROUND_RECYCLE_DISTANCE
			) {
				shapeGroundChunk(
					chunk,
					chunk.position.z - CHUNK_LENGTH * GROUND_CHUNKS,
				);
			}
		}
	});

	return (
		<>
			<primitive object={ground.ledge} />
			{createPortal(
				<>
					{ground.chunks.map((chunk) => (
						<primitive key={chunk.uuid} object={chunk} />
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
