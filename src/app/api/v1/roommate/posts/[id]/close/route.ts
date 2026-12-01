import { NextRequest, NextResponse } from 'next/server';
import { requireRole, route } from '@/server/http';
import { closeRoommatePost } from '@/server/roommate';

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/roommate/posts/:id/close - the owner takes their post down
 * (arranged, filled, or withdrawn). A closed post disappears from discovery
 * and can be deleted afterwards.
 */
export const POST = route(async (_req: NextRequest, ctx: Ctx) => {
  const session = await requireRole(['tenant', 'lister']);
  const { id } = await ctx.params;
  const result = await closeRoommatePost(session, id);
  return NextResponse.json(result);
});
