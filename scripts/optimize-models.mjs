import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});
const output = new URL('../public/models/', import.meta.url);
const raw = new URL('../.museum-tools/raw/', import.meta.url);
const lighting = new URL('../public/materials/', import.meta.url);
const targets = process.argv.length > 2 ? process.argv.slice(2) : ['courtyard', 'gallery'];
if (targets.some((target) => !['courtyard', 'gallery'].includes(target))) {
  throw new Error('Choose courtyard or gallery.');
}
const models = targets;
await mkdir(output, { recursive: true });
for (const model of models) {
  const source = fileURLToPath(new URL(`${model}.glb`, raw));
  const document = await io.read(source);
  const anchors = () => document.getRoot().listNodes().map((node) => node.getName()).filter((name) => name.startsWith('EXHIBIT_')).sort().join(',');
  const lightmapMeshes = () => document.getRoot().listMeshes().filter((mesh) => (
    mesh.listPrimitives().every((primitive) => primitive.getAttribute('TEXCOORD_1'))
  )).map((mesh) => mesh.getName()).sort().join(',');
  const before = anchors();
  const mapped = lightmapMeshes();
  await document.transform(dedup());
  // The gallery's runtime light map uses UVs that are not referenced by the GLB materials.
  if (model === 'courtyard') await document.transform(prune({ keepLeaves: true }));
  await document.transform(weld(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 86 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  if (anchors() !== before) throw new Error(`Optimization changed the ${model} exhibit anchors.`);
  if (lightmapMeshes() !== mapped) throw new Error(`Optimization changed the ${model} light map UVs.`);
  await io.write(fileURLToPath(new URL(`${model}.glb`, output)), document);
}

await mkdir(lighting, { recursive: true });
if (models.includes('gallery')) {
  await sharp(fileURLToPath(new URL('gallery-light.png', raw))).blur(0.8).webp({ quality: 87 })
    .toFile(fileURLToPath(new URL('gallery-light.webp', lighting)));
}
