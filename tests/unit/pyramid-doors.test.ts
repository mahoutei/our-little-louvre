import { Group, SpotLight } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openPyramidDoors } from '../../src/museum/PyramidDoors';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function startOpening(reducedMotion = false) {
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));

  const left = new Group();
  const right = new Group();
  const light = new SpotLight('#ffb66b', 111);
  const invalidate = vi.fn();
  const onOpened = vi.fn(() => ({ left: left.rotation.y, right: right.rotation.y, light: light.intensity }));
  const cancel = openPyramidDoors(left, right, light, reducedMotion, invalidate, onOpened);
  const tick = (elapsed: number) => {
    for (const [id, callback] of [...frames]) {
      frames.delete(id);
      callback(1000 + elapsed);
    }
  };
  return { left, right, light, invalidate, onOpened, frames, tick, cancel };
}

describe('pyramid threshold', () => {
  it('brightens during the swing and hands off at 780 milliseconds', () => {
    const { left, right, light, invalidate, onOpened, frames, tick, cancel } = startOpening();
    try {
      tick(390);
      const midIntensity = light.intensity;
      expect(midIntensity).toBeGreaterThan(111);
      expect(left.rotation.y).toBeGreaterThan(0);
      expect(right.rotation.y).toBeLessThan(0);
      expect(invalidate).toHaveBeenCalledTimes(1);

      tick(779);
      expect(onOpened).not.toHaveBeenCalled();
      tick(780);
      expect(onOpened).toHaveBeenCalledTimes(1);
      expect(onOpened.mock.results[0].value.light).toBeGreaterThan(midIntensity);
      expect(frames.size).toBe(0);
    } finally {
      cancel?.();
    }
  });

  it('applies the open state immediately in reduced motion', () => {
    const { invalidate, onOpened, frames } = startOpening(true);
    expect(onOpened).toHaveBeenCalledTimes(1);
    const state = onOpened.mock.results[0].value;
    expect(state.light).toBeGreaterThan(111);
    expect(state.left).toBeCloseTo(1.319);
    expect(state.right).toBeCloseTo(-1.319);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(frames.size).toBe(0);
  });

  it('cancels pending frames when the courtyard unmounts', () => {
    const { onOpened, frames, tick, cancel } = startOpening();
    tick(390);
    cancel?.();
    tick(900);
    expect(onOpened).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
  });
});
