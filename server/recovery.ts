import { randomUUID } from 'node:crypto';
import type { Exhibit, Prisma, RemovedPhoto } from '@prisma/client';
import type { RestoreTarget } from '../shared/types.js';
import { highestAlley, occupiedSet } from '../shared/slots.js';
import { env } from './env.js';
import { ApiError } from './http.js';
import { prisma } from './prisma.js';
import { atriumFrameViews, isPrivatePhotoPath, signedUrls } from './serialize.js';

type Tx = Prisma.TransactionClient;

export function requireVersion(existing: Exhibit, version: unknown) {
  if (existing.updatedAt.toISOString() !== version) {
    throw new ApiError(409, 'This photograph changed. Reload to see the latest version before editing it again.');
  }
}

export function photoFields(photo: Exhibit | RemovedPhoto) {
  const { title, caption, alt, dateLabel, imagePath, thumbPath, width, height, authorId } = photo;
  return { title, caption, alt, dateLabel, imagePath, thumbPath, width, height, authorId };
}

export async function archivePhoto(tx: Tx, exhibit: Exhibit) {
  if (!exhibit.imagePath) return;
  const { id, origin, published, sortOrder, alleyIndex, slotIndex } = exhibit;
  await tx.removedPhoto.create({ data: {
    ...photoFields(exhibit), originalId: id, origin, published, sortOrder, alleyIndex, slotIndex,
    expiresAt: new Date(Date.now() + 30 * 86400000),
  } });
}

function original(id: string, order: number) {
  return { id: 'original:' + id, label: 'Original frame ' + (order + 1) };
}

function wing(alley: number, slot: number) {
  const room = alley === 0 ? 'Atrium' : 'Room ' + (alley + 1);
  return { id: `wing:${alley}:${slot}`, label: `${room} · Frame ${slot + 1}` };
}

function previousFrame(photo: RemovedPhoto) {
  return photo.origin === 'ORIGINAL' ? original(photo.originalId, photo.sortOrder)
    : wing(photo.alleyIndex!, photo.slotIndex!);
}

async function availableFrames(tx: Tx) {
  const targets: RestoreTarget[] = [];
  const originals = await tx.exhibit.findMany({ where: { origin: 'ORIGINAL' }, orderBy: { sortOrder: 'asc' } });
  for (const row of originals) {
    if (!row.imagePath) targets.push(original(row.id, row.sortOrder));
  }
  const rows = await tx.exhibit.findMany({ where: { origin: 'WING' }, select: { alleyIndex: true, slotIndex: true, imagePath:true } });
  for (const frame of atriumFrameViews(rows, await tx.atriumFrame.findMany())) {
    if (frame.style && !frame.occupied) targets.push(wing(0, frame.slotIndex));
  }
  const occupied = occupiedSet(rows.filter(r=>r.imagePath!==''));
  const removed = await tx.removedPhoto.findMany({
    where: { expiresAt: { gt: new Date() }, origin: 'WING' }, select: { alleyIndex: true, slotIndex: true },
  });
  const last = Math.max(0, highestAlley(rows), highestAlley(removed));
  for (let alley = 1; alley <= Math.min(last, env.maxAlleys - 1); alley++) {
    for (let slot = 0; slot < env.alleyCapacity; slot++) {
      if (!occupied.has(`${alley}:${slot}`)) targets.push(wing(alley, slot));
    }
  }
  if (!targets.length && last + 1 < env.maxAlleys) targets.push(wing(Math.max(1, last + 1), 0));
  return targets;
}

export async function removedList() {
  const rows = await prisma.removedPhoto.findMany({
    where: { expiresAt: { gt: new Date() } }, orderBy: { expiresAt: 'desc' },
  });
  const targets = await availableFrames(prisma);
  const urls = await signedUrls(rows.map(row => row.thumbPath).filter(isPrivatePhotoPath));
  const photos = rows.map(row => {
    const frame = previousFrame(row);
    return {
      id: row.id, published: row.published, title: row.title, expiresAt: row.expiresAt.toISOString(),
      originalTarget: frame.id, originalLabel: frame.label,
      thumbnailUrl: isPrivatePhotoPath(row.thumbPath) ? urls.get(row.thumbPath) ?? '/museum-placeholder.svg' : row.thumbPath,
    };
  });
  return { photos, targets };
}

export async function restorePhoto(tx: Tx, id: string, target: unknown) {
  const photo = await tx.removedPhoto.findUnique({ where: { id } });
  if (!photo || photo.expiresAt.getTime() <= Date.now()) throw new ApiError(410, 'This photograph is no longer available.');
  const targets = await availableFrames(tx);
  const frame = targets.find(item => item.id === target);
  if (!frame) throw new ApiError(409, 'That frame is unavailable. Choose an empty frame.');
  const [kind, room, slot] = frame.id.split(':');
  if (kind === 'original') {
    await tx.exhibit.update({ where: { id: room }, data: { ...photoFields(photo), published: true } });
  } else {
    const position={alleyIndex:Number(room),slotIndex:Number(slot)};
    const vacant=await tx.exhibit.findUnique({where:{alleyIndex_slotIndex:position}});
    const data={...photoFields(photo),published:photo.published};
    if (vacant?.imagePath) throw new ApiError(409,'That frame has been filled.');
    if (vacant) await tx.exhibit.update({where:{id:vacant.id},data});
    else await tx.exhibit.create({data:{...data,slug:'wing-'+randomUUID(),origin:'WING',...position}});
  }
  await tx.removedPhoto.delete({ where: { id } });
}
