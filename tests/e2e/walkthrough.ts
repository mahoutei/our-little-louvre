import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

type WalkSnapshot = { x: number; z: number; frames: number; triangles: number; fountain: boolean; sunlit: boolean };

declare global {
  interface Window {
    museumWalk?: () => WalkSnapshot;
  }
}

export async function observeWalkthrough(page: Page) {
  // Read the active renderer without exposing instrumentation in the shipped app.
  await page.addInitScript(() => {
    let renderer = 0;
    const renderers = new Map<number, unknown>();
    const observed = new WeakSet<object>();
    Object.assign(window, {
      __REACT_DEVTOOLS_GLOBAL_HOOK__: {
        supportsFiber: true,
        renderers,
        inject: (implementation: unknown) => {
          renderers.set(++renderer, implementation);
          return renderer;
        },
        onCommitFiberRoot: (_renderer: unknown, root: { containerInfo?: { getState: () => {
          camera: { position: { x: number; z: number } };
          scene: { isScene?: boolean; getObjectByName(name: string): unknown };
          gl: { render: (scene: unknown, camera: unknown) => void; info: { render: { triangles: number } } };
        } } }) => {
          const store = root.containerInfo;
          if (typeof store?.getState !== 'function') return;
          const state = store.getState();
          if (!state.scene?.isScene || observed.has(state.gl)) return;
          observed.add(state.gl);
          let frames = 0;
          const draw = state.gl.render;
          state.gl.render = function (scene, camera) {
            if (scene === store.getState().scene) frames++;
            return draw.call(this, scene, camera);
          };
          window.museumWalk = () => {
            const { camera, scene } = store.getState();
            return { x: camera.position.x, z: camera.position.z, frames, triangles: state.gl.info.render.triangles,
              fountain: Boolean(scene.getObjectByName('Fountain water')),
              sunlit: Boolean(scene.getObjectByName('Skylight rays') && scene.getObjectByName('Luminous petals')) };
          };
        },
      },
    });
  });
}

export async function walkTo(page: Page, key: 'w' | 'a' | 'd', axis: 'x' | 'z', limit: number, direction: 1 | -1) {
  await expect.poll(() => page.evaluate(() => !!window.museumWalk)).toBe(true);
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(({ axis, limit, direction }) => {
      const pose = window.museumWalk?.();
      return pose && (pose[axis] - limit) * direction >= 0;
    }, { axis, limit, direction }, { timeout: 65_000 });
  } catch (error) {
    const pose = await page.evaluate(() => window.museumWalk?.());
    throw new Error(`Walking toward ${axis}=${limit} stopped at ${JSON.stringify(pose)}.`, { cause: error });
  } finally {
    await page.keyboard.up(key);
  }
}
