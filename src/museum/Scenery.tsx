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
const skyUniforms = { sunDirection: { value: afternoonSun.clone().normalize() } };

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
  return <mesh renderOrder={-10}>
    <sphereGeometry args={[90, 32, 18]} />
    <shaderMaterial side={DoubleSide} depthWrite={false} uniforms={skyUniforms} vertexShader={`
      varying vec3 direction;
      void main() {
        direction = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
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
        float t = smoothstep(-0.04, 0.85, d.y);
        vec3 sky = mix(vec3(0.96, 0.75, 0.55), vec3(0.45, 0.64, 0.78), t);
        float glow = pow(max(0.0, dot(d, sunDirection)), 8.0);
        sky += glow * vec3(0.18, 0.11, 0.05);
        vec2 cloudUV = vec2(atan(d.x, -d.z) * 4.4, d.y * 20.0);
        float clouds = noise(cloudUV) * 0.56 + noise(cloudUV * 2.12) * 0.27 + noise(cloudUV * 4.28) * 0.12;
        float haze = 1.0 - smoothstep(0.1, 0.65, d.y);
        sky = mix(sky, vec3(1.0, 0.90, 0.78), smoothstep(0.45, 0.74, clouds) * haze * 0.45);
        gl_FragColor = vec4(sky, 1.0);
      }
    `} />
  </mesh>;
}

export function CourtyardLight({ unlocking, onDoorOpened }: { unlocking: boolean; onDoorOpened: () => void }) {
  const thresholdLight = useRef<SpotLight>(null);
  return <>
    <Sky />
    <hemisphereLight color="#c5d9e8" groundColor="#a88a6c" intensity={0.72} />
    <directionalLight color="#ffd4a2" position={afternoonSun} intensity={1.35} castShadow
      shadow-mapSize={[1024, 1024]} shadow-camera-left={-37} shadow-camera-right={37}
      shadow-camera-top={29} shadow-camera-bottom={-29} shadow-camera-far={110} shadow-normalBias={0.055} />
    {[-16, -8, 0, 8, 16].map((x) => <AimLight key={x} position={[x, 0.6, -12.6]} target={[x, 6.8, -16.5]} color="#ffbd76" intensity={55} angle={0.63} distance={20} />)}
    <AimLight ref={thresholdLight} position={[0, 2.7, entranceZ - 1.6]} target={[0, 0.4, entranceZ + 3]} color="#ffb66b" intensity={111} angle={0.76} distance={14} />
    <AimLight position={[-1.25, 3.7, 5.2]} target={[0, 1.2, entranceZ]} color="#ffd1a0" intensity={45} angle={0.7} distance={8} />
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
