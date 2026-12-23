import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { preload } from 'react-dom';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { ACESFilmicToneMapping, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import type { Group, Quaternion, Ray } from 'three';
import type { Collection, WingAlley } from '../../shared/types';
import type { DisplayExhibit, Manifest } from '../exhibits/manifest';
import { Icon } from '../Icons';
import { ExhibitFrame, useFramePlacements } from './ExhibitFrames';
import type { FramePlacement } from './ExhibitFrames';
import { GardenCourt, TempleGarden } from './GardenCourt';
import { doorPose, isAtEntrance, isNearEntrance, modelUrl, rooms } from './layout';
import type { Pose, Room } from './layout';
import { clearInput, createInput, EYE_HEIGHT, movementVector, moveOnFloor, WALK_SPEED } from './movement';
import { Architecture, CourtyardLight, GalleryLight } from './Scenery';
import { hasClearSightline } from './sightline';
import { galleryLightUrl } from './SurfaceDetail';
import { TouchControls } from './TouchControls';
import { requestMouseLook, useWalkInput } from './useWalkInput';
import type { WalkInput } from './useWalkInput';
import { useWingPlacements, WingArchitecture } from './Wing';
import type { AtriumPlacement, WingPlacement } from './Wing';
import { wingRoomAt, wingWalls } from './wingLayout';

import { MapGuide, type MapHandle } from './MapGuide';

type Props = {
  onAddWallFrame?: (index:number)=>Promise<void>;
  galleries?: Collection['galleries'];
  room: Room; manifest?: Manifest; wingRooms: readonly WingAlley[];
  atriumFrames?: Collection['atriumFrames']; onOpenAtriumFrame?: (slotIndex: number) => void;
  revealing: boolean; onRevealEnd: () => void;
  active: boolean; visible: boolean; reset: number;
  doorRequest: number; unlocking: boolean; onDoorProximity: (near: boolean) => void; onUnlock: () => void;
  onReady: (room: Room) => void; onDoorOpened: () => void; onOpen: (exhibit: DisplayExhibit) => void; onFailure: () => void;
};

type InspectTarget = DisplayExhibit | number;
type RoomProps = Omit<Props, 'visible' | 'onOpen' | 'onOpenAtriumFrame'> & {
  map: RefObject<MapHandle | null>;
  input: RefObject<WalkInput>; setTarget: (target?: InspectTarget) => void;
  target: RefObject<InspectTarget | undefined>; inspectTarget: (target: InspectTarget) => void; canManageFrames: boolean;
};
const frameName = (slotIndex: number) => `Atrium frame ${slotIndex + 1}`;
const INSPECT_RANGE = 4.7;
const WALKTHROUGH_FOV = 56;

export function clearRoomModel(room: Room) {
  useGLTF.clear(modelUrl(room));
}

function LoadedRoom(props: RoomProps) {
  return props.room === 'courtyard' ? <World {...props} /> : <GalleryWorld {...props} />;
}

function GalleryWorld(props: RoomProps) {
  const frames = useFramePlacements(props.manifest);
  const { atrium, placements, overflowRooms } = useWingPlacements(props.wingRooms, props.atriumFrames);
  return <World {...props} frames={frames} atrium={atrium} wingFrames={placements} overflowRooms={overflowRooms} />;
}

const EMPTY_FRAMES: FramePlacement[] = [];
const EMPTY_WING_FRAMES: WingPlacement[] = [];
const EMPTY_ATRIUM: AtriumPlacement[] = [];
const EMPTY_OVERFLOW_ROOMS: readonly WingAlley[] = [];

function World({ room, map, input, active, revealing, onRevealEnd, reset, doorRequest, unlocking, onDoorProximity, onUnlock, target, setTarget, onReady, onDoorOpened, inspectTarget, canManageFrames, onFailure, frames = EMPTY_FRAMES, atrium = EMPTY_ATRIUM, wingFrames = EMPTY_WING_FRAMES, overflowRooms = EMPTY_OVERFLOW_ROOMS }: Omit<RoomProps, 'wingRooms'> & { frames?: FramePlacement[]; atrium?: AtriumPlacement[]; wingFrames?: WingPlacement[]; overflowRooms?: readonly WingAlley[] }) {
  const { camera, gl, size, invalidate } = useThree();
  const portrait = size.height > 0 ? Math.max(0, 1 - size.width / size.height) : 0;
  const { scene: building } = useGLTF(modelUrl(room), false);
  const canvas = gl.domElement;
  const initialPose = room === 'courtyard' ? doorPose : rooms[room].spawn;
  const revealStart = useRef<number | undefined>(undefined);
  const pose = useRef({ ...initialPose });
  const walls = useMemo(() => room === 'gallery' ? [...rooms.gallery.walls, ...wingWalls(overflowRooms.length)] : rooms.courtyard.walls, [room, overflowRooms.length]);
  const architecture = useRef<Group>(null);
  const [spotlitRoom, setSpotlitRoom] = useState(-1);
  const mountedSlots = useMemo(() => atrium.map(({ slotIndex }) => slotIndex), [atrium]);
  const nearbyWingFrames = useMemo(() => wingFrames.filter(({ wingRoom, featured }) => (
    spotlitRoom === -1 ? wingRoom === 0 && featured : Math.abs(wingRoom - spotlitRoom) <= 1
  )), [spotlitRoom, wingFrames]);
  const allFrames = useMemo(() => [
    ...[...frames, ...nearbyWingFrames].map(({ exhibit, position, orientation }) => ({ name: exhibit.id, inspect: exhibit, position, orientation })),
    ...atrium.filter(({ exhibit }) => exhibit || canManageFrames).map(({ exhibit, slotIndex, position, orientation }) => ({
      name: frameName(slotIndex), inspect: exhibit ?? slotIndex, position, orientation,
    })),
  ], [frames, atrium, nearbyWingFrames, canManageFrames]);
  const nearDoor = useRef(false);
  const appliedDoorRequest = useRef(doorRequest);
  const lastTargetCheck = useRef(0);
  const wasMoving = useRef(false);
  const prefetchStarted = useRef(false);
  const vectors = useMemo(() => ({ forward: new Vector3(), offset: new Vector3(), front: new Vector3() }), []);
  const sightline = useMemo(() => new Raycaster(), []);

  function canClickFrame(ray: Ray, point: Vector3, name: string, orientation: Quaternion) {
    if (!active || document.pointerLockElement === canvas || performance.now() - input.current.lastDrag <= 250) return false;
    const distance = ray.origin.distanceTo(point);
    if (distance > INSPECT_RANGE) return false;
    if (ray.direction.dot(vectors.front.set(0, 0, 1).applyQuaternion(orientation)) >= 0) return false;
    return hasClearSightline(sightline, ray.origin, ray.direction, distance, architecture.current, name);
  }

  const inspect = useCallback(() => {
    if (room === 'courtyard' && isAtEntrance(pose.current)) onUnlock();
    else if (target.current !== undefined) inspectTarget(target.current);
  }, [inspectTarget, onUnlock, room, target]);
  useWalkInput(canvas, input, active, inspect, invalidate);

  const placePlayer = useCallback((destination: Pose) => {
    pose.current = { ...destination };
    const { x, z, yaw, pitch } = destination;
    camera.position.set(x, EYE_HEIGHT, z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    clearInput(input.current);
    wasMoving.current = false;
    setTarget();
    invalidate();
    if (room === 'courtyard') {
      nearDoor.current = isAtEntrance(destination);
      onDoorProximity(nearDoor.current);
    }
  }, [camera, input, invalidate, onDoorProximity, room, setTarget]);

  useLayoutEffect(() => { placePlayer(initialPose); }, [initialPose, placePlayer, reset]);
  useLayoutEffect(() => {
    if (!(camera instanceof PerspectiveCamera) || size.height <= 0) return;
    camera.fov = WALKTHROUGH_FOV + portrait * 32;
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, invalidate, size.width, size.height]);
  useLayoutEffect(() => {
    if (room !== 'courtyard' || appliedDoorRequest.current === doorRequest) return;
    appliedDoorRequest.current = doorRequest;
    placePlayer(doorPose);
  }, [doorRequest, placePlayer, room]);

  useEffect(() => { onReady(room); }, [onReady, room]);
  useEffect(() => {
    if (!revealing) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) onRevealEnd();
    let hiddenAt = 0;
    const syncVisibility = () => {
      if (document.hidden) {
        hiddenAt = performance.now();
        return;
      }
      if (hiddenAt && revealStart.current !== undefined) revealStart.current += performance.now() - hiddenAt;
      hiddenAt = 0;
      invalidate();
    };
    motion.addEventListener('change', onRevealEnd);
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      motion.removeEventListener('change', onRevealEnd);
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  }, [revealing, invalidate, onRevealEnd]);
  useLayoutEffect(() => {
    wasMoving.current = false;
    if (active || revealing) invalidate();
  }, [active, revealing, invalidate]);
  useLayoutEffect(() => { if (room === 'courtyard') gl.shadowMap.needsUpdate = true; }, [gl, room]);
  useEffect(() => {
    const lost = (event: Event) => { event.preventDefault(); onFailure(); };
    canvas.addEventListener('webglcontextlost', lost);
    return () => canvas.removeEventListener('webglcontextlost', lost);
  }, [canvas, onFailure]);

  useFrame((state, delta) => {
    if (revealing) {
      const from = rooms.courtyard.spawn;
      if (document.hidden) return;
      const now = performance.now();
      revealStart.current ??= now;
      const t = Math.min(1, (now - revealStart.current) / 4500);
      const wide = (1 + Math.cos(Math.PI * t)) / 2;
      // Leave space for the colonnade and trees at the sides of a portrait reveal.
      const pullback = portrait * 11;
      camera.position.set(from.x * wide, EYE_HEIGHT + 0.8 * wide, doorPose.z + (from.z + pullback - doorPose.z) * wide);
      camera.rotation.set(doorPose.pitch + (from.pitch - doorPose.pitch) * wide, from.yaw * wide, 0, 'YXZ');
      if (t === 1) onRevealEnd();
      else invalidate();
      return;
    }
    if (!active) return;
    const player = pose.current;
    const controls = input.current;
    player.pitch = Math.max(-1.28, Math.min(1.28, player.pitch - controls.look.y));
    player.yaw -= controls.look.x;
    controls.look.x = 0;
    controls.look.y = 0;
    const direction = movementVector(controls, player.yaw);
    const moving = Boolean(direction.x || direction.z);
    if (moving) {
      // The first frame can follow a long idle interval.
      const distance = WALK_SPEED * Math.min(delta, wasMoving.current ? 0.35 : 1 / 30);
      const moved = moveOnFloor(player, { x: direction.x * distance, z: direction.z * distance }, walls);
      player.x = moved.x;
      player.z = moved.z;
      invalidate();
    }
    wasMoving.current = moving;
    camera.position.set(player.x, EYE_HEIGHT, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');

    if (room === 'courtyard') {
      if (!prefetchStarted.current && isNearEntrance(player)) {
        prefetchStarted.current = true;
        useGLTF.preload(modelUrl('gallery'), false);
        preload(galleryLightUrl, { as: 'image', crossOrigin: 'anonymous' });
      }
      const arrived = isAtEntrance(player);
      if (nearDoor.current !== arrived) {
        nearDoor.current = arrived;
        onDoorProximity(arrived);
      }
      return;
    }

    map.current?.update(player);
    if (moving && state.clock.elapsedTime - lastTargetCheck.current < 0.08) return;
    lastTargetCheck.current = state.clock.elapsedTime;
    const nextSpotlitRoom = wingRoomAt(player, overflowRooms.length);
    if (nextSpotlitRoom !== spotlitRoom) setSpotlitRoom(nextSpotlitRoom);
    camera.getWorldDirection(vectors.forward);
    let bestDot = 0.925;
    let best: InspectTarget | undefined;
    for (const { inspect, name, position, orientation } of allFrames) {
      vectors.offset.subVectors(position, camera.position);
      if (vectors.offset.lengthSq() > INSPECT_RANGE ** 2) continue;
      vectors.front.set(0, 0, 1).applyQuaternion(orientation);
      if (vectors.offset.dot(vectors.front) >= 0) continue;
      const distance = vectors.offset.length();
      vectors.offset.divideScalar(distance);
      const dot = vectors.offset.dot(vectors.forward);
      if (dot <= bestDot) continue;
      if (!hasClearSightline(sightline, camera.position, vectors.offset, distance, architecture.current, name)) continue;
      bestDot = dot;
      best = inspect;
    }
    if (target.current !== best) setTarget(best);
  }, -1);

  return <>
    <group ref={architecture}>
      <Architecture room={room} scene={building} />
      {room === 'courtyard' && <TempleGarden />}
      {room === 'gallery' && <>
        <GardenCourt active={active} mountedSlots={mountedSlots} />
        {atrium.map((placement) => <ExhibitFrame key={placement.slotIndex} name={frameName(placement.slotIndex)} placement={placement}
          onInspect={placement.exhibit || canManageFrames ? () => inspectTarget(placement.exhibit ?? placement.slotIndex) : undefined}
          enabled={canClickFrame} size={1.32} lit={false} daylit style={placement.style} />)}
        <WingArchitecture rooms={overflowRooms} litRoom={Math.max(0, spotlitRoom)} />
      </>}
    </group>
    {room === 'courtyard' ? <CourtyardLight unlocking={unlocking} onDoorOpened={onDoorOpened} /> : <GalleryLight />}
    {frames.map((placement) => <ExhibitFrame key={placement.exhibit.id} name={placement.exhibit.id} placement={placement} onInspect={() => inspectTarget(placement.exhibit)}
      enabled={canClickFrame} />)}
    {nearbyWingFrames.map((placement) => <ExhibitFrame key={placement.exhibit.id} name={placement.exhibit.id} placement={placement} onInspect={() => inspectTarget(placement.exhibit)}
      enabled={canClickFrame} size={placement.featured ? 1.49 : 1.32} lit={placement.wingRoom === Math.max(0, spotlitRoom)} />)}
  </>;
}

export default function Museum(props: Props) {
  const { visible, room, onOpen, onOpenAtriumFrame } = props;
  const map = useRef<MapHandle>(null);
  const annex = useMemo(()=>props.wingRooms.filter(r=>r.index>0).map(r=>r.index),[props.wingRooms]);
  const [expanded,setExpanded] = useState(false);
  const active = props.active && !expanded;
  const input = useRef<WalkInput>({ ...createInput(), lastDrag: -Infinity });
  const target = useRef<InspectTarget | undefined>(undefined);
  const exhibitTap = useRef<{ pointer: number; x: number; y: number; target: InspectTarget } | undefined>(undefined);
  const [targeted, setFocused] = useState<InspectTarget>();
  const [locked, setLocked] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const invalidateRef = useRef<() => void>(undefined);
  const requestFrame = useCallback(() => invalidateRef.current?.(), []);
  const maxDpr = window.matchMedia('(pointer: coarse)').matches ? 1.15 : 1.45;
  const setTarget = useCallback((next?: InspectTarget) => {
    target.current = next;
    setFocused(next);
  }, []);
  const inspectTarget = useCallback((next: InspectTarget) => {
    if (typeof next === 'number') onOpenAtriumFrame?.(next);
    else onOpen(next);
  }, [onOpen, onOpenAtriumFrame]);
  const atriumSlot = typeof targeted === 'number' ? targeted
    : props.wingRooms.find(({ index }) => index === 0)?.exhibits.find(({ id }) => id === targeted?.id)?.slotIndex;
  // Remove the old inspect button before the frame dialog tries to restore focus.
  const focused = props.atriumFrames?.some(({ slotIndex, style }) => slotIndex === atriumSlot && style === null) ? undefined : targeted;
  const emptyFrame = typeof focused === 'number';
  const showsPhoto = typeof focused === 'object' && focused.published;

  useEffect(() => {
    const changed = () => setLocked(document.pointerLockElement === viewport.current?.querySelector('canvas'));
    document.addEventListener('pointerlockchange', changed);
    return () => document.removeEventListener('pointerlockchange', changed);
  }, []);

  const mouseLook = () => {
    if (!active || performance.now() - input.current.lastDrag < 250 || !window.matchMedia('(any-pointer: fine)').matches) return;
    const canvas = viewport.current?.querySelector('canvas');
    if (canvas && document.pointerLockElement !== canvas) requestMouseLook(canvas);
  };

  return <div className="museum-world">
    <div className="viewport" ref={viewport} onContextMenu={(event) => event.preventDefault()} data-room={room}>
      <Canvas shadows="percentage" dpr={[1, maxDpr]} camera={{ fov: WALKTHROUGH_FOV, near: 0.075, far: 120 }} frameloop="demand"
        gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: ACESFilmicToneMapping, toneMappingExposure: 1.04 }}
        onCreated={({ gl, invalidate }) => {
          gl.shadowMap.autoUpdate = false;
          invalidateRef.current = invalidate;
        }}
        onPointerMissed={(event) => { if ((event as PointerEvent).pointerType !== 'touch') mouseLook(); }} fallback="This browser does not support a canvas.">
        <Suspense fallback={null}>
          <LoadedRoom key={room} {...props} active={active} map={map} input={input} target={target} setTarget={setTarget}
            inspectTarget={inspectTarget} canManageFrames={Boolean(onOpenAtriumFrame)} />
        </Suspense>
      </Canvas>
    </div>
    {room === 'gallery' && <MapGuide handle={map} onAddWallFrame={props.onAddWallFrame} visible={props.active} rooms={props.galleries}
      annex={annex} onExpand={setExpanded} />}
    <TouchControls input={input} active={active} requestFrame={requestFrame} />
    {active && <>
      <div className={`reticle${focused !== undefined ? ' reticle--active' : ''}`} aria-hidden="true" />
      <aside className="movement-hints" aria-label="Walking controls">
        <span className="movement-key"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Walk</span>
        {locked ? <span><kbd>Esc</kbd> Release mouse</span> : <button className="mouse-look" onClick={mouseLook}>Click to look around</button>}
      </aside>
      <p className="touch-hint">Drag to look around</p>
    </>}
    {focused !== undefined && <button className="button button--glass inspect-button" hidden={!active && !visible}
      onClick={() => { if (active) inspectTarget(focused); }}
      onPointerDown={(event) => {
        if (event.pointerType === 'touch' && active) {
          exhibitTap.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, target: focused };
        }
      }}
      onPointerCancel={() => { exhibitTap.current = undefined; }}
      onPointerUp={(event) => {
        const press = exhibitTap.current;
        if (press?.pointer !== event.pointerId) return;
        exhibitTap.current = undefined;
        if (!active || press.target !== focused || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) return;
        // Some browsers suppress the synthesized click immediately after a camera swipe.
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) return;
        inspectTarget(focused);
      }}>
      {locked && <kbd aria-hidden="true">E</kbd>}<Icon name={emptyFrame || showsPhoto ? 'collection' : 'letter'} />
      <span className="inspect-copy">
        <span className="inspect-action">{emptyFrame ? 'Manage frame' : showsPhoto ? 'View photograph' : focused.id === props.manifest?.finale.exhibitId ? 'Read the letter' : 'Manage frame'}</span>
        <span>{emptyFrame ? frameName(focused) : focused.title}</span>
      </span>
      <Icon name="arrow" />
    </button>}
  </div>;
}
