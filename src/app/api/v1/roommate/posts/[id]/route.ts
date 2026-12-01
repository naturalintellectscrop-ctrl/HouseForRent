import { NextRequest, NextResponse } from 'next/server';
import { requireSession, readJson, route } from '@/server/http';
import {
  roommateDetailForViewer,
  updateRoommatePost,
  deleteRoommatePost,
} from '@/server/roommate';
import { resolveSession } from '@/server/auth';

type Ctx = { params: Promise<{ id: string }> };

/**
 * GET /api/v1/roommate/posts/:id - one post.
 *
 * Visibility lives in the service: published is public; every other state is
 * the owner's and admins' only, and a stranger receives the same 404 a
 * missing post gives. The viewer block is server-asserted (isOwner / can
 * express interest / my interest state) - the client renders it, never
 * decides it.
 */
export const GET = route(async (_req: NextRequest, ctx: Ctx) => {
  const { id } = await ctx.params;
  const session = await resolveSession();
  const result = await roommateDetailForViewer(id, session);
  return NextResponse.json(result);
});

/**
 * PATCH /api/v1/roommate/posts/:id - edit an owned post. A published post
 * goes back to review on edit (never quietly swapped behind the feed).
 */
export const PATCH = route(async (req: NextRequest, ctx: Ctx) => {
  const session = await requireSession();
  const { id } = await ctx.params;
  const body = await readJson(req);
  const updated = await updateRoommatePost(session, id, body);
  return NextResponse.json(updated);
});

/**
 * DELETE /api/v1/roommate/posts/:id - delete an owned post that is not
 * live; a published post is closed first. Photos, interests, reports and
 * the media rows/bytes go with it.
 */
export const DELETE = route(async (_req: NextRequest, ctx: Ctx) => {
  const session = await requireSession();
  const { id } = await ctx.params;
  const result = await deleteRoommatePost(session, id);
  return NextResponse.json(result);
});
