import { randomUUID } from 'node:crypto';
import type { Exhibit, Prisma } from '@prisma/client';
import { areaForAnchor, nextRoom, planRooms, type GalleryRoom } from '../shared/galleries.js';
import { nextWallMount } from '../shared/wallFrames.js';
import { env } from './env.js';
import { ApiError } from './http.js';
import { photoFields, requireVersion } from './recovery.js';

type Tx = Prisma.TransactionClient;
type Body = Record<string,unknown>;

async function layout(tx: Tx, rows: Exhibit[]) {
  return planRooms(await tx.galleryRoom.findMany(), rows.map(r => r.alleyIndex ?? 0));
}

function addIndex(rooms: GalleryRoom[]) {
  const index = nextRoom(rooms, env.maxAlleys);
  if (!index) throw new ApiError(409,'All expansion rooms are in use.');
  return index;
}

export async function editRoom(tx: Tx, body: Body) {
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g,' ') : '';
  if (!name || name.length > 40) throw new ApiError(400,'Choose a name of 1–40 characters.');
  const rooms = await layout(tx, await tx.exhibit.findMany({where:{origin:'WING'}}));
  const current = rooms.find(r => r.index === body.index);
  if (body.index !== undefined && !current) throw new ApiError(400,'Choose an existing gallery.');
  if (rooms.some(r => r !== current && r.name.toLowerCase() === name.toLowerCase())) throw new ApiError(409,'This name is already on the map.');
  const index = current?.index ?? addIndex(rooms);
  const parent = rooms.find(r => r.index === body.theme);
  if (body.theme !== undefined && (!parent || parent.index === 0 || parent.index === -5)) throw new ApiError(400,'Choose an expandable theme.');
  const theme = current?.theme ?? parent?.theme ?? index;
  await tx.galleryRoom.upsert({ where:{index}, create:{index,name,theme}, update:{name} });
}

export const emptyFrame = {
  title:'Empty frame', caption:'Add a photograph here.', alt:'Empty frame',
  dateLabel:null, imagePath:'', thumbPath:'', published:false, width:null, height:null, authorId:null,
};

export async function addWallFrame(tx: Tx, body: Body) {
  const rows = await tx.exhibit.findMany();
  const room = (await layout(tx,rows)).find(r=>r.index===body.index);
  if (!room || room.index===0 || room.index===-5) throw new ApiError(400,'Choose a gallery wall.');
  const data = {...emptyFrame,slug:'frame-'+randomUUID()};
  if (room.index<0) {
    const mount=nextWallMount(room.index,rows.map(r=>r.anchor));
    if (!mount) throw new ApiError(409,'No clear wall space remains. Add a room to continue this gallery.');
    const sortOrder=Math.max(0,...rows.map(r=>r.sortOrder))+1;
    await tx.exhibit.create({data:{...data,origin:'ORIGINAL',anchor:mount.anchor,sortOrder}});
    return;
  }
  const slots=rows.filter(r=>r.alleyIndex===room.index).map(r=>r.slotIndex);
  const slotIndex=Array.from({length:env.alleyCapacity},(_,i)=>i).find(i=>!slots.includes(i));
  if (slotIndex===undefined) throw new ApiError(409,'All wall spaces are mounted. Add another room.');
  await tx.exhibit.create({data:{...data,origin:'WING',alleyIndex:room.index,slotIndex}});
}

export async function gallerySlot(tx: Tx, requested: unknown) {
  const rows = await tx.exhibit.findMany({orderBy:{sortOrder:'asc'}});
  const rooms = await layout(tx,rows);
  const selected = rooms.find(r => r.index === requested);
  if (!selected || selected.index === -5 || selected.index === 0) throw new ApiError(400,'Choose a gallery or a fountain frame.');
  const candidates = [selected,...rooms.filter(r=>r.theme===selected.theme && r.index>0 && r!==selected)];
  for (const room of candidates) {
    if (room.index < 0) {
      const anchors = rows.filter(r=>r.anchor && areaForAnchor(r.anchor)===room.index);
      const slotIndex = anchors.findIndex(r=>!r.imagePath);
      if (slotIndex >= 0) return { originalId:anchors[slotIndex].id,alleyIndex:room.index,slotIndex,newAlley:false };
    } else {
      for (let slotIndex=0;slotIndex<env.alleyCapacity;slotIndex++) {
        if (!rows.some(r=>r.alleyIndex===room.index && r.slotIndex===slotIndex && r.imagePath))
          return {alleyIndex:room.index,slotIndex,newAlley:false};
      }
    }
  }
  const index = addIndex(rooms);
  const root = rooms.find(r=>r.index===selected.theme) ?? selected;
  const suffix = ' · ' + (rooms.filter(r=>r.theme===root.theme).length+1);
  let name = root.name.slice(0,40-suffix.length)+suffix;
  while (rooms.some(r=>r.name.toLowerCase()===name.toLowerCase())) name = 'Gallery '+index+' · '+randomUUID().slice(0,4);
  await tx.galleryRoom.create({data:{index,theme:root.theme,name}});
  return {alleyIndex:index,slotIndex:0,newAlley:true};
}

export async function movePhoto(tx: Tx, body: Body) {
  const rows = await tx.exhibit.findMany();
  const source = rows.find(r=>r.id===body.id);
  if (!source?.imagePath) throw new ApiError(409,'This photo has moved. Refresh the studio.');
  requireVersion(source,body.updatedAt);
  const destination = rows.find(r=>body.target===(r.origin==='ORIGINAL'?'original:'+r.id:'wing:'+r.alleyIndex+':'+r.slotIndex));
  const content = (r: Exhibit) => ({...photoFields(r),published:r.published});
  if (!source.published || (destination?.imagePath && !destination.published)) {
    throw new ApiError(409,'Make the hidden photograph visible before moving it.');
  }
  if (destination) {
    if (source===destination) throw new ApiError(400,'Choose another frame.');
    requireVersion(destination,body.targetVersion);
    await tx.exhibit.update({where:{id:destination.id},data:content(source)});
  } else {
    const match = typeof body.target==='string' && /^wing:(\d+):(\d+)$/.exec(body.target);
    if (!match || body.targetVersion || body.target !== 'wing:'+Number(match[1])+':'+Number(match[2])) throw new ApiError(409,'That frame changed. Refresh the studio.');
    const alleyIndex=Number(match[1]), slotIndex=Number(match[2]);
    if (alleyIndex===0) {
      const frames=await tx.atriumFrame.findMany();
      if (slotIndex>=6 || frames.some(f=>f.slotIndex===slotIndex && !f.style)) throw new ApiError(409,'Choose an active fountain frame.');
    } else if (slotIndex>=env.alleyCapacity || !(await layout(tx,rows)).some(r=>r.index===alleyIndex)) {
      throw new ApiError(400,'Choose a frame on the map.');
    }
    await tx.exhibit.create({data:{...content(source),slug:'wing-'+randomUUID(),origin:'WING',alleyIndex,slotIndex}});
  }
  if (destination?.imagePath) await tx.exhibit.update({where:{id:source.id},data:content(destination)});
  else if (source.alleyIndex===0) await tx.exhibit.delete({where:{id:source.id}});
  else await tx.exhibit.update({where:{id:source.id},data:emptyFrame});
}
