import Link from 'next/link';
import { apiGet } from '@/lib/api';
import type { Neighbourhood } from '@/lib/api';
import { RoommatePostForm } from '../roommate-post-form';

export const metadata = { title: 'New roommate post' };

type Params = Record<string, string | string[] | undefined>;

/**
 * The create form. The post TYPE arrives in the URL (?type=...) because the
 * hub and the discovery page link straight to a use case - but the toggle
 * stays at the top of the form, because choosing between "I have a room"
 * and "I want a room" is a decision a person may want to flip once they see
 * what each collects. Server validates whichever type is finally sent.
 */
export default async function NewRoommatePostPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const params = await searchParams;
  const typeParam = Array.isArray(params.type) ? params.type[0] : params.type;
  const postType = typeParam === 'seeking_room' ? 'seeking_room' : 'offering_room';

  const taxonomy = await apiGet<{ neighbourhoods: Neighbourhood[] }>('/v1/neighbourhoods');
  // Roommate posts are not listing-tied: any service-area neighbourhood is
  // offerable, unlike the property form's listing-bearing filter.
  const areas = taxonomy.neighbourhoods;

  return (
    <div className="stack-lg">
      <div>
        <h1 className="h1">New roommate post</h1>
        <p className="lede muted" style={{ maxWidth: '36rem' }}>
          You are writing a draft. Photographs are added on the next screen,
          and nothing appears publicly until you send it for review and our
          team approves it.
        </p>
      </div>

      <RoommatePostForm
        mode="create"
        neighbourhoods={areas.map((a) => ({ id: a.id, name: a.name }))}
        initial={{ postType }}
      />

      <p className="faint" style={{ fontSize: '0.875rem' }}>
        <Link href="/account/roommate" className="muted">
          Back to roommate
        </Link>
      </p>
    </div>
  );
}
