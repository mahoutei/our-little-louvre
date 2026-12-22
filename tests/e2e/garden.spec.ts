import { expect, test } from '@playwright/test';
import { observeWalkthrough, walkTo } from './walkthrough';

test('the fountain moves nearby and the right-hand lane leads beyond it', async ({ page }) => {
  test.setTimeout(155_000);
  await page.setViewportSize({ width: 390, height: 740 });
  await observeWalkthrough(page);
  await page.goto('/');
  for (const name of ['Skip opening', 'Use brass key']) {
    await page.getByRole('button', { name, exact: true }).click();
  }
  await expect(page.getByRole('heading', { name: 'The Gallery of Us' })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.museumWalk?.().fountain)).toBe(true);
  expect(await page.evaluate(() => window.museumWalk?.().sunlit)).toBe(true);

  const frames = () => page.evaluate(() => window.museumWalk?.().frames ?? 0);
  const idleFrames = async () => {
    const before = await frames();
    await page.waitForTimeout(1100);
    return await frames() - before;
  };
  await expect.poll(idleFrames, { timeout: 9000 }).toBe(0);
  await walkTo(page, 'w', 'z', -5.3, -1);
  await expect.poll(idleFrames, { timeout: 9000 }).toBeGreaterThan(0);
  expect(await idleFrames()).toBeLessThanOrEqual(14);

  const menu = page.getByRole('button', { name: 'Visit menu' });
  await menu.click();
  await expect.poll(idleFrames, { timeout: 9000 }).toBe(0);
  await menu.press('Escape');
  await expect.poll(idleFrames, { timeout: 9000 }).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(idleFrames, { timeout: 9000 }).toBe(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(idleFrames, { timeout: 9000 }).toBeGreaterThan(0);

  await walkTo(page, 'd', 'x', 3.1, 1);
  await walkTo(page, 'w', 'z', -17, -1);
  await expect.poll(idleFrames, { timeout: 9000 }).toBe(0);
});
