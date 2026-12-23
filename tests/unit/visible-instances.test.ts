import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { expect, it } from 'vitest';
import { prepareVisibleInstances } from '../../src/museum/visibleInstances';

it('keeps edge petals, their colours and offscreen shadow casters when the camera turns', () => {
  const camera = new PerspectiveCamera(90, 1, 0.1, 50);
  const batch = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 3);
  batch.scale.setScalar(1.2);
  batch.position.x = -1.2;
  for (const [i, x] of [20, 6.2, 1].entries()) {
    batch.setMatrixAt(i, new Matrix4().makeTranslation(x, 0, -5));
    batch.setColorAt(i, new Color(i === 1 ? 'pink' : 'green'));
  }
  const update = prepareVisibleInstances(batch);
  const original = batch.instanceMatrix.array.slice();
  update(camera, false);
  expect(batch.count).toBe(2);
  const color = new Color();
  batch.getColorAt(0, color);
  expect(color.getHexString()).toBe('ffc0cb');
  const version = batch.instanceMatrix.version;
  update(camera, false);
  expect(batch.instanceMatrix.version).toBe(version);
  camera.rotation.y = Math.PI;
  update(camera, false);
  expect(batch.count).toBe(0);
  update(camera, true);
  expect(batch.count).toBe(3);
  expect(batch.instanceMatrix.array).toEqual(original);
  camera.rotation.y = 0;
  update(camera, false);
  expect(batch.count).toBe(2);
});
