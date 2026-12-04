import { describe, expect, it } from 'vitest';
import { safeConfirmationUrl, safeReturnTo } from '../../shared/validation';

describe('safeReturnTo', () => {
  it.each(['/', '/studio', '/studio?tab=letter'])('keeps the local path %s', (value) => {
    expect(safeReturnTo(value)).toBe(value);
  });

  it.each([
    null,
    undefined,
    '',
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    '/\tevil.example',
  ])('falls back to the home page for %s', (value) => {
    expect(safeReturnTo(value)).toBe('/');
  });
});

describe('safeConfirmationUrl', () => {
  const authProject = 'https://museum.supabase.co';
  const callback = 'https://museum.example/auth/callback';
  const confirmation = `${authProject}/auth/v1/verify?token=example&type=magiclink&redirect_to=${encodeURIComponent(callback)}`;

  it.each(['magiclink', 'signup', 'email'])('keeps the %s confirmation URL for this project and callback', (type) => {
    const url = confirmation.replace('type=magiclink', `type=${type}`);
    expect(safeConfirmationUrl(url, authProject, callback)).toBe(url);
  });

  it.each([
    'javascript:alert(1)',
    confirmation.replace('museum.supabase.co', 'other.supabase.co'),
    confirmation.replace('/verify', '/logout'),
    confirmation.replace(encodeURIComponent(callback), encodeURIComponent('https://other.example/')),
    `${confirmation}&redirect_to=https://other.example/`,
    confirmation.replace('type=magiclink', 'type=recovery'),
  ])('rejects an unexpected confirmation destination %s', (value) => {
    expect(safeConfirmationUrl(value, authProject, callback)).toBeNull();
  });
});
