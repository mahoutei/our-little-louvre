import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseManifest } from '../../src/exhibits/manifest';
import { garden, hall } from '../../src/museum/layout';

it('ships a limestone Doric temple with a fluted colonnade and pediment within budget', async () => {
  const file = await readFile('public/models/courtyard.glb');
  expect(file.byteLength).toBeLessThanOrEqual(512 * 1024);

  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const model = await io.readBinary(file);
  const primitives = model.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives());
  const triangles = primitives.reduce((count, primitive) => (
    count + (primitive.getIndices() ?? primitive.getAttribute('POSITION')!).getCount() / 3
  ), 0);
  expect(triangles).toBeLessThan(12000);
  for (const name of ['Doric Shaft', 'Tympanum', 'Triglyph', 'Portico Coffer', 'Processional Stone']) {
    expect(primitives.some((primitive) => primitive.getMaterial()?.getName() === name), name).toBe(true);
  }
  const stoneNode = model.getRoot().listNodes().find((node) =>
    node.getMesh()?.listPrimitives().some((primitive) => primitive.getMaterial()?.getName() === 'Limestone'))!;
  const stone = stoneNode.getMesh()!.listPrimitives()[0]!.getAttribute('POSITION')!;
  const transform = new Matrix4().fromArray(stoneNode.getWorldMatrix());
  const precinctEnds = new Set<number>();
  const point = new Vector3();
  for (let i = 0; i < stone.getCount(); i++) {
    point.fromArray(stone.getElement(i, [])).applyMatrix4(transform);
    if (Math.abs(point.z - 37) < 0.01 && Math.abs(Math.abs(point.x) - 35) < 0.51 && point.y > 3) {
      precinctEnds.add(Math.sign(point.x));
    }
  }
  expect(precinctEnds).toEqual(new Set([-1, 1]));
  for (const surface of ['Pavers', 'Limestone']) {
    const primitive = primitives.find((item) => item.getMaterial()?.getName() === surface);
    expect(primitive?.getAttribute('TEXCOORD_0'), surface).toBeTruthy();
    expect(primitive?.getMaterial()?.getBaseColorTexture(), surface).toBeTruthy();
  }
});

describe('exported gallery', () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  let shells: Mesh[] = [];

  beforeAll(async () => {
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    const model = await io.read('public/models/gallery.glb');
    shells = model.getRoot().listNodes().flatMap((node) => (node.getMesh()?.listPrimitives() ?? []).map((primitive) => {
      const geometry = new BufferGeometry();
      const positions = primitive.getAttribute('POSITION')!;
      const decoded = new Float32Array(positions.getCount() * 3);
      const vertex: number[] = [];
      for (let index = 0; index < positions.getCount(); index++) decoded.set(positions.getElement(index, vertex), index * 3);
      geometry.setAttribute('position', new Float32BufferAttribute(decoded, 3));
      const indices = primitive.getIndices()?.getArray();
      if (indices) geometry.setIndex(Array.from(indices));
      const mesh = new Mesh(geometry, material);
      mesh.name = primitive.getMaterial()?.getName() ?? '';
      mesh.applyMatrix4(new Matrix4().fromArray(node.getWorldMatrix()));
      mesh.updateMatrixWorld();
      return mesh;
    }));
  });

  afterAll(() => {
    shells.forEach((mesh) => mesh.geometry.dispose());
    material.dispose();
  });

  it('has a real open lintelled doorway from the main hall into the New Wing', () => {
    const sightline = (z: number, y = 1.6) => new Raycaster(new Vector3(hall.halfWidth - 1.2, y, z), new Vector3(1, 0, 0), 0, 2.2);
    for (const offset of [-1, 0, 1]) {
      expect(sightline(hall.salon.z + offset * (hall.salon.halfWidth - 0.08)).intersectObjects(shells)).toHaveLength(0);
    }
    expect(sightline(hall.salon.z, hall.salon.springHeight + hall.salon.rise - 0.2).intersectObjects(shells)).toHaveLength(0);
    expect(sightline(hall.salon.z + hall.salon.halfWidth + 0.22).intersectObjects(shells).length).toBeGreaterThan(0);
  });

  it('covers the entry and finale with coffered ceilings', () => {
    const ceiling = shells.filter(({ name }) => ['Vault', 'Coffer'].includes(name));
    for (const z of [1, -21, -26]) {
      const ray = new Raycaster(new Vector3(1.3, 1.6, z), new Vector3(0, 1, 0));
      expect(ray.intersectObjects(ceiling).length).toBeGreaterThan(0);
    }
  });
  it('shelters both garden bays with a raised glazed dome and stone corner transitions', () => {
    expect(garden.crownHeight).toBeGreaterThan(10.5);
    const rays = (x: number, z: number) => new Raycaster(new Vector3(x, hall.springHeight - 0.15, z), new Vector3(0, 1, 0));
    const glass = shells.filter(({ name }) => name === 'Canopy Glass');
    const crown = rays(0, garden.basin.z).intersectObjects(glass)[0]?.point.y;
    expect(crown).toBeCloseTo(garden.crownHeight, 2);
    for (const x of [-3.7, 3.7]) {
      const slope = rays(x, garden.basin.z).intersectObjects(glass)[0]?.point.y;
      expect(slope).toBeGreaterThan(hall.springHeight + 2);
      expect(slope).toBeLessThan(garden.crownHeight - 0.9);
    }
    for (const z of [-3.04, -7.05, -10.98, -11.02, -14.95, -18.96]) {
      for (const x of [-5.28, -4.7, -2.6, 0, 2.6, 4.7, 5.28]) {
        expect(rays(x, z).intersectObjects(shells).length, `${x}, ${z}`).toBeGreaterThan(0);
      }
    }
  });

  it('keeps both walking lanes clear beside the atrium colonnade', () => {
    const columns = shells.filter(({ name }) => name === 'Atrium Shaft');
    for (const x of [-3.65, 3.65]) {
      const downLane = new Raycaster(new Vector3(x, 1.6, garden.frontZ), new Vector3(0, 0, -1), 0, garden.frontZ - garden.backZ);
      expect(downLane.intersectObjects(shells)).toHaveLength(0);
      const towardColumn = new Raycaster(new Vector3(x, 1.6, garden.basin.z), new Vector3(Math.sign(x), 0, 0));
      expect(towardColumn.intersectObjects(columns).length).toBeGreaterThan(0);
    }
  });

  it('seals the clerestory between the garden canopy and both stone ceilings', () => {
    for (const direction of [-1, 1]) {
      for (const x of [-4.5, 0, 4.5]) {
        const y = x ? 7.42 : 9.2;
        const ray = new Raycaster(new Vector3(x, y, -11), new Vector3(0, 0, direction), 0, 8.15);
        expect(ray.intersectObjects(shells).length, `${x}, ${direction}`).toBeGreaterThan(0);
      }
    }
  });

  it('preserves the second UV set for the baked architecture light map', async () => {
    const file = await readFile('public/models/gallery.glb');
    const chunkBytes = file.readUInt32LE(12);
    const content = JSON.parse(file.subarray(20, 20 + chunkBytes).toString('utf8')) as {
      meshes: { name: string; primitives: { attributes: Record<string, number> }[] }[];
    };
    for (const surface of ['Limestone Paving', 'Warm Plaster', 'Limestone', 'Trim', 'Vault',
      'Coffer', 'Floor Inlay', 'Alcove Stone', 'Canopy Bronze', 'Atrium Shaft', 'Atrium Frieze']) {
      const mesh = content.meshes.find(({ name }) => name === surface);
      expect(mesh?.primitives.length ?? 0, surface).toBeGreaterThan(0);
      for (const primitive of mesh!.primitives) expect(primitive.attributes.TEXCOORD_1, surface).toBeTypeOf('number');
    }
    const atlas = await readFile('public/materials/gallery-light.webp');
    expect(atlas.toString('ascii', 8, 12)).toBe('WEBP');
  });

  it('ships the gallery shell and its light map within 1 MiB', async () => {
    const assets = await Promise.all(['public/models/gallery.glb', 'public/materials/gallery-light.webp'].map((file) => readFile(file)));
    expect(assets.reduce((bytes, asset) => bytes + asset.byteLength, 0)).toBeLessThanOrEqual(1024 * 1024);
  });

  it('has exactly one named anchor for every manifest exhibit', async () => {
    const file = await readFile('public/models/gallery.glb');
    const chunkBytes = file.readUInt32LE(12);
    const content = JSON.parse(file.subarray(20, 20 + chunkBytes).toString('utf8')) as { nodes: { name?: string; translation?: [number, number, number] }[] };
    const manifest = parseManifest(JSON.parse(await readFile('public/content/exhibits.json', 'utf8')));
    for (const exhibit of manifest.exhibits) {
      expect(content.nodes.filter(({ name }) => name === exhibit.anchor), exhibit.anchor).toHaveLength(1);
    }
    for (const wing of hall.wings) {
      for (const exhibit of wing.exhibits) {
        const position = content.nodes.find(({ name }) => name === exhibit.anchor)?.translation;
        expect(position?.[0] ?? 0, exhibit.anchor).toBeCloseTo(wing.side * (wing.outerX - 0.18));
        expect(position?.[2] ?? 0, exhibit.anchor).toBeCloseTo(exhibit.z);
      }
    }
  });
});
