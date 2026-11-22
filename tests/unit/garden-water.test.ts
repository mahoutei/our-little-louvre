import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFountainMotion, fountainInView } from '../../src/museum/GardenCourt';

function cameraAt(z: number, targetX = 0, targetZ = -11, fov = 56) {
  const camera = new PerspectiveCamera(fov, 1, 0.075, 120);
  camera.position.set(0, 1.65, z);
  camera.lookAt(new Vector3(targetX, 0.65, targetZ));
  return camera;
}

describe('garden fountain motion', () => {
  afterEach(() => vi.useRealTimers());

  it('animates with the water in view within seven metres of the camera', () => {
    expect(fountainInView(cameraAt(-5))).toBe(true);
    expect(fountainInView(cameraAt(-4.02))).toBe(false);
  });

  it('stops when the camera turns away or the water leaves its field of view', () => {
    expect(fountainInView(cameraAt(-5, 0, 0))).toBe(false);
    expect(fountainInView(cameraAt(-5, 5, -11, 20))).toBe(false);
  });

  it('stops when a camera looking up at the canopy cannot see the low fountain', () => {
    const camera = cameraAt(-5, 0, -11, 20);
    camera.lookAt(0, 2.65, -11);
    expect(fountainInView(camera)).toBe(false);
  });

  it('stops behind the side gallery wall and resumes through its open arch', () => {
    const camera = cameraAt(-12);
    camera.position.x = 6.5;
    camera.lookAt(0, 0.5, -11);
    expect(fountainInView(camera)).toBe(false);

    camera.position.z = -8.92;
    camera.lookAt(0, 0.5, -11);
    expect(fountainInView(camera)).toBe(true);
  });

  it('animates when part of the water is at the edge of a wide view', () => {
    const camera = new PerspectiveCamera(56, 16 / 9, 0.075, 120);
    camera.position.set(3.2, 1.65, -11);
    camera.lookAt(2.83, 1.25, -12);
    expect(fountainInView(camera)).toBe(true);
  });

  it('requests at most twelve frames per second while stationary', () => {
    vi.useFakeTimers();
    let renders = 0;
    const motion = createFountainMotion(() => true, () => {
      renders++;
      motion.schedule();
    });

    motion.schedule();
    motion.schedule();
    vi.advanceTimersByTime(1000);
    expect(renders).toBe(11);
    motion.stop();
    vi.advanceTimersByTime(1000);
    expect(renders).toBe(11);
  });

  it('rechecks motion eligibility before a pending frame can invalidate', () => {
    vi.useFakeTimers();
    let mayAnimate = true;
    let renders = 0;
    const motion = createFountainMotion(() => mayAnimate, () => renders++);
    motion.schedule();
    mayAnimate = false;
    vi.advanceTimersByTime(200);
    expect(renders).toBe(0);

    mayAnimate = true;
    motion.schedule();
    vi.advanceTimersByTime(200);
    expect(renders).toBe(1);
  });
});
