import { NextRequest, NextResponse } from 'next/server';
import { requireRole, readJson, route } from '@/server/http';
import { expressInterest, withdrawMyInterestOnPost } from '@/server/roommate';
import { rateLimit, clientIp } from '@/server/rate-limit';

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/roommate/posts/:id/interest - express interest in a PUBLISHED
 * post. One interest per user per post (a duplicate is a 409, not a second
 * row); withdrawing re-opens the same record rather than minting a new one.
 * Rate limited per party + IP so enthusiasm or abuse cannot flood an owner.
 */
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const session = await requireRole(['tenant', 'lister']);
  const { id } = await ctx.params;

  const verdict = rateLimit({ ip: clientIp(req), identifier: `roommate-interest:${session.partyId}` });
  if (!verdict.ok) {
    return NextResponse.json(
      { error: { code: 'RATE_LIMITED', message: 'too many enquiries in a short window - try again shortly' } },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds) } },
    );
  }

  const body = await readJson(req);
  const result = await expressInterest(session, id, String(body.message ?? ''));
  return NextResponse.json(result, { status: 201 });
});

/**
 * DELETE /api/v1/roommate/posts/:id/interest - the caller takes back their
 * OWN interest on this post. Addressing by (post, caller) means an interest
 * id never needs to be guessed or enumerated.
 */
export const DELETE = route(async (_req: NextRequest, ctx: Ctx) => {
  const session = await requireRole(['tenant', 'lister']);
  const { id } = await ctx.params;
  const result = await withdrawMyInterestOnPost(session, id);
  return NextResponse.json(result);
});
