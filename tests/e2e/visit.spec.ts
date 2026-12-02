import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { observeWalkthrough, walkTo } from './walkthrough';

async function takeBrassKey(page: Page) {
  await page.getByRole('button', { name: 'Skip opening' }).click();
  await page.getByRole('button', { name: 'Take the brass key' }).click();
}

test('the photo-only visit supports the keyboard, focus return, and the letter', async ({ page }) => {
  await page.goto('/');
  const browse = page.getByRole('button', { name: 'Browse photos' });
  await browse.focus();
  await page.keyboard.press('Enter');
  const photograph = page.getByRole('button', { name: 'After the Rain' });
  await photograph.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAccessibleName('After the Rain');
  await expect(dialog).toContainText('The sidewalks were still shining');
  await expect(dialog.getByRole('button', { name: 'Edit photo', exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Remove photo', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(photograph).toBeFocused();
  await page.getByRole('button', { name: 'Read the letter' }).click();
  await expect(dialog).toHaveAccessibleName('A Letter for You');
  await expect(dialog).toContainText('Dear you,');
  await dialog.getByRole('button', { name: 'Back to photograph' }).click();
  await expect(dialog).toHaveAccessibleName('The Story Is Still Being Written');
});

test('a failed close-up still opens the exhibit with its small image and caption', async ({ page }) => {
  await page.route('**/content/photos/01.webp', (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Browse photos' }).click();
  await page.getByRole('button', { name: 'After the Rain' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('img')).toHaveAttribute('src', '/content/photos/01-small.webp');
  await expect(dialog).toContainText('We walked the long way back.');
  await dialog.getByRole('button', { name: 'Close exhibit' }).click();
  await expect(dialog).toHaveCount(0);
});

test('if WebGL is unavailable, the photo-only visit still opens the letter', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: function (this: HTMLCanvasElement, type: string, ...options: unknown[]) {
      return type.includes('webgl') ? null : Reflect.apply(original, this, [type, ...options]);
    } });
  });
  await page.goto('/');
  await takeBrassKey(page);
  await expect(page.getByRole('heading', { name: 'The walkthrough is unavailable' })).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Browse photos' }).click();
  await page.getByRole('button', { name: 'Read the letter' }).click();
  await expect(page.getByRole('dialog')).toContainText('Dear you,');
});

test('a missing gallery model leaves the collection available', async ({ page }) => {
  await page.route('**/models/gallery.glb', (route) => route.fulfill({ status: 404, body: 'Missing model' }));
  await page.goto('/');
  await takeBrassKey(page);
  await page.getByRole('button', { name: 'Approach the temple doors' }).click();
  await page.getByRole('button', { name: 'Use brass key' }).click();
  await expect(page.getByRole('heading', { name: 'The walkthrough is unavailable' })).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Browse photos' }).click();
  await expect(page.getByRole('heading', { name: 'The Gallery of Us' })).toBeVisible();
});

test('a failed courtyard load can be retried without reopening the invitation', async ({ page }) => {
  await page.route('**/models/courtyard.glb', (route) => route.fulfill({ status: 503, body: 'Temporarily unavailable' }));
  await page.goto('/');
  await takeBrassKey(page);
  await expect(page.getByRole('heading', { name: 'The walkthrough is unavailable' })).toBeVisible();
  await page.unroute('**/models/courtyard.glb');
  await page.getByRole('button', { name: 'Retry walkthrough' }).click();
  await expect(page.getByRole('heading', { name: 'The Courtyard' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approach the temple doors' })).toBeVisible();
});

test('the rendered gallery is walkable and the finale opens in place', async ({ page }) => {
  // Software WebGL renders at a low frame rate; the finale is roughly 30 m from the entrance.
  test.setTimeout(170_000);
  await observeWalkthrough(page);
  await page.addInitScript(() => {
    const audio = { loops: 0, latches: 0, suspends: 0, resumes: 0, volumes: [] as number[] };
    let output: GainNode | undefined;
    Object.assign(window, { afterHoursAudio: audio, afterHoursOutput: () => output?.gain.value });
    const createGain = AudioContext.prototype.createGain;
    AudioContext.prototype.createGain = function () {
      const gain = createGain.call(this);
      output ??= gain;
      return gain;
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop) audio.loops++;
      else audio.latches++;
      return start.apply(this, args);
    };
    const suspend = AudioContext.prototype.suspend;
    AudioContext.prototype.suspend = async function () {
      await suspend.call(this);
      audio.suspends++;
    };
    const resume = AudioContext.prototype.resume;
    AudioContext.prototype.resume = async function () {
      await resume.call(this);
      audio.resumes++;
    };
    const fade = AudioParam.prototype.setTargetAtTime;
    AudioParam.prototype.setTargetAtTime = function (...args) {
      audio.volumes.push(args[0]);
      return fade.apply(this, args);
    };
  });
  const audio = () => page.evaluate(() => (window as unknown as {
    afterHoursAudio: { loops: number; latches: number; suspends: number; resumes: number; volumes: number[] };
  }).afterHoursAudio);
  const outputVolume = () => page.evaluate(() => (window as unknown as { afterHoursOutput: () => number }).afterHoursOutput());
  const setHidden = (hidden: boolean) => page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await page.goto('/');
  await page.getByRole('button', { name: 'Enable sound' }).click();
  await expect(page.getByRole('button', { name: 'Turn sound off' })).toBeVisible();
  expect((await audio()).loops).toBe(0);
  await takeBrassKey(page);
  const goToDoor = page.getByRole('button', { name: 'Approach the temple doors' });
  await expect(goToDoor).toBeVisible();
  await expect.poll(async () => (await audio()).loops).toBe(2);
  const beforeBackground = await audio();
  await setHidden(true);
  await expect.poll(async () => (await audio()).suspends).toBeGreaterThan(beforeBackground.suspends);
  await setHidden(false);
  await expect.poll(async () => (await audio()).resumes).toBeGreaterThan(beforeBackground.resumes);
  await expect(page.getByRole('button', { name: 'Use brass key' })).toHaveCount(0);
  await goToDoor.click();
  await expect(page.getByRole('button', { name: 'Use brass key' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'The Courtyard' })).toBeVisible();
  await page.keyboard.press('e');
  await page.keyboard.press('e');
  await expect(page.getByRole('heading', { name: 'The Gallery of Us' })).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await audio()).latches).toBe(1);
  await expect.poll(async () => (await audio()).volumes.at(-1)).toBeCloseTo(0.34);
  await page.mouse.click(400, 260);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => document.pointerLockElement)).toBeNull();
  await walkTo(page, 'a', 'x', -3.1, -1);
  await walkTo(page, 'w', 'z', -16.12, -1);
  await walkTo(page, 'd', 'x', -0.3, 1);
  await page.keyboard.down('w');
  const inspect = page.getByRole('button', { name: 'The Story Is Still Being Written' });
  try { await expect(inspect).toBeVisible({ timeout: 75_000 }); }
  finally { await page.keyboard.up('w'); }
  const box = (await inspect.boundingBox())!;
  const touch = { pointerType: 'touch', pointerId: 1, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  await inspect.focus();
  // Keep the finale reachable even if a browser omits the synthetic click after a tap.
  await inspect.dispatchEvent('pointerdown', touch);
  await inspect.dispatchEvent('pointerup', touch);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Read the letter' }).click();
  await expect(dialog).toHaveAccessibleName('A Letter for You');
  await expect(dialog.locator('.letter-body p').first()).toHaveCSS('opacity', '1');
  await expect.poll(async () => (await audio()).volumes.at(-1)).toBeCloseTo(0.09);
  await page.keyboard.press('Escape');
  await expect(inspect).toBeFocused();
  await expect.poll(async () => (await audio()).volumes.at(-1)).toBeCloseTo(0.34);
  await page.getByRole('button', { name: 'Visit menu' }).click();
  await page.getByRole('button', { name: 'Browse photos' }).click();
  await expect.poll(outputVolume).toBe(0);
  await page.getByRole('button', { name: 'Back to museum' }).click();
  await expect.poll(outputVolume).toBe(1);
  await expect(inspect).toBeVisible();
  await page.getByRole('button', { name: 'Visit menu' }).click();
  await page.getByRole('button', { name: 'Reset view' }).click();
  await expect(inspect).toHaveCount(0);
});

test.describe('phone controls', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('two thumbs can move and look, and lifting both stops the view', async ({ page, context }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await takeBrassKey(page);
    const joystick = page.getByTestId('joystick');
    await expect(joystick).toBeVisible();
    await expect(page.locator('.room-reveal')).toHaveCSS('opacity', '0');
    const bounds = (await joystick.boundingBox())!;
    const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    const clip = { x: 104, y: 315, width: 180, height: 220 };
    const before = await page.screenshot({ clip });
    const input = await context.newCDPSession(page);
    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
      { ...center, id: 1 }, { x: 240, y: 445, id: 2 },
    ] });
    await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [
      { x: center.x, y: center.y - 24, id: 1 }, { x: 308, y: 454, id: 2 },
    ] });
    await expect(joystick.locator('.joystick-knob')).not.toHaveAttribute('style', 'transform: translate(0px, 0px);');
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(joystick.locator('.joystick-knob')).toHaveAttribute('style', 'transform: translate(0px, 0px);');
    await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(false);
    const released = await page.screenshot({ clip });
    await page.waitForTimeout(400);
    expect((await page.screenshot({ clip })).equals(released)).toBe(true);
    await page.getByRole('button', { name: 'Approach the temple doors' }).tap();
    await page.getByRole('button', { name: 'Use brass key' }).tap();
    await expect(page.getByRole('heading', { name: 'The Gallery of Us' })).toBeVisible();
  });
});
