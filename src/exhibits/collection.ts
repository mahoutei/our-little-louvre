import { MAX_FRAMES_PER_ALLEY } from '../../shared/config';
import type { AtriumFrame, Collection, Role, WingAlley, WingExhibit } from '../../shared/types';
import { exhibitImageUrl, parseManifest } from './manifest';

export const wingRoomLabel = (index: number) => index === 0 ? 'Atrium' : `Room ${index + 1}`;

const record = (value: unknown, field = 'record'): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Expected ${field}.`);
  return value as Record<string, unknown>;
};

const text = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing ${field}.`);
  return value.trim();
};

const optionalText = (value: unknown, field: string): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  return text(value, field);
};

const optionalDimension = (value: unknown, field: string): number | undefined => {
  if (value === undefined || value === null) return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 20_000) throw new Error(`Invalid ${field}.`);
  return number;
};

function wingExhibit(value: unknown, alleyIndex: number, seen: Set<string>): WingExhibit {
  const item = record(value, 'wing exhibit');
  const id = text(item.id, 'exhibit ID');
  if (seen.has(id)) throw new Error('Duplicate exhibit ID.');
  seen.add(id);
  if (item.origin !== 'WING') throw new Error('The New Wing contains a non-wing exhibit.');
  if (typeof item.published !== 'boolean') throw new Error('Missing exhibit visibility.');
  const slotIndex = Number(item.slotIndex);
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= MAX_FRAMES_PER_ALLEY) throw new Error('Invalid frame slot.');
  if (Number(item.alleyIndex) !== alleyIndex) throw new Error('The exhibit is in the wrong alley.');
  return {
    id,
    slug: text(item.slug, 'slug'),
    origin: 'WING',
    title: text(item.title, 'title'),
    caption: text(item.caption, 'caption'),
    alt: text(item.alt, 'alt text'),
    thumbnailUrl: exhibitImageUrl(item.thumbnailUrl, 'thumbnail', true),
    imageUrl: exhibitImageUrl(item.imageUrl, 'image URL', true),
    published: item.published,
    ...(item.empty===true && {empty:true}),
    alleyIndex,
    slotIndex,
    ...(optionalText(item.dateLabel, 'date') ? { dateLabel: optionalText(item.dateLabel, 'date') } : {}),
    ...(optionalDimension(item.width, 'width') ? { width: optionalDimension(item.width, 'width') } : {}),
    ...(optionalDimension(item.height, 'height') ? { height: optionalDimension(item.height, 'height') } : {}),
    ...(item.updatedAt ? { updatedAt: text(item.updatedAt, 'version') } : {}),
    ...(optionalText(item.authorName, 'author') ? { authorName: optionalText(item.authorName, 'author') } : {}),
  };
}

export function parseCollection(data: unknown): Collection {
  const root = record(data, 'collection');
  const museum = record(root.museum, 'museum');
  const member = record(root.member, 'member');
  const manifest = parseManifest(root.manifest, 'private');
  const atriumFrames = root.atriumFrames === undefined ? undefined : parseAtriumFrames(root.atriumFrames);

  const role = member.role === 'OWNER' || member.role === 'PARTNER' ? (member.role as Role) : undefined;
  if (!role) throw new Error('Invalid member role.');

  const wing = record(root.wing, 'wing');
  const capacity = Number(wing.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_FRAMES_PER_ALLEY) throw new Error('Invalid alley capacity.');
  if (!Array.isArray(wing.alleys)) throw new Error('Missing New Wing alleys.');

  const seen = new Set(manifest.exhibits.map(({ id }) => id));
  const indexes = new Set<number>();
  const alleys: WingAlley[] = [];
  for (const value of wing.alleys) {
    const alley = record(value, 'alley');
    const index = Number(alley.index);
    if (!Number.isInteger(index) || index < 0) throw new Error('Invalid alley number.');
    if (indexes.has(index)) throw new Error('Duplicate alley number.');
    indexes.add(index);
    if (!Array.isArray(alley.exhibits)) throw new Error('Missing alley exhibits.');
    const remaining = Number(alley.remaining);
    const frameLimit = index === 0 && atriumFrames ? MAX_FRAMES_PER_ALLEY : capacity;
    if (!Number.isInteger(remaining) || remaining < 0 || remaining > frameLimit) {
      throw new Error('Invalid free frame count.');
    }
    const exhibits = alley.exhibits.map((exhibit) => wingExhibit(exhibit, index, seen));
    if (new Set(exhibits.map(({ slotIndex }) => slotIndex)).size !== exhibits.length) {
      throw new Error('Two exhibits share a frame.');
    }
    alleys.push({ index, remaining, exhibits, ...(alley.name && typeof alley.name === 'string' ? { name: alley.name } : {}) });
  }
  alleys.sort((a, b) => a.index - b.index);

  const total = Number(wing.total);
  const counted = alleys.reduce((sum, alley) => sum + alley.exhibits.filter(e=>!e.empty).length, 0);
  if (!Number.isInteger(total) || total !== counted) throw new Error('The New Wing count does not match its frames.');

  return {
    ...(Array.isArray(root.galleries) && { galleries: root.galleries.map(value => {
      const room = record(value);
      if (!Number.isInteger(room.index) || !Number.isInteger(room.theme)) throw new Error('Invalid gallery.');
      return { index: Number(room.index), theme: Number(room.theme), name: text(room.name,'gallery name') };
    }) }),
    museum: { name: text(museum.name, 'museum name') },
    member: {
      id: text(member.id, 'member ID'),
      name: text(member.name, 'member name'),
      email: text(member.email, 'member email'),
      role,
    },
    manifest,
    wing: { capacity, alleys, total },
    ...(atriumFrames && { atriumFrames }),
  };
}

function parseAtriumFrames(value: unknown): AtriumFrame[] {
  if (!Array.isArray(value) || value.length !== MAX_FRAMES_PER_ALLEY) throw new Error('Invalid Atrium frames.');
  const frames = value.map((entry): AtriumFrame => {
    const { slotIndex, style, occupied } = record(entry, 'Atrium frame');
    if (typeof slotIndex !== 'number' || !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= MAX_FRAMES_PER_ALLEY
      || (style !== null && style !== 'bronze' && style !== 'limestone') || typeof occupied !== 'boolean') {
      throw new Error('Invalid Atrium frame.');
    }
    return { slotIndex, style, occupied };
  });
  if (new Set(frames.map(({ slotIndex }) => slotIndex)).size !== frames.length) throw new Error('Duplicate Atrium frame.');
  return frames.sort((a, b) => a.slotIndex - b.slotIndex);
}
