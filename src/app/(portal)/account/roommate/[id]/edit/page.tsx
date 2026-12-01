import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { currentSession } from '@/lib/session';
import { RoommatePostForm, type RoommatePostFormInitial } from '../../roommate-post-form';

export const metadata = { title: 'Edit roommate post' };

type Params = Promise<{ id: string }>;

/**
 * The edit form. Loads the caller's OWN post server-side; a stranger (or a
 * non-owner) gets a 404 with no existence leak - the same rule the detail
 * route applies. Editing is possible in every state except closed/removed,
 * which the form's save endpoint refuses anyway; a published post edited
 * here goes back to review, and the page says so.
 */
export default async function EditRoommatePostPage({ params }: { params: Params }) {
  const { id } = await params;
  const session = await currentSession();
  if (!session) notFound();

  const post = await db.roommatePost.findUnique({ where: { id } });
  if (!post || post.posterPartyId !== session.partyId) notFound();
  if (post.state === 'closed' || post.state === 'removed') notFound();

  const taxonomy = await db.neighbourhood.findMany({
    where: { inServiceArea: true },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });

  const initial: RoommatePostFormInitial = {
    id: post.id,
    postType: post.postType,
    neighbourhoodId: post.neighbourhoodId,
    landmarkText: post.landmarkText,
    title: post.title,
    descriptionText: post.descriptionText,
    houseRulesText: post.houseRulesText,
    sharedFacilitiesText: post.sharedFacilitiesText,
    bedroomsTotal: post.bedroomsTotal,
    roomType: post.roomType,
    monthlyRentTotal: post.monthlyRentTotal ? post.monthlyRentTotal.toString() : null,
    roommateContribution: post.roommateContribution ? post.roommateContribution.toString() : null,
    utilitiesIncluded: post.utilitiesIncluded,
    depositAmount: post.depositAmount ? post.depositAmount.toString() : null,
    furnished: post.furnished,
    billsNote: post.billsNote,
    landlordPermission: post.landlordPermission,
    occupantGender: post.occupantGender,
    occupantAge: post.occupantAge,
    genderPreference: post.genderPreference,
    ageMinPreferred: post.ageMinPreferred,
    ageMaxPreferred: post.ageMaxPreferred,
    availableFrom: post.availableFrom ? post.availableFrom.toISOString() : null,
    minStayMonths: post.minStayMonths,
    maxStayMonths: post.maxStayMonths,
    budgetMax: post.budgetMax ? post.budgetMax.toString() : null,
    desiredMoveInDate: post.desiredMoveInDate ? post.desiredMoveInDate.toISOString() : null,
    smokingOk: post.smokingOk,
    petsOk: post.petsOk,
    couplesOk: post.couplesOk,
  };

  return (
    <div className="stack-lg">
      <div>
        <h1 className="h1">Edit your post</h1>
        <p className="lede muted" style={{ maxWidth: '36rem' }}>
          {post.state === 'published'
            ? 'This post is live. Saving an edit takes it back for review - it stays public until the edited version is approved again.'
            : post.state === 'pending_review'
              ? 'This post is waiting for review. Your edits will be part of the same review.'
              : post.state === 'rejected'
                ? 'This post was not approved. Edit it with the review note in mind, then send it again.'
                : 'Edit your draft. Nothing is public until you send it for review.'}
        </p>
      </div>

      <RoommatePostForm
        mode="edit"
        neighbourhoods={taxonomy.map((n) => ({ id: n.id, name: n.name }))}
        initial={initial}
      />
    </div>
  );
}
