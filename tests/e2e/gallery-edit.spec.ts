import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { AtriumFrame, Wing, WingExhibit } from '../../shared/types';
import exhibitFixture from '../../public/content/exhibits.json' with { type: 'json' };
import { fixedRooms } from '../../shared/galleries';
import { observeWalkthrough, walkTo } from './walkthrough';

const member = { id: 'curator', name: 'Test curator', email: 'curator@example.invalid', role: 'PARTNER' };
const museum = { name: 'Our Little Louvre' };
const origin = 'http://127.0.0.1:4174';
const galleryPhoto = exhibitFixture.exhibits[0];

function atriumFixture(occupiedSlot?: number): AtriumFrame[] {
  return Array.from({ length: 6 }, (_, slotIndex) => ({ slotIndex, style: 'bronze', occupied: slotIndex === occupiedSlot }));
}

async function mockGallery(page: Page, photo = galleryPhoto, wing: Wing = { capacity: 6, total: 0, alleys: [] }, atriumFrames?: AtriumFrame[]) {
  let exhibits = exhibitFixture.exhibits.map((exhibit) => ({ ...exhibit, published: true }));
  const changes = { saves: 0, removals: 0, uploads: 0 };
  const collection = () => ({ museum, member, manifest: { ...exhibitFixture, exhibits },
    wing, atriumFrames, galleries:fixedRooms });
  await page.addInitScript((member) => localStorage.setItem('sb-gallery-fixture-auth-token', JSON.stringify({
    access_token: 'gallery-test-session', refresh_token: 'gallery-test-refresh',
    expires_at: Math.floor(Date.now() / 1000) + 3600, user: member,
  })), member);
  await page.route('https://gallery-fixture.supabase.invalid/**', async (route) => {
    if (!new URL(route.request().url()).pathname.startsWith('/storage/v1/object/upload/sign/')) return route.abort();
    changes.uploads++;
    return route.fulfill({
      json: { Key: 'museum-photos/curator/replacement.webp' },
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  await page.route(origin + '/api/**', async (route) => {
    const request = route.request();
    const address = new URL(request.url());
    expect(request.headers().authorization).toBe('Bearer gallery-test-session');
    if (address.pathname === '/api/me') return route.fulfill({ json: { member, museum } });
    if (address.pathname === '/api/collection') return route.fulfill({ json: { collection: collection() } });
    if (address.pathname === '/api/studio') return route.fulfill({ json: {
      collection: collection(),
      letter: { title: exhibitFixture.finale.letterTitle, paragraphs: exhibitFixture.finale.letterParagraphs, updatedAt: new Date(0).toISOString() },
    } });
    if (address.pathname === '/api/uploads') return route.fulfill({ json: { files: ['full', 'thumb'].map((kind) => ({
      kind, path: `curator/replacement-${kind}.webp`, token: 'test-upload', contentType: 'image/webp',
    })) } });
    if (atriumFrames && address.pathname.startsWith('/api/atrium-frames/')) {
      expect(request.method()).toBe('PATCH');
      expect(address.searchParams.get('view')).toBe('gallery');
      const slotIndex = Number(address.pathname.split('/').at(-1));
      const { style } = request.postDataJSON() as Pick<AtriumFrame, 'style'>;
      expect(atriumFrames[slotIndex]).toBeDefined();
      atriumFrames[slotIndex] = { ...atriumFrames[slotIndex], style };
      return route.fulfill({ json: { collection: collection() } });
    }
    if (atriumFrames && address.pathname === '/api/exhibits' && request.method() === 'POST') {
      expect(address.searchParams.get('view')).toBe('gallery');
      const { atriumSlotIndex, title } = request.postDataJSON();
      expect(atriumSlotIndex).toBe(3);
      expect(atriumFrames[atriumSlotIndex].style).toBe('limestone');
      atriumFrames[atriumSlotIndex].occupied = true;
      wing = { capacity: 6, total: 1, alleys: [{ index: 0, remaining: 5, exhibits: [gardenPhoto(0, atriumSlotIndex, title)] }] };
      return route.fulfill({ json: { collection: collection(), slot: { alleyIndex: 0, slotIndex: atriumSlotIndex, newAlley: true, remainingInAlley: 5 } } });
    }
    if (address.pathname==='/api/galleries/frames/'+photo.id && request.method()==='DELETE') {
      exhibits=exhibits.filter(e=>e.id!==photo.id);
      return route.fulfill({json:{collection:collection()}});
    }
    if (address.pathname==='/api/galleries/frames') {
      expect(request.postDataJSON()).toEqual({index:-4});
      const frame={...photo,id:'added-04',anchor:exhibits.some(e=>e.id===photo.id)?'EXHIBIT_04':photo.anchor,title:'Empty frame',empty:true,published:false};
      exhibits.push(frame);
      return route.fulfill({json:{collection:collection()}});
    }
    const activeId=exhibits.some(e=>e.id===photo.id)?photo.id:'added-04';
    expect(address.pathname).toBe('/api/exhibits/' + activeId);
    expect(address.searchParams.get('view')).toBe('gallery');
    if (request.method() === 'PATCH') {
      changes.saves++;
      const { replacement, ...fields } = request.postDataJSON();
      if (replacement) {
        expect(replacement).toMatchObject({
          imagePath: 'curator/replacement-full.webp', thumbPath: 'curator/replacement-thumb.webp',
        });
      }
      exhibits = exhibits.map((exhibit) => exhibit.id === activeId ? {
        ...exhibit, ...fields,
        ...(replacement && { empty:false,published:true,imageUrl: '/content/photos/02.webp', thumbnailUrl: '/content/photos/02-small.webp' }),
      } : exhibit);
    } else {
      expect(request.method()).toBe('DELETE');
      changes.removals++;
      exhibits = exhibits.map(e=>e.id===photo.id?{...e,empty:true,published:false,title:'Empty frame'}:e);
    }
    return route.fulfill({ json: { collection: collection() } });
  });
  return changes;
}

function gardenPhoto(alleyIndex: number, slotIndex: number, title: string): WingExhibit {
  const id = `garden-${alleyIndex}-${slotIndex}`;
  return { ...galleryPhoto, id, slug: id, title, origin: 'WING', published: true, alleyIndex, slotIndex };
}

test('studio on a phone previews a swap and offers room expansion',async ({page})=>{
  await mockGallery(page,galleryPhoto,undefined,atriumFixture());
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+'/studio');
  const planner=page.getByRole('region',{name:'Arrange the galleries'});
  await planner.getByRole('button',{name:/Frame 1/}).click();
  await planner.getByLabel('To gallery').selectOption('-3');
  await planner.getByLabel('To frame').selectOption({index:1});
  await expect(planner.getByRole('button',{name:'Swap photos'})).toBeEnabled();
  await planner.getByText('Cancel',{exact:true}).click();
  await planner.getByText('Rename or expand').click();
  await expect(planner.getByRole('button',{name:'Add room'})).toBeVisible();
  await expect(page.getByLabel('Hang in')).toContainText('The Heart of Us');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});

test('the Atrium menu can remove, restore and fill one chosen frame', async ({ page }) => {
  await mockGallery(page, galleryPhoto, undefined, atriumFixture(1));
  await page.setViewportSize({ width: 390, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(origin);
  for (const name of ['Skip opening', 'Visit menu', 'Atrium frames']) {
    await page.getByRole('button', { name, exact: true }).click({ timeout: 5000 });
  }
  const panel = page.getByRole('dialog', { name: 'Atrium frames' });
  await panel.getByRole('button', { name: /Frame 2/ }).click();
  await expect(panel.getByRole('button', { name: 'Add photo' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'All frames' }).click();
  await panel.getByRole('button', { name: /Frame 4/ }).click();
  await panel.getByRole('button', { name: 'Remove frame', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirm removal', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Add photo' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Restore as limestone' }).click();
  await panel.getByRole('button', { name: 'Add photo', exact: true }).click();
  await panel.locator('input[type=file]').setInputFiles('public/content/photos/02-small.webp');
  await panel.getByLabel('Title', { exact: true }).fill('A new Atrium memory');
  await panel.getByLabel('The story').fill('We stayed late in the garden.');
  await panel.getByLabel('Describe the photograph').fill('The garden after sunset');
  await panel.getByRole('button', { name: 'Hang this photograph' }).click();
  await expect(panel.getByText('A new Atrium memory', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Add photo' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Close Atrium frames' }).click();
  await expect(page.getByRole('button', { name: 'Visit menu' })).toBeFocused();
  await page.getByRole('button', { name: 'Visit menu' }).click();
  await page.getByRole('button', { name: 'Browse photos', exact: true }).click();
  const photo = page.getByRole('button', { name: 'A new Atrium memory' });
  await photo.click();
  const viewer = page.getByRole('dialog', { name: 'A new Atrium memory' });
  await viewer.getByRole('button', { name: 'Manage frame' }).click();
  await expect(panel.getByRole('heading', { name: 'Frame 4', exact: true })).toBeFocused();
  await panel.getByRole('button', { name: 'Remove frame', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirm removal', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Restore as limestone' })).toBeVisible();
  await panel.getByRole('button', { name: 'Close Atrium frames' }).click();
  await expect(photo).toBeFocused();
});

test('an empty Atrium frame opens from the walkway and returns focus', async ({ page }) => {
  test.setTimeout(90_000);
  await mockGallery(page, galleryPhoto, undefined, atriumFixture());
  await observeWalkthrough(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(origin);
  for (const name of ['Skip opening', 'Use brass key']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await expect(page.getByRole('button', { name: /Open museum map/ })).toBeVisible();
  await walkTo(page, 'a', 'x', -3.55, -1);
  await walkTo(page, 'w', 'z', -6.9, -1);

  const canvas = page.locator('.viewport canvas');
  const touch = { pointerType: 'touch', pointerId: 1, button: 0, clientY: 250 };
  await canvas.dispatchEvent('pointerdown', { ...touch, clientX: 400 });
  await canvas.dispatchEvent('pointermove', { ...touch, clientX: 714 });
  await canvas.dispatchEvent('pointerup', { ...touch, clientX: 714 });
  const inspect = page.getByRole('button', { name: /Manage frame.*Atrium frame 1/i });
  await expect(inspect).toBeVisible();
  await inspect.focus();
  await page.keyboard.press('e');

  const panel = page.getByRole('dialog', { name: 'Atrium frames' });
  await expect(panel.getByRole('heading', { name: 'Frame 1', exact: true })).toBeFocused();
  await expect(panel.getByRole('button', { name: 'Add photo' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inspect).toBeFocused();
  await inspect.click();
  await expect(panel.getByRole('heading', { name: 'Frame 1', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Remove frame', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirm removal', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Restore as bronze' })).toBeVisible();
  await panel.getByRole('button', { name: 'Close Atrium frames' }).click();
  await expect(inspect).toHaveCount(0);
  await expect(page.locator('main#main-content')).toBeFocused();
});

test('the central frames are labeled Atrium and additional photographs keep their room number', async ({ page }) => {
  await mockGallery(page, galleryPhoto, {
    capacity: 6, total: 7, alleys: [
      { index: 0, remaining: 0, exhibits: Array.from({ length: 6 }, (_, slot) => gardenPhoto(0, slot, `Garden photo ${slot + 1}`)) },
      { index: 1, remaining: 5, exhibits: [gardenPhoto(1, 0, 'A photo in the next room')] },
    ],
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(origin);
  await page.getByRole('button', { name: 'Browse photos', exact: true }).click();
  const atrium = page.getByRole('region', { name: 'Atrium', exact: true });
  await expect(atrium.getByRole('button')).toHaveCount(6, { timeout: 5000 });
  await expect(page.getByRole('region', { name: 'Room 2', exact: true }).getByRole('button')).toHaveCount(1);
  await page.goto(origin + '/studio');
  await expect(page.getByText('Atrium · Frame 6', { exact: true })).toBeVisible();
  await expect(page.getByText('Room 2 · Frame 1', { exact: true })).toBeVisible();
});

test('both editing and removal are available directly in the gallery viewer', async ({ page }) => {
  const changes = await mockGallery(page);
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto(origin);
  await page.getByRole('button', { name: 'Browse photos', exact: true }).click();
  await page.getByRole('button', { name: galleryPhoto.title }).click();
  const panel = page.getByRole('dialog');
  await panel.getByRole('button', { name: 'Edit photo', exact: true }).click();
  await expect(panel.getByLabel('Title', { exact: true })).toHaveValue(galleryPhoto.title);
  await panel.getByLabel('Title', { exact: true }).fill('The café that evening');
  await panel.getByLabel('The story').fill('We stayed until the lights came on.');
  await panel.getByLabel('Date', { exact: true }).fill('Our first winter');
  await panel.getByLabel('Replace photograph').setInputFiles('public/content/photos/02-small.webp');
  await expect(panel.getByRole('img', { name: 'Replacement preview' })).toBeVisible();
  await panel.getByRole('button', { name: 'Save changes' }).click();
  await expect(panel.getByRole('heading', { name: 'The café that evening' })).toBeFocused();
  await expect(panel.getByText('We stayed until the lights came on.')).toBeVisible();
  await expect(panel.getByRole('img')).toHaveAttribute('src', '/content/photos/02.webp');
  expect(changes).toEqual({ saves: 1, removals: 0, uploads: 2 });
  await panel.getByRole('button', { name: 'Remove photo', exact: true }).click();
  await panel.getByRole('button', { name: 'Keep photo', exact: true }).click();
  expect(changes.removals).toBe(0);
  await panel.getByRole('button', { name: 'Remove photo', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirm removal', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'The café that evening' })).toHaveCount(0);
  expect(changes.removals).toBe(1);
  await expect(page).toHaveURL(origin + '/');
});

test('saving a photo in the walkthrough refreshes the same frame and its inspect action', async ({ page }) => {
  test.setTimeout(120_000);
  const photo = exhibitFixture.exhibits.find(({ anchor }) => anchor === 'EXHIBIT_02')!;
  const changes = await mockGallery(page, photo);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 640, height: 440 });
  await page.goto(origin);
  for (const name of ['Skip opening', 'Use brass key']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await expect(page.getByRole('button', { name: /Open museum map/ })).toBeVisible();
  // Turn toward the first right-hand frame. The separate finale test walks the full hall.
  const canvas = page.locator('.viewport canvas');
  const touch = { pointerType: 'touch', pointerId: 1, button: 0, clientY: 250 };
  await canvas.dispatchEvent('pointerdown', { ...touch, clientX: 360 });
  await canvas.dispatchEvent('pointermove', { ...touch, clientX: 572 });
  await canvas.dispatchEvent('pointerup', { ...touch, clientX: 572 });
  const inspect = page.getByRole('button', { name: new RegExp(photo.title) });
  await page.keyboard.down('w');
  try { await expect(inspect).toBeVisible({ timeout: 25_000 }); }
  finally { await page.keyboard.up('w'); }
  await inspect.click();
  const panel = page.getByRole('dialog');
  const updated = 'Coffee after closing';
  await panel.getByRole('button', { name: 'Edit photo', exact: true }).click();
  await panel.getByLabel('Title', { exact: true }).fill(updated);
  await panel.getByRole('button', { name: 'Save changes' }).click();
  await expect(panel.getByRole('heading', { name: updated })).toBeVisible();
  await panel.getByRole('button', { name: 'Close exhibit' }).click();
  const updatedInspect = page.getByRole('button', { name: new RegExp(updated) });
  await expect(updatedInspect).toBeFocused();
  await updatedInspect.click();
  await expect(panel.getByRole('heading', { name: updated })).toBeVisible();
  expect(changes.saves).toBe(1);
  await panel.getByRole('button',{name:'Remove photo',exact:true}).click();
  await panel.getByRole('button',{name:'Confirm removal'}).click();
  const empty=page.getByRole('button',{name:/Manage frame.*Empty frame/});
  await empty.click();
  await panel.getByRole('button',{name:'Remove empty frame'}).click();
  await panel.getByRole('button',{name:'Keep frame'}).click();
  await panel.getByRole('button',{name:'Remove empty frame'}).click();
  await panel.getByRole('button',{name:'Confirm removal'}).click();
  await expect(panel).toBeHidden();
  await expect(empty).toBeHidden();
  await page.getByRole('button',{name:/Open museum map/}).click();
  await panel.getByRole('button',{name:/Add wall frame/}).click();
  await expect(panel.getByRole('status')).toContainText('Frame added');
  await panel.getByRole('button',{name:'Close'}).click();
  await empty.click();
  await panel.getByRole('button',{name:'Add photo to this frame'}).click();
  await expect(panel.getByLabel('Title',{exact:true})).toHaveValue('');
  await panel.getByLabel('Choose a photograph for this frame').setInputFiles('public/content/photos/02-small.webp');
  await panel.getByLabel('Title',{exact:true}).fill('Second summer');
  await panel.getByLabel('The story').fill('On the beach.');
  await panel.getByLabel('Describe the photograph').fill('A golden shoreline');
  await expect(panel.getByRole('img',{name:'Replacement preview'})).toBeVisible();
  await panel.getByRole('button',{name:'Save changes'}).click();
  await expect(panel.getByRole('heading',{name:'Second summer'})).toBeVisible();
});

test('a new wall frame opens a blank editor on a phone',async({page})=>{
  await mockGallery(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+'/studio');
  const planner=page.getByRole('region',{name:'Arrange the galleries'});
  await planner.getByRole('button',{name:'Add wall frame'}).click();
  await planner.getByRole('button',{name:/Frame 3.*Add photo/}).click();
  const row=page.locator('#mount-added-04');
  await expect(row.getByLabel('Choose a photograph for this frame')).toBeVisible();
  await expect(row.getByLabel('Title',{exact:true})).toHaveValue('');
});
