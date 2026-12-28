import { createPortal } from '@react-three/fiber';
import { type FC, useEffect, useMemo } from 'react';
import { type Object3D, Vector3 } from 'three';

import type { Mirror } from '../direction';
import { withBudget } from '../draw-budget';
import { disposeObject } from '../easter-eggs';
import type { Gallery } from '../gallery';
import { createGalleryGround, createGalleryTrees } from '../gallery-scenery';

import { StageContext } from './game-context';
import { Surroundings } from './scenery';

// Where the sun (or moon) sits: low and off to one side, on the side the
// easter eggs are seen from, so it rakes across their paper.
const sunBeside = new Vector3(30, 24, 18);

interface SceneryProps {
	// How many easter eggs are in the row.
	count: number;
	// -1 to mirror it, along with the row.
	mirror: Mirror;
	// Makes the scenery for a row that long.
	create: (count: number) => Object3D;
}

/**
 * Some of the gallery's fixed scenery, freed when it goes.
 * @param props - Component props.
 * @param props.count - How many easter eggs are in the row.
 * @param props.create - Makes the scenery.
 * @param props.mirror - -1 to mirror it.
 * @returns The scenery.
 */
const Scenery: FC<SceneryProps> = ({ count, create, mirror }) => {
	const scenery = useMemo(() => {
		const object = withBudget(create(count), 'gallery scenery');
		// three.js turns mirrored faces back round itself.
		object.scale.x = mirror;
		return object;
	}, [count, create, mirror]);

	useEffect(
		() => () => {
			disposeObject(scenery);
		},
		[scenery],
	);

	return <primitive object={scenery} />;
};

interface Props {
	gallery: Gallery;
}

/**
 * The world around the easter egg gallery: sky, light, mountains, ground and
 * trees, added to the gallery's own scene.
 * @param props - Component props.
 * @param props.gallery - The gallery to build the world for.
 * @returns The world.
 */
export const GalleryWorld: FC<Props> = ({ gallery }) => {
	// The light falls on whatever the camera is looking at.
	const focus = (into: Vector3): Vector3 => into.copy(gallery.focus);
	return (
		<StageContext value={gallery}>
			{createPortal(
				<>
					<Surroundings
						near={30}
						far={160}
						reach={14}
						depth={90}
						tilt={0}
						sun={sunBeside}
						focus={focus}
						mirror={gallery.mirror}
					/>
					<Scenery
						count={gallery.count}
						create={createGalleryGround}
						mirror={gallery.mirror}
					/>
					<Scenery
						count={gallery.count}
						create={createGalleryTrees}
						mirror={gallery.mirror}
					/>
				</>,
				gallery.scene,
			)}
		</StageContext>
	);
};
