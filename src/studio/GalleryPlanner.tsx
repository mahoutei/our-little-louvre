import { useState } from 'react';
import { nextWallMount } from '../../shared/wallFrames';
import { areaForAnchor, type GalleryRoom } from '../../shared/galleries';
import type { Collection, ExhibitBase } from '../../shared/types';
import { api } from '../api/client';
import { parseCollection } from '../exhibits/collection';

type Frame = { key: string; label: string; photo?: ExhibitBase };
function framesFor(collection: Collection, room: GalleryRoom): Frame[] {
  const {index} = room;
  if (index<0) return collection.manifest.exhibits.filter(e=>areaForAnchor(e.anchor)===index)
    .map((photo,i)=>({key:'original:'+photo.id,label:'Frame '+(i+1),photo}));
  const photos = collection.wing.alleys.find(a=>a.index===index)?.exhibits;
  return Array.from({length:index===0 ? 6 : collection.wing.capacity},(_,slot)=>({
    key:'wing:'+index+':'+slot, label:'Frame '+(slot+1), photo:photos?.find(p=>p.slotIndex===slot),
  })).filter((_,slot)=>index!==0 || collection.atriumFrames?.[slot]?.style!==null);
}

export function GalleryPlanner({collection,token,apply,busy,setBusy,fill}:{
  collection:Collection; token:()=>Promise<string|null>; apply:(c:Collection)=>void;
  fill:(frame:ExhibitBase)=>void; busy:boolean; setBusy:(id?:string)=>void;
}) {
  const rooms=collection.galleries!;
  const [selected,select]=useState(-4);
  const [moving,move]=useState<ExhibitBase>();
  const [destination,setDestination]=useState(0);
  const [target,setTarget]=useState('');
  const [message,notify]=useState('');
  const room=rooms.find(r=>r.index===selected) ?? rooms[0];
  const frames=framesFor(collection,room);
  const canAdd = room.index>0 ? frames.some(f=>!f.photo) :
    Boolean(nextWallMount(room.index,collection.manifest.exhibits.map(e=>e.anchor)));
  const choices=framesFor(collection,rooms.find(r=>r.index===destination) ?? room).filter(f=>!f.photo || f.photo.id!==moving?.id);
  const chosen=choices.find(f=>f.key===target);
  const occupied=chosen?.photo?.published;
  async function save(body:Record<string,unknown>,action:'move'|'edit'|'frames',success:string) {
    setBusy('gallery');
    notify('');
    try {
      const key=await token();
      if(!key) throw new Error('Sign in again to edit the map.');
      const result=parseCollection((await api.gallery(key,action,body)).collection);
      apply(result);
      if(action==='move') select(destination);
      else if(body.index===undefined) select(result.galleries!.at(-1)!.index);
      move(undefined);
      notify(success);
    } catch(error) { notify(error instanceof Error ? error.message : 'Could not save this change.'); }
    finally {setBusy();}
  }
  const options=rooms.map(r=><option key={r.index} value={r.index}>{r.name}</option>);
  return <section className="studio-panel gallery-planner" aria-labelledby="planner-heading">
    <p className="eyebrow">Museum floor plan</p>
    <h2 id="planner-heading">Arrange the galleries</h2>
    <p>Choose a room to rename it or rearrange its photographs. The letter stays in its alcove.</p>
    <fieldset disabled={busy}>
      <label>Gallery<select value={room.index} onChange={e=>{select(+e.target.value);move(undefined);notify('');}}>{options}</select></label>
      <details key={room.index+room.name}><summary>Rename or expand</summary>
        <form onSubmit={e=>{e.preventDefault();void save({index:room.index,name:new FormData(e.currentTarget).get('name')},'edit','Gallery renamed.');}}>
          <input name="name" aria-label="Gallery name" defaultValue={room.name} required maxLength={40}/>
          <button className="button button--outline">Rename</button>
        </form>
        <form onSubmit={e=>{
          e.preventDefault();
          const data=new FormData(e.currentTarget);
          void save({name:data.get('name'),theme:data.get('extend') ? room.index : undefined},'edit','Room added beyond the right-hand doorway near the letter.');
        }}>
          <p>Add a walkable room with {collection.wing.capacity} places at the end of the gallery passage.</p>
          <input name="name" aria-label="New room name" placeholder="Paris in spring" required maxLength={40}/>
          {room.index!==0 && room.index!==-5 && <label><input type="checkbox" name="extend"/> Continue the theme of {room.name}</label>}
          <button className="button button--gold">Add room</button>
        </form>
      </details>
      {room.index!==0 && room.index!==-5 && !moving && <div>
        {canAdd ? <>
          <button className="button button--outline" type="button"
            onClick={()=>void save({index:room.index},'frames','Frame added. Select the empty frame to add a photo.')}>Add wall frame</button>
          <p>Spacing is automatic. Existing frames stay in place.</p>
        </> : <p>This gallery has no more wall space. Expand it to add a room.</p>}
      </div>}
      <div className="frame-order">{frames.map(({key,label,photo})=><button type="button" key={key} disabled={!photo?.published && !photo?.empty}
        aria-pressed={!!moving && moving.id===photo?.id} onClick={()=>{if(photo?.empty){fill(photo);return;}move(photo);setDestination(room.index);setTarget('');notify('');}}>
        {photo?.published && <img src={photo.thumbnailUrl} alt="" loading="lazy"/>}
        <span>{label}<br/>{photo?.published?photo.title:photo?.empty?'Add photo':photo?.origin==='WING'?'Hidden':room.index>0?'Available space':'Empty'}</span>
      </button>)}</div>
      {!frames.length && <p>Enable a frame in Atrium frames to hang a favorite here.</p>}
      {!moving && frames.some(f=>f.photo?.published) && <p>Select a photograph to move it or swap its place.</p>}
      {moving && <div className="frame-move">
        <h3>Move “{moving.title}”</h3>
        <label>To gallery<select value={destination} onChange={e=>{setDestination(+e.target.value);setTarget('');}}>{options}</select></label>
        <label>To frame<select value={target} onChange={e=>setTarget(e.target.value)}>
          <option value="">Choose a frame</option>
          {choices.map(f=><option key={f.key} disabled={f.photo?.origin==='WING' && !f.photo.published && !f.photo.empty} value={f.key}>{f.label} · {f.photo?.published?f.photo.title:f.photo?.empty?'Empty':f.photo?.origin==='WING'?'Hidden':'Empty'}</option>)}
        </select></label>
        {occupied && <p>“{chosen.photo?.title}” will take its place. Both stories move with their photos.</p>}
        <button className="button button--gold" type="button" disabled={!chosen} onClick={()=>void save({id:moving.id,updatedAt:moving.updatedAt,target,targetVersion:chosen?.photo?.updatedAt},'move',occupied?'Photographs swapped.':'Photograph moved.')}>{occupied?'Swap photos':'Move photo'}</button>
        <button type="button" className="button button--outline" onClick={()=>move(undefined)}>Cancel</button>
      </div>}
    </fieldset>
    {message && <p role="status">{message}</p>}
  </section>;
}
