import { z } from 'zod';

export const slugSchema = z.string().regex(/^[a-z0-9-]{2,40}$/);
export const roomCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/);

export const profileUpdateSchema = z.object({
  display_name: z.string().trim().min(1).max(32).optional(),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/).optional(),
  country_code: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).optional(),
  bio: z.string().trim().max(180).optional()
});

export const dailyAttemptSchema = z.object({
  sessionId: z.string().uuid().optional(),
  guess: z.union([
    z.string().trim().min(1).max(120),
    z.array(z.union([z.string().trim().min(1).max(40), z.number()])).min(1).max(16)
  ])
});

export const resultSubmitSchema = z.object({
  gameSlug: slugSchema,
  mode: z.enum(['daily', 'practice', 'multiplayer']).default('practice'),
  won: z.boolean(),
  score: z.number().int().min(0).max(100000),
  attemptsUsed: z.number().int().min(1).max(50).default(1),
  durationMs: z.number().int().min(0).max(3600000).optional(),
  idempotencyKey: z.string().min(8).max(100).optional()
});

export const createRoomSchema = z.object({
  gameSlug: slugSchema,
  maxPlayers: z.number().int().min(2).max(8).default(4),
  totalRounds: z.number().int().min(1).max(10).default(3),
  isPrivate: z.boolean().default(true)
});

export const roomSettingsPatchSchema = z.object({
  gameSlug: slugSchema.optional(),
  maxPlayers: z.number().int().min(2).max(8).optional(),
  totalRounds: z.number().int().min(1).max(10).optional()
});

export const readyToggleSchema = z.object({
  isReady: z.boolean()
});

export const kickPlayerSchema = z.object({
  targetUserId: z.string().uuid()
});

export const matchmakingEnterSchema = z.object({
  gameSlug: slugSchema,
  maxPlayers: z.number().int().min(2).max(4).default(2),
  totalRounds: z.number().int().min(1).max(5).default(3)
});

export const moveSchema = z.object({
  roundNumber: z.number().int().min(1).max(10),
  seqNumber: z.number().int().min(1).max(1000),
  move: z.record(z.any())
});

export const adminGamePatchSchema = z.object({
  id: z.string().uuid(),
  is_active: z.boolean().optional(),
  is_featured: z.boolean().optional(),
  tagline: z.string().max(140).optional(),
  sort_order: z.number().int().min(0).max(999).optional()
});

export const adminPuzzleCreateSchema = z.object({
  gameSlug: slugSchema,
  puzzleDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  difficulty: z.enum(['easy', 'standard', 'hard']).default('standard'),
  publicPayload: z.record(z.any()),
  solutionPayload: z.record(z.any()),
  maxAttempts: z.number().int().min(1).max(20).optional(),
  isPublished: z.boolean().default(false)
});

export const adminReportPatchSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['open', 'reviewing', 'resolved', 'dismissed']),
  resolutionNote: z.string().max(500).optional()
});

export const adminSettingPatchSchema = z.object({
  key: z.string().regex(/^[a-z0-9_.-]{3,64}$/),
  value: z.any()
});
