import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { Group, Mesh, Quaternion, SRGBColorSpace, Texture, TextureLoader, Vector3 } from 'three';
import type { Ray } from 'three';
import type { AtriumFrameStyle } from '../../shared/types';
import type { DisplayExhibit, Manifest } from '../exhibits/manifest';
import { wallMounts } from '../../shared/wallFrames';
import { hall, modelUrl } from './layout';
import { sideFrameVisible } from './sightline';
import { AimLight } from './Scenery';

export type FramePlacement = { exhibit: DisplayExhibit; position: Vector3; orientation: Quaternion; finale: boolean };

export function useFramePlacements(manifest: Manifest | undefined): FramePlacement[] {
  const { scene } = useGLTF(modelUrl('gallery'), false);
  return useMemo(() => {
    if (!manifest) return [];
    scene.updateMatrixWorld(true);
    return manifest.exhibits.map((exhibit) => {
      const mount = wallMounts.find(m=>m.anchor===exhibit.anchor);
      const anchors: import('three').Object3D[] = [];
      scene.traverse((object) => { if (object.name === (mount?.reference ?? exhibit.anchor)) anchors.push(object); });
      if (anchors.length !== 1) throw new Error(`Expected one model anchor for ${exhibit.anchor}.`);
      const position=anchors[0].getWorldPosition(new Vector3());
      const orientation=anchors[0].getWorldQuaternion(new Quaternion());
      if (mount?.z !== undefined) position.z=mount.z;
      if (mount?.x !== undefined) position.x=mount.x;
      if (mount?.yaw !== undefined) orientation.setFromAxisAngle(new Vector3(0,1,0),mount.yaw);
      return {
        exhibit, position, orientation,
        finale: exhibit.id === manifest.finale.exhibitId,
      };
    });
  }, [manifest, scene]);
}

function PhotoSurface({ url, size, daylit }: { url: string; size: number; daylit: boolean }) {
  const [map, setMap] = useState<Texture>();
  useEffect(() => {
    let cancelled = false;
    const texture = new TextureLoader().load(url, (result) => {
      result.colorSpace = SRGBColorSpace;
      result.anisotropy = 4;
      if (!cancelled) setMap(result);
    }, undefined, () => { if (!cancelled) setMap(undefined); });
    return () => { cancelled = true; texture.dispose(); };
  }, [url]);

  const image = map?.image as HTMLImageElement | undefined;
  const ratio = image ? image.width / image.height : 1;
  return <mesh position={[0, 0, 0.08]}>
    <planeGeometry args={[size * Math.min(1, ratio), size * Math.min(1, 1 / ratio)]} />
    <meshStandardMaterial key={map ? 'photograph' : 'placeholder'} map={map ?? null} color={map ? '#fdf9f2' : '#625246'} roughness={0.85}
      emissive={daylit && map ? '#fff3e6' : '#000000'} emissiveMap={daylit ? map ?? null : null} emissiveIntensity={0.45} />
  </mesh>;
}

function PictureLight({ edge, finale }: { edge: number; finale: boolean }) {
  const height = edge + (finale ? 0.53 : 0.36);
  const reach = finale ? 1.03 : 0.84;
  const length = edge * 1.12;
  return <>
    <mesh position={[0, height + 0.10, 0.018]}>
      <boxGeometry args={[0.23, 0.15, 0.07]} />
      <meshStandardMaterial color="#655a49" metalness={0.38} roughness={0.47} />
    </mesh>
    <mesh position={[0, height + 0.088, reach * 0.47]} rotation={[Math.PI / 2 - 0.14, 0, 0]}>
      <cylinderGeometry args={[0.019, 0.019, reach * 0.95, 8]} />
      <meshStandardMaterial color="#887659" metalness={0.48} roughness={0.42} />
    </mesh>
    <mesh position={[0, height + 0.023, reach]} rotation={[0, 0, Math.PI / 2]}>
      <cylinderGeometry args={[0.047, 0.047, length, 12]} />
      <meshStandardMaterial color="#847257" metalness={0.51} roughness={0.35} />
    </mesh>
    <mesh position={[0, height - 0.021, reach + 0.005]} rotation={[Math.PI / 2, 0, 0]}>
      <planeGeometry args={[length * 0.9, 0.038]} />
      <meshBasicMaterial color="#ffe5bb" toneMapped={false} />
    </mesh>
    <AimLight position={[0, height - 0.07, reach]} target={[0, -0.13, 0.075]} color={finale ? '#ffe1b4' : '#ffead2'}
      intensity={finale ? 26 : 16} angle={0.84} distance={finale ? 5.5 : 4.3} />
  </>;
}

export function ExhibitFrame({ placement, name, onInspect, enabled, size: customSize, lit = true, daylit = false, style = 'bronze' }: {
  placement: Omit<FramePlacement, 'exhibit'> & { exhibit?: DisplayExhibit }; name: string;
  onInspect?: () => void; enabled: (ray: Ray, point: Vector3, name: string, orientation: Quaternion) => boolean;
  size?: number; lit?: boolean; daylit?: boolean; style?: AtriumFrameStyle;
}) {
  const { exhibit, position, orientation, finale } = placement;
  const size = customSize ?? (finale ? 2.38 : 1.66);
  const edge = size / 2;
  const matSize = size - (finale ? 0.064 : 0.042);
  const group = useRef<Group>(null);
  const inSideGallery = customSize === undefined && Math.abs(position.x) > hall.halfWidth;
  useFrame(({ camera }) => {
    if (!inSideGallery || !group.current) return;
    const visible = sideFrameVisible(camera.position, position, edge);
    // Keep the spotlight and its target active so light through the arch never pops.
    for (const part of group.current.children) if (part instanceof Mesh) part.visible = visible;
  }, -0.5);

  const stone = style === 'limestone';
  return <group ref={group} name={name} position={position} quaternion={orientation} onClick={onInspect ? (event) => {
    event.stopPropagation();
    if (enabled(event.ray, event.point, name, orientation)) onInspect();
  } : undefined}>
    <mesh position={[0, 0, 0.006]}><boxGeometry args={[size, size, 0.12]} />
      <meshStandardMaterial color={stone ? '#d4c7af' : '#796950'} roughness={stone ? 0.79 : 0.46}
        metalness={stone ? 0 : 0.44} emissive={daylit ? (stone ? '#6b6050' : '#845933') : '#000000'} emissiveIntensity={0.36} /></mesh>
    <mesh position={[0, 0, 0.071]}><boxGeometry args={[matSize, matSize, 0.014]} /><meshStandardMaterial color="#e4dfd2"
      emissive={daylit ? '#e4dfd2' : '#000000'} emissiveIntensity={0.19} roughness={0.93} /></mesh>
    {exhibit?.published && <PhotoSurface key={exhibit.thumbnailUrl} url={exhibit.thumbnailUrl} size={matSize - size * 0.09} daylit={daylit} />}
    {(!exhibit || exhibit.empty) && <mesh position={[0, 0, 0.082]}>
      <planeGeometry args={[matSize - size * 0.09, matSize - size * 0.09]} />
      <meshStandardMaterial color="#b3a997" emissive="#867862" emissiveIntensity={0.17} roughness={0.95} />
    </mesh>}
    <mesh position={[0, -edge - 0.22, 0.004]}><boxGeometry args={[0.41, 0.12, 0.032]} /><meshStandardMaterial color="#8a7c65" metalness={0.27} roughness={0.55} /></mesh>
    {lit && <PictureLight edge={edge} finale={finale} />}
  </group>;
}
