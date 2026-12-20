import { getAnonClient } from '@/lib/supabase';
import { cosmeticsEquipSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request) {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return errorResponse(request, 'Authentication required', 401, 'UNAUTHORIZED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = cosmeticsEquipSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid itemId', 400);

  try {
    const client = getAnonClient(token);
    const { data, error } = await client.rpc('cosmetics_equip', { p_item_id: parsed.data.itemId });
    if (error) return errorResponse(request, error.message || 'Cannot equip item', 400, 'EQUIP_REJECTED');
    return jsonResponse(request, data);
  } catch {
    return errorResponse(request, 'Failed to equip item', 500, 'RPC_ERROR');
  }
}
