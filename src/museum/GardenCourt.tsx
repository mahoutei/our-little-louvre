import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Color, DoubleSide, Float32BufferAttribute, Frustum, InstancedMesh, LatheGeometry, Matrix4, Object3D, ShaderMaterial, Vector2, Vector3 } from 'three';
import type { Camera } from 'three';
import architecture from './architecture.json';

const { basin, planterRadius, planterRows, planterX, standRows, standX } = architecture.garden;
const { halfWidth, wings, wingDoor } = architecture.hall;
const waterHeight = 0.254;
const waterRadius = basin.radius - 0.15;
const waterCenter = new Vector3(basin.x, waterHeight, basin.z);
const waterSamples = [new Vector3(basin.x, 0.55, basin.z), ...Array.from({ length: 8 }, (_, index) => {
  const angle = index * Math.PI / 4;
  return new Vector3(basin.x + Math.cos(angle) * waterRadius, waterHeight, basin.z + Math.sin(angle) * waterRadius);
})];
const view = { eye: new Vector3(), projection: new Matrix4(), frustum: new Frustum() };

export function fountainInView(camera: Camera) {
  camera.updateWorldMatrix(true, false);
  const eye = view.eye.setFromMatrixPosition(camera.matrixWorld);
  if (eye.distanceToSquared(waterCenter) > 7 ** 2) return false;
  view.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  view.frustum.setFromProjectionMatrix(view.projection);
  const side = Math.sign(eye.x);
  const wing = Math.abs(eye.x) > halfWidth ? wings.find((wing) => wing.side === side) : undefined;
  return waterSamples.some((point) => {
    if (!view.frustum.containsPoint(point)) return false;
    if (!wing) return true;
    // At eye height a sightline from a side gallery can only cross at an open arch.
    const acrossWall = (side * halfWidth - eye.x) / (point.x - eye.x);
    const z = eye.z + (point.z - eye.z) * acrossWall;
    return wing.doorZ.some((doorZ) => Math.abs(z - doorZ) < wingDoor.halfWidth);
  });
}

export function createFountainMotion(mayAnimate: () => boolean, invalidate: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const schedule = () => {
    if (!mayAnimate()) {
      stop();
      return false;
    }
    timer ??= setTimeout(() => {
      timer = undefined;
      if (mayAnimate()) invalidate();
    }, 84);
    return true;
  };
  return { schedule, stop };
}

const waterVertex = `
  varying vec3 vLocal;
  varying vec3 vWorld;
  void main() {
    vLocal = position;
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const basinFragment = `
  uniform float uTime;
  uniform float uRadius;
  varying vec3 vLocal;
  varying vec3 vWorld;
  void main() {
    vec2 p = vLocal.xy;
    float r = length(p);
    float bands = sin(p.x * 18.0 + p.y * 10.0 + uTime * 2.1) + sin(p.x * 26.0 - p.y * 16.0 - uTime * 1.6);
    float wake = pow(0.5 + 0.5 * sin(r * 41.0 - uTime * 6.0 + bands * 0.3), 7.0);
    wake *= smoothstep(0.50, 0.67, r) * (1.0 - smoothstep(0.74, 1.55, r));
    vec3 normal = normalize(vec3(0.026 * bands, 1.0, 0.039 * sin(p.y * 23.0 + p.x * 9.0 - uTime * 1.9)));
    vec3 eye = normalize(cameraPosition - vWorld);
    float fresnel = pow(1.0 - clamp(dot(normal, eye), 0.0, 1.0), 2.4);
    float shallows = smoothstep(uRadius - 0.30, uRadius, r);
    float light = pow(max(0.0, dot(reflect(-eye, normal), normalize(vec3(-0.29, 0.84, 0.45)))), 25.0);
    vec3 color = mix(vec3(0.065, 0.22, 0.19), vec3(0.27, 0.35, 0.26), shallows * 0.69);
    color = mix(color, vec3(0.35, 0.48, 0.49), fresnel * 0.8);
    color += (0.012 * bands + 0.12 * wake + 0.28 * light) * vec3(0.81, 1.0, 0.91);
    gl_FragColor = vec4(color, 0.73 + fresnel * 0.18 - shallows * 0.14);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const spillFragment = `
  uniform float uTime;
  varying vec3 vLocal;
  varying vec3 vWorld;
  void main() {
    float angle = atan(vLocal.z, vLocal.x);
    float twist = sin(vLocal.y * 7.0 + uTime * 1.6 + angle * 5.0) * 0.12;
    float streams = pow(max(0.0, cos(angle * 11.0 + twist)), 11.0);
    float streaks = 0.59 + 0.41 * sin(vLocal.y * 39.0 + uTime * 9.0 + angle * 4.0);
    float taper = smoothstep(0.248, 0.35, vLocal.y);
    float facing = abs(dot(normalize(cameraPosition.xz - vWorld.xz), normalize(vLocal.xz)));
    gl_FragColor = vec4(vec3(0.50, 0.67, 0.65), streams * (0.32 + streaks * 0.42) * taper * (1.0 - facing * 0.16));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

type StoneProfile = ReadonlyArray<readonly [radius: number, height: number, shade?: number, relief?: number]>;
const limestone = new Color('#d6cebd');

function carvedStone(profile: StoneProfile, segments: number, flutes: number) {
  const geometry = new LatheGeometry(profile.map(([radius, height]) => new Vector2(radius, height)), segments);
  const positions = geometry.getAttribute('position');
  const colors = [];
  const tone = new Color();
  for (let ring = 0; ring <= segments; ring++) {
    const angle = ring / segments * 2 * Math.PI;
    for (const [row, [, height, shade = 1, relief = 0]] of profile.entries()) {
      const index = ring * profile.length + row;
      const indent = 1 - relief * (0.5 + 0.5 * Math.cos(angle * flutes)) ** 4;
      positions.setXYZ(index, positions.getX(index) * indent, height, positions.getZ(index) * indent);
      const grain = Math.sin(angle * 9 + height * 23) * Math.cos(angle * 17 - height * 9);
      tone.copy(limestone).multiplyScalar(shade * (1 + grain * 0.065) * (1 - (1 - indent) * 3));
      colors.push(tone.r, tone.g, tone.b);
    }
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function GardenFountain({ active }: { active: boolean }) {
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);
  const motion = useRef<ReturnType<typeof createFountainMotion> | null>(null);
  const { surface, falling, time } = useMemo(() => {
    const time = { value: 0 };
    const water = { vertexShader: waterVertex, transparent: true, depthWrite: false };
    return {
      time,
      surface: new ShaderMaterial({ ...water, uniforms: { uTime: time, uRadius: { value: waterRadius } }, fragmentShader: basinFragment }),
      falling: new ShaderMaterial({ ...water, uniforms: { uTime: time }, fragmentShader: spillFragment, side: DoubleSide, forceSinglePass: true }),
    };
  }, []);
  const [coping, pedestal] = useMemo(() => [
    carvedStone([
      [basin.radius - 0.05, -0.006, 0.67], [basin.radius - 0.02, 0.024, 0.9], [basin.radius, 0.046],
      [basin.radius, 0.087, 0.94], [basin.radius - 0.06, 0.103, 0.74], [basin.radius - 0.08, 0.13, 0.84],
      [basin.radius - 0.084, 0.157, 0.94, 0.012], [basin.radius - 0.085, 0.211, 0.96, 0.012],
      [basin.radius - 0.085, 0.23, 0.96], [basin.radius - 0.06, 0.252, 0.76], [basin.radius - 0.023, 0.263, 0.83],
      [basin.radius, 0.287, 1.03], [basin.radius - 0.008, 0.315, 1.14], [basin.radius - 0.045, 0.336, 1.17],
      [basin.radius - 0.12, 0.332, 1.08], [waterRadius + 0.015, 0.296, 0.9], [waterRadius - 0.006, 0.238, 0.62],
      [waterRadius - 0.01, 0.105, 0.49], [0, 0.105, 0.86],
    ], 96, 32),
    carvedStone([
      [0, 0.106], [0.27, 0.106], [0.33, 0.13, 0.85], [0.33, 0.175], [0.28, 0.196], [0.235, 0.223, 0.77],
      [0.23, 0.26], [0.177, 0.29, 0.93, 0.047], [0.151, 0.35, 1, 0.075], [0.18, 0.407, 1, 0.052], [0.225, 0.425, 0.81],
      [0.226, 0.462], [0.29, 0.483, 1.07], [0.375, 0.51, 0.95, 0.055], [0.45, 0.565, 0.86, 0.025],
      [0.49, 0.62], [0.52, 0.64, 0.86], [0.525, 0.665, 1.03], [0.515, 0.686, 1.16],
      [0.475, 0.689, 1.07], [0.445, 0.649, 0.88], [0.39, 0.615, 0.63], [0, 0.615, 0.63],
    ], 64, 16),
  ], []);
  const spill = useMemo(() => [[0.64, waterHeight], [0.61, 0.43], [0.57, 0.55], [0.538, 0.63], [0.514, 0.678]]
    .map(([radius, height]) => new Vector2(radius, height)), []);

  useEffect(() => () => { coping.dispose(); pedestal.dispose(); surface.dispose(); falling.dispose(); }, [coping, pedestal, surface, falling]);
  useLayoutEffect(() => {
    if (!active) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const current = createFountainMotion(() => !document.hidden && !reducedMotion.matches && fountainInView(camera), invalidate);
    motion.current = current;
    document.addEventListener('visibilitychange', current.schedule);
    reducedMotion.addEventListener('change', current.schedule);
    current.schedule();
    return () => {
      current.stop();
      motion.current = null;
      document.removeEventListener('visibilitychange', current.schedule);
      reducedMotion.removeEventListener('change', current.schedule);
    };
  }, [active, camera, invalidate]);

  useFrame((_, delta) => {
    if (motion.current?.schedule()) time.value += Math.min(delta, 0.09);
  });

  return <group name="Garden fountain" position={[basin.x, 0, basin.z]}>
    <mesh name="Limestone basin" geometry={coping}><meshStandardMaterial vertexColors roughness={0.76} /></mesh>
    <mesh name="Carved fountain pedestal" geometry={pedestal}><meshStandardMaterial vertexColors roughness={0.64} /></mesh>
    <mesh name="Fountain water" material={surface} position-y={waterHeight} rotation-x={-Math.PI / 2}>
      <circleGeometry args={[waterRadius, 96]} />
    </mesh>
    <mesh name="Pedestal water" material={surface} position-y={0.677} rotation-x={-Math.PI / 2}>
      <circleGeometry args={[0.513, 64]} />
    </mesh>
    <mesh name="Fountain spill" material={falling} renderOrder={1}>
      <latheGeometry args={[spill, 96]} />
    </mesh>
  </group>;
}

type XYZ = [number, number, number];
type Placement = { at: XYZ; scale: XYZ; rotation?: XYZ; color?: string };

function GardenInstances({ name, items, children }: { name: string; items: Placement[]; children: ReactNode }) {
  const instances = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const batch = instances.current;
    if (!batch) return;
    const object = new Object3D();
    const color = new Color();
    for (const [index, item] of items.entries()) {
      object.position.set(...item.at);
      object.scale.set(...item.scale);
      const [pitch, yaw, roll] = item.rotation ?? [0, 0, 0];
      object.rotation.set(pitch, yaw, roll, 'YXZ');
      object.updateMatrix();
      batch.setMatrixAt(index, object.matrix);
      batch.setColorAt(index, color.set(item.color ?? '#ffffff'));
    }
    batch.instanceMatrix.needsUpdate = true;
    if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    batch.computeBoundingSphere();
  }, [items]);
  return <instancedMesh name={name} ref={instances} args={[undefined, undefined, items.length]}>{children}</instancedMesh>;
}

const stands = standRows.flatMap((z, row) => [-1, 1].map((side, column) => ({ x: side * standX, z, side, slotIndex: row * 2 + column })));
const plinths = stands.flatMap(({ x, z }): Placement[] => [
  { at: [x, 0.047, z], scale: [0.46, 0.106, 1.44], color: '#b4ac9b' },
  { at: [x, 0.12, z], scale: [0.41, 0.065, 1.38], color: '#d8d0be' },
  { at: [x, 0.38, z], scale: [0.32, 0.49, 1.20], color: '#c9c1af' },
  { at: [x, 0.64, z], scale: [0.41, 0.062, 1.33], color: '#e0d8c6' },
]);
const mounts = stands.map(({ x, z, side, slotIndex }) => ({
  slotIndex,
  posts: [-0.36, 0.36].map((offset): Placement => ({
    at: [x + side * 0.014, 1.02, z + offset], scale: [0.116, 0.72, 0.054],
  })),
}));
const urns: Placement[] = [-planterX, planterX].flatMap((x) => planterRows.map((z) => ({ at: [x, 0, z], scale: [1, 1, 1] })));

function gardenPlanting() {
  const pads: Placement[] = [];
  const foliage: Placement[] = [];
  const greens = ['#43673a', '#607b42', '#718a4e', '#365e42', '#58754d'];
  const flowerColors = ['#efa6a3', '#f3d0bf', '#f9e1aa', '#c97e91'];

  function bloom(x: number, y: number, z: number, angle: number, size: number, color: string, lily = false) {
    const count = lily ? 7 : 5;
    for (let petal = 0; petal < count; petal++) {
      const a = angle + petal * 2 * Math.PI / count;
      foliage.push({ at: [x + size * 0.56 * Math.sin(a), y, z + size * 0.56 * Math.cos(a)],
        scale: [size * 0.34, size * 0.17, size * 0.69], rotation: [-0.45, a, 0], color });
      if (lily) {
        foliage.push({ at: [x + size * 0.32 * Math.sin(a + 0.24), y + size * 0.18, z + size * 0.32 * Math.cos(a + 0.24)],
          scale: [size * 0.25, size * 0.16, size * 0.56], rotation: [-0.86, a + 0.24, 0], color });
      }
    }
    foliage.push({ at: [x, y + size * 0.42, z], scale: [size * 0.29, size * 0.16, size * 0.29], color: '#d9a749' });
  }

  const lilySpots = [
    [-1.24, 0.34, 0.24], [-0.88, 0.50, 0.18], [-1.22, -0.08, 0.16], [-0.75, -1.14, 0.21], [-0.41, -1.32, 0.16],
    [0.86, -0.64, 0.20], [1.18, -0.86, 0.24], [1.30, -0.44, 0.14], [0.29, 0.99, 0.23], [0.64, 1.20, 0.18], [0.94, 0.88, 0.19],
  ];
  lilySpots.forEach(([dx, dz, size], index) => {
    const x = basin.x + dx;
    const z = basin.z + dz;
    const swivel = 2.4 * index;
    pads.push({ at: [x, waterHeight + 0.008 + index * 0.0007, z], scale: [size, size * 0.84, 1],
      rotation: [-Math.PI / 2, 0, swivel], color: greens[index % greens.length] });
    if (index % 3 === 0) bloom(x, waterHeight + 0.042, z, swivel, 0.116, index % 2 === 0 ? '#fff1db' : '#ecb3bd', true);
  });

  urns.forEach(({ at: [x, , z] }, index) => {
    for (let leaf = 0; leaf < 16; leaf++) {
      const angle = leaf * 2.4 + index * 1.13;
      const reach = 0.12 + (leaf % 5) * 0.036;
      foliage.push({ at: [x + Math.sin(angle) * reach, 0.58 + (leaf % 4) * 0.051, z + Math.cos(angle) * reach],
        scale: [0.056, 0.023, 0.15 - (leaf % 3) * 0.014], rotation: [-0.28 - (leaf % 5) * 0.24, angle, 0.16],
        color: greens[(leaf + index) % greens.length] });
    }
    for (let flower = 0; flower < 6; flower++) {
      const angle = flower * 2.4 + index * 1.13;
      const reach = 0.065 + flower * 0.03;
      const height = 0.74 + (flower % 4) * 0.076;
      const dx = Math.sin(angle) * reach;
      const dz = Math.cos(angle) * reach;
      foliage.push({ at: [x + dx * 0.78, (0.55 + height) * 0.5, z + dz * 0.78],
        scale: [0.012, (height - 0.52) * 0.55, 0.012], rotation: [0.22, angle, 0], color: '#637645' });
      bloom(x + dx, height, z + dz, angle, 0.064 + (flower % 2) * 0.014, flowerColors[(index + flower) % flowerColors.length]);
    }
  });
  return { pads, foliage };
}

const planting = gardenPlanting();

function GardenPlants() {
  const urn = useMemo(() => carvedStone([
    [0.22, -0.006, 0.77], [0.25, 0.028, 0.93], [0.25, 0.077], [0.22, 0.095, 0.8],
    [0.18, 0.102, 0.86], [0.18, 0.165], [0.25, 0.198], [0.315, 0.248, 0.94],
    [0.366, 0.321, 0.98, 0.08], [0.401, 0.4, 0.96, 0.047], [0.415, 0.467, 0.87], [0.426, 0.493, 0.8],
    [planterRadius - 0.012, 0.505], [planterRadius, 0.541, 1.16], [planterRadius - 0.016, 0.563, 1.13],
    [0.41, 0.557, 0.91], [0.39, 0.52, 0.28], [0, 0.521, 0.21],
  ], 64, 18), []);
  useEffect(() => () => urn.dispose(), [urn]);

  return <>
    <GardenInstances name="Garden urns" items={urns}>
      <primitive object={urn} attach="geometry" /><meshStandardMaterial vertexColors roughness={0.85} />
    </GardenInstances>
    <GardenInstances name="Lily pads" items={planting.pads}>
      <circleGeometry args={[1, 21, 0.23, Math.PI * 2 - 0.45]} /><meshStandardMaterial roughness={0.44} />
    </GardenInstances>
    <GardenInstances name="Garden foliage and blossoms" items={planting.foliage}>
      <sphereGeometry args={[1, 8, 5]} /><meshStandardMaterial roughness={0.62} />
    </GardenInstances>
  </>;
}

export function GardenCourt({ active, mountedSlots }: { active: boolean; mountedSlots: readonly number[] }) {
  const installed = useMemo(() => mounts.flatMap(({ slotIndex, posts }) => mountedSlots.includes(slotIndex) ? posts : []), [mountedSlots]);
  return <group name="Garden court props">
    <GardenFountain active={active} />
    <GardenPlants />
    <GardenInstances name="Garden photo plinths" items={plinths}>
      <boxGeometry /><meshStandardMaterial roughness={0.77} />
    </GardenInstances>
    {installed.length > 0 && <GardenInstances name="Bronze photo mounts" items={installed}>
      <boxGeometry /><meshStandardMaterial color="#746652" roughness={0.43} metalness={0.33} />
    </GardenInstances>}
  </group>;
}
