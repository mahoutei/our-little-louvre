import { createClient } from '@supabase/supabase-js';

export const demoMode = import.meta.env.VITE_DEMO_MODE === '1';
export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

export const supabaseConfigured = Boolean(supabaseUrl && key);
export const supabase = !demoMode && supabaseUrl && key
  ? createClient(supabaseUrl, key, {
      // Let Supabase manage the PKCE verifier here. Only email delivery goes through the guest list.
      global: {
        fetch: (input, init) => {
          const url = new URL(input instanceof Request ? input.url : input);
          if (!url.pathname.endsWith('/auth/v1/otp')) return fetch(input, init);
          return fetch('/api/auth/sign-in', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: init?.body,
          });
        },
      },
      auth: {
        flowType: 'pkce',
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

export const RETURN_TO_KEY = 'louvre.returnTo';
