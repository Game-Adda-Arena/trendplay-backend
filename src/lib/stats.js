import { getIstDateString, getPreviousDateString } from './ist.js';

/**
 * Server-only helper to update player_stats and player_streaks safely after a verified result.
 */
export async function recordVerifiedResultStats(service, { userId, gameId, mode, won, score, durationMs }) {
  const istToday = getIstDateString();

  // Upsert player_stats
  const { data: existingStats } = await service
    .from('player_stats')
    .select('games_played, games_won, total_score, best_score, best_time_ms')
    .eq('user_id', userId)
    .eq('game_id', gameId)
    .maybeSingle();

  const nextBestTime =
    durationMs != null
      ? existingStats?.best_time_ms != null
        ? Math.min(existingStats.best_time_ms, durationMs)
        : durationMs
      : existingStats?.best_time_ms ?? null;

  await service.from('player_stats').upsert(
    {
      user_id: userId,
      game_id: gameId,
      games_played: (existingStats?.games_played || 0) + 1,
      games_won: (existingStats?.games_won || 0) + (won ? 1 : 0),
      total_score: (existingStats?.total_score || 0) + score,
      best_score: Math.max(existingStats?.best_score || 0, score),
      best_time_ms: nextBestTime,
      last_played_at: new Date().toISOString()
    },
    { onConflict: 'user_id,game_id' }
  );

  // Update daily streak only on verified daily wins
  if (mode === 'daily' && won) {
    const { data: existingStreak } = await service
      .from('player_streaks')
      .select('current_streak, longest_streak, last_completed_date')
      .eq('user_id', userId)
      .eq('game_id', gameId)
      .maybeSingle();

    const yesterday = getPreviousDateString(istToday);
    let current = 1;
    if (existingStreak?.last_completed_date === istToday) {
      current = existingStreak.current_streak;
    } else if (existingStreak?.last_completed_date === yesterday) {
      current = (existingStreak.current_streak || 0) + 1;
    }

    await service.from('player_streaks').upsert(
      {
        user_id: userId,
        game_id: gameId,
        current_streak: current,
        longest_streak: Math.max(existingStreak?.longest_streak || 0, current),
        last_completed_date: istToday
      },
      { onConflict: 'user_id,game_id' }
    );
  }
}
