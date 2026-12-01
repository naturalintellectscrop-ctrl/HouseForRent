import { NextRequest, NextResponse } from 'next/server';
import { requireRole, readJson, route } from '@/server/http';
import { closeInterestByOwner, replyToInterest } from '@/server/roommate';

type Ctx = { params: Promise<{ id: string; action: string }> };

const ACTIONS = new Set(['reply', 'close']);

/**
 * POST /api/v1/roommate/interests/:id/:action - the post OWNER's controls on
 * a received enquiry: `reply` (the one reply note) and `close` (arranged /
 * not a fit). Ownership and state rules live in the service.
 */
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const session = await requireRole(['tenant', 'lister']);
  const { id, action } = await ctx.params;
  if (!ACTIONS.has(action)) {
    return NextResponse.json(
      { error: { code: 'VALIDATION', message: 'action must be reply or close' } },
      { status: 400 },
    );
  }
  const body = await readJson(req);
  const result =
    action === 'reply'
      ? await replyToInterest(session, id, String(body.reply ?? ''))
      : await closeInterestByOwner(session, id);
  return NextResponse.json(result);
});
