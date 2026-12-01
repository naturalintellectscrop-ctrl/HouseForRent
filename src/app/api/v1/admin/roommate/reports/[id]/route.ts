import { NextRequest, NextResponse } from 'next/server';
import { requireRole, readJson, route } from '@/server/http';
import { adminResolveRoommateReport } from '@/server/roommate';

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/v1/admin/roommate/reports/:id - resolve a report after acting
 * (or deciding not to). Resolution is the admin's bookkeeping, never an
 * automatic action: the post itself only changes through a decision.
 */
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const session = await requireRole(['admin']);
  const { id } = await ctx.params;
  const body = await readJson(req);
  const resolution = typeof body.resolution === 'string' ? body.resolution : '';
  if (resolution !== 'dismiss' && resolution !== 'actioned') {
    return NextResponse.json(
      { error: { code: 'VALIDATION', message: 'resolution must be dismiss or actioned' } },
      { status: 400 },
    );
  }
  const result = await adminResolveRoommateReport(session, id, resolution);
  return NextResponse.json(result);
});
