import { expect, test } from '@playwright/test';

test('offers optional sound without loading audio or 3D assets before a choice', async ({ page }) => {
  const audio: string[] = [];
  const models: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.includes('/media/after-hours-audio/')) audio.push(url);
    if (/\/models\/|\/assets\/Museum-/.test(url)) models.push(url);
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const enable = page.getByRole('button', { name: 'Enable sound', exact: true });
  await expect(enable).toBeVisible({ timeout: 5000 });
  expect(audio).toEqual([]);
  expect(models).toEqual([]);
  await enable.press('Enter');
  const off = page.getByRole('button', { name: 'Turn sound off', exact: true });
  await expect(off).toBeVisible();
  expect(new Set(audio).size).toBe(3);
  expect(models).toEqual([]);
  await off.press('Enter');
  await expect(enable).toBeFocused();
});

test('a failed audio load is retryable while the silent invitation is usable', async ({ page }) => {
  const assets = '**/media/after-hours-audio/**';
  await page.route(assets, (route) => route.abort());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Enable sound', exact: true }).click({ timeout: 5000 });
  const retry = page.getByRole('button', { name: 'Retry sound', exact: true });
  await expect(retry).toBeVisible();
  await page.getByRole('button', { name: 'Skip opening' }).click();
  await expect(page.getByRole('button', { name: 'Take the brass key' })).toBeFocused();
  await page.unroute(assets);
  await retry.click();
  await expect(page.getByRole('button', { name: 'Turn sound off', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Browse photos' }).click();
  await expect(page.getByRole('heading', { name: 'The Gallery of Us' })).toBeVisible();
});
