import { createClient } from '@supabase/supabase-js';

export const demoMode = import.meta.env.VITE_DEMO_MODE === '1';
export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

export const supabaseConfigured = Boolean(supabaseUrl && key);
export const supabase = !demoMode && supabaseUrl && key
  ? createClient(supabaseUrl, key, {
      auth: {
        flowType: 'pkce',
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

export const RETURN_TO_KEY = 'louvre.returnTo';
