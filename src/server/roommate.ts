/**
 * The roommate domain service - posts, their lifecycle, photography links,
 * interests (enquiries), and suspicious-post reports.
 *
 * ── What this module is and is not ──
 * Roommate posts are PEER CONTENT: a person advertising a spare room or
 * looking for one. No money moves through this module. Every amount stored
 * here is information the poster typed - contribution, budget, deposit - and
 * the deal / escrow / ledger machinery never reads it. There is no escrow
 * for a shared flat and this module does not pretend otherwise.
 *
 * ── The non-negotiables carried over from the listing pipeline ──
 * 1. Approval before publication: only `published` posts are publicly
 *    readable. Discovery and the public detail route filter on state, not on
 *    what the caller asks for.
 * 2. Ownership: a poster manages their own posts and nothing else; every
 *    mutation re-checks ownership server-side (NFR-1).
 * 3. Honest labelling: nothing on a roommate post is platform-verified.
 *    `landlordPermission: 'confirmed'` means the POSTER says the property
 *    owner permits the extra occupant - a claim we do not verify (an
 *    inspection visit establishes a property's condition, never a tenant's
 *    right to add an occupant), so every surface labels it self-reported.
 * 4. Privacy: display names only. A post owner never sees an enquirer's
 *    phone; an enquirer never sees contact details at all. Interest is a
 *    structured enquiry with one reply - not a chat system, and none is
 *    claimed.
 *
 * ── Lifecycle ──
 *   draft ──submit──▶ pending_review ──approve──▶ published ──close──▶ closed
 *      ▲                  │    └─reject─▶ rejected ─┐
 *      └──(edit & resubmit)───────────────────────┘
 *   published ──remove──▶ removed (admin, after publication or a report)
 *   Owner deletes: draft / rejected / pending_review / closed (published
 *   posts must be closed first - taking a live post out from under open
 *   enquiries deserves the deliberate two-step).
 */
import { db } from '@/lib/db';
import type { Prisma } from '@prisma/client';
import { ApiError } from './http';

// ── errors (mapped to HTTP in src/server/http.ts) ──────────────────────────

export class RoommatePostNotFoundError extends Error {
  constructor() {
    super('roommate post not found');
    this.name = 'RoommatePostNotFoundError';
  }
}

export class NotYourRoommatePostError extends Error {
  constructor() {
    super('this is not your roommate post');
    this.name = 'NotYourRoommatePostError';
  }
}

export class RoommatePostStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RoommatePostStateError';
  }
}

export class RoommateInterestNotFoundError extends Error {
  constructor() {
    super('interest record not found');
    this.name = 'RoommateInterestNotFoundError';
  }
}

export class NotYourRoommateInterestError extends Error {
  constructor() {
    super('this is not your interest record');
    this.name = 'NotYourRoommateInterestError';
  }
}

export class RoommateReportNotFoundError extends Error {
  constructor() {
    super('report not found');
    this.name = 'RoommateReportNotFoundError';
  }
}

// ── limits ──────────────────────────────────────────────────────────────────

/** A post's gallery is a short list, same reasoning as listings. */
export const MAX_PHOTOS_PER_ROOMMATE_POST = 12;
/** The agreed product specification: an offering post shows the actual
 * accommodation - fewer than five photographs is not shown as complete, so
 * submission refuses below this. Drafts may carry fewer while being written. */
export const MIN_PHOTOS_OFFERING_POST = 5;

const TITLE_MIN = 8;
const TITLE_MAX = 80;
const DESCRIPTION_MIN = 30;
const DESCRIPTION_MAX = 4000;
const LANDMARK_MIN = 3;
const LANDMARK_MAX = 160;
const TEXT_FIELD_MAX = 1000;
const MESSAGE_MIN = 10;
const MESSAGE_MAX = 1000;
const REVIEW_NOTE_MAX = 600;
/** Sanity cap on poster-supplied amounts (UGX 100,000,000). */
const AMOUNT_CEILING = BigInt(100_000_000);
const AGE_MIN = 16;
const AGE_MAX = 99;
const STAY_MONTHS_MAX = 36;
const BEDROOMS_MAX = 10;

// ── input shapes ────────────────────────────────────────────────────────────

export interface RoommatePostInput {
  postType: 'offering_room' | 'seeking_room';
  neighbourhoodId: string;
  landmarkText: string;
  title: string;
  descriptionText: string;
  houseRulesText?: string | null;
  sharedFacilitiesText?: string | null;
  // offering-side
  bedroomsTotal?: number | null;
  roomType?: 'private_room' | 'shared_room' | null;
  monthlyRentTotal?: bigint | null;
  roommateContribution?: bigint | null;
  utilitiesIncluded?: boolean | null;
  depositAmount?: bigint | null;
  furnished?: string | null;
  billsNote?: string | null;
  landlordPermission?: 'confirmed' | 'not_confirmed' | null;
  // people & preferences
  occupantGender?: 'male' | 'female' | 'prefer_not_say' | null;
  occupantAge?: number | null;
  genderPreference: 'any' | 'female' | 'male';
  ageMinPreferred?: number | null;
  ageMaxPreferred?: number | null;
  // timing
  availableFrom?: Date | null;
  minStayMonths?: number | null;
  maxStayMonths?: number | null;
  // seeking-side
  budgetMax?: bigint | null;
  desiredMoveInDate?: Date | null;
  // lifestyle (tri-state)
  smokingOk?: boolean | null;
  petsOk?: boolean | null;
  couplesOk?: boolean | null;
}

// ── validation ──────────────────────────────────────────────────────────────

function requireText(body: Record<string, unknown>, field: string): string {
  const raw = body[field];
  if (typeof raw !== 'string') throw new ApiError(400, 'VALIDATION', `${field} is required`);
  return raw.trim();
}

function optionalText(body: Record<string, unknown>, field: string): string | null {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') throw new ApiError(400, 'VALIDATION', `${field} must be text`);
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function optionalEnum<T extends string>(
  body: Record<string, unknown>,
  field: string,
  allowed: readonly T[],
): T | null {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || !(allowed as readonly string[]).includes(raw)) {
    throw new ApiError(400, 'VALIDATION', `${field} must be one of: ${allowed.join(', ')}`);
  }
  return raw as T;
}

function requiredEnum<T extends string>(
  body: Record<string, unknown>,
  field: string,
  allowed: readonly T[],
  fallback?: T,
): T {
  const raw = body[field];
  if ((raw === undefined || raw === null || raw === '') && fallback !== undefined) return fallback;
  const value = optionalEnum(body, field, allowed);
  if (value === null) throw new ApiError(400, 'VALIDATION', `${field} is required`);
  return value;
}

/** Poster-supplied money: an integer shillings string, ceiling-capped. */
function optionalAmount(body: Record<string, unknown>, field: string): bigint | null {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') return null;
  const cleaned = String(raw).replace(/[\s,]/g, '');
  if (!/^[0-9]+$/.test(cleaned)) {
    throw new ApiError(400, 'VALIDATION', `${field} must be a whole amount of shillings`);
  }
  const value = BigInt(cleaned);
  if (value <= BigInt(0)) {
    throw new ApiError(400, 'VALIDATION', `${field} must be greater than zero`);
  }
  if (value > AMOUNT_CEILING) {
    throw new ApiError(400, 'VALIDATION', `${field} looks too large to be right - check the amount`);
  }
  return value;
}

function optionalInt(
  body: Record<string, unknown>,
  field: string,
  min: number,
  max: number,
): number | null {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') return null;
  const value = typeof raw === 'number' ? raw : parseInt(String(raw), 10);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ApiError(400, 'VALIDATION', `${field} must be a whole number between ${min} and ${max}`);
  }
  return value;
}

function optionalTriState(body: Record<string, unknown>, field: string): boolean | null {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'boolean') return raw;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new ApiError(400, 'VALIDATION', `${field} must be true or false`);
}

function optionalDate(body: Record<string, unknown>, field: string): Date | null {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') return null;
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) throw new ApiError(400, 'VALIDATION', `${field} must be a valid date`);
  return d;
}

function checkBoundedText(value: string | null, field: string, max: number): void {
  if (value && value.length > max) {
    throw new ApiError(400, 'VALIDATION', `${field} must be at most ${max} characters`);
  }
}

/**
 * Validates one post payload against the type's required facts. Drafts and
 * submissions validate identically - a draft that cannot pass validation
 * would surprise its owner at submit time - except photograph count, which
 * only submission enforces (photos upload after the draft exists).
 */
function validatePostInput(
  body: Record<string, unknown>,
): { input: RoommatePostInput; errors: never[] } {
  const postType = requiredEnum(body, 'postType', ['offering_room', 'seeking_room'] as const);

  const title = requireText(body, 'title');
  if (title.length < TITLE_MIN || title.length > TITLE_MAX) {
    throw new ApiError(400, 'VALIDATION', `title must be between ${TITLE_MIN} and ${TITLE_MAX} characters`);
  }
  const descriptionText = requireText(body, 'descriptionText');
  if (descriptionText.length < DESCRIPTION_MIN) {
    throw new ApiError(400, 'VALIDATION', `describe the arrangement in at least ${DESCRIPTION_MIN} characters`);
  }
  if (descriptionText.length > DESCRIPTION_MAX) {
    throw new ApiError(400, 'VALIDATION', `description must be at most ${DESCRIPTION_MAX} characters`);
  }
  const landmarkText = requireText(body, 'landmarkText');
  if (landmarkText.length < LANDMARK_MIN || landmarkText.length > LANDMARK_MAX) {
    throw new ApiError(400, 'VALIDATION', `landmarkText must be between ${LANDMARK_MIN} and ${LANDMARK_MAX} characters`);
  }

  const houseRulesText = optionalText(body, 'houseRulesText');
  const sharedFacilitiesText = optionalText(body, 'sharedFacilitiesText');
  const billsNote = optionalText(body, 'billsNote');
  checkBoundedText(houseRulesText, 'houseRulesText', TEXT_FIELD_MAX);
  checkBoundedText(sharedFacilitiesText, 'sharedFacilitiesText', TEXT_FIELD_MAX);
  checkBoundedText(billsNote, 'billsNote', TEXT_FIELD_MAX);

  const bedroomsTotal = optionalInt(body, 'bedroomsTotal', 1, BEDROOMS_MAX);
  const roomType = optionalEnum(body, 'roomType', ['private_room', 'shared_room'] as const);
  const monthlyRentTotal = optionalAmount(body, 'monthlyRentTotal');
  const roommateContribution = optionalAmount(body, 'roommateContribution');
  const depositAmount = optionalAmount(body, 'depositAmount');
  const utilitiesIncluded = optionalTriState(body, 'utilitiesIncluded');
  const furnished = optionalEnum(
    body,
    'furnished',
    ['furnished', 'semi_furnished', 'unfurnished'] as const,
  );
  const landlordPermission = optionalEnum(body, 'landlordPermission', ['confirmed', 'not_confirmed'] as const);

  const occupantGender = optionalEnum(body, 'occupantGender', ['male', 'female', 'prefer_not_say'] as const);
  const occupantAge = optionalInt(body, 'occupantAge', AGE_MIN, AGE_MAX);
  const genderPreference = requiredEnum(body, 'genderPreference', ['any', 'female', 'male'] as const, 'any');
  const ageMinPreferred = optionalInt(body, 'ageMinPreferred', AGE_MIN, AGE_MAX);
  const ageMaxPreferred = optionalInt(body, 'ageMaxPreferred', AGE_MIN, AGE_MAX);

  const availableFrom = optionalDate(body, 'availableFrom');
  const desiredMoveInDate = optionalDate(body, 'desiredMoveInDate');
  const minStayMonths = optionalInt(body, 'minStayMonths', 1, STAY_MONTHS_MAX);
  const maxStayMonths = optionalInt(body, 'maxStayMonths', 1, STAY_MONTHS_MAX);
  const budgetMax = optionalAmount(body, 'budgetMax');

  const smokingOk = optionalTriState(body, 'smokingOk');
  const petsOk = optionalTriState(body, 'petsOk');
  const couplesOk = optionalTriState(body, 'couplesOk');

  // ── type-specific requirements ──
  if (postType === 'offering_room') {
    if (!bedroomsTotal) throw new ApiError(400, 'VALIDATION', 'bedroomsTotal is required for an offering post');
    if (!roomType) throw new ApiError(400, 'VALIDATION', 'roomType is required for an offering post');
    if (!monthlyRentTotal) throw new ApiError(400, 'VALIDATION', 'monthlyRentTotal is required for an offering post');
    if (!roommateContribution) {
      throw new ApiError(400, 'VALIDATION', 'roommateContribution is required for an offering post');
    }
    if (!landlordPermission) {
      throw new ApiError(400, 'VALIDATION', 'landlordPermission is required for an offering post');
    }
    // Contradictory arithmetic is refused, not displayed.
    if (roommateContribution > monthlyRentTotal) {
      throw new ApiError(400, 'VALIDATION', 'roommateContribution cannot be more than the total rent');
    }
  } else {
    // Seeking posts carry none of the offering-side facts; a confused client
    // cannot smuggle them into a record that must not have them.
    if (
      bedroomsTotal !== null || roomType !== null || monthlyRentTotal !== null ||
      roommateContribution !== null || depositAmount !== null ||
      utilitiesIncluded !== null || landlordPermission !== null
    ) {
      throw new ApiError(400, 'VALIDATION', 'accommodation facts belong on an offering post');
    }
  }

  if (ageMinPreferred !== null && ageMaxPreferred !== null && ageMinPreferred > ageMaxPreferred) {
    throw new ApiError(400, 'VALIDATION', 'ageMinPreferred cannot be greater than ageMaxPreferred');
  }
  if (minStayMonths !== null && maxStayMonths !== null && minStayMonths > maxStayMonths) {
    throw new ApiError(400, 'VALIDATION', 'minStayMonths cannot be greater than maxStayMonths');
  }
  // A move-in date in the past is a contradiction - refuse with the date's
  // own words rather than publishing something that already missed.
  const todayStart = new Date(new Date().toDateString());
  for (const [name, d] of [['availableFrom', availableFrom], ['desiredMoveInDate', desiredMoveInDate]] as const) {
    if (d && d.getTime() < todayStart.getTime() - 24 * 60 * 60 * 1000) {
      throw new ApiError(400, 'VALIDATION', `${name} cannot be in the past`);
    }
  }

  const input: RoommatePostInput = {
    postType,
    neighbourhoodId: requireText(body, 'neighbourhoodId'),
    landmarkText,
    title,
    descriptionText,
    houseRulesText,
    sharedFacilitiesText,
    bedroomsTotal,
    roomType,
    monthlyRentTotal,
    roommateContribution,
    utilitiesIncluded,
    depositAmount,
    furnished,
    billsNote,
    landlordPermission,
    occupantGender,
    occupantAge,
    genderPreference,
    ageMinPreferred,
    ageMaxPreferred,
    availableFrom,
    minStayMonths,
    maxStayMonths,
    budgetMax,
    desiredMoveInDate,
    smokingOk,
    petsOk,
    couplesOk,
  };
  return { input, errors: [] };
}

async function assertNeighbourhoodExists(neighbourhoodId: string): Promise<void> {
  const n = await db.neighbourhood.findUnique({ where: { id: neighbourhoodId }, select: { id: true } });
  if (!n) throw new ApiError(404, 'NEIGHBOURHOOD_NOT_FOUND', 'that area is not in the location list');
}

function dataFromInput(input: RoommatePostInput): Prisma.RoommatePostUncheckedCreateInput {
  return {
    postType: input.postType,
    neighbourhoodId: input.neighbourhoodId,
    landmarkText: input.landmarkText,
    title: input.title,
    descriptionText: input.descriptionText,
    houseRulesText: input.houseRulesText,
    sharedFacilitiesText: input.sharedFacilitiesText,
    bedroomsTotal: input.bedroomsTotal,
    roomType: input.roomType,
    monthlyRentTotal: input.monthlyRentTotal,
    roommateContribution: input.roommateContribution,
    utilitiesIncluded: input.utilitiesIncluded,
    depositAmount: input.depositAmount,
    furnished: input.furnished,
    billsNote: input.billsNote,
    landlordPermission: input.landlordPermission,
    occupantGender: input.occupantGender,
    occupantAge: input.occupantAge,
    genderPreference: input.genderPreference,
    ageMinPreferred: input.ageMinPreferred,
    ageMaxPreferred: input.ageMaxPreferred,
    availableFrom: input.availableFrom,
    minStayMonths: input.minStayMonths,
    maxStayMonths: input.maxStayMonths,
    budgetMax: input.budgetMax,
    desiredMoveInDate: input.desiredMoveInDate,
    smokingOk: input.smokingOk,
    petsOk: input.petsOk,
    couplesOk: input.couplesOk,
  } as Prisma.RoommatePostUncheckedCreateInput;
}

// ── contract views ──────────────────────────────────────────────────────────

export interface RoommatePhotoView {
  id: string;
  mediaAssetId: string;
  url: string;
  thumbUrl: string;
  cardUrl: string;
  sortOrder: number;
}

export function roommatePhotoToView(p: { id: string; mediaAssetId: string; sortOrder: number }): RoommatePhotoView {
  const base = `/api/v1/media/${p.mediaAssetId}`;
  return {
    id: p.id,
    mediaAssetId: p.mediaAssetId,
    url: `${base}?variant=detail`,
    thumbUrl: `${base}?variant=thumb`,
    cardUrl: `${base}?variant=card`,
    sortOrder: p.sortOrder,
  };
}

/** The discovery card. Poster identity is the display name - nothing more. */
export interface RoommatePostCard {
  id: string;
  postType: string;
  state: string;
  title: string;
  neighbourhoodName: string;
  landmarkText: string;
  roomType: string | null;
  bedroomsTotal: number | null;
  monthlyRentTotal: string | null;
  roommateContribution: string | null;
  budgetMax: string | null;
  genderPreference: string;
  availableFrom: string | null;
  desiredMoveInDate: string | null;
  utilitiesIncluded: boolean | null;
  furnished: string | null;
  photoCount: number;
  /** Enquiries the post has received - the owner's workload figure. */
  interestsCount: number;
  coverPhotoCardUrl: string | null;
  publishedAt: string | null;
  createdAt: string;
}

/** Full post as rendered on the detail page / owner manage page. */
export interface RoommatePostDetail extends RoommatePostCard {
  posterDisplayName: string;
  descriptionText: string;
  houseRulesText: string | null;
  sharedFacilitiesText: string | null;
  depositAmount: string | null;
  billsNote: string | null;
  occupantGender: string | null;
  occupantAge: number | null;
  ageMinPreferred: number | null;
  ageMaxPreferred: number | null;
  minStayMonths: number | null;
  maxStayMonths: number | null;
  smokingOk: boolean | null;
  petsOk: boolean | null;
  couplesOk: boolean | null;
  /** Self-reported - never a platform verification. */
  landlordPermission: string | null;
  photos: RoommatePhotoView[];
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  closedAt: string | null;
}

type PostRow = Prisma.RoommatePostGetPayload<{
  include: {
    neighbourhood: { select: { name: true } };
    poster: { select: { displayName: true } };
    photos: { orderBy: { sortOrder: 'asc' } };
    _count: { select: { photos: true; interests: true } };
  };
}>;

function toCard(p: PostRow): RoommatePostCard {
  return {
    id: p.id,
    postType: p.postType,
    state: p.state,
    title: p.title,
    neighbourhoodName: p.neighbourhood.name,
    landmarkText: p.landmarkText,
    roomType: p.roomType,
    bedroomsTotal: p.bedroomsTotal,
    monthlyRentTotal: p.monthlyRentTotal ? p.monthlyRentTotal.toString() : null,
    roommateContribution: p.roommateContribution ? p.roommateContribution.toString() : null,
    budgetMax: p.budgetMax ? p.budgetMax.toString() : null,
    genderPreference: p.genderPreference,
    availableFrom: p.availableFrom ? p.availableFrom.toISOString() : null,
    desiredMoveInDate: p.desiredMoveInDate ? p.desiredMoveInDate.toISOString() : null,
    utilitiesIncluded: p.utilitiesIncluded,
    furnished: p.furnished,
    photoCount: p._count.photos,
    interestsCount: p._count.interests,
    coverPhotoCardUrl:
      p.photos[0] ? `/api/v1/media/${p.photos[0].mediaAssetId}?variant=card` : null,
    publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
  };
}

function toDetail(p: PostRow): RoommatePostDetail {
  return {
    ...toCard(p),
    posterDisplayName: p.poster.displayName,
    descriptionText: p.descriptionText,
    houseRulesText: p.houseRulesText,
    sharedFacilitiesText: p.sharedFacilitiesText,
    depositAmount: p.depositAmount ? p.depositAmount.toString() : null,
    billsNote: p.billsNote,
    occupantGender: p.occupantGender,
    occupantAge: p.occupantAge,
    ageMinPreferred: p.ageMinPreferred,
    ageMaxPreferred: p.ageMaxPreferred,
    minStayMonths: p.minStayMonths,
    maxStayMonths: p.maxStayMonths,
    smokingOk: p.smokingOk,
    petsOk: p.petsOk,
    couplesOk: p.couplesOk,
    landlordPermission: p.landlordPermission,
    photos: p.photos.map(roommatePhotoToView),
    submittedAt: p.submittedAt ? p.submittedAt.toISOString() : null,
    reviewedAt: p.reviewedAt ? p.reviewedAt.toISOString() : null,
    reviewNote: p.reviewNote,
    closedAt: p.closedAt ? p.closedAt.toISOString() : null,
  };
}

const POST_INCLUDE = {
  neighbourhood: { select: { name: true } },
  poster: { select: { displayName: true } },
  photos: { orderBy: { sortOrder: 'asc' as const } },
  _count: { select: { photos: true, interests: true } },
} satisfies Prisma.RoommatePostInclude;

// ── discovery (public feed) ─────────────────────────────────────────────────

export interface RoommateDiscoveryFilters {
  postType?: 'offering_room' | 'seeking_room';
  neighbourhoodId?: string;
  roomType?: 'private_room' | 'shared_room';
  genderPreference?: 'any' | 'female' | 'male';
  maxContribution?: bigint;
  q?: string;
  sort?: 'newest' | 'contribution_asc';
  limit?: number;
  offset?: number;
}

export interface RoommateDiscoveryResponse {
  results: RoommatePostCard[];
  totalCount: number;
  limit: number;
  offset: number;
  emptyStateMessage: string | null;
}

const DEFAULT_DISCOVERY_LIMIT = 24;
const MAX_DISCOVERY_LIMIT = 60;

/**
 * The public roommate feed. The one non-negotiable: state = published.
 * Filters only narrow. Poster names render, contact details never do.
 */
export async function roommateDiscovery(
  filters: RoommateDiscoveryFilters = {},
): Promise<RoommateDiscoveryResponse> {
  const where: Prisma.RoommatePostWhereInput = {
    state: 'published',
    ...(filters.postType ? { postType: filters.postType } : {}),
    ...(filters.neighbourhoodId ? { neighbourhoodId: filters.neighbourhoodId } : {}),
    ...(filters.roomType ? { roomType: filters.roomType } : {}),
    // A 'female' preference filter matches posts open to female roommates AND
    // posts open to anyone; an 'any' filter matches everything.
    ...(filters.genderPreference && filters.genderPreference !== 'any'
      ? { genderPreference: { in: [filters.genderPreference, 'any'] } }
      : {}),
    ...(filters.maxContribution !== undefined
      ? {
          OR: [
            { postType: 'offering_room', roommateContribution: { lte: filters.maxContribution } },
            { postType: 'seeking_room', budgetMax: { gte: filters.maxContribution } },
          ],
        }
      : {}),
  };

  if (filters.q) {
    const q = filters.q.trim();
    if (q) {
      // Search covers title + landmark, mirroring the listing feed's rule: a
      // poster cannot buy relevance by stuffing the description.
      where.OR = [{ title: { contains: q } }, { landmarkText: { contains: q } }];
    }
  }

  const limit = Math.min(filters.limit ?? DEFAULT_DISCOVERY_LIMIT, MAX_DISCOVERY_LIMIT);
  const offset = filters.offset ?? 0;

  const [rows, totalCount] = await Promise.all([
    db.roommatePost.findMany({
      where,
      orderBy:
        filters.sort === 'contribution_asc'
          ? [{ roommateContribution: 'asc' }, { publishedAt: 'desc' }]
          : { publishedAt: 'desc' },
      take: limit,
      skip: offset,
      include: POST_INCLUDE,
    }),
    db.roommatePost.count({ where }),
  ]);

  const emptyStateMessage =
    totalCount === 0
      ? 'No roommate posts match right now. Roommate posts are written by people on the platform and every one is reviewed before it appears - new approved posts show up here as they are published.'
      : null;

  return {
    results: rows.map(toCard),
    totalCount,
    limit,
    offset,
    emptyStateMessage,
  };
}

// ── detail with viewer rules ────────────────────────────────────────────────

export interface RoommateDetailResult {
  post: RoommatePostDetail;
  /** Server-asserted viewer relationship; the client renders, never decides. */
  viewer: {
    isOwner: boolean;
    isAdmin: boolean;
    canExpressInterest: boolean;
    /** The caller's own enquiry on this post, in full, when one exists. */
    myInterest: {
      id: string;
      state: 'open' | 'withdrawn' | 'closed_by_owner';
      message: string;
      ownerReply: string | null;
      repliedAt: string | null;
    } | null;
    openReportCount: number;
  };
}

/**
 * The detail route's one visibility rule: published posts are public; every
 * other state is visible to its owner and to administrators only - and a
 * stranger gets the same 404 a missing post gives (no existence leak).
 */
export async function roommateDetailForViewer(
  postId: string,
  viewer: { partyId: string; role: string } | null,
): Promise<RoommateDetailResult> {
  const post = await db.roommatePost.findUnique({
    where: { id: postId },
    include: {
      ...POST_INCLUDE,
      _count: { select: { photos: true, interests: true, reports: { where: { state: 'open' } } } },
    },
  });
  if (!post) throw new RoommatePostNotFoundError();

  const isOwner = viewer?.partyId === post.posterPartyId;
  const isAdmin = viewer?.role === 'admin';
  if (post.state !== 'published' && !isOwner && !isAdmin) {
    throw new RoommatePostNotFoundError();
  }

  let myInterest: RoommateDetailResult['viewer']['myInterest'] = null;
  if (viewer && !isOwner) {
    const mine = await db.roommateInterest.findUnique({
      where: { postId_interestedPartyId: { postId, interestedPartyId: viewer.partyId } },
      select: { id: true, state: true, message: true, ownerReply: true, repliedAt: true },
    });
    if (mine) {
      myInterest = {
        id: mine.id,
        // The enum's values are exactly the three states the contract names.
        state: mine.state,
        message: mine.message,
        ownerReply: mine.ownerReply,
        repliedAt: mine.repliedAt ? mine.repliedAt.toISOString() : null,
      };
    }
  }

  return {
    post: toDetail(post as PostRow),
    viewer: {
      isOwner,
      isAdmin,
      canExpressInterest:
        post.state === 'published' &&
        !!viewer &&
        !isOwner &&
        (viewer.role === 'tenant' || viewer.role === 'lister') &&
        myInterest === null,
      myInterest,
      openReportCount: isAdmin ? post._count.reports : 0,
    },
  };
}

// ── owner mutations ─────────────────────────────────────────────────────────

async function ownedPost(posterPartyId: string, postId: string) {
  const post = await db.roommatePost.findUnique({ where: { id: postId } });
  if (!post) throw new RoommatePostNotFoundError();
  if (post.posterPartyId !== posterPartyId) throw new NotYourRoommatePostError();
  return post;
}

async function auditRoommate(
  actorPartyId: string,
  eventType: string,
  subjectRef: string,
  payload: Prisma.InputJsonValue,
): Promise<void> {
  await db.auditEvent.create({
    data: { actorPartyId, eventType, subjectRef, payload, occurredAt: new Date() },
  });
}

/** Creates a draft. The poster reviews the exact payload in the form's
 * preview step before this runs; validation runs here regardless. */
export async function createRoommatePost(
  caller: { partyId: string; role: string },
  body: Record<string, unknown>,
): Promise<{ id: string }> {
  if (caller.role !== 'tenant' && caller.role !== 'lister') {
    throw new ApiError(403, 'FORBIDDEN', 'roommate posts are written by tenant and landlord accounts');
  }
  const { input } = validatePostInput(body);
  await assertNeighbourhoodExists(input.neighbourhoodId);

  const post = await db.roommatePost.create({
    data: {
      ...dataFromInput(input),
      posterPartyId: caller.partyId,
      state: 'draft',
    },
    select: { id: true },
  });
  await auditRoommate(caller.partyId, 'roommate_post_created', post.id, { postType: input.postType });
  return { id: post.id };
}

/** Edits an owned post. Any edit to a live (published) post sends it back
 * through review - a published page is never quietly swapped behind the
 * discovery feed, the same honesty the listing pipeline enforces. */
export async function updateRoommatePost(
  caller: { partyId: string },
  postId: string,
  body: Record<string, unknown>,
): Promise<{ id: string; state: string }> {
  const post = await ownedPost(caller.partyId, postId);
  if (post.state === 'closed' || post.state === 'removed') {
    throw new RoommatePostStateError('a closed or removed post can no longer be edited');
  }
  const { input } = validatePostInput(body);
  await assertNeighbourhoodExists(input.neighbourhoodId);

  const goesBackToReview = post.state === 'published';
  const updated = await db.roommatePost.update({
    where: { id: post.id },
    data: {
      ...dataFromInput(input),
      // Re-moderation: clear the old decision and the publication stamp so
      // the feed's sort reflects the CURRENT approval, not a stale one.
      ...(goesBackToReview
        ? { state: 'pending_review' as const, publishedAt: null, reviewedByPartyId: null, reviewedAt: null, reviewNote: null, submittedAt: new Date() }
        : {}),
      // A rejected post being edited keeps its rejected state (visible to the
      // owner with the old note) until resubmission moves it.
    },
    select: { id: true, state: true },
  });
  await auditRoommate(caller.partyId, 'roommate_post_edited', post.id, {
    postType: input.postType,
    revertedToReview: goesBackToReview,
  });
  return { id: updated.id, state: updated.state };
}

/** draft | rejected → pending_review. The submission gate for offering
 * posts: fewer than five photographs is refused with the product's own
 * words, not a generic validation error. */
export async function submitRoommatePost(
  caller: { partyId: string },
  postId: string,
): Promise<{ id: string; state: string }> {
  const post = await ownedPost(caller.partyId, postId);
  if (post.state !== 'draft' && post.state !== 'rejected') {
    throw new RoommatePostStateError(`a ${post.state.replace(/_/g, ' ')} post cannot be submitted`);
  }
  if (post.postType === 'offering_room') {
    const photoCount = await db.roommatePostPhoto.count({ where: { postId: post.id } });
    if (photoCount < MIN_PHOTOS_OFFERING_POST) {
      throw new ApiError(
        422,
        'ROOMMATE_PHOTOS_REQUIRED',
        `an offering post needs at least ${MIN_PHOTOS_OFFERING_POST} photographs of the accommodation before it can go for review (it has ${photoCount})`,
      );
    }
  }
  const updated = await db.roommatePost.update({
    where: { id: post.id },
    data: {
      state: 'pending_review',
      submittedAt: new Date(),
      reviewedByPartyId: null,
      reviewedAt: null,
      reviewNote: null,
    },
    select: { id: true, state: true },
  });
  await auditRoommate(caller.partyId, 'roommate_post_submitted', post.id, {});
  return { id: updated.id, state: updated.state };
}

/** Owner closes their own post (filled / arranged / withdrawing). */
export async function closeRoommatePost(
  caller: { partyId: string },
  postId: string,
): Promise<{ id: string; state: string }> {
  const post = await ownedPost(caller.partyId, postId);
  if (post.state !== 'published' && post.state !== 'pending_review') {
    throw new RoommatePostStateError(`a ${post.state.replace(/_/g, ' ')} post cannot be closed`);
  }
  const updated = await db.roommatePost.update({
    where: { id: post.id },
    data: { state: 'closed', closedAt: new Date() },
    select: { id: true, state: true },
  });
  await auditRoommate(caller.partyId, 'roommate_post_closed', post.id, { fromState: post.state });
  return { id: updated.id, state: updated.state };
}

/** Owner deletes an owned post that is not live. Photos, interests, reports
 * and the media rows/bytes go with it - nothing the post named is left
 * orphaned. */
export async function deleteRoommatePost(
  caller: { partyId: string },
  postId: string,
): Promise<{ deleted: true; removedPhotoCount: number }> {
  const { deleteRoommateMediaAssets } = await import('./media');
  const post = await ownedPost(caller.partyId, postId);
  if (post.state === 'published') {
    throw new RoommatePostStateError('close this published post first - then it can be deleted');
  }

  const photoRows = await db.roommatePostPhoto.findMany({
    where: { postId: post.id },
    select: { mediaAssetId: true },
  });

  await db.$transaction(async (tx) => {
    // Children cascade (photos/interests/reports). The media ASSET rows go
    // too - they name nothing else once the post is gone.
    await tx.roommatePost.delete({ where: { id: post.id } });
    if (photoRows.length > 0) {
      await tx.mediaAsset.deleteMany({
        where: { id: { in: photoRows.map((r) => r.mediaAssetId) } },
      });
    }
    await tx.auditEvent.create({
      data: {
        actorPartyId: caller.partyId,
        eventType: 'roommate_post_deleted',
        subjectRef: post.id,
        payload: { postType: post.postType, removedPhotoCount: photoRows.length },
        occurredAt: new Date(),
      },
    });
  });

  // Bytes follow the rows, best-effort, exactly like the media module's own
  // delete paths - a lingering object is inert (private store), and the
  // sweep contract "rows and bytes move together" is best-effort on failure.
  await deleteRoommateMediaAssets(photoRows.map((r) => r.mediaAssetId));
  return { deleted: true, removedPhotoCount: photoRows.length };
}

/** The poster's own posts, newest first, every state. */
export async function myRoommatePosts(posterPartyId: string): Promise<RoommatePostDetail[]> {
  const rows = await db.roommatePost.findMany({
    where: { posterPartyId },
    orderBy: { createdAt: 'desc' },
    include: POST_INCLUDE,
  });
  return rows.map(toDetail);
}

// ── interests (enquiries) ───────────────────────────────────────────────────

export interface RoommateInterestRow {
  id: string;
  postId: string;
  postTitle: string;
  postState: string;
  postType: string;
  /** Display name only - contact details are never carried across. */
  interestedPartyName: string | null;
  message: string;
  ownerReply: string | null;
  repliedAt: string | null;
  state: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Express interest in a published post. One interest per user per post: a
 * second attempt while one is open is a 409, and withdrawing re-opens the
 * SAME row rather than minting a new one (enthusiasm cannot spam an inbox).
 */
export async function expressInterest(
  caller: { partyId: string; role: string },
  postId: string,
  message: string,
): Promise<{ id: string; state: string }> {
  if (caller.role !== 'tenant' && caller.role !== 'lister') {
    throw new ApiError(403, 'FORBIDDEN', 'interest is expressed from tenant and landlord accounts');
  }
  const trimmed = typeof message === 'string' ? message.trim() : '';
  if (trimmed.length < MESSAGE_MIN || trimmed.length > MESSAGE_MAX) {
    throw new ApiError(400, 'VALIDATION', `the message must be between ${MESSAGE_MIN} and ${MESSAGE_MAX} characters`);
  }

  const post = await db.roommatePost.findUnique({
    where: { id: postId },
    select: { id: true, state: true, posterPartyId: true },
  });
  if (!post || post.state !== 'published') throw new RoommatePostNotFoundError();
  if (post.posterPartyId === caller.partyId) {
    throw new ApiError(400, 'VALIDATION', 'you cannot express interest in your own post');
  }

  const existing = await db.roommateInterest.findUnique({
    where: { postId_interestedPartyId: { postId: post.id, interestedPartyId: caller.partyId } },
  });
  if (existing && existing.state !== 'withdrawn') {
    throw new RoommatePostStateError(
      existing.state === 'open'
        ? 'you have already expressed interest in this post'
        : 'this enquiry was closed by the post owner',
    );
  }

  const row = existing
    ? await db.roommateInterest.update({
        where: { id: existing.id },
        data: { state: 'open', message: trimmed, ownerReply: null, repliedAt: null },
        select: { id: true, state: true },
      })
    : await db.roommateInterest.create({
        data: { postId: post.id, interestedPartyId: caller.partyId, message: trimmed },
        select: { id: true, state: true },
      });

  await auditRoommate(caller.partyId, 'roommate_interest_expressed', post.id, {
    interestId: row.id,
    reExpressed: !!existing,
  });
  return { id: row.id, state: row.state };
}

async function loadInterestContext(interestId: string) {
  const row = await db.roommateInterest.findUnique({
    where: { id: interestId },
    include: { post: { select: { id: true, posterPartyId: true, title: true } } },
  });
  if (!row) throw new RoommateInterestNotFoundError();
  return row;
}

/** The interested user takes their enquiry back. */
export async function withdrawInterest(
  caller: { partyId: string },
  interestId: string,
): Promise<{ id: string; state: string }> {
  const row = await loadInterestContext(interestId);
  if (row.interestedPartyId !== caller.partyId) throw new NotYourRoommateInterestError();
  if (row.state !== 'open') {
    throw new RoommatePostStateError(`a ${row.state.replace(/_/g, ' ')} enquiry cannot be withdrawn`);
  }
  const updated = await db.roommateInterest.update({
    where: { id: row.id },
    data: { state: 'withdrawn' },
    select: { id: true, state: true },
  });
  await auditRoommate(caller.partyId, 'roommate_interest_withdrawn', row.post.id, { interestId: row.id });
  return { id: updated.id, state: updated.state };
}

/** Withdrawal addressed by (post, caller): the DELETE interest route's
 * contract. No interest id is ever guessed or enumerated. */
export async function withdrawMyInterestOnPost(
  caller: { partyId: string },
  postId: string,
): Promise<{ id: string; state: string }> {
  const row = await db.roommateInterest.findUnique({
    where: { postId_interestedPartyId: { postId, interestedPartyId: caller.partyId } },
  });
  if (!row) throw new RoommateInterestNotFoundError();
  return withdrawInterest(caller, row.id);
}

/** The post owner replies once to an open enquiry. */
export async function replyToInterest(
  caller: { partyId: string },
  interestId: string,
  reply: string,
): Promise<{ id: string; repliedAt: string }> {
  const trimmed = typeof reply === 'string' ? reply.trim() : '';
  if (trimmed.length < MESSAGE_MIN || trimmed.length > MESSAGE_MAX) {
    throw new ApiError(400, 'VALIDATION', `the reply must be between ${MESSAGE_MIN} and ${MESSAGE_MAX} characters`);
  }
  const row = await loadInterestContext(interestId);
  if (row.post.posterPartyId !== caller.partyId) throw new NotYourRoommateInterestError();
  if (row.state !== 'open') {
    throw new RoommatePostStateError('only an open enquiry can be replied to');
  }
  const repliedAt = new Date();
  await db.roommateInterest.update({
    where: { id: row.id },
    data: { ownerReply: trimmed, repliedAt },
  });
  await auditRoommate(caller.partyId, 'roommate_interest_replied', row.post.id, { interestId: row.id });
  return { id: row.id, repliedAt: repliedAt.toISOString() };
}

/** The post owner closes an enquiry (arranged / not a fit). */
export async function closeInterestByOwner(
  caller: { partyId: string },
  interestId: string,
): Promise<{ id: string; state: string }> {
  const row = await loadInterestContext(interestId);
  if (row.post.posterPartyId !== caller.partyId) throw new NotYourRoommateInterestError();
  if (row.state !== 'open') {
    throw new RoommatePostStateError(`a ${row.state.replace(/_/g, ' ')} enquiry cannot be closed`);
  }
  const updated = await db.roommateInterest.update({
    where: { id: row.id },
    data: { state: 'closed_by_owner' },
    select: { id: true, state: true },
  });
  await auditRoommate(caller.partyId, 'roommate_interest_closed', row.post.id, { interestId: row.id });
  return { id: updated.id, state: updated.state };
}

/** Both sides of the enquiry ledger for one caller: what I expressed, and
 * what my posts received. */
export async function myRoommateInterests(partyId: string): Promise<{
  expressed: RoommateInterestRow[];
  received: RoommateInterestRow[];
}> {
  const [expressedRows, receivedRows] = await Promise.all([
    db.roommateInterest.findMany({
      where: { interestedPartyId: partyId },
      orderBy: { updatedAt: 'desc' },
      include: { post: { select: { id: true, title: true, state: true, postType: true } } },
    }),
    db.roommateInterest.findMany({
      where: { post: { posterPartyId: partyId } },
      orderBy: { updatedAt: 'desc' },
      include: {
        post: { select: { id: true, title: true, state: true, postType: true } },
        interestedParty: { select: { displayName: true } },
      },
    }),
  ]);

  const toRow = (
    r: {
      id: string;
      message: string;
      ownerReply: string | null;
      repliedAt: Date | null;
      state: string;
      createdAt: Date;
      updatedAt: Date;
      post: { id: string; title: string; state: string; postType: string };
      interestedParty?: { displayName: string } | null;
    },
    includeParty: boolean,
  ): RoommateInterestRow => ({
    id: r.id,
    postId: r.post.id,
    postTitle: r.post.title,
    postState: r.post.state,
    postType: r.post.postType,
    interestedPartyName: includeParty ? (r.interestedParty?.displayName ?? null) : null,
    message: r.message,
    ownerReply: r.ownerReply,
    repliedAt: r.repliedAt ? r.repliedAt.toISOString() : null,
    state: String(r.state),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  });

  return {
    expressed: expressedRows.map((r) => toRow(r, false)),
    received: receivedRows.map((r) => toRow(r, true)),
  };
}

// ── reports ─────────────────────────────────────────────────────────────────

const REPORT_REASONS = ['scam_or_fraud', 'offensive_content', 'inaccurate_information', 'already_rented', 'other'] as const;

export async function reportRoommatePost(
  caller: { partyId: string; role: string },
  postId: string,
  body: Record<string, unknown>,
): Promise<{ id: string }> {
  if (caller.role !== 'tenant' && caller.role !== 'lister') {
    throw new ApiError(403, 'FORBIDDEN', 'reports are filed from tenant and landlord accounts');
  }
  const reason = requiredEnum(body, 'reason', REPORT_REASONS);
  const details = optionalText(body, 'details');
  checkBoundedText(details, 'details', TEXT_FIELD_MAX);

  const post = await db.roommatePost.findUnique({
    where: { id: postId },
    select: { id: true, state: true, posterPartyId: true },
  });
  if (!post || post.state !== 'published') throw new RoommatePostNotFoundError();
  if (post.posterPartyId === caller.partyId) {
    throw new ApiError(400, 'VALIDATION', 'you cannot report your own post');
  }

  const existing = await db.roommatePostReport.findUnique({
    where: { postId_reporterPartyId: { postId: post.id, reporterPartyId: caller.partyId } },
    select: { id: true },
  });
  if (existing) {
    throw new RoommatePostStateError('you have already reported this post');
  }

  const report = await db.roommatePostReport.create({
    data: { postId: post.id, reporterPartyId: caller.partyId, reason, details: details ?? null },
    select: { id: true },
  });
  await auditRoommate(caller.partyId, 'roommate_post_reported', post.id, { reportId: report.id, reason });
  return { id: report.id };
}

// ── administration (moderation) ─────────────────────────────────────────────

export interface AdminRoommateQueue {
  pending: Array<RoommatePostDetail & { interestCount: number; reportCount: number }>;
  recentDecisions: Array<{
    id: string;
    title: string;
    state: string;
    reviewedAt: string | null;
    reviewNote: string | null;
  }>;
  openReportCount: number;
}

/** The moderation queue: every submitted post awaiting a decision, the
 * recently decided ones for context, and the open-report pressure figure. */
export async function adminRoommateQueue(): Promise<AdminRoommateQueue> {
  const [pendingRows, recentRows, openReports] = await Promise.all([
    db.roommatePost.findMany({
      where: { state: 'pending_review' },
      orderBy: { submittedAt: 'asc' },
      include: {
        ...POST_INCLUDE,
        _count: { select: { photos: true, interests: true, reports: { where: { state: 'open' } } } },
      },
    }),
    db.roommatePost.findMany({
      where: { state: { in: ['published', 'rejected', 'removed'] }, reviewedAt: { not: null } },
      orderBy: { reviewedAt: 'desc' },
      take: 15,
      select: { id: true, title: true, state: true, reviewedAt: true, reviewNote: true },
    }),
    db.roommatePostReport.count({ where: { state: 'open' } }),
  ]);

  return {
    pending: pendingRows.map((p) => ({
      ...toDetail(p as PostRow),
      interestCount: p._count.interests,
      reportCount: p._count.reports,
    })),
    recentDecisions: recentRows.map((r) => ({
      id: r.id,
      title: r.title,
      state: r.state,
      reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      reviewNote: r.reviewNote,
    })),
    openReportCount: openReports,
  };
}

export interface RoommateReportRow {
  id: string;
  postId: string;
  postTitle: string;
  postState: string;
  reporterName: string;
  reason: string;
  details: string | null;
  state: string;
  createdAt: string;
}

export async function adminRoommateReports(): Promise<RoommateReportRow[]> {
  const rows = await db.roommatePostReport.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      post: { select: { id: true, title: true, state: true } },
      reporter: { select: { displayName: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    postId: r.post.id,
    postTitle: r.post.title,
    postState: r.post.state,
    reporterName: r.reporter.displayName,
    reason: r.reason,
    details: r.details,
    state: r.state,
    createdAt: r.createdAt.toISOString(),
  }));
}

async function moderatedPost(postId: string) {
  const post = await db.roommatePost.findUnique({ where: { id: postId } });
  if (!post) throw new RoommatePostNotFoundError();
  return post;
}

/** approve | reject | remove - the three moderation exits, each writing its
 * own audit event with the decision and note. */
export async function adminDecideRoommatePost(
  actor: { partyId: string },
  postId: string,
  decision: 'approve' | 'reject' | 'remove',
  note: string | null,
): Promise<{ id: string; state: string }> {
  const trimmedNote = note ? note.trim() : '';
  if (trimmedNote.length > REVIEW_NOTE_MAX) {
    throw new ApiError(400, 'VALIDATION', `note must be at most ${REVIEW_NOTE_MAX} characters`);
  }
  if (decision !== 'approve' && trimmedNote.length === 0) {
    throw new ApiError(400, 'VALIDATION', 'a note is required when refusing or removing a post');
  }
  const post = await moderatedPost(postId);

  if (decision === 'approve') {
    if (post.state !== 'pending_review') {
      throw new RoommatePostStateError(`a ${post.state.replace(/_/g, ' ')} post cannot be approved`);
    }
  } else if (decision === 'reject') {
    if (post.state !== 'pending_review') {
      throw new RoommatePostStateError(`a ${post.state.replace(/_/g, ' ')} post cannot be rejected`);
    }
  } else {
    if (post.state !== 'published') {
      throw new RoommatePostStateError(`a ${post.state.replace(/_/g, ' ')} post cannot be removed`);
    }
  }

  const next =
    decision === 'approve' ? 'published' : decision === 'reject' ? 'rejected' : 'removed';
  const updated = await db.roommatePost.update({
    where: { id: post.id },
    data: {
      state: next,
      reviewedByPartyId: actor.partyId,
      reviewedAt: new Date(),
      reviewNote: trimmedNote.length > 0 ? trimmedNote : null,
      ...(next === 'published' ? { publishedAt: new Date() } : {}),
      ...(next === 'removed' ? { closedAt: new Date() } : {}),
    },
    select: { id: true, state: true },
  });
  await auditRoommate(actor.partyId, `roommate_post_${decision === 'approve' ? 'published' : decision === 'reject' ? 'rejected' : 'removed'}`, post.id, {
    fromState: post.state,
    note: trimmedNote.length > 0 ? trimmedNote : null,
  });
  return { id: updated.id, state: updated.state };
}

/** An administrator resolves a report after acting (or deciding not to). */
export async function adminResolveRoommateReport(
  actor: { partyId: string },
  reportId: string,
  resolution: 'dismiss' | 'actioned',
): Promise<{ id: string; state: string }> {
  const report = await db.roommatePostReport.findUnique({ where: { id: reportId } });
  if (!report) throw new RoommateReportNotFoundError();
  if (report.state !== 'open') {
    throw new RoommatePostStateError('this report was already resolved');
  }
  const updated = await db.roommatePostReport.update({
    where: { id: report.id },
    data: { state: resolution === 'dismiss' ? 'dismissed' : 'actioned', reviewedByPartyId: actor.partyId, reviewedAt: new Date() },
    select: { id: true, state: true },
  });
  await auditRoommate(actor.partyId, `roommate_report_${resolution}`, report.postId, { reportId: report.id });
  return { id: updated.id, state: updated.state };
}

/** The workload figure the platform nav carries. */
export async function pendingRoommatePostCount(): Promise<number> {
  return db.roommatePost.count({ where: { state: 'pending_review' } });
}

/** Open reports awaiting a look - the second workload figure. */
export async function openRoommateReportCount(): Promise<number> {
  return db.roommatePostReport.count({ where: { state: 'open' } });
}
