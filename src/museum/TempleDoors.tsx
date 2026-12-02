import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { RoundedBox } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import type { Group, SpotLight } from 'three';
import { gsap } from '../motion';
import { entranceZ, temple } from './layout';

const { doorHalfWidth, doorHeight } = temple;
const openDuration = 0.78;

export function openTempleDoors(
  left: Group, right: Group, light: SpotLight, reducedMotion: boolean, invalidate: () => void, onOpened: () => void,
) {
  const motion = gsap.timeline({ paused: true, defaults: { duration: openDuration, ease: 'power2.inOut' } })
    .to(left.rotation, { y: Math.PI * 0.42 }, 0)
    .to(right.rotation, { y: -Math.PI * 0.42 }, 0)
    .to(light, { intensity: 220 }, 0);

  if (reducedMotion) {
    motion.progress(1).kill();
    invalidate();
    onOpened();
    return;
  }

  // Base the room handoff on elapsed time even when rendering misses several frames.
  const start = performance.now();
  let frame: number;
  function open(timestamp: number) {
    const progress = Math.max(0, Math.min(1, (timestamp - start) / (openDuration * 1000)));
    motion.progress(progress);
    invalidate();
    if (progress === 1) onOpened();
    else frame = requestAnimationFrame(open);
  }
  frame = requestAnimationFrame(open);
  return () => {
    cancelAnimationFrame(frame);
    motion.kill();
  };
}

export function TempleDoors({ unlocking, thresholdLight, onOpened }: {
  unlocking: boolean; thresholdLight: RefObject<SpotLight | null>; onOpened: () => void;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const left = useRef<Group>(null);
  const right = useRef<Group>(null);

  useLayoutEffect(() => {
    if (!unlocking || !left.current || !right.current || !thresholdLight.current) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return openTempleDoors(left.current, right.current, thresholdLight.current, reducedMotion, invalidate, onOpened);
  }, [invalidate, onOpened, thresholdLight, unlocking]);

  return <group position={[0, 0, entranceZ + 0.05]}>
    {[-1, 1].map((side) => {
      const width = doorHalfWidth - 0.028;
      const center = -side * width / 2;
      const latch = -side * (width - 0.083);
      return <group key={side} ref={side < 0 ? left : right} position={[side * doorHalfWidth, 0, 0]}>
        <mesh position={[center, (doorHeight + 0.07) / 2, 0]}>
          <boxGeometry args={[width, doorHeight - 0.08, 0.095]} />
          <meshStandardMaterial color="#77563c" metalness={0.55} roughness={0.45} />
        </mesh>
        {[0.59, 1.72, 2.85].map((y) => <group key={y} position={[center, y, 0.052]}>
          <mesh>
            <boxGeometry args={[width - 0.22, 0.99, 0.045]} />
            <meshStandardMaterial color="#ae8758" metalness={0.53} roughness={0.44} />
          </mesh>
          <mesh position={[0, 0, 0.014]}>
            <boxGeometry args={[width - 0.29, 0.92, 0.034]} />
            <meshStandardMaterial color="#624b39" metalness={0.5} roughness={0.48} />
          </mesh>
        </group>)}
        <group position={[latch, 1.32, 0.076]}>
          <RoundedBox args={[0.119, 0.39, 0.035]} radius={0.011} smoothness={2}>
            <meshStandardMaterial color="#b99861" metalness={0.72} roughness={0.37} />
          </RoundedBox>
          <mesh position={[0, 0.055, 0.098]}>
            <capsuleGeometry args={[0.018, 0.193, 4, 10]} />
            <meshStandardMaterial color="#caa86d" metalness={0.7} roughness={0.24} />
          </mesh>
          {[-0.027, 0.139].map((y) => <mesh key={y} position={[0, y, 0.055]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.022, 0.021, 0.091, 10]} />
            <meshStandardMaterial color="#b3925f" metalness={0.73} roughness={0.28} />
          </mesh>)}
          {side === 1 && <group position={[0, -0.125, 0.018]}>
            <mesh position={[0, 0, 0.004]}><ringGeometry args={[0.017, 0.028, 18]} /><meshStandardMaterial color="#ceb17c" metalness={0.72} roughness={0.29} /></mesh>
            <mesh position={[0, 0, 0.003]}><circleGeometry args={[0.017, 18]} /><meshStandardMaterial color="#6e5739" metalness={0.48} roughness={0.48} /></mesh>
            <mesh position={[0, 0.003, 0.005]}><circleGeometry args={[0.007, 12]} /><meshBasicMaterial color="#211a15" /></mesh>
            <mesh position={[0, -0.006, 0.005]}><planeGeometry args={[0.007, 0.014]} /><meshBasicMaterial color="#211a15" /></mesh>
          </group>}
        </group>
      </group>;
    })}
  </group>;
}
