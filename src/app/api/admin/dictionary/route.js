import { getServiceClient } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'moderator']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const url = new URL(request.url);
  const source = (url.searchParams.get('source') || '').trim();
  const q = (url.searchParams.get('q') || '').trim().toUpperCase();

  const service = getServiceClient();
  let query = service
    .from('custom_dictionary_words')
    .select('word, word_length, source, created_at')
    .order('created_at', { ascending: false })
    .limit(200);

  if (source) query = query.eq('source', source);
  if (q) query = query.ilike('word', `%${q}%`);

  const { data, error } = await query;
  if (error) return errorResponse(request, error.message, 500, 'DB_ERROR');
  return jsonResponse(request, { words: data || [] });
}
