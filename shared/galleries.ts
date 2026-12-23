import { wallMounts } from './wallFrames.js';

export type GalleryRoom = { index: number; name: string; theme: number };

// Positive indexes are rooms beyond the salon. Zero is reserved for the fountain.
export const fixedRooms: GalleryRoom[] = [
  { index: -4, name: 'How We Began', theme: -4 },
  { index: -3, name: 'Around the World', theme: -3 },
  { index: 0, name: 'The Heart of Us', theme: 0 },
  { index: -2, name: 'Little Things', theme: -2 },
  { index: -1, name: 'Our Milestones', theme: -1 },
  { index: -5, name: 'The Letter', theme: -5 },
];

export function areaForAnchor(anchor: string) {
  const extra=wallMounts.find(m=>m.anchor===anchor);
  if (extra) return extra.area;
  if (anchor === 'EXHIBIT_FINALE') return -5;
  const n = Number(anchor.split('_')[1]);
  if ([1,7].includes(n)) return -3;
  if ([6,8,10,12].includes(n)) return -2;
  return n <= 4 ? -4 : -1;
}

export function planRooms(saved: GalleryRoom[], existing: number[]) {
  const rooms = new Map(fixedRooms.map(room => [room.index, room]));
  for (const index of existing) if (index > 0) rooms.set(index, { index, name: 'Gallery ' + index, theme: index });
  for (const room of saved) rooms.set(room.index, room);
  return [...rooms.values()].sort((a,b) => Math.max(0,a.index) - Math.max(0,b.index));
}

export function nextRoom(rooms: GalleryRoom[], max: number) {
  const index = Math.max(0, ...rooms.map(room => room.index)) + 1;
  return index < max ? index : null;
}
