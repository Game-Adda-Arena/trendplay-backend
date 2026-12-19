import { getIstDateString, getPreviousDateString } from './ist.js';

/**
 * Pure server-side eligibility evaluator for all 6 seeded achievements.
 * Unverified practice results NEVER qualify for achievement unlocks.
 */
export function evaluateEligibleAchievementCodes({
  mode,
  won,
  verifiedServer,
  gameSlug = null,
  currentStreak = 0,
  reactionAvgMs = null,
  categoriesPlayedCount = 0
}) {
  if (!verifiedServer || mode === 'practice') {
    return [];
  }

  const unlocked = [];

  if (won) {
    unlocked.push('first_victory');
  }
  if (mode === 'daily' && won && currentStreak >= 3) {
    unlocked.push('streak_3');
  }
  if (mode === 'daily' && won && currentStreak >= 7) {
    unlocked.push('streak_7');
  }
  if (
    gameSlug === 'reaction-speed' &&
    won &&
    typeof reactionAvgMs === 'number' &&
    Number.isFinite(reactionAvgMs) &&
    reactionAvgMs > 0 &&
    reactionAvgMs < 240
  ) {
    unlocked.push('reflex_elite');
  }
  if (mode === 'multiplayer' && won) {
    unlocked.push('multiplayer_win');
  }
  if (categoriesPlayedCount >= 5) {
    unlocked.push('all_rounder');
  }

  return unlocked;
}

/**
 * Idempotently unlocks eligible achievements in player_achievements using
 * ON CONFLICT (user_id, achievement_id) DO NOTHING so concurrent requests never fail.
 */
export async function unlockEligibleAchievements(service, { userId, codes }) {
  if (!userId || !Array.isArray(codes) || codes.length === 0) return [];

  const { data: defs, error: defErr } = await service
    .from('achievements')
    .select('id, code')
    .in('code', codes)
    .eq('is_active', true);

  if (defErr || !defs?.length) return [];

  const rows = defs.map((a) => ({
    user_id: userId,
    achievement_id: a.id
  }));

  const { error: upsertErr } = await service
    .from('player_achievements')
    .upsert(rows, { onConflict: 'user_id,achievement_id', ignoreDuplicates: true });

  if (upsertErr) return [];
  return defs.map((a) => a.code);
}

/**
 * Server-only helper to update player_stats, player_streaks, and verified achievements safely.
 */
export async function recordVerifiedResultStats(
  service,
  {
    userId,
    gameId,
    mode,
    won,
    score,
    durationMs,
    gameSlug = null,
    reactionAvgMs = null,
    verifiedServer = mode === 'daily' || mode === 'multiplayer'
  }
) {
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

  let currentStreak = 0;

  // Update daily streak only on verified daily wins
  if (mode === 'daily' && won && verifiedServer) {
    const { data: existingStreak } = await service
      .from('player_streaks')
      .select('current_streak, longest_streak, last_completed_date')
      .eq('user_id', userId)
      .eq('game_id', gameId)
      .maybeSingle();

    const yesterday = getPreviousDateString(istToday);
    currentStreak = 1;
    if (existingStreak?.last_completed_date === istToday) {
      currentStreak = existingStreak.current_streak;
    } else if (existingStreak?.last_completed_date === yesterday) {
      currentStreak = (existingStreak.current_streak || 0) + 1;
    }

    await service.from('player_streaks').upsert(
      {
        user_id: userId,
        game_id: gameId,
        current_streak: currentStreak,
        longest_streak: Math.max(existingStreak?.longest_streak || 0, currentStreak),
        last_completed_date: istToday
      },
      { onConflict: 'user_id,game_id' }
    );
  }

  // Only verified server outcomes (daily / multiplayer) can unlock achievements
  if (!verifiedServer || mode === 'practice') {
    return [];
  }

  const { data: playedRows } = await service
    .from('player_stats')
    .select('games(category)')
    .eq('user_id', userId);

  const categoriesPlayedCount = new Set(
    (playedRows || []).map((r) => r.games?.category).filter(Boolean)
  ).size;

  const codes = evaluateEligibleAchievementCodes({
    mode,
    won,
    verifiedServer,
    gameSlug,
    currentStreak,
    reactionAvgMs,
    categoriesPlayedCount
  });

  return unlockEligibleAchievements(service, { userId, codes });
}
