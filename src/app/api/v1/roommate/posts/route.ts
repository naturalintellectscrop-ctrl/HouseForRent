import { NextRequest, NextResponse } from 'next/server';
import { roommateDiscovery, createRoommatePost, type RoommateDiscoveryFilters } from '@/server/roommate';
import { ApiError, requireRole, readJson, route } from '@/server/http';
import { rateLimit, clientIp } from '@/server/rate-limit';

/**
 * GET /api/v1/roommate/posts - the public discovery feed.
 *
 * The one non-negotiable lives in the service: state = published. Filters
 * only ever narrow; a caller cannot ask an unapproved post into existence.
 * Browsing is public, like the listing feed (Decision 3) - expressing
 * interest is not.
 */
export const GET = route(async (req: NextRequest) => {
  const sp = req.nextUrl.searchParams;
  const filters: RoommateDiscoveryFilters = {};

  const postType = sp.get('postType');
  if (postType) {
    if (postType !== 'offering_room' && postType !== 'seeking_room') {
      throw new ApiError(400, 'VALIDATION', 'postType must be offering_room or seeking_room');
    }
    filters.postType = postType;
  }
  const neighbourhoodId = sp.get('neighbourhoodId');
  if (neighbourhoodId) filters.neighbourhoodId = neighbourhoodId;
  const roomType = sp.get('roomType');
  if (roomType) {
    if (roomType !== 'private_room' && roomType !== 'shared_room') {
      throw new ApiError(400, 'VALIDATION', 'roomType must be private_room or shared_room');
    }
    filters.roomType = roomType;
  }
  const genderPreference = sp.get('genderPreference');
  if (genderPreference) {
    if (!['any', 'female', 'male'].includes(genderPreference)) {
      throw new ApiError(400, 'VALIDATION', 'genderPreference must be any, female or male');
    }
    filters.genderPreference = genderPreference as RoommateDiscoveryFilters['genderPreference'];
  }
  const maxContribution = sp.get('maxContribution');
  if (maxContribution) {
    if (!/^[0-9]+$/.test(maxContribution)) {
      throw new ApiError(400, 'VALIDATION', 'maxContribution must be a whole number');
    }
    filters.maxContribution = BigInt(maxContribution);
  }
  const q = sp.get('q');
  if (q) filters.q = q;
  const sort = sp.get('sort');
  if (sort && ['newest', 'contribution_asc'].includes(sort)) {
    filters.sort = sort as RoommateDiscoveryFilters['sort'];
  }
  const offset = sp.get('offset');
  if (offset) filters.offset = Math.max(0, parseInt(offset, 10) || 0);

  const response = await roommateDiscovery(filters);
  return NextResponse.json(response);
});

/**
 * POST /api/v1/roommate/posts - create a roommate post (draft).
 *
 * Tenant and landlord accounts only; staff write no peer housing adverts.
 * Rate limited - a post is a human-scale act, and the per-party window is
 * generous enough for someone drafting and discarding.
 */
export const POST = route(async (req: NextRequest) => {
  const session = await requireRole(['tenant', 'lister']);

  const verdict = rateLimit({ ip: clientIp(req), identifier: `roommate-create:${session.partyId}` });
  if (!verdict.ok) {
    return NextResponse.json(
      { error: { code: 'RATE_LIMITED', message: 'too many posts in a short window - try again shortly' } },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds) } },
    );
  }

  const body = await readJson(req);
  const created = await createRoommatePost(session, body);
  return NextResponse.json(created, { status: 201 });
});
