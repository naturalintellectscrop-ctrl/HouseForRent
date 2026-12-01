import { NextResponse } from 'next/server';
import { requireRole, route } from '@/server/http';
import { adminRoommateReports } from '@/server/roommate';

/** GET /api/v1/admin/roommate/reports - the suspicious-post reports. */
export const GET = route(async () => {
  await requireRole(['admin']);
  const reports = await adminRoommateReports();
  return NextResponse.json({ reports });
});
