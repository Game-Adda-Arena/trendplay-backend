import { getAnonClient } from '@/lib/supabase';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return errorResponse(request, 'Authentication required', 401, 'UNAUTHORIZED');

  try {
    const client = getAnonClient(token);
    const { data, error } = await client.rpc('cosmetics_get');
    if (error) return errorResponse(request, error.message || 'Failed to load cosmetics', 500, 'RPC_ERROR');
    return jsonResponse(request, data);
  } catch {
    return errorResponse(request, 'Failed to load cosmetics', 500, 'RPC_ERROR');
  }
}
