/**
 * Media domain service — validation, visibility, and the transactional
 * path from an officer's camera roll to a listing photograph.
 *
 * ── The rules this module enforces ──
 * 1. Bytes are validated by CONTENT (magic bytes), not by the client's
 *    declared Content-Type. A renamed executable never becomes a photograph.
 * 2. Size is capped (MEDIA_MAX_BYTES, default 4 MB — the Vercel serverless
 *    request body ceiling is 4.5 MB; a limit the platform could not honour
 *    would be theatre).
 * 3. Ownership: media enters through the assigned field officer during an
 *    open visit (status 'scheduled', before the field report closes it),
 *    or by an admin on the officer's behalf. A tenant, landlord, or
 *    unassigned officer can never attach media to someone else's visit.
 *    A lister may photograph their OWN listing, but only BEFORE it is
 *    published (draft / awaiting_verification / withdrawn) — a live
 *    gallery is never quietly swapped behind a tenant's search result,
 *    and officer photography stays in the officer's hands.
 * 4. Publication honesty: the DB rows and the stored bytes move together.
 *    Bytes are stored first; the rows are written in one transaction; if
 *    the transaction fails the bytes are compensated away. A failed upload
 *    can therefore never leave a published listing pointing at nothing.
 * 5. Privacy: an asset is publicly readable ONLY while it decorates a LIVE
 *    listing. Everything else (visit drafts, mandate evidence scans) is
 *    readable by its uploader, staff, or the owning lister — proxied, never
 *    a public object URL.
 */
import { db } from '@/lib/db';
import { Prisma } from '@prisma/client';
import { ApiError } from './http';
import { processImage } from './image-pipeline';
import { NotYourListingError } from './listings';
import { NotYourRoommatePostError, MAX_PHOTOS_PER_ROOMMATE_POST } from './roommate';
import {
  assertSafeStorageRef,
  assertUploadableStorage,
  MediaNotFoundError,
  mediaStorage,
} from './media-storage';

/** A listing's gallery is a short list, not a dump: 12 photographs cover
 * every room a tenant decides from, and the cap keeps one account from
 * filling the bucket. */
export const MAX_PHOTOS_PER_LISTING = 12;

/** Roommate posts share the same gallery ceiling (re-exported from the
 * roommate service so the two modules cannot drift). */
export { MAX_PHOTOS_PER_ROOMMATE_POST, MIN_PHOTOS_OFFERING_POST } from './roommate';

export class MediaWindowClosedError extends Error {
  constructor() {
    super('this visit is closed - media had to be captured during it');
    this.name = 'MediaWindowClosedError';
  }
}

export class MediaReferencedByLiveListingError extends Error {
  constructor() {
    super('this photograph is live on a listing - withdraw the listing first');
    this.name = 'MediaReferencedByLiveListingError';
  }
}

// ── Validation ──────────────────────────────────────────────────────────────

/** Bytes are the truth; declared MIME is a claim we verify. WebP joins the
 * accepted set (2026-10-27 pipeline round): Android camera rolls and web
 * downloads increasingly arrive as WebP, and every accepted file is
 * re-encoded to WebP derivatives anyway — the input format is just what the
 * decoder accepts first. */
const ACCEPTED_IMAGE_TYPES = [
  { mime: 'image/jpeg', ext: 'jpg', magic: [0xff, 0xd8, 0xff] },
  { mime: 'image/png', ext: 'png', magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'image/webp', ext: 'webp', magic: null }, // RIFF container + WEBP fourCC, checked in sniffImageType
] as const;

/** 4 MB default: Vercel's serverless request body ceiling is 4.5 MB — a
 * limit the platform could not honour would be theatre. */
const MAX_BYTES = Number(process.env.MEDIA_MAX_BYTES ?? 4_000_000);

export function sniffImageType(bytes: Uint8Array): { mime: string; ext: string } | null {
  for (const t of ACCEPTED_IMAGE_TYPES) {
    if (t.magic) {
      if (t.magic.every((b, i) => bytes[i] === b)) return { mime: t.mime, ext: t.ext };
    } else if (
      // WebP: bytes 0-3 = 'RIFF', bytes 8-11 = 'WEBP'
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
      return { mime: t.mime, ext: t.ext };
    }
  }
  return null;
}

export function assertMediaSize(byteLength: number): void {
  if (!Number.isFinite(MAX_BYTES) || MAX_BYTES <= 0) {
    throw new ApiError(500, 'MEDIA_CONFIG', 'MEDIA_MAX_BYTES is misconfigured');
  }
  if (byteLength === 0) throw new ApiError(400, 'MEDIA_EMPTY', 'the file is empty');
  if (byteLength > MAX_BYTES) {
    // The limit is defined in DECIMAL bytes (4_000_000 = 4 MB), so the
    // message must divide by 1_000_000 — the previous binary division
    // (÷1024÷1024, floored) told users "over 3 MB" while 3.5 MB uploads
    // actually succeed. Sub-MB limits are stated in KB.
    const limit =
      MAX_BYTES >= 1_000_000
        ? `${Math.floor(MAX_BYTES / 1_000_000)} MB`
        : `${Math.floor(MAX_BYTES / 1_000)} KB`;
    throw new ApiError(413, 'MEDIA_TOO_LARGE', `files over ${limit} are not accepted`);
  }
}

export function assertDeclaredMimeMatches(declared: string | null | undefined, actual: string): void {
  if (!declared) return; // absent claim is not a false claim
  const normalized = declared.split(';')[0].trim().toLowerCase();
  if (normalized && normalized !== actual) {
    throw new ApiError(415, 'MEDIA_TYPE_MISMATCH', 'the file content does not match its declared type');
  }
}

// ── Upload (field-officer path) ─────────────────────────────────────────────

export interface UploadedMediaResult {
  mediaAssetId: string;
  listingPhotoId: string | null;
  sortOrder: number;
  mimeType: string;
  byteSize: number;
  /** Derived renditions written for this asset (thumb/card/detail).
   * Additive since the image-pipeline round; older clients ignore it. */
  variants: Array<{ variant: string; width: number; height: number; byteSize: number }>;
  originalWidth: number;
  originalHeight: number;
  processingMs: number;
}

/**
 * The one transactional path both upload routes share. Order matters:
 * 1. process (already done by the caller — corrupt/pixel-bomb bytes never
 *    reach storage);
 * 2. store the ORIGINAL (private, metadata intact, served to nobody) plus
 *    the three WebP renditions;
 * 3. commit asset + variant + photo + audit rows in ONE transaction;
 * 4. any step-3 failure compensates EVERY stored object away, so the bucket
 *    can never hold objects no row names, and a listing can never point at
 *    bytes that are not there.
 */
/**
 * The shared storage + rows core. Order matters:
 * 1. process (already done by the caller — corrupt/pixel-bomb bytes never
 *    reach storage);
 * 2. store the ORIGINAL (private, metadata intact) plus the three WebP
 *    renditions;
 * 3. commit asset + variant rows in ONE transaction (plus whatever extra
 *    rows and the audit event the caller's `commit` adds);
 * 4. any step-3 failure compensates EVERY stored object away, so the store
 *    can never hold objects no row names.
 *
 * The listing path (persistPhotoAsset) passes a commit that also writes the
 * ListingPhoto row in the SAME transaction — a failed upload can never
 * leave a published listing pointing at nothing. The KYC evidence path
 * (src/server/kyc.ts) passes a commit with no photo row.
 */
async function storeAssetWithRows<T>(params: {
  baseDir: string;
  actorPartyId: string;
  sniffed: { mime: string; ext: string };
  bytes: Uint8Array;
  processed: Awaited<ReturnType<typeof processImage>>;
  /** Writes any additional rows (photo link, KYC bookkeeping) + the audit
   * event inside the SAME transaction as the asset rows. */
  commit: (tx: Prisma.TransactionClient, assetId: string) => Promise<T>;
}): Promise<T> {
  const { provider } = mediaStorage();
  const assetId = crypto.randomUUID();
  const base = `${params.baseDir}/${assetId}`;
  const originalRef = `${base}/original.${params.sniffed.ext}`;
  for (const ref of [originalRef, ...params.processed.variants.map((v) => `${base}/${v.variant}.webp`)]) {
    assertSafeStorageRef(ref);
  }

  const storedRefs: string[] = [];
  try {
    await provider.put(originalRef, params.bytes, params.sniffed.mime);
    storedRefs.push(originalRef);
    for (const v of params.processed.variants) {
      const ref = `${base}/${v.variant}.webp`;
      await provider.put(ref, v.bytes, v.mimeType);
      storedRefs.push(ref);
    }
  } catch (err) {
    await Promise.allSettled(storedRefs.map((ref) => provider.delete(ref)));
    throw err;
  }

  try {
    return await db.$transaction(async (tx) => {
      await tx.mediaAsset.create({
        data: {
          id: assetId,
          storageRef: originalRef,
          kind: 'image',
          uploadedByPartyId: params.actorPartyId,
          mimeType: params.sniffed.mime,
          byteSize: params.bytes.length,
        },
      });
      for (const v of params.processed.variants) {
        await tx.mediaVariant.create({
          data: {
            mediaAssetId: assetId,
            variant: v.variant,
            storageRef: `${base}/${v.variant}.webp`,
            mimeType: v.mimeType,
            width: v.width,
            height: v.height,
            byteSize: v.byteSize,
          },
        });
      }
      return params.commit(tx, assetId);
    });
  } catch (err) {
    // Compensation: the bytes exist but the rows do not. Remove them so
    // storage cannot accumulate objects no row will ever name — and so the
    // bucket cannot become an un-governed archive.
    await Promise.allSettled(storedRefs.map((ref) => provider.delete(ref)));
    throw err;
  }
}

/** Shared result shape for both upload paths. */
export interface StoredAssetResult {
  mediaAssetId: string;
  mimeType: string;
  byteSize: number;
  variants: Array<{ variant: string; width: number; height: number; byteSize: number }>;
  originalWidth: number;
  originalHeight: number;
  processingMs: number;
}

/**
 * Stores an asset that is NOT a listing photograph (KYC evidence). Same
 * content rules, same transactional rows+bytes contract, same compensation
 * — but no ListingPhoto row, so the asset never becomes publicly readable
 * via a listing and never appears in a gallery.
 */
export async function persistStandaloneAsset(params: {
  baseDir: string;
  actorPartyId: string;
  sniffed: { mime: string; ext: string };
  bytes: Uint8Array;
  processed: Awaited<ReturnType<typeof processImage>>;
  auditEventType: string;
  auditPayload: Prisma.InputJsonValue;
}): Promise<StoredAssetResult> {
  const result = await storeAssetWithRows<StoredAssetResult>({
    baseDir: params.baseDir,
    actorPartyId: params.actorPartyId,
    sniffed: params.sniffed,
    bytes: params.bytes,
    processed: params.processed,
    commit: async (tx, assetId) => {
      await tx.auditEvent.create({
        data: {
          actorPartyId: params.actorPartyId,
          eventType: params.auditEventType,
          subjectRef: assetId,
          payload: params.auditPayload,
          occurredAt: new Date(),
        },
      });
      return {
        mediaAssetId: assetId,
        mimeType: params.sniffed.mime,
        byteSize: params.bytes.length,
        variants: params.processed.variants.map((v) => ({
          variant: v.variant,
          width: v.width,
          height: v.height,
          byteSize: v.byteSize,
        })),
        originalWidth: params.processed.width,
        originalHeight: params.processed.height,
        processingMs: params.processed.processingMs,
      };
    },
  });
  return result;
}

async function persistPhotoAsset(params: {
  baseDir: string;
  listingId: string;
  actorPartyId: string;
  sniffed: { mime: string; ext: string };
  bytes: Uint8Array;
  processed: Awaited<ReturnType<typeof processImage>>;
  source: 'field_officer' | 'lister';
  caption: string | null;
  auditVia: 'officer' | 'lister';
  auditExtras: Record<string, unknown>;
}): Promise<UploadedMediaResult> {
  const photoSortAndWrite = async (tx: Prisma.TransactionClient, assetId: string) => {
    const last = await tx.listingPhoto.findFirst({
      where: { listingId: params.listingId },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });
    const photo = await tx.listingPhoto.create({
      data: {
        listingId: params.listingId,
        mediaAssetId: assetId,
        sortOrder: (last?.sortOrder ?? 0) + 1,
        caption: params.caption,
        source: params.source,
      },
    });
    await tx.auditEvent.create({
      data: {
        actorPartyId: params.actorPartyId,
        eventType: 'media_uploaded',
        subjectRef: assetId,
        payload: {
          listingId: params.listingId,
          via: params.auditVia,
          byteSize: params.bytes.length,
          mimeType: params.sniffed.mime,
          originalDimensions: { width: params.processed.width, height: params.processed.height },
          variants: params.processed.variants.map((v) => ({ variant: v.variant, byteSize: v.byteSize })),
          processingMs: params.processed.processingMs,
          ...params.auditExtras,
        },
        occurredAt: new Date(),
      },
    });
    return {
      mediaAssetId: assetId,
      listingPhotoId: photo.id,
      sortOrder: photo.sortOrder,
      mimeType: params.sniffed.mime,
      byteSize: params.bytes.length,
      variants: params.processed.variants.map((v) => ({
        variant: v.variant,
        width: v.width,
        height: v.height,
        byteSize: v.byteSize,
      })),
      originalWidth: params.processed.width,
      originalHeight: params.processed.height,
      processingMs: params.processed.processingMs,
    } satisfies UploadedMediaResult;
  };

  return storeAssetWithRows({
    baseDir: params.baseDir,
    actorPartyId: params.actorPartyId,
    sniffed: params.sniffed,
    bytes: params.bytes,
    processed: params.processed,
    commit: photoSortAndWrite,
  });
}

export async function uploadViewingMedia(params: {
  viewingId: string;
  actorPartyId: string;
  actorIsAdmin: boolean;
  bytes: Uint8Array;
  declaredMime: string | null;
  caption?: string;
}): Promise<UploadedMediaResult> {
  assertUploadableStorage();
  assertMediaSize(params.bytes.length);
  const sniffed = sniffImageType(params.bytes);
  if (!sniffed) {
    throw new ApiError(415, 'MEDIA_TYPE_NOT_ACCEPTED', 'only JPEG, PNG and WebP photographs are accepted');
  }
  assertDeclaredMimeMatches(params.declaredMime, sniffed.mime);
  // Decode-and-derive BEFORE any ownership/window check touches storage: a
  // corrupt or pixel-bomb image is refused without side effects.
  const processed = await processImage(params.bytes);

  const viewing = await db.viewing.findUnique({
    where: { id: params.viewingId },
    select: { id: true, listingId: true, status: true, conductedByPartyId: true },
  });
  if (!viewing) throw new ApiError(404, 'VIEWING_NOT_FOUND', 'viewing not found');
  if (viewing.conductedByPartyId !== params.actorPartyId && !params.actorIsAdmin) {
    throw new ApiError(403, 'NOT_ASSIGNED_OFFICER', 'only the assigned officer may capture this visit');
  }
  // The capture window is the open visit — the same window the ops console
  // renders the capture control in (scheduled, before the field report).
  if (viewing.status !== 'scheduled') throw new MediaWindowClosedError();

  return persistPhotoAsset({
    baseDir: `viewings/${viewing.id}`,
    listingId: viewing.listingId,
    actorPartyId: params.actorPartyId,
    sniffed,
    bytes: params.bytes,
    processed,
    source: 'field_officer',
    caption: params.caption?.trim() || null,
    auditVia: 'officer',
    auditExtras: { viewingId: viewing.id },
  });
}

// ── Upload (lister path — own listing, pre-publication only) ─────────────

/**
 * Attaches the lister's own photograph to their own listing while the
 * listing is still unpublished. The same content rules as the officer path
 * (magic bytes, size cap, declared-MIME cross-check), the same transactional
 * row/bytes contract — but provenance is 'lister' and the window closes at
 * publication: a live gallery cannot be swapped without withdrawing first.
 */
export async function uploadListerMedia(params: {
  listingId: string;
  actorPartyId: string;
  bytes: Uint8Array;
  declaredMime: string | null;
  caption?: string;
}): Promise<UploadedMediaResult> {
  assertUploadableStorage();
  assertMediaSize(params.bytes.length);
  const sniffed = sniffImageType(params.bytes);
  if (!sniffed) {
    throw new ApiError(415, 'MEDIA_TYPE_NOT_ACCEPTED', 'only JPEG, PNG and WebP photographs are accepted');
  }
  assertDeclaredMimeMatches(params.declaredMime, sniffed.mime);
  const processed = await processImage(params.bytes);

  const listing = await db.listing.findUnique({
    where: { id: params.listingId },
    select: { id: true, publicationState: true, property: { select: { ownerPartyId: true } } },
  });
  if (!listing) throw new ApiError(404, 'LISTING_NOT_FOUND', 'listing not found');
  // 403 with the domain's own words: role membership is not ownership.
  if (listing.property.ownerPartyId !== params.actorPartyId) throw new NotYourListingError();
  if (listing.publicationState === 'live' || listing.publicationState === 'rented') {
    throw new ApiError(
      409,
      'MEDIA_WINDOW_CLOSED',
      'photographs on a live listing are managed by staff - withdraw it first if you need to change yours',
    );
  }
  const photoCount = await db.listingPhoto.count({ where: { listingId: listing.id } });
  if (photoCount >= MAX_PHOTOS_PER_LISTING) {
    throw new ApiError(409, 'PHOTO_LIMIT_REACHED', `a listing carries at most ${MAX_PHOTOS_PER_LISTING} photographs`);
  }

  return persistPhotoAsset({
    baseDir: `listings/${listing.id}`,
    listingId: listing.id,
    actorPartyId: params.actorPartyId,
    sniffed,
    bytes: params.bytes,
    processed,
    source: 'lister',
    caption: params.caption?.trim() || null,
    auditVia: 'lister',
    auditExtras: {},
  });
}

// ── Upload (roommate-post path — poster's own images) ─────────────────

/**
 * Attaches the poster's own photograph to their OWN roommate post through
 * the same content rules and the same transactional rows+bytes contract as
 * every other upload path (magic-byte sniff, size cap, declared-MIME
 * cross-check, pixel-bomb guard, EXIF-stripped renditions, compensation).
 *
 * ── Why a roommate photo is its own row, never a ListingPhoto ──
 * Provenance is the media system's honesty contract: a ListingPhoto row
 * asserts officer / lister / fixture sourcing for a VERIFIED listing, and a
 * roommate post is none of those things. A dedicated row keeps roommate
 * imagery out of the listing gallery's provenance vocabulary forever.
 *
 * ── Window ──
 * Photographs attach while the post is draft / rejected / pending review /
 * published - the poster finishes a gallery at any editable stage. Closed
 * and removed posts are frozen.
 */
export async function uploadRoommatePostMedia(params: {
  postId: string;
  actorPartyId: string;
  bytes: Uint8Array;
  declaredMime: string | null;
  caption?: string;
}): Promise<UploadedMediaResult> {
  assertUploadableStorage();
  assertMediaSize(params.bytes.length);
  const sniffed = sniffImageType(params.bytes);
  if (!sniffed) {
    throw new ApiError(415, 'MEDIA_TYPE_NOT_ACCEPTED', 'only JPEG, PNG and WebP photographs are accepted');
  }
  assertDeclaredMimeMatches(params.declaredMime, sniffed.mime);
  // Decode-and-derive BEFORE any ownership check touches storage: a corrupt
  // or pixel-bomb image is refused without side effects.
  const processed = await processImage(params.bytes);

  const post = await db.roommatePost.findUnique({
    where: { id: params.postId },
    select: { id: true, posterPartyId: true, state: true },
  });
  if (!post) throw new ApiError(404, 'ROOMMATE_POST_NOT_FOUND', 'roommate post not found');
  if (post.posterPartyId !== params.actorPartyId) {
    throw new NotYourRoommatePostError();
  }
  if (post.state === 'closed' || post.state === 'removed') {
    throw new ApiError(409, 'MEDIA_WINDOW_CLOSED', 'a closed post no longer accepts photographs');
  }
  const photoCount = await db.roommatePostPhoto.count({ where: { postId: post.id } });
  if (photoCount >= MAX_PHOTOS_PER_ROOMMATE_POST) {
    throw new ApiError(409, 'PHOTO_LIMIT_REACHED', `a post carries at most ${MAX_PHOTOS_PER_ROOMMATE_POST} photographs`);
  }

  return storeAssetWithRows<UploadedMediaResult>({
    baseDir: `roommate/${post.id}`,
    actorPartyId: params.actorPartyId,
    sniffed,
    bytes: params.bytes,
    processed,
    commit: async (tx, assetId) => {
      const last = await tx.roommatePostPhoto.findFirst({
        where: { postId: post.id },
        orderBy: { sortOrder: 'desc' },
        select: { sortOrder: true },
      });
      const photo = await tx.roommatePostPhoto.create({
        data: {
          postId: post.id,
          mediaAssetId: assetId,
          sortOrder: (last?.sortOrder ?? 0) + 1,
        },
      });
      await tx.auditEvent.create({
        data: {
          actorPartyId: params.actorPartyId,
          eventType: 'roommate_photo_uploaded',
          subjectRef: assetId,
          payload: {
            postId: post.id,
            byteSize: params.bytes.length,
            mimeType: sniffed.mime,
            originalDimensions: { width: processed.width, height: processed.height },
            variants: processed.variants.map((v) => ({ variant: v.variant, byteSize: v.byteSize })),
            processingMs: processed.processingMs,
          },
          occurredAt: new Date(),
        },
      });
      return {
        mediaAssetId: assetId,
        listingPhotoId: null,
        sortOrder: photo.sortOrder,
        mimeType: sniffed.mime,
        byteSize: params.bytes.length,
        variants: processed.variants.map((v) => ({
          variant: v.variant,
          width: v.width,
          height: v.height,
          byteSize: v.byteSize,
        })),
        originalWidth: processed.width,
        originalHeight: processed.height,
        processingMs: processed.processingMs,
      };
    },
  });
}

/**
 * Removes ONE photograph from the poster's OWN roommate post: the photo row,
 * the asset row and the stored bytes together. The asset must belong to THIS
 * post - ownership of a post is never ownership of an arbitrary asset id.
 */
export async function deleteRoommatePostPhoto(params: {
  postId: string;
  actorPartyId: string;
  mediaAssetId: string;
}): Promise<{ removed: true }> {
  const post = await db.roommatePost.findUnique({
    where: { id: params.postId },
    select: { id: true, posterPartyId: true, state: true },
  });
  if (!post) throw new ApiError(404, 'ROOMMATE_POST_NOT_FOUND', 'roommate post not found');
  if (post.posterPartyId !== params.actorPartyId) throw new NotYourRoommatePostError();
  if (post.state === 'closed' || post.state === 'removed') {
    throw new ApiError(409, 'MEDIA_WINDOW_CLOSED', 'a closed post no longer changes photographs');
  }

  const photo = await db.roommatePostPhoto.findUnique({
    where: { mediaAssetId: params.mediaAssetId },
    select: { postId: true, mediaAssetId: true, mediaAsset: { select: { id: true, storageRef: true, variants: { select: { storageRef: true } } } } },
  });
  if (!photo || photo.postId !== post.id) {
    throw new ApiError(404, 'MEDIA_NOT_FOUND', 'that photograph is not on this post');
  }
  for (const ref of [photo.mediaAsset.storageRef, ...photo.mediaAsset.variants.map((v) => v.storageRef)]) {
    assertSafeStorageRef(ref);
  }
  const { provider } = mediaStorage();

  await db.$transaction(async (tx) => {
    await tx.roommatePostPhoto.delete({ where: { mediaAssetId: photo.mediaAssetId } });
    await tx.mediaAsset.delete({ where: { id: photo.mediaAssetId } });
    await tx.auditEvent.create({
      data: {
        actorPartyId: params.actorPartyId,
        eventType: 'roommate_photo_deleted',
        subjectRef: photo.mediaAssetId,
        payload: { postId: post.id },
        occurredAt: new Date(),
      },
    });
  });
  await Promise.allSettled([
    provider.delete(photo.mediaAsset.storageRef),
    ...photo.mediaAsset.variants.map((v) => provider.delete(v.storageRef)),
  ]);
  return { removed: true };
}

/** Best-effort byte cleanup for the post-deletion path (the ROWS were
 * already removed in that transaction). A lingering object is inert - the
 * private store never serves an unnamed key - so failures resolve, not
 * throw. */
export async function deleteRoommateMediaAssets(mediaAssetIds: string[]): Promise<void> {
  if (mediaAssetIds.length === 0) return;
  const assets = await db.mediaAsset.findMany({
    where: { id: { in: mediaAssetIds } },
    select: { storageRef: true, variants: { select: { storageRef: true } } },
  });
  if (assets.length === 0) return;
  for (const asset of assets) {
    for (const ref of [asset.storageRef, ...asset.variants.map((v) => v.storageRef)]) {
      assertSafeStorageRef(ref);
    }
  }
  const { provider } = mediaStorage();
  await Promise.allSettled(
    assets.flatMap((a) => [provider.delete(a.storageRef), ...a.variants.map((v) => provider.delete(v.storageRef))]),
  );
}

// ── Visibility ──────────────────────────────────────────────────────────────

export type MediaAccess = { allowed: boolean; publiclyReadable: boolean };

/**
 * Public ⇔ the asset decorates at least one LIVE listing. Everything else
 * requires the uploader, staff, a property owner of a referencing listing,
 * or the lister whose mandate carries this evidence — decided server-side,
 * never by the client.
 */
export async function resolveMediaAccess(
  mediaAssetId: string,
  session: { partyId: string; role: string } | null,
): Promise<MediaAccess> {
  const asset = await db.mediaAsset.findUnique({
    where: { id: mediaAssetId },
    select: { id: true, uploadedByPartyId: true, storageRef: true },
  });
  if (!asset) throw new ApiError(404, 'MEDIA_NOT_FOUND', 'no such media');

  const references = await db.listingPhoto.findMany({
    where: { mediaAssetId },
    select: {
      listing: {
        select: {
          publicationState: true,
          property: { select: { ownerPartyId: true } },
        },
      },
    },
  });

  const onLiveListing = references.some((r) => r.listing.publicationState === 'live');
  if (onLiveListing) return { allowed: true, publiclyReadable: true };

  // Roommate photography: public while it decorates a PUBLISHED post - the
  // same rule a live listing follows. Unpublished roommate imagery falls
  // through to the uploader / staff checks below (the poster is always the
  // uploader, so their own access is already covered).
  const roommateRefs = await db.roommatePostPhoto.findMany({
    where: { mediaAssetId },
    select: { post: { select: { state: true, posterPartyId: true } } },
  });
  if (roommateRefs.some((r) => r.post.state === 'published')) {
    return { allowed: true, publiclyReadable: true };
  }

  if (!session) return { allowed: false, publiclyReadable: false };
  const isStaff = session.role === 'admin' || session.role === 'foo';
  if (isStaff || asset.uploadedByPartyId === session.partyId) {
    return { allowed: true, publiclyReadable: false };
  }

  if (references.some((r) => r.listing.property.ownerPartyId === session.partyId)) {
    return { allowed: true, publiclyReadable: false };
  }

  const mandate = await db.propertyMandate.findFirst({
    where: { evidenceMediaId: mediaAssetId },
    select: { listerPartyId: true, verifiedByPartyId: true },
  });
  if (mandate && (mandate.listerPartyId === session.partyId || mandate.verifiedByPartyId === session.partyId)) {
    return { allowed: true, publiclyReadable: false };
  }

  return { allowed: false, publiclyReadable: false };
}

/** Fetches the bytes behind an authorized read (after resolveMediaAccess). */
export async function readMediaBytes(storageRef: string): Promise<{ bytes: Uint8Array }> {
  assertSafeStorageRef(storageRef);
  const { provider } = mediaStorage();
  try {
    return { bytes: await provider.get(storageRef) };
  } catch (err) {
    if (err instanceof MediaNotFoundError) {
      throw new ApiError(404, 'MEDIA_GONE', 'media file missing from store');
    }
    // Server-side diagnosability only: the provider's failure reason is
    // already token-redacted (safeBody) and names the actual deployment
    // fault — bucket missing, key refused, network unreachable. The client
    // response stays deliberately vague (no infrastructure detail leaves
    // the server), but the operator log must not be vague.
    console.error(
      `[media] store read failed for ref=${storageRef.slice(0, 80)}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    throw new ApiError(503, 'MEDIA_STORE_UNAVAILABLE', 'the media store could not be reached');
  }
}

// ── Deletion (staff-controlled, publication-honest) ─────────────────────────

/**
 * Removes an asset and its bytes. Refuses while any LIVE listing still
 * decorates itself with it (a live page must never show a broken image);
 * staff withdraw the listing first. Non-live references are removed with
 * the asset in one transaction; bytes are compensated last.
 * The landlord delete route authorises lister-sourced photos on the
 * caller's own unpublished listing BEFORE calling this; the live-refusal
 * here is the second gate, not the only one.
 */
export async function deleteMediaAsset(params: {
  mediaAssetId: string;
  actorPartyId: string;
}): Promise<{ removedPhotoCount: number }> {
  const asset = await db.mediaAsset.findUnique({
    where: { id: params.mediaAssetId },
    select: { id: true, storageRef: true, variants: { select: { storageRef: true } } },
  });
  if (!asset) throw new ApiError(404, 'MEDIA_NOT_FOUND', 'no such media');

  const references = await db.listingPhoto.findMany({
    where: { mediaAssetId: asset.id },
    select: { id: true, listing: { select: { publicationState: true } } },
  });
  if (references.some((r) => r.listing.publicationState === 'live')) {
    throw new MediaReferencedByLiveListingError();
  }

  for (const ref of [asset.storageRef, ...asset.variants.map((v) => v.storageRef)]) {
    assertSafeStorageRef(ref);
  }
  const { provider } = mediaStorage();

  const removedPhotoCount = references.length;
  try {
    await db.$transaction(async (tx) => {
      if (references.length > 0) {
        await tx.listingPhoto.deleteMany({ where: { mediaAssetId: asset.id } });
      }
      await tx.mediaAsset.delete({ where: { id: asset.id } });
      await tx.auditEvent.create({
        data: {
          actorPartyId: params.actorPartyId,
          eventType: 'media_deleted',
          subjectRef: asset.id,
          payload: { removedPhotoCount },
          occurredAt: new Date(),
        },
      });
    });
  } catch (err) {
    // Rows survive → the object stays readable through them. Compensating
    // the bytes on a failed row-delete would orphan the rows.
    throw err;
  }
  // The variant rows CASCADE with the asset; the objects follow here. A
  // rendition left behind would be inert (private bucket) but the sweep
  // contract is "rows and bytes move together", so they go too.
  await Promise.allSettled([
    provider.delete(asset.storageRef),
    ...asset.variants.map((v) => provider.delete(v.storageRef)),
  ]);
  return { removedPhotoCount };
}
