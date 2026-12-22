import { expect, test, type Page } from '@playwright/test';
import manifest from '../../public/content/exhibits.json' with { type: 'json' };

const updatedAt = new Date(0).toISOString();
const origin = 'http://127.0.0.1:4174';

async function openStudio(page: Page) {
  const member = { id: 'curator', name: 'Test curator', email: 'curator@example.invalid', role: 'PARTNER' };
  const museum = { name: 'Our Little Louvre' };
  const exhibits = manifest.exhibits.map(photo => ({ ...photo, published: true, updatedAt }));
  const collection = { museum, member, manifest: { ...manifest, exhibits }, wing: { capacity: 6, total: 0, alleys: [] } };
  const letter = { title: 'A letter', paragraphs: ['Hello'], updatedAt };
  const original = { id: 'first', label: 'Original frame 1' };
  const alternate = { id: 'other', label: 'Atrium frame 1' };
  const removed = { ...exhibits[0], originalTarget: original.id, originalLabel: original.label, expiresAt: '2030-01-01T00:00:00Z' };
  let photos = [{ ...removed, id: 'old', title: 'Earlier version' }];
  await page.addInitScript(member => localStorage.setItem('sb-gallery-fixture-auth-token', JSON.stringify({
    access_token: 'gallery-test-session', refresh_token: 'gallery-test-refresh',
    expires_at: Math.floor(Date.now() / 1000) + 86400, user: member,
  })), member);
  await page.route(origin + '/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/me') return route.fulfill({ json: { member, museum } });
    if (path === '/api/studio') return route.fulfill({ json: { collection, letter } });
    if (path === '/api/removed') return route.fulfill({ json: { photos, targets: exhibits[0].published ? [alternate] : [alternate, original] } });
    if (path === '/api/exhibits/' + removed.id) {
      expect(request.postDataJSON().updatedAt).toBe(updatedAt);
      if (request.method() === 'PATCH') return route.fulfill({ status: 409, json: { error: 'Newer photo saved.' } });
      expect(request.method()).toBe('DELETE');
      exhibits[0].published = false;
      photos.push(removed);
    } else if (path === '/api/removed/' + removed.id + '/restore') {
      expect(request.postDataJSON()).toEqual({ target: original.id });
      exhibits[0].published = true;
      photos = photos.filter(photo => photo.id !== removed.id);
    } else {
      expect(path).toBe('/api/removed/old');
      expect(request.method()).toBe('DELETE');
      photos = [];
    }
    return route.fulfill({ json: { collection } });
  });
  await page.goto(origin + '/studio');
  return { exhibits, letter };
}

test('Recently removed requires an empty frame, confirms deletion and restores a newly removed photo', async ({ page }) => {
  await openStudio(page);
  await page.getByText('Recently removed', { exact: true }).click({ timeout: 5000 });
  const panel = page.getByRole('region', { name: 'Recently removed' });
  await expect(panel.getByRole('button', { name: 'Restore' })).toBeDisabled();
  await panel.getByRole('combobox').selectOption('other');
  await expect(panel.getByRole('button', { name: 'Restore' })).toBeEnabled();
  page.once('dialog', dialog => dialog.dismiss());
  await panel.getByText('Delete permanently').click();
  await expect(panel.getByText('Earlier version')).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await panel.getByText('Delete permanently').click();
  await expect(panel.getByText('Earlier version')).toHaveCount(0);
  const row = page.getByRole('region', { name: 'The Gallery of Us' }).getByRole('listitem').first();
  await row.getByText('Remove', { exact: true }).click();
  await row.getByText('Remove it').click();
  await expect(row.getByRole('status')).toContainText('30 days');
  await expect(panel.getByRole('combobox')).toHaveValue('first');
  await panel.getByRole('button', { name: 'Restore' }).click();
  await expect(row.getByText('Edit photo')).toBeVisible();
  await expect(panel.getByRole('listitem')).toHaveCount(0);
});

test('renewing thumbnails preserves drafts and the version at edit start', async ({ page }) => {
  await page.clock.install();
  const { exhibits, letter } = await openStudio(page);
  const row = page.getByRole('region', { name: 'The Gallery of Us' }).getByRole('listitem').first();
  await row.getByText('Edit photo').click();
  await row.getByLabel('Title').fill('My draft');
  await page.getByLabel('Paragraph 1', { exact: true }).fill('My letter');
  letter.updatedAt = exhibits[0].updatedAt = new Date(1000).toISOString();
  exhibits[0].thumbnailUrl = '/content/photos/02-small.webp';
  await page.clock.fastForward('05:01:00');
  await expect(row.locator('img')).toHaveAttribute('src', exhibits[0].thumbnailUrl);
  await expect(page.getByLabel('Paragraph 1', { exact: true })).toHaveValue('My letter');
  await row.getByText('Save changes').click();
  await expect(row.getByRole('alert')).toHaveText('Newer photo saved.');
  await expect(row.getByLabel('Title')).toHaveValue('My draft');
});
