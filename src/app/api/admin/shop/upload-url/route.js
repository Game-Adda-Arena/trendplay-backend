import sharp from 'sharp';
import { getServiceClient } from '@/lib/supabase';
import { requireAdmin, writeAuditLog } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { buildPublicStorageUrl } from '@/lib/shop';
import { jsonResponse, errorResponse, optionsResponse } from '@/lib/http';

export async function OPTIONS(request) {
  return optionsResponse(request);
}

export async function POST(request) {
  const auth = await requireAdmin(request, ['super_admin', 'admin', 'editor']);
  if (auth.error) return errorResponse(request, auth.error, auth.status, 'FORBIDDEN');

  const rl = checkRateLimit(`shop-upload:${auth.user.id}`, { limit: 30, windowMs: 600000 });
  if (!rl.allowed) return errorResponse(request, 'Upload rate limit exceeded. Wait a few minutes.', 429, 'RATE_LIMITED');

  let body;
  try {
    body = await request.json();
  } catch {
    return errorResponse(request, 'Invalid JSON body', 400);
  }

  const kind = body?.kind === 'banner' ? 'banner' : body?.kind === 'cardback' ? 'cardback' : 'item';
  const slug = String(body?.id || `drop-${Date.now()}`).toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 48);
  const rawBase64 = String(body?.dataUrl || '').replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
  if (!rawBase64) return errorResponse(request, 'Image dataUrl is required', 400);

  const buf = Buffer.from(rawBase64, 'base64');
  const maxBytes = kind === 'banner' ? 800 * 1024 : 300 * 1024;
  if (buf.length > maxBytes) {
    return errorResponse(request, `File too large. Max ${kind === 'banner' ? '800 KB' : '300 KB'}.`, 400);
  }

  let meta;
  try {
    meta = await sharp(buf).metadata();
  } catch {
    return errorResponse(request, 'Invalid image file', 400);
  }

  const w = meta.width || 0;
  const h = meta.height || 0;
  if (!w || !h) return errorResponse(request, 'Could not read image dimensions', 400);

  const ratio = w / h;
  if (kind === 'item') {
    if (w < 256 || h < 256 || ratio < 0.95 || ratio > 1.05) {
      return errorResponse(request, 'Item art must be square (ratio 0.95–1.05) and at least 256×256 px.', 400);
    }
  } else if (kind === 'banner') {
    const targetRatio = 8 / 3;
    if (ratio < targetRatio * 0.9 || ratio > targetRatio * 1.1) {
      return errorResponse(request, 'Banner image must be ~8:3 landscape (e.g. 1600×600).', 400);
    }
  } else if (kind === 'cardback') {
    const targetRatio = 2 / 3;
    if (ratio < targetRatio * 0.9 || ratio > targetRatio * 1.1) {
      return errorResponse(request, 'Card back must be ~2:3 portrait (e.g. 1024×1536).', 400);
    }
  }

  const service = getServiceClient();
  const bucket = kind === 'banner' ? 'shop-banners' : 'shop-art';
  let mainPath = '';

  if (kind === 'item') {
    const sizes = [512, 192, 96];
    for (const sz of sizes) {
      const out = await sharp(buf).resize(sz, sz, { fit: 'cover' }).webp({ quality: 84 }).toBuffer();
      const p = sz === 512 ? `${slug}.webp` : `${slug}-${sz}.webp`;
      const { error } = await service.storage.from(bucket).upload(p, out, { contentType: 'image/webp', upsert: true });
      if (error) return errorResponse(request, error.message || 'Storage upload failed', 500, 'STORAGE_ERROR');
      if (sz === 512) mainPath = p;
    }
  } else if (kind === 'banner') {
    for (const [bw, bh, suffix] of [[1600, 600, ''], [800, 300, '-800']]) {
      const out = await sharp(buf).resize(bw, bh, { fit: 'cover' }).webp({ quality: 84 }).toBuffer();
      const p = `${slug}${suffix}.webp`;
      const { error } = await service.storage.from(bucket).upload(p, out, { contentType: 'image/webp', upsert: true });
      if (error) return errorResponse(request, error.message || 'Storage upload failed', 500, 'STORAGE_ERROR');
      if (!suffix) mainPath = p;
    }
  } else {
    const out = await sharp(buf).resize(480, 720, { fit: 'cover' }).webp({ quality: 84 }).toBuffer();
    mainPath = `${slug}.webp`;
    const { error } = await service.storage.from(bucket).upload(mainPath, out, { contentType: 'image/webp', upsert: true });
    if (error) return errorResponse(request, error.message || 'Storage upload failed', 500, 'STORAGE_ERROR');
  }

  await writeAuditLog({
    adminUserId: auth.user.id,
    action: 'shop_art.upload',
    entityType: bucket,
    entityId: mainPath,
    metadata: { kind, slug }
  });

  return jsonResponse(request, {
    ok: true,
    bucket,
    path: mainPath,
    imageUrl: buildPublicStorageUrl(bucket, mainPath, new Date().toISOString())
  }, { status: 201 });
}
