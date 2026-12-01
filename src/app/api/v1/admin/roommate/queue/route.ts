import { NextResponse } from 'next/server';
import { requireRole, route } from '@/server/http';
import { adminRoommateQueue } from '@/server/roommate';

/**
 * GET /api/v1/admin/roommate/queue - the moderation queue: submitted posts
 * awaiting a decision, recent decisions for context, open-report pressure.
 * Admin only, enforced here AND in the in-process resolver.
 */
export const GET = route(async () => {
  await requireRole(['admin']);
  const queue = await adminRoommateQueue();
  return NextResponse.json(queue);
});
