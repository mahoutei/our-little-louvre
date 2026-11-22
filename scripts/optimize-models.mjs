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
if (targets.some((target) => !['courtyard', 'gallery', 'reflection'].includes(target))) {
  throw new Error('Choose courtyard, gallery or reflection.');
}
const models = targets.filter((target) => target !== 'reflection');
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

// Blender renders the actual palace and paving over a transparent sky.
if (!targets.includes('courtyard') && !targets.includes('reflection')) process.exit(0);
const probe = fileURLToPath(new URL('courtyard-probe.png', raw));
const { width, height } = await sharp(probe).metadata();
const sky = Buffer.alloc(width * height * 3);
const horizon = [246, 192, 141];
const upper = [116, 162, 199];
const glowTint = [120, 64, 10];
const sun = [-22, 31, 14].map((axis) => axis / Math.hypot(22, 31, 14));
for (let y = 0; y < height; y++) {
  const latitude = Math.PI * (0.5 - (y + 0.5) / height);
  const elevation = Math.sin(latitude);
  const lift = Math.min(1, Math.max(0, elevation / 0.9));
  const zenith = lift * lift * (3 - 2 * lift);
  for (let x = 0; x < width; x++) {
    const longitude = 2 * Math.PI * ((x + 0.5) / width - 0.5);
    const alignment = Math.cos(latitude) * (sun[0] * Math.cos(longitude) + sun[2] * Math.sin(longitude)) + elevation * sun[1];
    const glow = Math.max(0, alignment) ** 22;
    const index = (y * width + x) * 3;
    for (let channel = 0; channel < 3; channel++) {
      sky[index + channel] = Math.min(255, horizon[channel] + (upper[channel] - horizon[channel]) * zenith + glowTint[channel] * glow);
    }
  }
}
await sharp(sky, { raw: { width, height, channels: 3 } }).composite([{ input: probe }])
  .webp({ quality: 92 }).toFile(fileURLToPath(new URL('courtyard-reflection.webp', lighting)));
