import architecture from './architecture.json';

export type Point = { x: number; z: number };
export type Pose = Point & { yaw: number; pitch: number };
export type Wall = { minX: number; maxX: number; minZ: number; maxZ: number };
export type Room = 'courtyard' | 'gallery';
export const modelUrl = (room: Room) => `/models/${room}.glb`;

const wall = (minX: number, maxX: number, minZ: number, maxZ: number): Wall => ({ minX, maxX, minZ, maxZ });
export const { temple, hall, garden } = architecture;
export const entranceZ = temple.doorZ;
export const doorPose: Pose = { x: 0, z: entranceZ + 2.6, yaw: 0, pitch: 0.05 };

const footprint = (x: number, z: number, halfWidth: number, halfDepth = halfWidth) => (
  wall(x - halfWidth, x + halfWidth, z - halfDepth, z + halfDepth)
);

export const approachUrns = [-1, 1].flatMap(side => [9, 13.6, 18.2, 22.8].map(z => ({ x: side * 2.9, z })));
export const cypresses = [-1, 1].flatMap(side => [
  [7.2, 6, 6.2], [9.4, 4.8, 4.6], [11.3, 4, 5.2], [7.6, 12.2, 5.6], [7.6, 18.2, 6.7],
  [7.6, 24.2, 5.8], [7.6, 30.2, 6.5], [8, -6, 6.2], [11, -10, 7], [14, -10, 5.8],
  [18, -10, 7.4], [21, -10, 6.5], [24, -10, 5.8],
].map(([x, z, height]) => ({ x: side * x, z, height })));

export const courtyard = {
  spawn: { x: -1.2, z: 23.2, yaw: -0.06, pitch: 0.115 },
  walls: [
    wall(-35.5, -34.5, -19, 37.5), wall(34.5, 35.5, -19, 37.5),
    wall(-35.5, 35.5, 37, 37.5), wall(-35.5, 35.5, -19, -18),
    ...approachUrns.map(({ x, z }) => footprint(x, z, 0.56)),
    ...cypresses.map(({ x, z }) => footprint(x, z, 0.78)),
    ...temple.columnX.map((x) => footprint(x, temple.columnZ, temple.columnRadius)),
    wall(-temple.halfWidth, temple.halfWidth, temple.backZ, entranceZ + 0.06),
  ],
};

function sideWall(side: number, inner: number, outer: number, minZ: number, maxZ: number) {
  return side > 0 ? wall(inner, outer, minZ, maxZ) : wall(-outer, -inner, minZ, maxZ);
}

const gallerySideWalls = hall.wings.flatMap(({ side, outerX, nearZ, farZ, doorZ }) => {
  const openings = doorZ.map((z) => ({ z, halfWidth: hall.wingDoor.halfWidth }));
  if (side > 0) openings.push(hall.salon);
  const hallSide = (minZ: number, maxZ: number) => sideWall(side, hall.halfWidth - 0.23, hall.halfWidth + 0.48, minZ, maxZ);
  return [
    ...openings.map(({ z, halfWidth }, index) => {
      const previous = openings[index - 1];
      return hallSide(z + halfWidth, previous ? previous.z - previous.halfWidth : hall.frontZ);
    }),
    hallSide(hall.alcoveZ, openings.at(-1)!.z - openings.at(-1)!.halfWidth),
    sideWall(side, outerX - 0.07, outerX + 0.6, farZ - 0.45, nearZ + 0.45),
    sideWall(side, hall.halfWidth, outerX + 0.6, nearZ, nearZ + 0.45),
    sideWall(side, hall.halfWidth, outerX + 0.6, farZ - 0.45, farZ),
  ];
});

const gardenWalls = [
  footprint(garden.basin.x, garden.basin.z, garden.basin.radius),
  ...[-1, 1].flatMap((side) => [
    ...garden.standRows.map((z) => footprint(side * garden.standX, z, 0.25, 0.74)),
    ...garden.planterRows.map((z) => footprint(side * garden.planterX, z, garden.planterRadius)),
  ]),
];

export const gallery = {
  spawn: { x: 0, z: 5.6, yaw: 0, pitch: 0.035 },
  walls: [
    ...gallerySideWalls,
    ...gardenWalls,
    wall(-7, 7, hall.frontZ, hall.frontZ + 1),
    wall(-7, -hall.alcoveHalfWidth, hall.alcoveZ - 0.48, hall.alcoveZ + 0.25),
    wall(hall.alcoveHalfWidth, 7, hall.alcoveZ - 0.48, hall.alcoveZ + 0.25),
    wall(-7, -hall.alcoveHalfWidth, hall.backZ, hall.alcoveZ),
    wall(hall.alcoveHalfWidth, 7, hall.backZ, hall.alcoveZ),
    wall(-7, 7, hall.backZ - 1, hall.backZ + 0.15),
    ...hall.bayLines.flatMap((z) => [
      wall(-hall.halfWidth, -hall.halfWidth + 0.46, z - 0.36, z + 0.36),
      wall(hall.halfWidth - 0.46, hall.halfWidth, z - 0.36, z + 0.36),
    ]),
  ],
};

export const rooms: Record<Room, { spawn: Pose; walls: Wall[] }> = { courtyard, gallery };

export function isAtEntrance({ x, z }: Point) {
  return Math.abs(x) <= temple.doorHalfWidth && z <= entranceZ + 2.65 && z >= entranceZ;
}

export function isNearEntrance({ x, z }: Point) {
  return Math.abs(x) < 6 && z > entranceZ - 1 && z < entranceZ + 8;
}
