import { NextRequest, NextResponse } from 'next/server';
import { requireRole, route } from '@/server/http';
import {
  deleteRoommatePostPhoto,
  uploadRoommatePostMedia,
} from '@/server/media';
import { uploadRateLimit, clientIp } from '@/server/rate-limit';

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/roommate/posts/:id/photos - multipart photograph upload for
 * the poster's OWN post. The bytes go through the SAME pipeline as listing
 * photography (magic-byte sniff, size cap, pixel-bomb guard, EXIF-stripped
 * WebP renditions, transactional rows+bytes with compensation) but land
 * under roommate/<postId>/ and in their own table - never a ListingPhoto,
 * so they can never wear listing-provenance labels.
 *
 * Rate limited BEFORE the body is read, exactly like the other upload
 * endpoints: the pipeline is the expensive part.
 */
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const session = await requireRole(['tenant', 'lister']);
  const { id } = await ctx.params;

  const verdict = uploadRateLimit({ ip: clientIp(req), identifier: session.partyId });
  if (!verdict.ok) {
    return NextResponse.json(
      { error: { code: 'RATE_LIMITED', message: 'too many uploads in a short window - try again shortly' } },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds) } },
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION', message: 'expected multipart/form-data with a file field' } },
      { status: 400 },
    );
  }
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: { code: 'VALIDATION', message: 'the file field is required' } },
      { status: 400 },
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const result = await uploadRoommatePostMedia({
    postId: id,
    actorPartyId: session.partyId,
    bytes,
    declaredMime: file.type || null,
  });
  return NextResponse.json(result, { status: 201 });
});

/**
 * DELETE /api/v1/roommate/posts/:id/photos (JSON body: mediaAssetId) -
 * removes ONE photograph from the poster's own post. The asset must belong
 * to this post; a post owner is never an owner of arbitrary asset ids.
 */
export const DELETE = route(async (req: NextRequest, ctx: Ctx) => {
  const session = await requireRole(['tenant', 'lister']);
  const { id } = await ctx.params;
  let mediaAssetId = '';
  try {
    const body = (await req.json()) as Record<string, unknown>;
    mediaAssetId = typeof body.mediaAssetId === 'string' ? body.mediaAssetId.trim() : '';
  } catch {
    // fall through to the validation error below
  }
  if (!/^[0-9a-f-]{36}$/i.test(mediaAssetId)) {
    return NextResponse.json(
      { error: { code: 'VALIDATION', message: 'mediaAssetId is required' } },
      { status: 400 },
    );
  }
  const result = await deleteRoommatePostPhoto({
    postId: id,
    actorPartyId: session.partyId,
    mediaAssetId,
  });
  return NextResponse.json(result);
});
