import type { Member } from '@prisma/client';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import type { Handler, MiddlewareHandler } from 'hono';
import { pausedMessageFor } from '../shared/pause.js';
import { ApiError, readJson } from './http.js';
import { env, guestListReady, isAllowedEmail, nameFor, roleFor, serverReady } from './env.js';
import { prisma } from './prisma.js';
import { supabaseAdmin } from './supabase.js';

export type AppBindings = {
  Variables: {
    member: Member;
  };
};

export const requireMember: MiddlewareHandler<AppBindings> = async (c, next) => {
  if (!serverReady()) throw new ApiError(503, 'The museum backend is not configured yet.');
  if (!guestListReady()) throw new ApiError(503, 'The guest list is empty. Add OWNER_EMAIL and PARTNER_EMAIL.');

  const header = c.req.header('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
  if (!token) throw new ApiError(401, 'Sign in to enter the museum.');

  const { data, error } = await supabaseAdmin().auth.getUser(token);
  if (isAuthRetryableFetchError(error) || (error?.status ?? 0) >= 500) {
    throw new ApiError(503, 'The museum could not check your key. Try again in a moment.');
  }
  const email = data.user?.email?.trim().toLowerCase();
  if (error || !data.user || !email) throw new ApiError(401, 'Your key has expired. Sign in again.');
  if (!isAllowedEmail(email)) throw new ApiError(403, 'This museum is kept for two people.');

  let member = await prisma.member.findUnique({ where: { authId: data.user.id } });
  if (!member) {
    // Concurrent first requests would otherwise both try to create the same row.
    member = await prisma.member.upsert({
      where: { email },
      update: { authId: data.user.id },
      create: {
        authId: data.user.id,
        email,
        name: nameFor(email),
        role: roleFor(email),
      },
    });
  }

  if (member.email !== email) throw new ApiError(403, 'This museum is kept for two people.');
  c.set('member', member);
  await next();
};

/**
 * The owner can keep preparing a surprise while the partner's session exists but
 * reveals no collection data. /api/me stays readable so the browser knows which
 * holding page to show.
 */
export function pauseMessageFor(member: Member): string | null {
  return pausedMessageFor(member.role, env.partnerPaused, env.partnerPausedMessage);
}

export const requireOpenMuseum: MiddlewareHandler<AppBindings> = async (c, next) => {
  const pause = pauseMessageFor(c.get('member'));
  if (pause) throw new ApiError(423, pause);
  await next();
};

export const requestSignIn: Handler<AppBindings> = async (c) => {
  const key = env.supabasePublishableKey || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!serverReady() || !guestListReady() || !key) throw new ApiError(503, 'Sign-in is not configured.');
  if (!c.req.header('Content-Type')?.startsWith('application/json')) throw new ApiError(415, 'Expected JSON.');
  const body = await readJson<Record<string, unknown>>(c);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const challenge = body?.code_challenge;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || body?.code_challenge_method !== 's256'
    || typeof challenge !== 'string' || !/^[\w-]{43}$/.test(challenge)) {
    throw new ApiError(400, 'Invalid sign-in request.');
  }

  // Mask the fast path for unknown addresses and never expose per-address provider errors.
  const minimumWait = new Promise((resolve) => setTimeout(resolve, 1500));
  if (isAllowedEmail(email)) {
    const previewOrigin = c.req.header('Origin') === 'https://meandmyhippo.vercel.app'
      ? 'https://meandmyhippo.vercel.app'
      : 'https://our-little-louvre-staging-mahouteis-projects.vercel.app';
    const origin = process.env.VERCEL_ENV === 'production' ? 'https://our-little-louvre.vercel.app'
      : process.env.VERCEL_ENV === 'preview' ? previewOrigin
      : 'http://localhost:5173';
    const url = new URL('/auth/v1/otp', env.supabaseUrl);
    url.searchParams.set('redirect_to', `${origin}/auth/callback`);
    const response = await fetch(url, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code_challenge: challenge, code_challenge_method: 's256', create_user: true }),
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (!response?.ok) console.error('Sign-in email request failed.', response?.status ?? 'connection error');
  }
  await minimumWait;
  return c.json({}, 202);
};

export function memberView(member: Member) {
  return {
    id: member.id,
    name: member.name,
    email: member.email,
    role: member.role,
  };
}
