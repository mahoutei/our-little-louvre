import { Box3, Frustum, Matrix4 } from 'three';
import type { Camera, InstancedMesh } from 'three';

// Three culls the entire batch as one object. Keep the static originals so we
// can pack just the visible instances into the existing buffers in draw order.
export function prepareVisibleInstances(batch: InstancedMesh) {
  const matrices = batch.instanceMatrix;
  const colors = batch.instanceColor!;
  const source = matrices.array.slice();
  const tints = colors.array.slice();
  const matrix = new Matrix4();
  const frustum = new Frustum();
  batch.geometry.computeBoundingBox();
  const bounds = Array.from({ length: batch.count }, (_, i) => {
    batch.getMatrixAt(i, matrix);
    return new Box3().copy(batch.geometry.boundingBox!).applyMatrix4(matrix);
  });
  const order = bounds.map((_, i) => i);
  const lastView = new Matrix4();
  let cached = false;

  return (camera: Camera, shadowPass: boolean) => {
    if (!shadowPass) {
      camera.updateWorldMatrix(true, false);
      batch.updateWorldMatrix(true, false);
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(batch.matrixWorld);
      if (cached && lastView.equals(matrix)) return;
      lastView.copy(matrix);
      frustum.setFromProjectionMatrix(matrix);
    }
    cached = !shadowPass;
    let count = 0;
    let changed = false;
    for (let i = 0; i < bounds.length; i++) {
      if (!shadowPass && !frustum.intersectsBox(bounds[i])) continue;
      if (order[count] !== i) {
        order[count] = i;
        for (let k = 0; k < 16; k++) matrices.array[count * 16 + k] = source[i * 16 + k];
        for (let k = 0; k < 3; k++) colors.array[count * 3 + k] = tints[i * 3 + k];
        changed = true;
      }
      count++;
    }
    batch.count = count;
    if (changed) {
      matrices.needsUpdate = true;
      colors.needsUpdate = true;
    }
  };
}
