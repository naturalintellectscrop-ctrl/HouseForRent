import { NextRequest, NextResponse } from 'next/server';
import { requireRole, readJson, route } from '@/server/http';
import { reportRoommatePost } from '@/server/roommate';
import { rateLimit, clientIp } from '@/server/rate-limit';

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/roommate/posts/:id/report - report a PUBLISHED post as
 * suspicious. One report per reporter per post (a duplicate is a 409, not a
 * second row). The report is moderation INPUT - it lands in the platform
 * center's queue and the audit trail; it never auto-takes a post down.
 */
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const session = await requireRole(['tenant', 'lister']);
  const { id } = await ctx.params;

  const verdict = rateLimit({ ip: clientIp(req), identifier: `roommate-report:${session.partyId}` });
  if (!verdict.ok) {
    return NextResponse.json(
      { error: { code: 'RATE_LIMITED', message: 'too many reports in a short window - try again shortly' } },
      { status: 429, headers: { 'Retry-After': String(verdict.retryAfterSeconds) } },
    );
  }

  const body = await readJson(req);
  const result = await reportRoommatePost(session, id, body);
  return NextResponse.json(result, { status: 201 });
});
