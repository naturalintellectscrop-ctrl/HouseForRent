import { NextResponse } from 'next/server';
import { requireRole, route } from '@/server/http';
import { myRoommatePosts } from '@/server/roommate';

/** GET /api/v1/roommate/posts/mine - the poster's own posts, every state. */
export const GET = route(async () => {
  const session = await requireRole(['tenant', 'lister']);
  const posts = await myRoommatePosts(session.partyId);
  return NextResponse.json({ posts });
});
