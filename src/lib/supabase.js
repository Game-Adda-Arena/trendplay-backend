import { createClient } from '@supabase/supabase-js';

if (typeof window !== 'undefined') {
  throw new Error('gameadda-backend supabase server clients cannot run in the browser.');
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

export function isSupabaseConfigured() {
  return Boolean(supabaseUrl && anonKey);
}

export function isServiceRoleConfigured() {
  return Boolean(supabaseUrl && serviceKey);
}

export function getAnonClient(accessToken) {
  if (!supabaseUrl || !anonKey) {
    throw new Error('Supabase URL/Anon key not configured.');
  }
  return createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined
  });
}

export function getServiceClient() {
  if (!supabaseUrl || !serviceKey) {
    throw new Error('Supabase service-role key not configured.');
  }
  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}
