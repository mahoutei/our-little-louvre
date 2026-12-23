import type { Object3D, Raycaster, Vector3 } from 'three';
import { hall, type Point } from './layout';

// Project the footprint of a side-gallery picture and its lamp onto the hall
// wall. Ignore arch height so even a partial view keeps the whole frame.
export function sideFrameVisible(eye: Point, frame: Point, edge: number) {
  const side = Math.sign(frame.x);
  const wall = hall.halfWidth - side * eye.x;
  const depth = side * (frame.x - eye.x);
  if (wall <= 0 || depth <= 1.2) return true;
  const near = wall / (depth - 1.15);
  const far = wall / (depth + 0.1);
  const dz = frame.z - eye.z;
  const extent = (edge + 0.05) * near;
  const low = eye.z + Math.min(near * dz, far * dz) - extent;
  const high = eye.z + Math.max(near * dz, far * dz) + extent;
  const wing = hall.wings.find(w => w.side === side);
  return !wing || wing.doorZ.some(z => high >= z - hall.wingDoor.halfWidth && low <= z + hall.wingDoor.halfWidth)
    || (side > 0 && high >= hall.salon.z - hall.salon.halfWidth && low <= hall.salon.z + hall.salon.halfWidth);
}

/**
 * True when the room model does not block the view from `origin` towards
 * `direction` before it reaches `distance`.
 */
export function hasClearSightline(
  raycaster: Raycaster,
  origin: Vector3,
  direction: Vector3,
  distance: number,
  occluders: Object3D | null,
  frameId?: string,
): boolean {
  if (!occluders) return true;
  raycaster.set(origin, direction);
  raycaster.far = distance - 0.015;
  return !raycaster.intersectObject(occluders, true).some(({ object }) => !frameId || object.parent?.name !== frameId);
}
