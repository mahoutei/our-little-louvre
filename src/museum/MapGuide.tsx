import { useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { fixedRooms, type GalleryRoom } from '../../shared/galleries';
import { areaAt, routeTo } from './guide';
import { gallery, hall, garden, type Pose } from './layout';
import { alleyCenterZ, alleyStartZ, WING } from './wingLayout';
import './map.css';

export type MapHandle = { update: (pose: Pose) => void };

export function MapGuide({ handle, rooms = fixedRooms, annex, visible, onExpand, onAddWallFrame }: {
  onAddWallFrame?: (index:number)=>Promise<void>;
  handle: Ref<MapHandle>; rooms?: GalleryRoom[]; annex: number[]; visible: boolean;
  onExpand: (open: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pose,setPose] = useState(gallery.spawn);
  const [target,setTarget] = useState<number>();
  const [visited,setVisited] = useState<number[]>([-4]);
  const [adding,setAdding]=useState(false);
  const [feedback,setFeedback]=useState('');
  async function addFrame() {
    if (!onAddWallFrame || adding) return;
    setAdding(true);
    setFeedback('');
    try {
      await onAddWallFrame(current);
      setFeedback('Frame added. Select the empty frame to add a photo or take it down.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not add a frame. Try again.');
    } finally {
      setAdding(false);
    }
  }
  const [expanded,setExpanded] = useState(false);
  const current = areaAt(pose,annex);
  const name = (id:number) => rooms.find(r=>r.index===id)?.name;
  const route = useMemo(()=>target === undefined ? null : routeTo(target,annex),[target,annex]);
  const goal = route?.(pose);
  const since = useRef(0);
  useImperativeHandle(handle,()=>({update(p) {
    const now = performance.now();
    if (now - since.current < 65 && areaAt(p,annex) === current) return;
    since.current = now;
    const next = areaAt(p,annex);
    if (!visited.includes(next)) setVisited(prev=>[...prev,next]);
    if (next === target) setTarget(undefined);
    setPose({...p});
  }}));
  const width = annex.length ? hall.halfWidth - alleyStartZ(annex.length-1) + WING.alleyDepth + 14 : 26;
  const pan = Math.max(-13,Math.min(pose.x-14,width-41));
  function plan(full:boolean) {
    const fill = (id:number) => current===id ? '#b18648' : visited.includes(id) ? '#63533d' : '#283439';
    const half = hall.halfWidth;
    return <svg aria-hidden="true" viewBox={full ? '-13 -31 '+width+' 40' : pan+' -31 30 40'}
      style={full ? {width:width*6.5,minWidth:'100%',height:260} : undefined}>
      <g stroke="#d8b982" strokeWidth=".26" strokeLinejoin="round">
        <path fill={fill(-4)} d="M-5.3 7V-3H5.3V7Z"/>
        <path fill={fill(-1)} d="M-5.3 -3V-23H5.3V-19H-3V-3Z"/>
        <path fill={fill(0)} d="M-3 -3V-19H5.3V-3Z"/>
        <path fill={fill(-5)} d="M-2 -23V-29H2V-23Z"/>
        {hall.wings.map(({side,outerX,doorZ,nearZ,farZ},i)=><g key={side}>
          <rect x={side<0?-outerX:half} y={farZ} width={outerX-half} height={nearZ-farZ} fill={fill(i-3)}/>
          {doorZ.map(z=><path key={z} d={'M'+(side*half-0.6)+' '+z+'h1.2'} stroke="#ffe9b6" strokeWidth="1.7"/>)}
        </g>)}
        {annex.map((id,i)=><g key={id}>
          <rect x={half-alleyStartZ(i)} y={hall.salon.z-WING.roomHalfWidth} width={WING.alleyDepth} height={WING.roomHalfWidth*2} fill={fill(id)}/>
          <path d={'M'+(half-alleyStartZ(i))+' '+(hall.salon.z+(i?WING.passageCenter:0))+'h-2.4'} strokeWidth="1.3"/>
        </g>)}
        <circle cx="0" cy={garden.basin.z} r="2" fill="#577f82"/>
        {garden.standRows.map(z=><path key={z} d={'M-2.6 '+z+'h.6m4 0h.6'} strokeWidth=".8"/>)}
      </g>
      {full && rooms.map(({index},i)=>{
        const [x,y] = index>0 ? [half-alleyCenterZ(annex.indexOf(index)),hall.salon.z] :
          ({'-4':[0,1],'-3':[-8,-3],'0':[0,-6],'-2':[8,-13],'-1':[-3.6,-21],'-5':[0,-26]} as Record<string,number[]>)[index];
        return <text key={index} x={x} y={y+.8} textAnchor="middle" fontSize="2.5" fill="#fff1d3">{i+1}</text>;
      })}
      {goal && <path d={'M'+pose.x+' '+pose.z+'L'+goal.x+' '+goal.z} stroke="#ffdf8c" strokeWidth=".45" strokeDasharray=".7 .55"/>}
      <g transform={'translate('+pose.x+' '+pose.z+') rotate('+(-pose.yaw*180/Math.PI)+')'}>
        <path d="M0 -2.3L1.45 1.5 0 .9 -1.45 1.5Z" fill="#fff6d9" stroke="#23190c" strokeWidth=".38"/>
      </g>
    </svg>;
  }
  function choose(index?:number) {
    setTarget(index===current ? undefined : index);
    dialog.current?.close();
  }
  return <>
    <button type="button" className="visit-map" hidden={!visible} aria-label={'Open museum map · '+name(current)}
      onClick={()=>{setFeedback('');setExpanded(true);onExpand(true);dialog.current?.showModal();}}>
      {plan(false)}
      <span>{name(current)}</span>
      {goal && target!==undefined && <strong><b style={{transform:'rotate('+(Math.atan2(goal.x-pose.x,pose.z-goal.z)+pose.yaw)+'rad)'}}>↑</b> {name(target)}</strong>}
    </button>
    <dialog ref={dialog} className="map-book" aria-label="Museum map" onClose={()=>{setExpanded(false);onExpand(false);}}>
      <header><h2>Museum map</h2><button type="button" onClick={()=>dialog.current?.close()}>Close</button></header>
      {onAddWallFrame && current!==0 && current!==-5 && <>
        <button type="button" disabled={adding} onClick={addFrame}>
          <b>{adding?'Adding…':'+ Add wall frame'}</b> in {name(current)}
        </button>
        <p role="status">{feedback || 'Frames are spaced automatically. Select an empty frame in the room to remove it.'}</p>
      </>}
      {expanded && <div className="map-scroll" ref={el=>{if(el) el.scrollLeft=(pose.x+13)*6.5-el.clientWidth/2;}}>{plan(true)}</div>}
      <p>Choose a gallery to follow its arrow.</p>
      {target!==undefined && <button type="button" onClick={()=>choose()}>Stop guiding to {name(target)}</button>}
      {rooms.map(({index,name},i)=><button type="button" key={index} aria-current={current===index?'location':undefined} onClick={()=>choose(index)}>
        <b>{i+1}</b>{name}<small>{current===index?'You are here':target===index?'Guiding':visited.includes(index)?'Visited':'Explore'}</small>
      </button>)}
    </dialog>
  </>;
}
