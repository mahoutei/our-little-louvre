import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Scene, Vector3 } from 'three';
import { hasClearSightline, sideFrameVisible } from '../../src/museum/sightline';

const origin = new Vector3(0, 1.5, 0);
const target = new Vector3(0, 1.5, -5);
const direction = new Vector3().subVectors(target, origin).normalize();
const distance = origin.distanceTo(target);

function wallAt(z: number) {
  const scene = new Scene();
  const wall = new Mesh(new BoxGeometry(6, 4, 0.2), new MeshBasicMaterial());
  wall.position.set(0, 1.5, z);
  scene.add(wall);
  scene.updateMatrixWorld(true);
  return scene;
}

describe('museum sightlines', () => {
  it('skips side frames behind stone but keeps a frame as soon as an edge reaches the arch', () => {
    const frame = { x: -10.7, z: -6.45 };
    expect(sideFrameVisible({ x: 0, z: 5.6 }, frame, 0.83)).toBe(false);
    expect(sideFrameVisible({ x: 0, z: -8.62 }, frame, 0.83)).toBe(true);
    expect(sideFrameVisible({ x: -7, z: 2 }, frame, 0.83)).toBe(true);
    expect(sideFrameVisible({ x: 0, z: -7.4 }, frame, 0.83)).toBe(true);
    expect(sideFrameVisible({ x: 0, z: 5.6 }, { x: 10.2, z: -10.45 }, 0.83)).toBe(false);
  });

  it('sees a frame when the path is clear', () => {
    expect(hasClearSightline(new Raycaster(), origin, direction, distance, wallAt(-12))).toBe(true);
  });

  it('stops at a wall between the visitor and the frame', () => {
    expect(hasClearSightline(new Raycaster(), origin, direction, distance, wallAt(-2))).toBe(false);
  });

  it('lets visitors inspect a freestanding frame but blocks the artwork behind it', () => {
    const room = wallAt(-12);
    const frame = new Group();
    frame.name = 'atrium-frame';
    frame.position.copy(target);
    frame.add(new Mesh(new BoxGeometry(1.32, 1.32, 0.1), new MeshBasicMaterial()));
    room.add(frame);
    room.updateMatrixWorld(true);

    const ray = new Raycaster();
    expect(hasClearSightline(ray, origin, direction, distance, room, frame.name)).toBe(true);
    expect(hasClearSightline(ray, origin, direction, distance + 2, room, 'farther-artwork')).toBe(false);
  });

  it('does not need a room model to allow a click', () => {
    expect(hasClearSightline(new Raycaster(), origin, direction, distance, null)).toBe(true);
  });
});
