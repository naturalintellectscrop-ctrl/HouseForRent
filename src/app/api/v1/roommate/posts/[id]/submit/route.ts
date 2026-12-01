import { NextRequest, NextResponse } from 'next/server';
import { requireRole, route } from '@/server/http';
import { submitRoommatePost } from '@/server/roommate';

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/roommate/posts/:id/submit - the owner sends their draft (or
 * edited rejection) for review. Offering posts must carry their minimum
 * photograph set; the service refuses below it with its own code.
 */
export const POST = route(async (_req: NextRequest, ctx: Ctx) => {
  const session = await requireRole(['tenant', 'lister']);
  const { id } = await ctx.params;
  const result = await submitRoommatePost(session, id);
  return NextResponse.json(result);
});
