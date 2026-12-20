import { getServiceClient, isServiceRoleConfigured } from '@/lib/supabase';
import { requireUser } from '@/lib/auth';
import { roomCodeSchema, roomSettingsPatchSchema } from '@/lib/validation';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

/**
 * Fetch safe room state, player roster, active round prompt (NO secret solution),
 * recent moves (for members), and final standings when finished.
 */
export async function GET(request, { params }) {
  const { code } = await params;
  const parsedCode = roomCodeSchema.safeParse(code);
  if (!parsedCode.success) return errorResponse(request, 'Invalid room code', 400);

  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const { data: room } = await service
    .from('multiplayer_rooms')
    .select('id, room_code, game_id, host_user_id, status, max_players, current_round, total_rounds, is_private, expires_at, started_at, ended_at, games(slug, title, accent_color)')
    .eq('room_code', parsedCode.data)
    .maybeSingle();

  if (!room) return errorResponse(request, 'Room not found', 404, 'ROOM_NOT_FOUND');

  const { data: players } = await service
    .from('room_players')
    .select('user_id, display_name, is_ready, is_host, score, last_seen_at')
    .eq('room_id', room.id)
    .order('joined_at', { ascending: true });

  const isMember = (players || []).some((p) => p.user_id === auth.user.id);
  const { searchParams } = new URL(request.url);
  const wantsSpectate = searchParams.get('spectate') === '1' && !room.is_private;

  // Non-members only receive minimal lobby preview unless spectating a public room
  if (!isMember && !wantsSpectate) {
    return jsonResponse(request, {
      isMember: false,
      canSpectate: !room.is_private,
      preview: {
        roomCode: room.room_code,
        game: room.games,
        status: room.status,
        maxPlayers: room.max_players,
        playerCount: (players || []).length,
        expired: new Date(room.expires_at).getTime() < Date.now()
      }
    });
  }

  let currentRound = null;
  let moves = [];
  if (room.status === 'active' && room.current_round > 0) {
    const { data: roundRow } = await service
      .from('game_rounds')
      .select('id, round_number, prompt_payload, solution_payload, active_turn_user_id, started_at')
      .eq('room_id', room.id)
      .eq('round_number', room.current_round)
      .maybeSingle();

    if (roundRow) {
      const safePrompt = { ...(roundRow.prompt_payload || {}) };
      if (room.games?.slug === 'jackaroo' && roundRow.solution_payload?.hands) {
        safePrompt.myHand = roundRow.solution_payload.hands[auth.user.id] || [];
      }
      if (safePrompt.type === 'imposter' && roundRow.solution_payload) {
        const sol = roundRow.solution_payload;
        if (sol.imposterUid && sol.chosenPair) {
          const isImposter = sol.imposterUid === auth.user.id;
          safePrompt.myRole = isImposter ? 'imposter' : 'crew';
          safePrompt.myWord = isImposter ? null : sol.chosenPair.crew;
          safePrompt.topicHint = sol.chosenPair.hint;
          if (safePrompt.phase === 'result') {
            safePrompt.imposterUid = sol.imposterUid;
            safePrompt.secretWord = sol.chosenPair.crew;
          }
        }
      }
      currentRound = {
        id: roundRow.id,
        round_number: roundRow.round_number,
        prompt_payload: safePrompt,
        active_turn_user_id: roundRow.active_turn_user_id,
        started_at: roundRow.started_at
      };
      const { data: moveRows } = await service
        .from('game_moves')
        .select('id, user_id, seq_number, move_payload, score_delta, created_at')
        .eq('round_id', roundRow.id)
        .order('seq_number', { ascending: true })
        .limit(40);
      moves = (moveRows || []).map((m) => ({
        id: m.id,
        userId: m.user_id,
        seqNumber: m.seq_number,
        scoreDelta: m.score_delta,
        guess: m.move_payload?.guess,
        marks: m.move_payload?.marks || [],
        exact: m.move_payload?.exact,
        createdAt: m.created_at
      }));
    }
  }

  let matchResult = null;
  if (room.status === 'finished') {
    const { data: mr } = await service
      .from('match_results')
      .select('id, winner_user_id, standings, completed_at')
      .eq('room_id', room.id)
      .maybeSingle();
    matchResult = mr;
  }

  return jsonResponse(request, {
    isMember,
    isSpectator: !isMember && wantsSpectate,
    room,
    players: players || [],
    currentRound,
    moves,
    matchResult,
    invitePath: `/multiplayer?code=${room.room_code}`
  });
}

/**
 * Host-only room settings update while in 'waiting' status.
 */
export async function PATCH(request, { params }) {
  const { code } = await params;
  const parsedCode = roomCodeSchema.safeParse(code);
  if (!parsedCode.success) return errorResponse(request, 'Invalid room code', 400);

  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const parsed = roomSettingsPatchSchema.safeParse(body);
  if (!parsed.success) return errorResponse(request, 'Invalid room settings', 400);

  const service = getServiceClient();
  const { data: room } = await service
    .from('multiplayer_rooms')
    .select('id, host_user_id, status')
    .eq('room_code', parsedCode.data)
    .maybeSingle();

  if (!room) return errorResponse(request, 'Room not found', 404, 'ROOM_NOT_FOUND');
  if (room.host_user_id !== auth.user.id) return errorResponse(request, 'Host privileges required', 403, 'HOST_ONLY');
  if (room.status !== 'waiting' && room.status !== 'finished') {
    return errorResponse(request, 'Finish or wait before switching game', 409, 'ROOM_ACTIVE');
  }

  const updates = { last_activity_at: new Date().toISOString() };
  if (room.status === 'finished') {
    updates.status = 'waiting';
    updates.current_round = 0;
    updates.started_at = null;
    updates.ended_at = null;
    await service.from('room_players').update({ score: 0, is_ready: true }).eq('room_id', room.id);
    await service.from('match_results').delete().eq('room_id', room.id);
    await service.from('game_rounds').delete().eq('room_id', room.id);
  }
  if (parsed.data.maxPlayers) updates.max_players = parsed.data.maxPlayers;
  if (parsed.data.totalRounds) updates.total_rounds = parsed.data.totalRounds;
  if (parsed.data.gameSlug) {
    const { data: game } = await service
      .from('games')
      .select('id, supports_multiplayer')
      .eq('slug', parsed.data.gameSlug)
      .eq('is_active', true)
      .maybeSingle();
    if (!game?.supports_multiplayer) return errorResponse(request, 'Unsupported multiplayer game', 400);
    updates.game_id = game.id;
  }

  const { data: updated, error } = await service
    .from('multiplayer_rooms')
    .update(updates)
    .eq('id', room.id)
    .select('id, room_code, game_id, status, max_players, total_rounds')
    .single();

  if (error) return errorResponse(request, 'Failed to update room settings', 500, 'DB_ERROR');
  return jsonResponse(request, { room: updated });
}

/**
 * Host-only room cancellation.
 */
export async function DELETE(request, { params }) {
  const { code } = await params;
  const parsedCode = roomCodeSchema.safeParse(code);
  if (!parsedCode.success) return errorResponse(request, 'Invalid room code', 400);

  const auth = await requireUser(request);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'UNAUTHORIZED');
  if (!isServiceRoleConfigured()) return errorResponse(request, 'Service not configured', 503, 'DB_UNCONFIGURED');

  const service = getServiceClient();
  const { data: room } = await service
    .from('multiplayer_rooms')
    .select('id, host_user_id')
    .eq('room_code', parsedCode.data)
    .maybeSingle();

  if (!room) return errorResponse(request, 'Room not found', 404, 'ROOM_NOT_FOUND');
  if (room.host_user_id !== auth.user.id) return errorResponse(request, 'Host privileges required', 403, 'HOST_ONLY');

  await service
    .from('multiplayer_rooms')
    .update({ status: 'cancelled', ended_at: new Date().toISOString() })
    .eq('id', room.id);

  return jsonResponse(request, { cancelled: true });
}
