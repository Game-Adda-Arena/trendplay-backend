import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function DELETE(request, { params }) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'moderator']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const { word: rawWord } = await params;
  const word = String(rawWord || '').trim().toUpperCase();
  if (!/^[A-Z]{3,12}$/.test(word)) {
    return errorResponse(request, 'Invalid word', 400);
  }

  const service = getServiceClient();
  const { error } = await service.from('custom_dictionary_words').delete().eq('word', word);
  if (error) return errorResponse(request, error.message, 500, 'DB_ERROR');

  await writeAuditLog(service, {
    adminUserId: auth.admin.id,
    action: 'dictionary_word_deleted',
    targetType: 'custom_dictionary_words',
    targetId: word,
    details: { word }
  });

  return jsonResponse(request, { ok: true, deleted: word });
}
