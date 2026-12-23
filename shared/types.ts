export type Role = 'OWNER' | 'PARTNER';
export type Origin = 'ORIGINAL' | 'WING';
export type AtriumFrameStyle = 'bronze' | 'limestone';

export type AtriumFrame = {
  slotIndex: number;
  style: AtriumFrameStyle | null;
  occupied: boolean;
};

export type RemovedPhoto = {
  published: boolean;
  id: string;
  title: string;
  thumbnailUrl: string;
  expiresAt: string;
  originalTarget: string;
  originalLabel: string;
};

export type RestoreTarget = { id: string; label: string };

export type ExhibitBase = {
  empty?: boolean;
  updatedAt?: string;
  id: string;
  slug: string;
  origin: Origin;
  title: string;
  caption: string;
  alt: string;
  dateLabel?: string;
  thumbnailUrl: string;
  imageUrl: string;
  width?: number;
  height?: number;
  published: boolean;
  authorName?: string;
};

export type Exhibit = ExhibitBase & {
  anchor: string;
};

export type WingExhibit = ExhibitBase & {
  alleyIndex: number;
  slotIndex: number;
};

export type Manifest = {
  exhibits: Exhibit[];
  finale: { exhibitId: string; letterTitle: string; letterParagraphs: string[] };
};

export type WingAlley = {
  name?: string;
  index: number;
  /** Active frames without a photograph. */
  remaining: number;
  exhibits: WingExhibit[];
};

export type Wing = {
  capacity: number;
  alleys: WingAlley[];
  total: number;
};

export type MemberView = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

export type SessionView = {
  member: MemberView;
  museum: { name: string };
  /** Present while the partner's side is deliberately held behind a cover page. */
  pause?: { message: string };
};

export type Collection = {
  galleries?: import('./galleries').GalleryRoom[];
  museum: { name: string };
  member: MemberView;
  manifest: Manifest;
  wing: Wing;
  atriumFrames?: AtriumFrame[];
};

export type ExhibitFields = {
  title: string;
  caption: string;
  alt: string;
  dateLabel?: string;
};

export type PhotoUpload = {
  imagePath: string;
  thumbPath: string;
  width?: number;
  height?: number;
};

export type NewExhibitInput = ExhibitFields & PhotoUpload & {
  galleryIndex?: number;
  atriumSlotIndex?: number;
};

export type ExhibitPatch = Partial<ExhibitFields> & {
  published?: boolean;
  updatedAt?: string;
  replacement?: PhotoUpload;
};

export type WingSlot = {
  alleyIndex: number;
  slotIndex: number;
  newAlley: boolean;
  remainingInAlley: number;
};

export type LetterView = {
  title: string;
  paragraphs: string[];
  updatedAt: string;
};

export type StudioStats = {
  originals: number;
  wing: number;
  published: number;
  alleys: number;
  capacity: number;
};

export type StudioData = {
  collection: Collection;
  letter: LetterView;
  stats: StudioStats;
};

export type ApiErrorBody = { error: string; fields?: Record<string, string> };
