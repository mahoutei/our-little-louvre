import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  member: {
    id: 'member-1',
    authId: 'auth-1',
    email: 'owner@example.com',
    name: 'Owner',
    role: 'OWNER',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  },
  paused: false,
  alleyCapacity: 6,
  getUser: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
  exhibitFindUnique: vi.fn(),
  exhibitFindMany: vi.fn(),
  exhibitCreate: vi.fn(),
  exhibitUpdate: vi.fn(),
  exhibitDelete: vi.fn(),
  atriumFrameFindMany: vi.fn(),
  atriumFrameUpsert: vi.fn(),
  letterFindFirst: vi.fn(),
  letterFindUnique: vi.fn(),
  letterUpdateMany: vi.fn(),
  letterUpdate: vi.fn(),
  letterCreate: vi.fn(),
  transaction: vi.fn(),
  executeRaw: vi.fn(),
  archive: vi.fn(),
  archived: vi.fn(),
  expired: vi.fn(),
  pending: vi.fn(),
  cleaned: vi.fn(),
  deletedSnapshot: vi.fn(),
  discardPaths: vi.fn(),
  findDiscardedPath: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
  createSignedUrls: vi.fn(),
  createSignedUploadUrl: vi.fn(),
}));

vi.mock('../../server/env', () => ({
  env: {
    databaseUrl: 'postgres://test',
    directUrl: 'postgres://test',
    supabaseUrl: 'https://test.supabase.co',
    supabasePublishableKey: 'test',
    supabaseSecretKey: 'test',
    ownerEmail: 'owner@example.com',
    partnerEmail: 'partner@example.com',
    ownerName: 'Owner',
    partnerName: 'Partner',
    get partnerPaused() { return state.paused; },
    partnerPausedMessage: 'Dean is cooking something',
    museumName: 'Our Little Louvre',
    get alleyCapacity() { return state.alleyCapacity; },
    maxAlleys: 24,
  },
  serverReady: () => true,
  guestListReady: () => true,
  isAllowedEmail: (email: string) => email === 'owner@example.com' || email === 'partner@example.com',
  roleFor: (email: string) => email === 'owner@example.com' ? 'OWNER' : 'PARTNER',
  nameFor: () => 'Member',
}));

vi.mock('../../server/prisma', () => ({
  prisma: {
    galleryRoom: { findMany: async () => [] },
    discardedUpload: { updateMany: state.cleaned },
    member: { findUnique: state.findUnique, upsert: state.upsert },
    exhibit: {
      findUnique: state.exhibitFindUnique,
      findMany: state.exhibitFindMany,
      create: state.exhibitCreate,
      update: state.exhibitUpdate,
      delete: state.exhibitDelete,
    },
    atriumFrame: { findMany: state.atriumFrameFindMany },
    letter: {
      findFirst: state.letterFindFirst,
      findUnique: state.letterFindUnique,
      updateMany: state.letterUpdateMany,
      update: state.letterUpdate,
      create: state.letterCreate,
    },
    $transaction: state.transaction,
  },
}));

vi.mock('../../server/supabase', () => ({
  supabaseAdmin: () => ({
    auth: { getUser: state.getUser },
    storage: {
      from: () => ({
        list: state.list,
        remove: state.remove,
        createSignedUrls: state.createSignedUrls,
        createSignedUploadUrl: state.createSignedUploadUrl,
      }),
    },
  }),
}));

import { app } from '../../server/app';
import vercelFunction from '../../api';

it('keeps the guest list private and sends only invited addresses a PKCE email', async () => {
  const send = vi.fn<typeof fetch>().mockRejectedValue(new Error('provider unavailable'));
  vi.stubGlobal('fetch', send);
  vi.stubEnv('VERCEL_ENV', 'production');
  const challenge = 'a'.repeat(43);
  try {
    expect((await app.request('/api/auth/allowed?email=owner@example.com')).status).toBe(404);
    for (const email of ['other@example.com', ' OWNER@example.com ']) {
      const response = await app.request('https://evil.example/api/auth/sign-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code_challenge: challenge, code_challenge_method: 's256', redirect_to: 'https://evil.example' }),
      });
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({});
      if (email === 'other@example.com') expect(send).not.toHaveBeenCalled();
    }
    expect(send).toHaveBeenCalledTimes(1);
    const [url, options] = send.mock.calls[0];
    expect(new URL(String(url)).searchParams.get('redirect_to')).toBe('https://meandmyhippo.vercel.app/auth/callback');
    expect(JSON.parse(String(options?.body))).toEqual({
      email: 'owner@example.com', code_challenge: challenge, code_challenge_method: 's256', create_user: true,
    });
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it.each(['meandmyhippo.vercel.app', 'our-little-louvre-staging-mahouteis-projects.vercel.app'])(
  'keeps preview sign-in on staging even with origin %s', async host => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', send);
    vi.stubEnv('VERCEL_ENV', 'preview');
    try {
      await app.request('https://' + host + '/api/auth/sign-in', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://' + host },
        body: JSON.stringify({ email: 'owner@example.com', code_challenge: 'a'.repeat(43), code_challenge_method: 's256' }),
      });
      expect(new URL(String(send.mock.calls[0][0])).searchParams.get('redirect_to')).toBe('https://our-little-louvre-staging-mahouteis-projects.vercel.app/auth/callback');
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  },
);

it('dispatches nested API requests through the Vercel Web handler', async () => {
  const response = await vercelFunction.fetch(
    new Request('https://museum.example/api/uploads/discard', { method: 'POST' }),
  );
  expect(response.status).toBe(401);
});

const auth = { Authorization: 'Bearer test-token' };
const json = (body: unknown, method = 'POST') => ({
  method,
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const base = '00000000-0000-0000-0000-000000000000';
const imagePath = `auth-1/${base}-full.webp`;
const thumbPath = `auth-1/${base}-thumb.webp`;
const newExhibit = { imagePath, thumbPath, title: 'A memory', caption: 'A day.', alt: 'Two cups' };
const version = state.member.updatedAt.toISOString();
const hungExhibit = {
  ...newExhibit,
  id: 'exhibit-1',
  slug: 'wing-exhibit-1',
  origin: 'WING',
  anchor: null,
  dateLabel: null,
  width: null,
  height: null,
  published: true,
  sortOrder: 0,
  alleyIndex: 0,
  slotIndex: 2,
  authorId: state.member.id,
  author: { name: state.member.name },
  createdAt: state.member.createdAt,
  updatedAt: state.member.updatedAt,
};
const originals = Array.from({ length: 8 }, (_, index) => ({
  ...hungExhibit,
  id: `original-${index}`,
  slug: `original-${index}`,
  origin: 'ORIGINAL',
  anchor: `EXHIBIT_${index}`,
  imagePath: `/original-${index}.webp`,
  thumbPath: `/original-${index}-thumb.webp`,
}));
const transactionClient = {
  galleryRoom: { findMany: async () => [], create: vi.fn(), upsert: vi.fn() },
  $executeRaw: state.executeRaw,
  exhibit: {
    findUnique: state.exhibitFindUnique,
    findMany: state.exhibitFindMany,
    create: state.exhibitCreate,
    update: state.exhibitUpdate,
    delete: state.exhibitDelete,
  },
  atriumFrame: { findMany: state.atriumFrameFindMany, upsert: state.atriumFrameUpsert },
  removedPhoto: { deleteMany: state.expired, create: state.archive, findMany: state.archived, findUnique: state.archived, delete: state.deletedSnapshot },
  discardedUpload: { findMany: state.pending, updateMany: vi.fn(), createMany: state.discardPaths, findFirst: state.findDiscardedPath },
};

describe('private routes', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    state.paused = false;
    state.alleyCapacity = 6;
    state.getUser.mockResolvedValue({ data: { user: { id: 'auth-1', email: 'owner@example.com' } }, error: null });
    state.findUnique.mockResolvedValue(state.member);
    state.list.mockResolvedValue({ data: [], error: null });
    state.remove.mockResolvedValue({ data: [], error: null });
    state.exhibitFindMany.mockResolvedValue([]);
    state.atriumFrameFindMany.mockResolvedValue([]);
    state.transaction.mockImplementation(async (run) => run(transactionClient));
    state.archived.mockResolvedValue([]);
    state.discardPaths.mockResolvedValue({ count: 2 });
    state.findDiscardedPath.mockResolvedValue(null);
    state.createSignedUrls.mockResolvedValue({ data: [], error: null });
    state.letterFindFirst.mockResolvedValue(null);
  });

  it('protects room editing and rejects blank gallery names', async () => {
    expect((await app.request('/api/galleries',{method:'POST'})).status).toBe(401);
    expect((await app.request('/api/galleries',json({name:' '}))).status).toBe(400);
  });

  it('reserves a new room for a full travel gallery instead of filling the fountain', async () => {
    state.exhibitFindMany.mockImplementation(async ({where})=> !where || where.origin==='ORIGINAL' ? originals : []);
    state.list.mockResolvedValue({data:[{name:base+'-full.webp'},{name:base+'-thumb.webp'}],error:null});
    const response = await app.request('/api/exhibits',json({...newExhibit,galleryIndex:-3}));
    expect(response.status).toBe(200);
    expect(state.exhibitCreate).toHaveBeenCalledWith({data:expect.objectContaining({alleyIndex:1,slotIndex:0})});
    expect(transactionClient.galleryRoom.create).toHaveBeenCalledWith({data:{name:'Around the World · 2',index:1,theme:-3}});
  });

  it('swaps two photos with their captions without moving the original anchor', async () => {
    state.exhibitFindMany.mockResolvedValueOnce([originals[0],hungExhibit]).mockResolvedValueOnce(originals).mockResolvedValueOnce([]);
    const response = await app.request('/api/galleries/move',json({id:hungExhibit.id,updatedAt:version,
      target:'original:original-0',targetVersion:version}));
    expect(response.status).toBe(200);
    expect(state.exhibitUpdate).toHaveBeenCalledWith(expect.objectContaining({where:{id:'original-0'},data:expect.objectContaining({imagePath})}));
    expect(state.exhibitUpdate).toHaveBeenCalledWith(expect.objectContaining({where:{id:hungExhibit.id},data:expect.objectContaining({imagePath:originals[0].imagePath})}));
    expect(state.archive).not.toHaveBeenCalled();
  });

  it('rejects a stale destination before making either change', async () => {
    state.exhibitFindMany.mockResolvedValueOnce([originals[0],hungExhibit]);
    const response = await app.request('/api/galleries/move',json({id:hungExhibit.id,updatedAt:version,target:'original:original-0'}));
    expect(response.status).toBe(409);
    expect(state.exhibitUpdate).not.toHaveBeenCalled();
  });

  it('tells the browser which pause message to show', async () => {
    state.paused = true;
    state.findUnique.mockResolvedValue({ ...state.member, role: 'PARTNER' });
    const response = await app.request('/api/me', { headers: auth });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toMatchObject({ pause: { message: 'Dean is cooking something' } });
  });

  it('keeps collection data away from a paused partner', async () => {
    state.paused = true;
    state.findUnique.mockResolvedValue({ ...state.member, role: 'PARTNER' });
    const response = await app.request('/api/collection', { headers: auth });
    expect(response.status).toBe(423);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('rejects an upload path owned by another member', async () => {
    const response = await app.request('/api/exhibits', json({
      imagePath: `other-1/${base}-full.webp`,
      thumbPath: `other-1/${base}-thumb.webp`,
      title: 'A memory',
      caption: 'A day.',
      alt: 'Two cups',
    }));
    expect(response.status).toBe(400);
  });

  it('discards only files owned by the caller and unused by the collection', async () => {
    const orphan = `auth-1/${base}-full.jpg`;
    const other = `other-1/${base}-full.webp`;
    state.exhibitFindMany.mockResolvedValue([{ imagePath, thumbPath }]);
    const response = await app.request('/api/uploads/discard', json({ paths: [imagePath, thumbPath, orphan, other] }));
    expect(response.status).toBe(200);
    expect(state.remove).toHaveBeenCalledExactlyOnceWith([orphan]);
  });

  it('keeps upload files when the reference check fails', async () => {
    state.exhibitFindMany.mockRejectedValue(new Error('database unavailable'));
    const response = await app.request('/api/uploads/discard', json({ paths: [imagePath, thumbPath] }));
    expect(response.status).toBe(500);
    expect(state.remove).not.toHaveBeenCalled();
  });

  it.each([
    ['discarding an upload', '/api/uploads/discard', json({ paths: [imagePath] })],
    ['permanently deleting a snapshot', '/api/removed/r1', {method: 'DELETE', headers: auth}],
  ])('rejects a create while storage removal is pending after %s', async (_operation, path, request) => {
    state.exhibitFindUnique.mockResolvedValue(hungExhibit);
    state.exhibitFindMany.mockImplementation(async ({ where }) =>
      where.origin === 'ORIGINAL' ? originals : []
    );
    state.list.mockResolvedValue({
      data: [{ name: `${base}-full.webp` }, { name: `${base}-thumb.webp` }],
      error: null,
    });
    if (path.includes('/removed/')) state.archived.mockResolvedValueOnce(hungExhibit);
    const discarded = new Set<string>();
    let committed = false;
    state.discardPaths.mockImplementation(async ({ data }: { data: { path: string }[] }) => {
      for (const entry of data) discarded.add(entry.path);
      return { count: data.length };
    });
    state.findDiscardedPath.mockImplementation(async ({ where }: { where: { path: { in: string[] } } }) => {
      const found = where.path.in.find((candidate) => discarded.has(candidate));
      return found ? { path: found } : null;
    });
    state.transaction.mockImplementationOnce(async (run) => {
      const result = await run(transactionClient);
      committed = true;
      return result;
    });
    let createDuringRemoval: Response | undefined;
    let removalAfterCommit = false;
    state.remove.mockImplementationOnce(async () => {
      removalAfterCommit = committed;
      createDuringRemoval = await app.request('/api/exhibits', json(newExhibit));
      return { data: [], error: null };
    });
    const response = await app.request(path, request);
    expect(response.status).toBe(200);
    expect(createDuringRemoval?.status).toBe(409);
    expect(removalAfterCommit).toBe(true);
    expect(state.exhibitCreate).not.toHaveBeenCalled();
  });

  it('keeps a hung photograph when another create request has invalid details', async () => {
    state.exhibitFindMany.mockResolvedValue([{ imagePath, thumbPath }]);
    const response = await app.request('/api/exhibits', json({ ...newExhibit, title: '' }));
    expect(response.status).toBe(400);
    expect(state.remove).not.toHaveBeenCalled();
  });

  it('returns the existing frame when exhibit creation is retried', async () => {
    state.list.mockResolvedValue({
      data: [{ name: `${base}-full.webp` }, { name: `${base}-thumb.webp` }],
      error: null,
    });
    state.exhibitFindMany.mockImplementation(async ({ where }) =>
      where.origin === 'ORIGINAL' ? originals : [hungExhibit]
    );
    const response = await app.request('/api/exhibits', json(newExhibit));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      slot: { alleyIndex: 0, slotIndex: 2, newAlley: false, remainingInAlley: 5 },
    });
    expect(state.exhibitCreate).not.toHaveBeenCalled();
    expect(state.remove).not.toHaveBeenCalled();
  });

  it('returns all six frame states and preserves the published photograph when its frame is removed and restored', async () => {
    const frames = new Map<number, 'bronze' | 'limestone' | null>();
    state.atriumFrameFindMany.mockImplementation(async () =>
      [...frames].map(([slotIndex, style]) => ({ slotIndex, style }))
    );
    state.atriumFrameUpsert.mockImplementation(async ({ create, update }) => {
      frames.set(create.slotIndex, frames.has(create.slotIndex) ? update.style : create.style);
      return create;
    });
    state.exhibitFindMany.mockImplementation(async ({ where }) =>
      where.origin === 'ORIGINAL' ? originals : [hungExhibit]
    );

    const response = await app.request('/api/atrium-frames/2?view=gallery', json({ style: null }, 'PATCH'));
    expect(response.status).toBe(200);
    const { collection } = await response.json();
    expect(collection.atriumFrames).toEqual([
      { slotIndex: 0, style: 'bronze', occupied: false },
      { slotIndex: 1, style: 'bronze', occupied: false },
      { slotIndex: 2, style: null, occupied: true },
      { slotIndex: 3, style: 'bronze', occupied: false },
      { slotIndex: 4, style: 'bronze', occupied: false },
      { slotIndex: 5, style: 'bronze', occupied: false },
    ]);
    expect(collection.wing.alleys[0].exhibits[0].id).toBe(hungExhibit.id);
    expect(state.exhibitUpdate).not.toHaveBeenCalled();
    expect(state.exhibitDelete).not.toHaveBeenCalled();
    expect(state.remove).not.toHaveBeenCalled();

    const restored = await app.request('/api/atrium-frames/2', json({ style: 'limestone' }, 'PATCH'));
    expect(restored.status).toBe(200);
    expect((await restored.json()).collection).toMatchObject({
      atriumFrames: expect.arrayContaining([{ slotIndex: 2, style: 'limestone', occupied: true }]),
      wing: { alleys: [{ exhibits: [{ id: hungExhibit.id }] }] },
    });
  });

  it.each([
    ['6', { style: 'bronze' }],
    ['1.2', { style: 'bronze' }],
    ['2', { style: 'granite' }],
    ['2', {}],
  ])('rejects an invalid Atrium frame update at %s', async (slot, body) => {
    const response = await app.request(`/api/atrium-frames/${slot}`, json(body, 'PATCH'));
    expect(response.status).toBe(400);
    expect(state.atriumFrameUpsert).not.toHaveBeenCalled();
  });

  it('requires a member and respects the partner pause when changing an Atrium frame', async () => {
    const request = json({ style: null }, 'PATCH');
    const unsigned = await app.request('/api/atrium-frames/2', { ...request, headers: { 'Content-Type': 'application/json' } });
    expect(unsigned.status).toBe(401);
    state.paused = true;
    state.findUnique.mockResolvedValue({ ...state.member, role: 'PARTNER' });
    const paused = await app.request('/api/atrium-frames/2', request);
    expect(paused.status).toBe(423);
    expect(state.atriumFrameUpsert).not.toHaveBeenCalled();
  });

  it.each([
    ['the chosen Atrium frame', [], 5, { alleyIndex: 0, slotIndex: 5 }],
    ['the next open frame', [{ slotIndex: 0, style: null }], undefined, { alleyIndex: 0, slotIndex: 1 }],
    ['an overflow room', Array.from({ length: 6 }, (_, slotIndex) => ({ slotIndex, style: null })), undefined,
      { alleyIndex: 1, slotIndex: 0 }],
  ])('hangs a new photograph in %s', async (_label, frameStates, atriumSlotIndex, expected) => {
    state.alleyCapacity = 2;
    state.atriumFrameFindMany.mockResolvedValue(frameStates);
    state.exhibitFindMany.mockImplementation(async ({ where }) => where.origin === 'ORIGINAL' ? originals : []);
    state.list.mockResolvedValue({
      data: [{ name: `${base}-full.webp` }, { name: `${base}-thumb.webp` }],
      error: null,
    });
    const response = await app.request('/api/exhibits', json({ ...newExhibit, atriumSlotIndex }));
    expect(response.status).toBe(200);
    expect((await response.json()).slot).toMatchObject(expected);
    expect(state.exhibitCreate).toHaveBeenCalledExactlyOnceWith({ data: expect.objectContaining(expected) });
  });

  it('keeps unpublished photos out of the collection returned to the walkthrough after an upload', async () => {
    const hidden = { ...hungExhibit, published: false, imagePath: '/kept.webp', thumbPath: '/kept-thumb.webp' };
    state.exhibitFindMany.mockImplementation(async ({ where }) => where.origin === 'ORIGINAL' ? originals : [hidden]);
    state.list.mockResolvedValue({
      data: [{ name: `${base}-full.webp` }, { name: `${base}-thumb.webp` }], error: null,
    });

    const response = await app.request('/api/exhibits?view=gallery', json({ ...newExhibit, atriumSlotIndex: 3 }));
    expect(response.status).toBe(200);
    const { collection } = await response.json();
    expect(collection.wing.alleys[0].exhibits).toEqual([]);
    expect(collection.atriumFrames[2].occupied).toBe(true);
  });

  it.each([
    ['removed', 409, [{ slotIndex: 0, style: null }], [], 0],
    ['occupied by an unpublished photograph', 409, [], [{
      ...hungExhibit, imagePath: '/kept.webp', thumbPath: '/kept-thumb.webp', published: false,
    }], 2],
    ['outside the Atrium', 400, [], [], 6],
    ['a numeric string', 400, [], [], '2'],
  ])('rejects adding a photograph to a frame that is %s', async (_label, status, frameStates, wing, atriumSlotIndex) => {
    state.atriumFrameFindMany.mockResolvedValue(frameStates);
    state.exhibitFindMany.mockImplementation(async ({ where }) => where.origin === 'ORIGINAL' ? originals : wing);
    state.list.mockResolvedValue({
      data: [{ name: `${base}-full.webp` }, { name: `${base}-thumb.webp` }],
      error: null,
    });
    const response = await app.request('/api/exhibits', json({ ...newExhibit, atriumSlotIndex }));
    expect(response.status).toBe(status);
    expect(state.exhibitCreate).not.toHaveBeenCalled();
  });

  it('keeps shared files when a duplicate exhibit is deleted', async () => {
    const survivor = { ...hungExhibit, id: 'exhibit-2', slug: 'wing-exhibit-2', slotIndex: 3 };
    state.exhibitFindUnique.mockResolvedValue(hungExhibit);
    state.exhibitFindMany.mockImplementation(async ({ where }) =>
      where.origin === 'ORIGINAL' ? originals : [survivor]
    );
    const response = await app.request('/api/exhibits/exhibit-1', json({ updatedAt: version }, 'DELETE'));
    expect(response.status).toBe(200);
    expect(state.exhibitDelete).toHaveBeenCalledWith({ where: { id: 'exhibit-1' } });
    expect(state.remove).not.toHaveBeenCalled();
  });

  it.each(['ORIGINAL', 'WING'])('replaces a %s photograph in place and signs the new files', async (origin) => {
    const previous = origin === 'ORIGINAL'
      ? { ...originals[0], imagePath: '', thumbPath: '', published: false }
      : { ...hungExhibit, imagePath: 'old-author/photo.webp', thumbPath: 'old-author/thumb.webp' };
    let saved = previous;
    state.exhibitFindUnique.mockResolvedValue(previous);
    state.exhibitUpdate.mockImplementation(async ({ data }) => { saved = { ...previous, ...data }; return saved; });
    state.exhibitFindMany.mockImplementation(async ({ where }) => where.origin === 'ORIGINAL'
      ? originals.map((item) => item.id === saved.id ? saved : item)
      : where.origin === 'WING' && origin === 'WING' ? [saved] : []);
    state.list.mockResolvedValue({ data: [{ name: `${base}-full.webp` }, { name: `${base}-thumb.webp` }], error: null });
    state.createSignedUrls.mockResolvedValue({ data: [imagePath, thumbPath].map((path) => ({
      path, signedUrl: `https://test.supabase.co/signed/${path}`,
    })), error: null });

    const response = await app.request(`/api/exhibits/${previous.id}`, json({
      updatedAt: version, caption: 'A different evening.', replacement: { imagePath, thumbPath, width: 1200, height: 800 },
    }, 'PATCH'));
    expect(response.status).toBe(200);
    expect(saved).toMatchObject({ id: previous.id, anchor: previous.anchor, slotIndex: previous.slotIndex,
      imagePath, thumbPath, caption: 'A different evening.', width: 1200, height: 800, published: true });
    const { collection } = await response.json();
    const result = origin === 'ORIGINAL' ? collection.manifest.exhibits[0] : collection.wing.alleys[0].exhibits[0];
    expect(result.imageUrl).toBe(`https://test.supabase.co/signed/${imagePath}`);
    expect(state.archive).toHaveBeenCalledTimes(origin === 'WING' ? 1 : 0);
    expect(state.remove).not.toHaveBeenCalled();
  });

  it('rejects a replacement owned by someone else and keeps the original', async () => {
    state.exhibitFindUnique.mockResolvedValue(originals[0]);
    const response = await app.request('/api/exhibits/original-0', json({ updatedAt: version, replacement: {
      imagePath: `other-1/${base}-full.webp`, thumbPath: `other-1/${base}-thumb.webp`,
    } }, 'PATCH'));
    expect(response.status).toBe(400);
    expect(state.exhibitUpdate).not.toHaveBeenCalled();
    expect(state.remove).not.toHaveBeenCalled();
  });

  it('keeps another frame intact when its upload is submitted as a replacement', async () => {
    state.exhibitFindUnique.mockResolvedValue(originals[0]);
    state.exhibitFindMany.mockResolvedValue([hungExhibit]);
    const response = await app.request('/api/exhibits/original-0', json({ updatedAt: version, replacement: { imagePath, thumbPath } }, 'PATCH'));
    expect(response.status).toBe(409);
    expect(state.exhibitUpdate).not.toHaveBeenCalled();
    expect(state.remove).not.toHaveBeenCalled();
  });

  it('clears an original photograph and keeps its frame in the studio', async () => {
    let saved = originals[0];
    state.exhibitFindUnique.mockResolvedValue(saved);
    state.exhibitUpdate.mockImplementation(async ({ data }) => { saved = { ...saved, ...data }; return saved; });
    state.exhibitFindMany.mockImplementation(async ({ where }) => where.origin === 'ORIGINAL' ? [saved, ...originals.slice(1)] : []);

    const deleted = await app.request('/api/exhibits/original-0', json({ updatedAt: version }, 'DELETE'));
    expect(deleted.status).toBe(200);
    expect((await deleted.json()).collection.manifest.exhibits[0]).toMatchObject({ id: 'original-0', anchor: 'EXHIBIT_0', published: false });
    const visit = await app.request('/api/collection', { headers: auth });
    expect(visit.status).toBe(200);
    expect((await visit.json()).collection.manifest.exhibits[0]).toMatchObject({id:'original-0',empty:true,title:'Empty frame'});
    const gallery = await app.request('/api/exhibits/original-0?view=gallery', json({ updatedAt: version }, 'DELETE'));
    expect(gallery.status).toBe(200);
    expect((await gallery.json()).collection.manifest.exhibits[0]).toMatchObject({id:'original-0',empty:true,published:false});
    expect(state.exhibitDelete).not.toHaveBeenCalled();
    expect(state.remove).not.toHaveBeenCalled();
  });

  it('keeps the letter reachable when the finale photograph has been cleared', async () => {
    state.exhibitFindMany.mockImplementation(async ({ where }) => where.origin === 'ORIGINAL'
      ? originals.map((item) => ({ ...item, imagePath: '', thumbPath: '', published: false })) : []);
    const response = await app.request('/api/collection', { headers: auth });
    expect(response.status).toBe(200);
    const { collection } = await response.json();
    expect(collection.manifest.exhibits).toHaveLength(8);
    expect(collection.manifest.exhibits.at(-1)).toMatchObject({ id: 'original-7', published: false, title: 'A Letter for You' });
    expect(collection.manifest.finale.letterParagraphs).not.toHaveLength(0);
    expect(state.createSignedUrls).not.toHaveBeenCalled();
  });

  it('keeps an annex wall mount after removal without leaking the archived photo',async()=>{
    let row={...hungExhibit,alleyIndex:2};
    state.exhibitFindUnique.mockResolvedValue(row);
    state.exhibitUpdate.mockImplementation(async ({data})=>row={...row,...data});
    state.exhibitFindMany.mockImplementation(async ({where})=>where.origin==='ORIGINAL'?originals:[row]);
    const response=await app.request('/api/exhibits/exhibit-1?view=gallery',json({updatedAt:version},'DELETE'));
    expect(response.status).toBe(200);
    expect(state.exhibitDelete).not.toHaveBeenCalled();
    const {collection}=await response.json();
    expect(collection.wing.alleys[0].exhibits[0]).toMatchObject({empty:true,published:false,slotIndex:2,title:'Empty frame'});
    expect(collection.wing.total).toBe(0);
    expect(collection.wing.alleys[0].remaining).toBe(6);
    expect(state.archive).toHaveBeenCalledTimes(1);
  });

  it('only takes down unchanged empty gallery walls, even with just the finale left',async()=>{
    const path='/api/galleries/frames/exhibit-1';
    const remove=(updatedAt=version)=>app.request(path,json({updatedAt},'DELETE'));
    expect((await app.request(path,{method:'DELETE'})).status).toBe(401);
    const blank={...hungExhibit,origin:'ORIGINAL',anchor:'EXHIBIT_02',alleyIndex:null,imagePath:'',thumbPath:'',published:false};
    const finale={...blank,id:'letter',anchor:'EXHIBIT_FINALE'};
    for(const row of [hungExhibit,{...blank,imagePath},{...blank,anchor:finale.anchor},{...blank,origin:'WING',alleyIndex:0}]){
      state.exhibitFindUnique.mockResolvedValue(row);
      expect((await remove()).status).toBe(409);
    }
    state.exhibitFindUnique.mockResolvedValue(blank);
    expect((await remove('old')).status).toBe(409);
    expect(state.exhibitDelete).not.toHaveBeenCalled();
    state.exhibitFindMany.mockResolvedValueOnce([finale]).mockResolvedValueOnce([]);
    expect((await remove()).status).toBe(200);
    expect(state.exhibitDelete).toHaveBeenCalledWith({where:{id:'exhibit-1'}});
    expect(state.archive).not.toHaveBeenCalled();
  });

  it('adds an empty wall frame only to a real gallery behind authentication',async()=>{
    const path='/api/galleries/frames';
    expect((await app.request(path,{method:'POST'})).status).toBe(401);
    expect((await app.request(path,json({index:99}))).status).toBe(400);
    state.exhibitFindMany.mockResolvedValueOnce(originals).mockResolvedValueOnce(originals).mockResolvedValueOnce([]);
    expect((await app.request(path,json({index:-3}))).status).toBe(200);
    expect(state.exhibitCreate).toHaveBeenCalledWith({data:expect.objectContaining({origin:'ORIGINAL',imagePath:'',published:false,anchor:expect.any(String)})});
  });

  it('keeps deleted photos for 30 days without deleting files', async () => {
    state.exhibitFindUnique.mockResolvedValue(hungExhibit);
    state.exhibitFindMany.mockImplementation(async ({ where }) =>
      where.origin === 'ORIGINAL' ? originals : []
    );
    const expiry = Date.now() + 30 * 86400000;
    const response = await app.request('/api/exhibits/exhibit-1', json({ updatedAt: version }, 'DELETE'));
    expect(response.status).toBe(200);
    expect(state.exhibitDelete).toHaveBeenCalledWith({ where: { id: 'exhibit-1' } });
    expect(state.remove).not.toHaveBeenCalled();
    const snapshot = state.archive.mock.calls[0][0].data;
    expect(snapshot).toMatchObject({ imagePath, thumbPath, title: hungExhibit.title, slotIndex: 2 });
    expect(snapshot.expiresAt.getTime()).toBeGreaterThanOrEqual(expiry);
    expect(snapshot.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 30 * 86400000);
  });

  it.each(['PATCH','DELETE'])('rejects stale photo changes for %s', async method => {
    state.exhibitFindUnique.mockResolvedValue(hungExhibit);
    const result = await app.request('/api/exhibits/exhibit-1', json({ updatedAt: 'old' }, method));
    expect(result.status).toBe(409);
    expect(state.exhibitUpdate).not.toHaveBeenCalled();
    expect(state.exhibitDelete).not.toHaveBeenCalled();
  });

  it('requires membership for recovery and a separate secret for scheduled cleanup', async () => {
    for (const path of ['/api/removed', '/api/maintenance/cleanup']) {
      expect((await app.request(path)).status).toBe(401);
    }
    expect(state.transaction).not.toHaveBeenCalled();
  });

  it('expires snapshots and retries storage failures without deleting live or recoverable photos', async () => {
    vi.stubEnv('CRON_SECRET', 'test-secret');
    try {
      const sweep = () => app.request('/api/maintenance/cleanup', { headers: { Authorization: 'Bearer test-secret' } });
      const orphan = 'auth-1/orphan.webp';
      state.pending.mockResolvedValue([imagePath, thumbPath, orphan].map(path => ({ path })));
      state.exhibitFindMany.mockResolvedValue([{ imagePath }]);
      state.archived.mockImplementation(async ({ where }) => where.OR ? [{ thumbPath }] : [])
        .mockResolvedValueOnce([{ id: 'old', imagePath: orphan, thumbPath }]);
      state.remove.mockResolvedValueOnce({ error: new Error('offline') });
      expect((await sweep()).status).toBe(200);
      expect(state.expired).toHaveBeenCalledWith({ where: { id: { in: ['old'] } } });
      expect(state.cleaned).not.toHaveBeenCalled();
      expect((await sweep()).status).toBe(200);
      expect(state.remove.mock.calls).toEqual([[[orphan]], [[orphan]]]);
      expect(state.cleaned).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('restores into an empty original but never overwrites an occupied frame', async () => {
    const photo = { ...hungExhibit, expiresAt: new Date(Date.now() + 60000) };
    state.archived.mockResolvedValueOnce(photo).mockResolvedValueOnce([]).mockResolvedValueOnce(photo);
    state.exhibitFindMany.mockResolvedValueOnce(originals).mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...originals[0], imagePath: '' }]).mockResolvedValueOnce([])
      .mockResolvedValueOnce(originals);
    const restore = () => app.request('/api/removed/r1/restore', json({ target: 'original:original-0' }));
    expect((await restore()).status).toBe(409);
    expect((await restore()).status).toBe(200);
    expect(state.exhibitUpdate).toHaveBeenCalledOnce();
  });

  it('recovers the photo into a chosen free frame and preserves the caption', async () => {
    state.archived.mockResolvedValueOnce({ ...hungExhibit, expiresAt: new Date(Date.now() + 60000) });
    state.exhibitFindMany.mockImplementation(async ({ where }) => where.origin === 'ORIGINAL' ? originals : []);
    const result = await app.request('/api/removed/r1/restore', json({target:'wing:0:3'}));
    expect(result.status).toBe(200);
    expect(state.exhibitCreate).toHaveBeenCalledWith({data:expect.objectContaining({
      slotIndex:3, alleyIndex:0, imagePath, thumbPath, caption: hungExhibit.caption,
    })});
    expect(state.deletedSnapshot).toHaveBeenCalledOnce();
  });

  it('rejects an expired snapshot and protects unavailable frames', async () => {
    state.archived.mockResolvedValueOnce({ ...hungExhibit, expiresAt: new Date(0) })
      .mockResolvedValueOnce({ ...hungExhibit, expiresAt: new Date(Date.now() + 60000) });
    state.atriumFrameFindMany.mockResolvedValue([{slotIndex:3,style:null}]);
    const restore = () => app.request('/api/removed/r1/restore', json({target:'wing:0:3'}));
    expect((await restore()).status).toBe(410);
    expect((await restore()).status).toBe(409);
    expect(state.deletedSnapshot).not.toHaveBeenCalled();
  });

  it('rejects a letter with too many paragraphs', async () => {
    const response = await app.request('/api/letter', json({
      title: 'A letter',
      paragraphs: Array.from({ length: 13 }, () => 'A line.'),
      updatedAt: new Date().toISOString(),
    }, 'PUT'));
    expect(response.status).toBe(400);
  });

  it('refuses to overwrite a letter saved by someone else', async () => {
    state.letterFindFirst.mockResolvedValue({
      id: 'letter-1',
      title: 'Old title',
      paragraphs: ['Old words.'],
      active: true,
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    state.letterUpdateMany.mockResolvedValue({ count: 0 });
    const response = await app.request('/api/letter', json({
      title: 'New title',
      paragraphs: ['New words.'],
      updatedAt: '2026-01-01T00:00:00.000Z',
    }, 'PUT'));
    expect(response.status).toBe(409);
    expect(state.letterUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'letter-1', updatedAt: new Date('2026-01-01T00:00:00.000Z') },
    }));
  });

  it('asks an old client to reload before saving a letter', async () => {
    state.letterFindFirst.mockResolvedValue({
      id: 'letter-1',
      title: 'Old title',
      paragraphs: ['Old words.'],
      active: true,
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const response = await app.request('/api/letter', json({
      title: 'New title',
      paragraphs: ['New words.'],
    }, 'PUT'));
    expect(response.status).toBe(400);
  });

  it('keeps uploaded files when the exhibit was actually created', async () => {
    state.list.mockResolvedValue({
      data: [{ name: `${base}-full.webp` }, { name: `${base}-thumb.webp` }],
      error: null,
    });
    state.transaction.mockRejectedValueOnce(new Error('connection lost after commit'));
    state.exhibitFindMany.mockResolvedValue([{ imagePath, thumbPath }]);
    const response = await app.request('/api/exhibits', json(newExhibit));
    expect(response.status).toBe(500);
    expect(state.remove).not.toHaveBeenCalled();
  });

  it('removes uploaded files when no exhibit references them', async () => {
    state.list.mockResolvedValue({
      data: [{ name: `${base}-full.webp` }, { name: `${base}-thumb.webp` }],
      error: null,
    });
    state.transaction.mockRejectedValueOnce(new Error('connection lost'));
    const response = await app.request('/api/exhibits', json(newExhibit));
    expect(response.status).toBe(500);
    expect(state.remove).toHaveBeenCalledWith([imagePath, thumbPath]);
  });
});
