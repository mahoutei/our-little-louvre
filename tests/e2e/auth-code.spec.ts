import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import manifest from '../../public/content/exhibits.json' with { type: 'json' };

const museum = 'http://127.0.0.1:4174';
const authProject = 'https://gallery-fixture.supabase.invalid';
const callback = `${museum}/auth/callback`;
const guest = { id: 'fixture-guest', email: 'guest@example.invalid', name: 'Guest', role: 'PARTNER' };
const memberView = { member: guest, museum: { name: 'Our Little Louvre' } };
const collection = { ...memberView, manifest, wing: { capacity: 6, total: 0, alleys: [] } };
const session = { access_token: 'fixture-session', refresh_token: 'fixture-refresh', expires_in: 3600,
  token_type: 'bearer', user: { id: guest.id, email: guest.email, app_metadata: {}, user_metadata: {} } };

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

async function mockSignIn(page: Page) {
  const requests = { emails: 0, codes: 0, confirmations: 0, exchanges: 0 };
  let challenge = '';
  await page.route(`${museum}/api/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/sign-in') {
      expect(route.request().method()).toBe('POST');
      expect(url.search).toBe('');
      const body = route.request().postDataJSON();
      expect(body.code_challenge_method).toBe('s256');
      challenge = body.code_challenge;
      expect(challenge).toBeTruthy();
      if (body.email === guest.email) requests.emails++;
      return route.fulfill({ status: 202, json: {} });
    }
    expect(route.request().headers().authorization).toBe(`Bearer ${session.access_token}`);
    if (url.pathname === '/api/me') return route.fulfill({ json: memberView });
    if (url.pathname === '/api/studio') {
      const { letterTitle, letterParagraphs } = manifest.finale;
      return route.fulfill({ json: { collection, letter: { title: letterTitle, paragraphs: letterParagraphs, updatedAt: new Date(0).toISOString() } } });
    }
    expect(url.pathname).toBe('/api/collection');
    return route.fulfill({ json: { collection } });
  });
  await page.route(`${authProject}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { 'access-control-allow-origin': museum, 'x-supabase-api-version': '2024-01-01',
      'access-control-expose-headers': 'x-supabase-api-version' };
    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { ...headers, 'access-control-allow-methods': 'POST',
        'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? 'content-type' } });
    }
    if (url.pathname === '/auth/v1/verify' && request.method() === 'GET') {
      expect(url.searchParams.get('token')).toBe('fixture-token');
      expect(url.searchParams.get('redirect_to')).toBe(callback);
      requests.confirmations++;
      return route.fulfill({ status: 302, headers: { location: `${callback}?code=fixture-link` } });
    }
    if (url.pathname === '/auth/v1/verify') {
      expect(request.postDataJSON()).toMatchObject({ email: guest.email, token: '012345', type: 'email' });
      requests.codes++;
      if (requests.emails === 1) {
        return route.fulfill({ status: 403, headers, json: { code: 'otp_expired', msg: 'Token has expired' } });
      }
      return route.fulfill({ headers, json: session });
    }
    expect(url.searchParams.get('grant_type')).toBe('pkce');
    const body = request.postDataJSON();
    expect(body.auth_code).toBe('fixture-link');
    expect(createHash('sha256').update(body.code_verifier).digest('base64url')).toBe(challenge);
    requests.exchanges++;
    return route.fulfill({ headers, json: session });
  });
  return requests;
}

test('an invited guest can resend an expired code and open the museum in the same tab', async ({ page }) => {
  const requests = await mockSignIn(page);
  await page.clock.install();
  await page.goto(museum);

  const email = page.getByLabel('Email address');
  const send = page.getByRole('button', { name: 'Send my sign-in link' });
  await email.fill('uninvited@example.invalid');
  await send.click();
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
  expect(requests.emails).toBe(0);
  await page.getByRole('button', { name: 'Change email' }).click();

  await email.fill(guest.email);
  await send.click();
  const code = page.getByLabel('Six-digit code');
  await expect(code).toBeHidden();
  await page.getByText('Use a code instead', { exact: true }).click();
  const open = page.getByRole('button', { name: 'Open the museum' });
  await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
  await code.fill('012');
  await open.click();
  await expect(page.getByRole('alert')).toContainText('Enter all six digits');
  expect(requests.codes).toBe(0);
  await code.fill('012345');
  await open.click();
  await expect(page.getByRole('alert')).toContainText('request a new code');

  await expect(page.getByRole('button', { name: /^Resend in/ })).toBeDisabled();
  await page.clock.fastForward(61_000);
  await page.getByRole('button', { name: 'Resend email' }).click();
  await expect(code).toHaveValue('');
  await code.fill('0 1 2 3 4 5');
  await open.click();
  // The first authenticated visit loads the walkthrough modules from a cold Vite server.
  await expect(page.getByRole('button', { name: 'Skip opening' })).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(`${museum}/`);
  expect(requests).toEqual({ emails: 2, codes: 2, confirmations: 0, exchanges: 0 });
});

test('the default sign-in email opens the museum from its link', async ({ page }) => {
  const requests = await mockSignIn(page);
  await page.goto(museum);
  await page.getByLabel('Email address').fill(guest.email);
  const send = page.getByRole('button', { name: 'Send my sign-in link' });
  await expect(send).toBeVisible();
  await send.click();
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
  await expect(page.getByText(/open the sign-in link in this browser/i)).toBeVisible();
  await expect(page.getByLabel('Six-digit code')).toBeHidden();

  const confirmation = `${authProject}/auth/v1/verify?token=fixture-token&type=magiclink&redirect_to=${encodeURIComponent(callback)}`;
  await page.goto(confirmation);
  await expect(page).toHaveURL(`${museum}/`);
  await expect(page.getByRole('button', { name: 'Skip opening' })).toBeVisible();
  expect(requests).toEqual({ emails: 1, codes: 0, confirmations: 1, exchanges: 1 });
});

test('the guarded email link waits for confirmation and returns the guest to the studio', async ({ page }) => {
  const requests = await mockSignIn(page);
  await page.goto(`${museum}/studio`);
  await page.getByLabel('Email address').fill(guest.email);
  await page.getByRole('button', { name: 'Send my sign-in link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();

  const confirmation = `${authProject}/auth/v1/verify?token=fixture-token&type=email&redirect_to=${encodeURIComponent(callback)}`;
  await page.goto(`${callback}#confirmation_url=${encodeURIComponent(confirmation)}`);
  const proceed = page.getByRole('button', { name: 'Continue with email link' });
  await expect(proceed).toBeVisible();
  expect(requests.confirmations).toBe(0);
  await proceed.click();
  await expect(page).toHaveURL(`${museum}/studio`);
  await expect(page.getByRole('heading', { name: 'What should the museum hold?' })).toBeVisible();
  expect(requests).toEqual({ emails: 1, codes: 0, confirmations: 1, exchanges: 1 });
});
