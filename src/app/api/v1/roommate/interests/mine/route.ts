import { NextResponse } from 'next/server';
import { requireRole, route } from '@/server/http';
import { myRoommateInterests } from '@/server/roommate';

/**
 * GET /api/v1/roommate/interests/mine - both halves of the caller's enquiry
 * ledger: what they expressed, and what their posts received. Contact
 * details are never carried across; display names only.
 */
export const GET = route(async () => {
  const session = await requireRole(['tenant', 'lister']);
  const result = await myRoommateInterests(session.partyId);
  return NextResponse.json(result);
});
