import { test, expect } from '@playwright/test';

test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});

test('the visitor can pick a destination and resume walking on a phone', async ({page})=>{
  test.setTimeout(110000);
  await page.goto('/');
  await expect(page.getByRole('button',{name:/Open museum map/})).toHaveCount(0);
  for (const name of ['Skip opening','Use brass key']) await page.getByRole('button',{name}).tap({timeout:30000});
  const map = page.getByRole('button',{name:/Open museum map/});
  await expect(map).toBeVisible({timeout:40000});
  await map.tap();
  const guide=page.getByRole('dialog',{name:'Museum map'});
  await expect(guide).toContainText('How We Began');
  await guide.getByRole('button',{name:/Around the World/}).tap();
  await expect(guide).toBeHidden();
  await expect(map).toContainText('Around the World');
  await page.setViewportSize({width:844,height:390});
  await map.tap();
  await guide.getByRole('button',{name:/Stop guiding/}).tap();
  await expect(map).not.toContainText('Around the World');
});
