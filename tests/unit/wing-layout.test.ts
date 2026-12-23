import { describe, expect, it } from 'vitest';
import type { WingAlley, WingExhibit } from '../../shared/types';
import { moveOnFloor } from '../../src/museum/movement';
import { gallery, hall } from '../../src/museum/layout';
import { alleyEndZ, alleyStartZ, visibleWingRooms, wingFramePosition, wingPoint, wingRoomAt, wingVisitLayout, wingWalls, WING } from '../../src/museum/wingLayout';

const photo = (alleyIndex: number, slotIndex: number, published = true): WingExhibit => ({
  id: `${alleyIndex}-${slotIndex}`, slug: `${alleyIndex}-${slotIndex}`, origin: 'WING',
  title: 'A photograph', caption: 'A memory from the trip.', alt: 'A photograph',
  thumbnailUrl: '/thumb.webp', imageUrl: '/photo.webp', alleyIndex, slotIndex, published,
});
const alley = (index: number, ...exhibits: WingExhibit[]): WingAlley => ({ index, remaining: 6 - exhibits.length, exhibits });

describe('the visitor layout of the New Wing', () => {
  it('skips empty rooms and keeps the original room and frame numbers', () => {
    const rooms = visibleWingRooms({ capacity: 6, total: 4, alleys: [
      alley(0, photo(0, 0, false)), alley(2, photo(2, 4), photo(2, 1)), alley(4, photo(4, 0)),
    ] });
    expect(rooms.map(({ index, exhibits }) => [index, exhibits.map(({ slotIndex }) => slotIndex)])).toEqual([[2, [1, 4]], [4, [0]]]);
    expect(visibleWingRooms({ capacity: 6, total: 1, alleys: [alley(0, photo(0, 0, false))] })).toEqual([]);
  });

  it('keeps occupied rooms walkable for the rest of the visit after photos are removed', () => {
    const previous = [alley(0, photo(0, 0)), alley(2, photo(2, 4)), alley(4, photo(4, 0))];
    const next = { capacity: 6, total: 1, alleys: [alley(4, photo(4, 0))] };
    const rooms = visibleWingRooms(next, previous);
    expect(rooms.map(({ index, exhibits }) => [index, exhibits.length])).toEqual([[0, 0], [2, 0], [4, 1]]);
    const layout = wingVisitLayout(rooms);
    const inside = wingPoint(WING.passageCenter, alleyStartZ(1) - 0.7);
    const corridor = moveOnFloor(inside, { x: -4, z: 0 }, wingWalls(layout.overflowRooms.length));
    expect(corridor.x).toBeCloseTo(inside.x - 4);
    expect(layout.photos[0]).toMatchObject({ exhibit: { id: '4-0' }, wingRoom: 1 });
    expect(visibleWingRooms(next).map(({ index }) => index)).toEqual([4]);
  });

  it('keeps the same position after removal and excludes hidden photos',()=>{
    const first=photo(1,0), other=photo(1,1);
    const before=wingVisitLayout([alley(1,first,other)]);
    const after=wingVisitLayout(visibleWingRooms({capacity:6,total:2,alleys:[alley(1,{...first,empty:true,published:false},other,photo(1,2,false))]}));
    expect(after.photos.map(({x,z})=>[x,z])).toEqual(before.photos.map(({x,z})=>[x,z]));
  });

  it('keeps existing side mounts in their bays when an earlier slot is added',()=>{
    const last=photo(1,5);
    const alone=wingVisitLayout([alley(1,last)]).photos[0];
    const withFirst=wingVisitLayout([alley(1,photo(1,0),last)]).photos[1];
    expect(alone).toEqual(withFirst);
  });

  it('gives all six first-room slots fixed outward-facing atrium positions', () => {
    const photos = Array.from({ length: 6 }, (_, slot) => photo(0, slot));
    const layout = wingVisitLayout([alley(0, ...photos)]);
    expect(layout.overflowRooms).toEqual([]);
    expect(layout.atriumFrames.map(({ exhibit, x, y, z, yaw }) => [exhibit, Math.round(x * 100) / 100, y, z, yaw])).toEqual([
      [photos[0], -2.34, 1.68, -7.05, -Math.PI / 2], [photos[1], 2.34, 1.68, -7.05, Math.PI / 2],
      [photos[2], -2.34, 1.68, -11, -Math.PI / 2], [photos[3], 2.34, 1.68, -11, Math.PI / 2],
      [photos[4], -2.34, 1.68, -14.95, -Math.PI / 2], [photos[5], 2.34, 1.68, -14.95, Math.PI / 2],
    ]);
    expect(wingVisitLayout([alley(0, photos[5])]).atriumFrames[5]).toEqual(layout.atriumFrames[5]);
  });

  it('renders six empty bronze frames in a new collection', () => {
    const { atriumFrames } = wingVisitLayout([]);
    expect(atriumFrames.map(({ slotIndex, style, exhibit }) => [slotIndex, style, exhibit])).toEqual(
      Array.from({ length: 6 }, (_, slot) => [slot, 'bronze', undefined]),
    );
  });

  it('omits a removed mount until it is restored and keeps the same photo in its slot', () => {
    const photograph = photo(0, 3);
    const rooms = [alley(0, photograph)];
    expect(wingVisitLayout(rooms, [{ slotIndex: 3, style: null, occupied: true }]).atriumFrames)
      .not.toContainEqual(expect.objectContaining({ slotIndex: 3 }));
    expect(wingVisitLayout(rooms, [{ slotIndex: 3, style: 'limestone', occupied: true }]).atriumFrames[3])
      .toMatchObject({ slotIndex: 3, style: 'limestone', exhibit: photograph });
  });

  it('keeps later rooms in the annex when the first room has no public photos', () => {
    const first = photo(3, 0);
    const second = photo(5, 0);
    const layout = wingVisitLayout(visibleWingRooms({ capacity: 6, total: 2, alleys: [alley(3, first), alley(5, second)] }));
    expect(layout.overflowRooms.map(({ index }) => index)).toEqual([3, 5]);
    expect(layout.photos.map(({ exhibit, wingRoom, featured }) => [exhibit, wingRoom, featured])).toEqual([[first, 0, true], [second, 1, true]]);
    expect(layout.photos[0].x).toBeCloseTo(17.03);
    expect(layout.photos[1].x).toBeCloseTo(28.83);
  });

  it('blocks the former salon arch when there are no overflow rooms', () => {
    const start = wingPoint(0, 1.7);
    const stopped = moveOnFloor(start, { x: 4, z: 0 }, [...gallery.walls, ...wingWalls(0)]);
    expect(stopped.x).toBeLessThan(hall.halfWidth);
  });

  it('lets visitors walk into the alcove and back through the same arch', () => {
    const walls = [...gallery.walls, ...wingWalls(1)];
    const start = wingPoint(0, 1.7);
    expect(wingRoomAt(start, 1)).toBe(-1);
    const inside = moveOnFloor(start, { x: WING.entryDepth + 3, z: 0 }, walls);
    expect(inside.x).toBeGreaterThan(hall.halfWidth + WING.entryDepth);
    expect(moveOnFloor(inside, { x: start.x - inside.x, z: 0 }, walls).x).toBeCloseTo(start.x);
    const beside = wingPoint(hall.salon.halfWidth + 0.16, 1.7);
    expect(moveOnFloor(beside, { x: 4, z: 0 }, walls).x).toBeLessThan(hall.halfWidth);
  });

  it('keeps the display wall solid beside the passage to the next room', () => {
    const hero = wingFramePosition(0, 5, true);
    expect(hero.z).toBeGreaterThan(alleyEndZ(0));
    expect(hero.x).toBeGreaterThan(WING.passageCenter + WING.passageHalfWidth + 0.65);
    const walls = wingWalls(2);
    const near = alleyEndZ(0) + 1;
    const blocked = moveOnFloor(wingPoint(hero.x, near), { x: 5, z: 0 }, walls);
    expect(wingRoomAt(blocked, 2)).toBe(0);
    const through = moveOnFloor(wingPoint(WING.passageCenter, near), { x: 5, z: 0 }, walls);
    expect(wingRoomAt(through, 2)).toBe(1);
    const end = wingPoint(0, alleyEndZ(1));
    expect(moveOnFloor(through, { x: 30, z: 0 }, walls).x).toBeLessThan(end.x);
  });
});
