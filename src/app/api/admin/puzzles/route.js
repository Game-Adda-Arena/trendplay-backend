import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { adminPuzzleCreateSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function GET(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'editor']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const { data, error } = await service
    .from('daily_puzzles')
    .select('id, puzzle_date, difficulty, is_published, max_attempts, public_payload, created_at, games(slug, title)')
    .order('puzzle_date', { ascending: false })
    .limit(50);

  if (error) return errorResponse(request, 'Failed to load puzzles', 500, 'DB_ERROR');
  return jsonResponse(request, { puzzles: data || [] });
}

export async function POST(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'editor']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = adminPuzzleCreateSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, parsed.error.issues[0]?.message || 'Invalid puzzle payload', 400);
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  if (!parsed.data.solutionPayload || typeof parsed.data.solutionPayload.answer === 'undefined' || String(parsed.data.solutionPayload.answer).trim() === '') {
    return errorResponse(request, 'solutionPayload must include a non-empty answer field', 400, 'INVALID_SOLUTION');
  }

  const service = getServiceClient();
  const { data: game } = await service
    .from('games')
    .select('id, slug')
    .eq('slug', parsed.data.gameSlug)
    .maybeSingle();

  if (!game) return errorResponse(request, 'Game not found', 404, 'NOT_FOUND');

  const { data, error } = await service
    .from('daily_puzzles')
    .upsert(
      {
        game_id: game.id,
        puzzle_date: parsed.data.puzzleDate,
        difficulty: parsed.data.difficulty,
        public_payload: parsed.data.publicPayload,
        solution_payload: parsed.data.solutionPayload,
        max_attempts: parsed.data.maxAttempts ?? null,
        is_published: parsed.data.isPublished,
        created_by: auth.user.id
      },
      { onConflict: 'game_id,puzzle_date' }
    )
    .select('id, puzzle_date, difficulty, is_published')
    .single();

  if (error) return errorResponse(request, 'Failed to save puzzle', 500, 'DB_ERROR');

  await service.from('puzzle_schedule').upsert(
    {
      game_id: game.id,
      daily_puzzle_id: data.id,
      scheduled_date: data.puzzle_date,
      status: data.is_published ? 'published' : 'scheduled',
      scheduled_by: auth.user.id
    },
    { onConflict: 'game_id,scheduled_date' }
  );

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'daily_puzzle.upsert',
    entityType: 'daily_puzzles',
    entityId: data.id,
    metadata: { gameSlug: game.slug, puzzleDate: data.puzzle_date, isPublished: data.is_published }
  });

  return jsonResponse(request, { puzzle: data }, { status: 201 });
}
