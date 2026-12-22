import { z } from 'zod';

export const slugSchema = z.string().regex(/^[a-z0-9-]{2,40}$/);
export const roomCodeSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/);

export const profileUpdateSchema = z.object({
  display_name: z.string().trim().min(1).max(32).optional(),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/).optional(),
  avatar_url: z.string().trim().max(240).optional(),
  country_code: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).optional(),
  bio: z.string().trim().max(180).optional()
});

export const dailyAttemptSchema = z.object({
  sessionId: z.string().uuid().optional(),
  guess: z.union([
    z.string().trim().min(1).max(120),
    z.array(z.union([z.string().trim().min(1).max(40), z.number()])).min(1).max(16)
  ]),
  guestAttemptsUsed: z.number().int().min(0).max(20).optional(),
  guestPrevWord: z.string().trim().min(2).max(12).optional(),
  guestSolvedGroups: z.number().int().min(0).max(4).optional()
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

const cleanMaintenanceMessage = z
  .string()
  .trim()
  .max(280)
  .transform((s) => s.replace(/<[^>]*>/g, ''))
  .nullable()
  .optional();

export const adminGamePatchSchema = z.object({
  id: z.string().uuid(),
  is_active: z.boolean().optional(),
  status: z.enum(['live', 'maintenance', 'hidden']).optional(),
  maintenance_message: cleanMaintenanceMessage,
  maintenance_until: z.string().datetime({ offset: true }).nullable().optional(),
  is_featured: z.boolean().optional(),
  tagline: z.string().max(140).optional(),
  sort_order: z.number().int().min(0).max(999).optional()
});

export const adminBulkGameStatusSchema = z.object({
  slugs: z.array(slugSchema).min(1).max(50),
  status: z.enum(['live', 'maintenance', 'hidden']),
  message: cleanMaintenanceMessage,
  until: z.string().datetime({ offset: true }).nullable().optional()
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

export const rewardedAdsValueSchema = z.object({
  enabled: z.boolean().default(false),
  adClientId: z
    .string()
    .trim()
    .refine((v) => v === '' || /^ca-pub-\d+$/.test(v), 'adClientId must match ca-pub-<digits> or be empty')
    .default(''),
  adSlotId: z.string().trim().max(64).default(''),
  rewardCoins: z.number().int().min(1).max(100).default(20),
  dailyLimit: z.number().int().min(0).max(20).default(5),
  cooldownSec: z.number().int().min(0).max(3600).default(60)
});

export const adminSettingPatchSchema = z.object({
  key: z.string().regex(/^[a-z0-9_.-]{3,64}$/),
  value: z.any()
});

export const adminContentCreateSchema = z.object({
  gameSlug: slugSchema,
  contentType: z.string().trim().min(2).max(40),
  externalId: z.string().trim().max(100).optional(),
  title: z.string().trim().min(1).max(160),
  publicData: z.record(z.any()).default({}),
  secretData: z.record(z.any()).default({}),
  isActive: z.boolean().default(true)
});

export const adminContentPatchSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(160).optional(),
  is_active: z.boolean().optional(),
  public_data: z.record(z.any()).optional(),
  secret_data: z.record(z.any()).optional()
});

export const adminAchievementCreateSchema = z.object({
  code: z.string().trim().regex(/^[a-z0-9_]{3,40}$/),
  title: z.string().trim().min(2).max(80),
  description: z.string().trim().min(4).max(240),
  iconKey: z.string().trim().min(2).max(32).default('trophy'),
  points: z.number().int().min(0).max(5000).default(50),
  gameSlug: slugSchema.optional(),
  isActive: z.boolean().default(true)
});

export const adminAchievementPatchSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().min(4).max(240).optional(),
  icon_key: z.string().trim().min(1).max(40).optional(),
  points: z.number().int().min(0).max(5000).optional(),
  is_active: z.boolean().optional()
});

export const adminLeaderboardPatchSchema = z.object({
  id: z.string().uuid(),
  verified_server: z.boolean()
});

export const adminRoomCancelSchema = z.object({
  id: z.string().uuid(),
  reason: z.string().trim().min(3).max(240).optional()
});

export const uuidIdSchema = z.string().uuid();

export const shopItemCreateSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{2,48}$/),
  category: z.enum(['marble', 'board', 'hint', 'cardback', 'avatar']),
  name: z.string().trim().min(2).max(40),
  description: z.string().trim().max(120).optional().default(''),
  price: z.number().int().min(0).max(100000),
  sale_price: z.number().int().min(0).max(100000).nullable().optional(),
  sale_ends_at: z.string().datetime({ offset: true }).nullable().optional(),
  image_path: z.string().trim().max(300).nullable().optional(),
  badge: z.enum(['New', 'Hot', 'Limited', 'Popular', 'Festival']).nullable().optional(),
  featured: z.boolean().optional().default(false),
  daily_offer: z.boolean().optional().default(false),
  games: z.array(z.string().trim().min(1).max(60)).min(1).optional().default(['all']),
  hint_slug: z.string().trim().max(60).nullable().optional(),
  style: z.record(z.any()).optional().default({}),
  global_free_until: z.string().datetime({ offset: true }).nullable().optional(),
  status: z.enum(['draft', 'live', 'hidden', 'retired']).optional().default('draft'),
  starts_at: z.string().datetime({ offset: true }).nullable().optional(),
  ends_at: z.string().datetime({ offset: true }).nullable().optional(),
  sort_order: z.number().int().min(0).max(10000).optional().default(100)
});

export const shopItemPatchSchema = shopItemCreateSchema.omit({ id: true }).partial();

export const shopBannerCreateSchema = z.object({
  title: z.string().trim().min(2).max(80),
  subtitle: z.string().trim().max(160).optional().default(''),
  image_path: z.string().trim().min(1).max(300),
  item_id: z.string().trim().max(60).nullable().optional(),
  starts_at: z.string().datetime({ offset: true }).nullable().optional(),
  ends_at: z.string().datetime({ offset: true }).nullable().optional(),
  sort_order: z.number().int().min(0).max(10000).optional().default(100),
  status: z.enum(['draft', 'live', 'hidden']).optional().default('draft')
});

export const shopBannerPatchSchema = shopBannerCreateSchema.partial();

export const shopGrantCreateSchema = z.object({
  itemId: z.string().trim().min(3).max(50),
  days: z.number().int().min(1).max(90),
  note: z.string().trim().max(300).optional().default(''),
  autoEquip: z.boolean().optional().default(false),
  target: z.object({
    userIds: z.array(z.string().uuid()).max(500).optional(),
    usernames: z.array(z.string().trim().min(1).max(60)).max(500).optional(),
    emails: z.array(z.string().trim().email()).max(500).optional(),
    cohort: z.object({
      type: z.enum(['played_game', 'joined_days']),
      gameSlug: z.string().trim().max(60).optional(),
      days: z.number().int().min(1).max(90).default(7)
    }).optional()
  })
});

export const shopGrantPatchSchema = z.object({
  days: z.number().int().min(-89).max(90).optional(),
  expires_at: z.string().datetime({ offset: true }).optional(),
  note: z.string().trim().max(300).optional()
});

export const supportReportSchema = z.object({
  type: z.enum(['bug', 'abuse', 'shop', 'other']).default('bug'),
  message: z.string().trim().min(10).max(1000),
  email: z.string().trim().email().max(160).optional().or(z.literal('')),
  gameSlug: z.string().trim().max(60).optional().or(z.literal('')),
  pageUrl: z.string().trim().max(500).optional().or(z.literal('')),
  source: z.enum(['footer', 'contact', 'game', 'shop']).optional().default('footer'),
  hp: z.string().max(100).optional()
});

export const cosmeticsEquipSchema = z.object({
  itemId: z.string().trim().min(3).max(50)
});
