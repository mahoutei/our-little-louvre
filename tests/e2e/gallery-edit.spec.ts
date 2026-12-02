import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Wing, WingExhibit } from '../../shared/types';
import exhibitFixture from '../../public/content/exhibits.json' with { type: 'json' };

const member = { id: 'curator', name: 'Test curator', email: 'curator@example.invalid', role: 'PARTNER' };
const museum = { name: 'Our Little Louvre' };
const origin = 'http://127.0.0.1:4174';
const galleryPhoto = exhibitFixture.exhibits[0];

async function mockGallery(page: Page, photo = galleryPhoto, wing: Wing = { capacity: 6, total: 0, alleys: [] }) {
  let exhibits = exhibitFixture.exhibits.map((exhibit) => ({ ...exhibit, published: true }));
  const changes = { saves: 0, removals: 0, uploads: 0 };
  const collection = () => ({ museum, member, manifest: { ...exhibitFixture, exhibits },
    wing });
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
    expect(address.pathname).toBe('/api/exhibits/' + photo.id);
    expect(address.searchParams.get('view')).toBe('gallery');
    if (request.method() === 'PATCH') {
      changes.saves++;
      const { replacement, ...fields } = request.postDataJSON();
      if (replacement) {
        expect(replacement).toMatchObject({
          imagePath: 'curator/replacement-full.webp', thumbPath: 'curator/replacement-thumb.webp',
        });
      }
      exhibits = exhibits.map((exhibit) => exhibit.id === photo.id ? {
        ...exhibit, ...fields,
        ...(replacement && { imageUrl: '/content/photos/02.webp', thumbnailUrl: '/content/photos/02-small.webp' }),
      } : exhibit);
    } else {
      expect(request.method()).toBe('DELETE');
      changes.removals++;
      exhibits = exhibits.filter((exhibit) => exhibit.id !== photo.id);
    }
    return route.fulfill({ json: { collection: collection() } });
  });
  return changes;
}

function gardenPhoto(alleyIndex: number, slotIndex: number, title: string): WingExhibit {
  const id = `garden-${alleyIndex}-${slotIndex}`;
  return { ...galleryPhoto, id, slug: id, title, origin: 'WING', published: true, alleyIndex, slotIndex };
}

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
  test.setTimeout(75_000);
  const photo = exhibitFixture.exhibits.find(({ anchor }) => anchor === 'EXHIBIT_02')!;
  const changes = await mockGallery(page, photo);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 640, height: 440 });
  await page.goto(origin);
  for (const name of ['Skip opening', 'Take the brass key', 'Approach the temple doors', 'Use brass key']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await expect(page.getByRole('heading', { name: 'The Gallery of Us' })).toBeVisible();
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
});
