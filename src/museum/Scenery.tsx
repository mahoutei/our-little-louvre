import { useLayoutEffect, useMemo, useRef } from 'react';
import type { Ref } from 'react';
import { useThree } from '@react-three/fiber';
import { DoubleSide, Mesh, Object3D, Vector3 } from 'three';
import type { SpotLight } from 'three';
import type { Room } from './layout';
import { entranceZ } from './layout';
import { TempleDoors } from './TempleDoors';
import { useSurfaceDetail } from './SurfaceDetail';

export const afternoonSun = new Vector3(-22, 31, 14);
export const courtyardSun = new Vector3(-24, 18, 13);
const skyUniforms = { sunDirection: { value: courtyardSun.clone().normalize() } };

export function Architecture({ room, scene }: { room: Room; scene: Object3D }) {
  const invalidate = useThree((state) => state.invalidate);
  useSurfaceDetail(scene, room, invalidate);
  useLayoutEffect(() => {
    if (room !== 'courtyard') return;
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      object.receiveShadow = true;
      object.castShadow = !['Pavers', 'Pool', 'Processional Stone'].includes(object.name);
    });
  }, [room, scene]);
  return <primitive object={scene} />;
}

export function AimLight({ position, target, color, intensity, angle, distance, ref }: {
  position: [number, number, number]; target: [number, number, number]; color: string;
  intensity: number; angle: number; distance: number; ref?: Ref<SpotLight>;
}) {
  const aim = useMemo(() => new Object3D(), []);
  return <>
    <primitive object={aim} position={target} />
    <spotLight ref={ref} position={position} target={aim} color={color} intensity={intensity} angle={angle} distance={distance} decay={2} penumbra={0.83} />
  </>;
}

function Sky() {
  // Let opaque architecture reject hidden sky fragments before cloud shading.
  return <mesh renderOrder={10}>
    <sphereGeometry args={[90, 32, 18]} />
    <shaderMaterial side={DoubleSide} depthWrite={false} uniforms={skyUniforms} vertexShader={`
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
      }
    `} fragmentShader={`
      varying vec3 direction;
      uniform vec3 sunDirection;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0)), f.x), f.y);
      }
      void main() {
        vec3 d = normalize(direction);
        float t = smoothstep(0.0, 0.74, d.y);
        vec3 sky = mix(vec3(1.0, 0.71, 0.48), vec3(0.18, 0.52, 0.79), sqrt(t));
        float facing = max(dot(d, sunDirection), 0.0);
        float west = smoothstep(-0.25, 0.95, -d.x);
        sky += vec3(0.22, 0.12, 0.05) * west * (1.0 - t);
        vec2 p = d.xz / max(0.08, d.y + 0.14) * vec2(2.1, 3.4);
        float clouds = noise(p) * 0.50 + noise(p * 2.14) * 0.23 + noise(p * 4.3) * 0.15 + noise(p * 9.0) * 0.08 + noise(p * 22.0) * 0.04;
        float haze = smoothstep(0.01, 0.18, d.y) * (1.0 - smoothstep(0.55, 0.94, d.y));
        vec3 cloud = mix(vec3(1.0, 0.81, 0.68), vec3(1.0, 0.98, 0.87), t + 0.25 * west);
        sky = mix(sky, cloud, smoothstep(0.43, 0.69, clouds) * haze * 0.83);
        sky += vec3(1.0, 0.78, 0.41) * (0.52 * pow(facing, 12.0) + 0.9 * pow(facing, 180.0));
        gl_FragColor = vec4(sky, 1.0);
      }
    `} />
  </mesh>;
}

export function CourtyardLight({ unlocking, onDoorOpened }: { unlocking: boolean; onDoorOpened: () => void }) {
  const thresholdLight = useRef<SpotLight>(null);
  return <>
    <Sky />
    <hemisphereLight color="#c1dcff" groundColor="#ffc890" intensity={1.09} />
    <directionalLight color="#ffe0ad" position={courtyardSun} intensity={2.52} castShadow
      shadow-mapSize={[1024, 1024]} shadow-camera-left={-37} shadow-camera-right={37}
      shadow-camera-top={29} shadow-camera-bottom={-29} shadow-camera-far={110} shadow-normalBias={0.06} shadow-bias={-0.00065} shadow-radius={1.3} />
    {[-3.15, 3.15].map(x => <AimLight key={x} position={[x, 0.25, 4.25]} target={[x, 3.2, 2.5]}
      color="#ffb764" intensity={21} angle={0.65} distance={6.2} />)}
    <AimLight ref={thresholdLight} position={[0, 2.7, entranceZ - 1.6]} target={[0, 0.4, entranceZ + 3]} color="#ffb66b" intensity={111} angle={0.76} distance={14} />
    <AimLight position={[-1.25, 3.7, 5.2]} target={[0, 1.2, entranceZ]} color="#ffd1a0" intensity={32} angle={0.82} distance={8} />
    <TempleDoors unlocking={unlocking} thresholdLight={thresholdLight} onOpened={onDoorOpened} />
  </>;
}

export function GalleryLight() {
  return <>
    <color attach="background" args={['#e2f4ff']} />
    <hemisphereLight color="#b5d8ff" groundColor="#ffd2a0" intensity={0.46} />
    <directionalLight color="#ffdfa6" position={afternoonSun} intensity={0.83} />
  </>;
}
