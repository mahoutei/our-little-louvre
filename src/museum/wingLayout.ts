import type { Collection, Wing, WingAlley } from '../../shared/types';
import type { Point, Wall } from './layout';
import { garden, hall } from './layout';

export const WING = {
  entryHalfWidth: hall.salon.halfWidth,
  roomHalfWidth: 1.85,
  passageCenter: -0.78,
  passageHalfWidth: 0.76,
  entryDepth: 2.35,
  alleyDepth: 9.6,
  passageDepth: 2.2,
  height: 4.2,
  frameHeight: 1.82,
  frameSpacing: 3.1,
  wallThickness: 0.26,
  portalInset: 0.19,
  maxAlleys: 24,
} as const;

const wall = (minX: number, maxX: number, minZ: number, maxZ: number): Wall => ({ minX, maxX, minZ, maxZ });

export function alleyStartZ(index: number): number {
  return -WING.entryDepth - index * (WING.alleyDepth + WING.passageDepth);
}

export function alleyEndZ(index: number): number {
  return alleyStartZ(index) - WING.alleyDepth;
}

export function alleyCenterZ(index: number): number {
  return alleyStartZ(index) - WING.alleyDepth / 2;
}

export function visibleWingRooms(wing?: Wing, previousRooms?: readonly WingAlley[]): WingAlley[] {
  const rooms = (wing?.alleys ?? []).flatMap((alley) => {
    const exhibits = alley.exhibits.filter(({ published, empty }) => published || empty).sort((a, b) => a.slotIndex - b.slotIndex);
    return exhibits.length || (alley.index > 0 && alley.name) ? [{ ...alley, exhibits }] : [];
  }).sort((a, b) => a.index - b.index);
  if (!previousRooms?.length) return rooms;

  const byIndex = new Map(rooms.map((room) => [room.index, room]));
  const retained = previousRooms.map((room) => {
    const updated = byIndex.get(room.index);
    byIndex.delete(room.index);
    return updated ?? { ...room, exhibits: [] };
  });
  return [...retained, ...byIndex.values()];
}

export function wingFramePosition(room: number, slot: number, featured: boolean) {
  if (featured) return { x: 0.79, y: 1.77, z: alleyEndZ(room) + 0.22, yaw: 0 };
  const side = slot % 2 === 0 ? -1 : 1;
  return {
    x: side * (WING.roomHalfWidth - 0.1),
    y: WING.frameHeight,
    z: alleyCenterZ(room) + (1 - Math.floor(slot / 2)) * WING.frameSpacing,
    yaw: -side * Math.PI / 2,
  };
}

export function wingVisitLayout(rooms: readonly WingAlley[], frameStates?: Collection['atriumFrames']) {
  const gardenPhotos = rooms.find(({ index }) => index === 0)?.exhibits ?? [];
  const overflowRooms = rooms.filter(({ index }) => index > 0);
  const atriumFrames = garden.standRows.flatMap((z, row) => [-1, 1].flatMap((side, column) => {
    const slotIndex = row * 2 + column;
    const frame = frameStates?.find((frame) => frame.slotIndex === slotIndex);
    if (frame?.style === null) return [];
    return [{
      slotIndex, style: frame?.style ?? 'bronze' as const,
      exhibit: gardenPhotos.find((photo) => photo.slotIndex === slotIndex && photo.published),
      x: side * (garden.standX + 0.12), y: garden.standHeight, z, yaw: side * Math.PI / 2,
    }];
  }));
  const photos = overflowRooms.flatMap(({ exhibits }, wingRoom) => exhibits.map((exhibit) => {
    // The end wall belongs to slot zero even if other frames are empty or hidden.
    const featured = exhibit.slotIndex === 0;
    const { x, y, z, yaw } = wingFramePosition(wingRoom, exhibit.slotIndex, featured);
    return { exhibit, ...wingPoint(x, z), y, yaw: yaw - Math.PI / 2, wingRoom, featured };
  }));
  return { atriumFrames, overflowRooms, photos };
}

// The annex extends right from the hall. Its local -Z points along world +X.
export function wingPoint(x: number, z: number): Point {
  return { x: hall.halfWidth - z, z: hall.salon.z + x };
}

export function wingRoomAt(point: Point, count: number): number {
  if (!count || point.x < hall.halfWidth || Math.abs(point.z - hall.salon.z) > WING.roomHalfWidth) return -1;
  const relative = point.x - hall.halfWidth + alleyStartZ(0) + WING.passageDepth / 2;
  return Math.max(0, Math.min(count - 1, Math.floor(relative / (WING.alleyDepth + WING.passageDepth))));
}

/** Collision for the wing in the shared gallery coordinate system. */
export function wingWalls(alleyCount: number): Wall[] {
  if (alleyCount === 0) {
    const x = hall.halfWidth + WING.portalInset;
    const halfDepth = WING.wallThickness / 2;
    return [wall(x - halfDepth, x + halfDepth, hall.salon.z - WING.entryHalfWidth, hall.salon.z + WING.entryHalfWidth)];
  }
  const count = Math.max(1, Math.min(WING.maxAlleys, Math.floor(alleyCount) || 1));
  const walls: Wall[] = [
    wall(-WING.entryHalfWidth - 0.3, -WING.entryHalfWidth, -WING.entryDepth, 0),
    wall(WING.entryHalfWidth, WING.entryHalfWidth + 0.3, -WING.entryDepth, 0),
  ];
  const passageLeft = WING.passageCenter - WING.passageHalfWidth;
  const passageRight = WING.passageCenter + WING.passageHalfWidth;
  const doorway = (z: number, left: number, right: number) => [
    wall(-WING.roomHalfWidth, left, z - 0.14, z + 0.14),
    wall(right, WING.roomHalfWidth, z - 0.14, z + 0.14),
  ];

  for (let index = 0; index < count; index++) {
    const start = alleyStartZ(index);
    const end = alleyEndZ(index);
    walls.push(
      wall(-WING.roomHalfWidth - 0.3, -WING.roomHalfWidth, end, start),
      wall(WING.roomHalfWidth, WING.roomHalfWidth + 0.3, end, start),
      ...doorway(start, index ? passageLeft : -WING.entryHalfWidth, index ? passageRight : WING.entryHalfWidth),
    );

    if (index < count - 1) {
      const nextStart = alleyStartZ(index + 1);
      walls.push(
        ...doorway(end, passageLeft, passageRight),
        wall(passageLeft - 0.26, passageLeft, nextStart, end),
        wall(passageRight, passageRight + 0.26, nextStart, end),
      );
    } else {
      walls.push(wall(-WING.roomHalfWidth - 0.3, WING.roomHalfWidth + 0.3, end - 0.3, end));
    }
  }
  return walls.map(({ minX, maxX, minZ, maxZ }) => wall(
    hall.halfWidth - maxZ, hall.halfWidth - minZ, hall.salon.z + minX, hall.salon.z + maxX,
  ));
}
