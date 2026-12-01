import { NextRequest, NextResponse } from 'next/server';
import { requireRole, readJson, route } from '@/server/http';
import { adminDecideRoommatePost } from '@/server/roommate';

type Ctx = { params: Promise<{ id: string }> };

const DECISIONS = new Set(['approve', 'reject', 'remove']);

/**
 * POST /api/v1/admin/roommate/:id/decision - the moderation exits.
 *   approve → published (public, discovery-visible)
 *   reject  → rejected (poster sees the note, may edit and resubmit)
 *   remove  → removed  (taking a live post down; note required)
 * Refusing or removing without a note is refused - a moderation decision
 * the poster cannot understand is not a decision.
 */
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const session = await requireRole(['admin']);
  const { id } = await ctx.params;
  const body = await readJson(req);
  const decision = typeof body.decision === 'string' ? body.decision : '';
  if (!DECISIONS.has(decision)) {
    return NextResponse.json(
      { error: { code: 'VALIDATION', message: 'decision must be approve, reject or remove' } },
      { status: 400 },
    );
  }
  const note = typeof body.note === 'string' ? body.note : null;
  const result = await adminDecideRoommatePost(
    session,
    id,
    decision as 'approve' | 'reject' | 'remove',
    note,
  );
  return NextResponse.json(result);
});
