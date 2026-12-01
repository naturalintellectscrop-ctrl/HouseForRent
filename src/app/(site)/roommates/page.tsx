import Link from 'next/link';
import { apiGet, type Neighbourhood } from '@/lib/api';
import { pageMetadata } from '@/lib/seo';
import type { RoommateDiscoveryResponse } from '@/server/roommate';
import { Empty, Icon, RoommateCard } from '@/app/ui';

/* The feed reflects approved posts as they are - render per request. */
export const dynamic = 'force-dynamic';

export const metadata = pageMetadata({
  title: 'Need a Roommate? Shared homes in Kampala & Wakiso',
  description:
    'Find a roommate or offer your spare room. Every roommate post is written by a person on the platform and reviewed before it appears.',
  path: '/roommates',
  keywords: [
    'roommate Kampala',
    'shared accommodation Uganda',
    'room to rent Kampala',
    'need a roommate',
  ],
});

type Params = Record<string, string | string[] | undefined>;

function one(params: Params, key: string): string | undefined {
  const v = params[key];
  const s = Array.isArray(v) ? v[0] : v;
  return s && s.length > 0 ? s : undefined;
}

/**
 * The "Need a Roommate" discovery page.
 *
 * ── Two use cases, never squeezed into one ──
 * The type tabs are the first control on the page: someone offering the
 * spare room in their home and someone looking for a room to join are
 * different people reading different lists. Everything else - area, room
 * shape, gender preference, budget - only narrows.
 *
 * ── Same pattern as /properties ──
 * Plain GET form, filters in the URL, one server component, no client
 * JavaScript needed to browse.
 */
export default async function RoommatesPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const params = await searchParams;

  const postType = one(params, 'postType');
  const neighbourhoodId = one(params, 'neighbourhoodId');
  const roomType = one(params, 'roomType');
  const genderPreference = one(params, 'genderPreference');
  const maxContribution = one(params, 'maxContribution');
  const q = one(params, 'q');
  const sort = one(params, 'sort') ?? 'newest';
  const offset = Number(one(params, 'offset') ?? 0) || 0;

  const query = new URLSearchParams();
  if (postType) query.set('postType', postType);
  if (neighbourhoodId) query.set('neighbourhoodId', neighbourhoodId);
  if (roomType) query.set('roomType', roomType);
  if (genderPreference) query.set('genderPreference', genderPreference);
  if (maxContribution) query.set('maxContribution', maxContribution);
  if (q) query.set('q', q);
  query.set('sort', sort);
  query.set('limit', '24');
  if (offset > 0) query.set('offset', String(offset));

  let feed: RoommateDiscoveryResponse;
  let taxonomy: { neighbourhoods: Neighbourhood[] };
  try {
    [feed, taxonomy] = await Promise.all([
      apiGet<RoommateDiscoveryResponse>(`/v1/roommate/posts?${query}`),
      apiGet<{ neighbourhoods: Neighbourhood[] }>('/v1/neighbourhoods'),
    ]);
  } catch {
    feed = {
      results: [],
      totalCount: 0,
      limit: 24,
      offset: 0,
      emptyStateMessage:
        'Roommate posts could not be loaded just now. Please refresh in a moment.',
    };
    taxonomy = { neighbourhoods: [] };
  }

  // Roommate posts are not listing-tied, so the filters offer every
  // service-area neighbourhood - not only those carrying live listings.
  const areas = taxonomy.neighbourhoods;
  const shown = feed.offset + feed.results.length;
  const hasMore = shown < feed.totalCount;

  const withParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(query);
    next.delete('limit');
    next.delete('offset');
    if (value === null) next.delete(key);
    else next.set(key, value);
    const s = next.toString();
    return s ? `/roommates?${s}` : '/roommates';
  };

  const activeFilters = [
    q ? { key: 'q', label: `"${q}"` } : null,
    neighbourhoodId
      ? { key: 'neighbourhoodId', label: areas.find((a) => a.id === neighbourhoodId)?.name ?? 'Area' }
      : null,
    roomType ? { key: 'roomType', label: roomType === 'private_room' ? 'Private room' : 'Shared room' } : null,
    genderPreference && genderPreference !== 'any'
      ? { key: 'genderPreference', label: genderPreference === 'female' ? 'Female welcome' : 'Male welcome' }
      : null,
    maxContribution
      ? { key: 'maxContribution', label: `Up to UGX ${Number(maxContribution).toLocaleString('en-GB')} / month` }
      : null,
  ].filter(Boolean) as { key: string; label: string }[];

  const typeTabs = [
    { value: '', label: 'All posts' },
    { value: 'offering_room', label: 'Has a room to share' },
    { value: 'seeking_room', label: 'Looking for a room' },
  ];
  const currentType = postType ?? '';

  return (
    <>
      <div className="page section" style={{ paddingBottom: '1.5rem' }}>
        <div className="stack">
          <div className="row-between" style={{ alignItems: 'flex-end', gap: '1rem', flexWrap: 'wrap' }}>
            <div className="stack-sm">
              <h1 className="h1">
                {feed.totalCount === 0
                  ? 'No roommate posts here yet'
                  : `${feed.totalCount} ${feed.totalCount === 1 ? 'roommate post' : 'roommate posts'}`}
              </h1>
              <p className="muted" style={{ maxWidth: '38rem' }}>
                Shared homes, written by the people who live in them. Every post
                is reviewed by our team before it appears, and nothing here is
                arranged through the platform without both people agreeing.
              </p>
            </div>
            <Link href="/account/roommate" className="btn btn-primary">
              <Icon.plus size={16} />
              Post about a room
            </Link>
          </div>

          <div className="chiprow" role="tablist" aria-label="Post type">
            {typeTabs.map((t) => (
              <Link
                key={t.value || 'all'}
                href={withParam('postType', t.value || null)}
                className={currentType === t.value ? 'chip chip-active' : 'chip'}
                aria-current={currentType === t.value ? 'true' : undefined}
              >
                {t.label}
              </Link>
            ))}
          </div>

          <form className="filters" method="get" action="/roommates">
            <div>
              <label className="label" htmlFor="f-q">
                Where
              </label>
              <input
                id="f-q"
                name="q"
                type="search"
                className="input"
                defaultValue={q ?? ''}
                placeholder="Area or landmark"
                list="roommate-areas"
                autoComplete="off"
              />
              <datalist id="roommate-areas">
                {areas.map((a) => (
                  <option key={a.id} value={a.name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="label" htmlFor="f-area">
                Area
              </label>
              <select id="f-area" name="neighbourhoodId" className="select" defaultValue={neighbourhoodId ?? ''}>
                <option value="">Any</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label" htmlFor="f-room">
                Room
              </label>
              <select id="f-room" name="roomType" className="select" defaultValue={roomType ?? ''}>
                <option value="">Any</option>
                <option value="private_room">Private room</option>
                <option value="shared_room">Shared room</option>
              </select>
            </div>

            <div className="filters-wide">
              <label className="label" htmlFor="f-gender">
                Welcome
              </label>
              <select id="f-gender" name="genderPreference" className="select" defaultValue={genderPreference ?? ''}>
                <option value="">Any</option>
                <option value="female">Female welcome</option>
                <option value="male">Male welcome</option>
              </select>
            </div>

            <div className="filters-wide">
              <label className="label" htmlFor="f-max">
                Up to (per month)
              </label>
              <select id="f-max" name="maxContribution" className="select" defaultValue={maxContribution ?? ''}>
                <option value="">Any</option>
                {[100000, 200000, 300000, 500000, 800000, 1000000].map((n) => (
                  <option key={n} value={n}>
                    {(n / 1000).toFixed(0)}k
                  </option>
                ))}
              </select>
            </div>

            {/* The type the chips already carry - repeated so the GET form
                submits a complete, shareable URL. */}
            <input type="hidden" name="postType" value={currentType} />

            <button type="submit" className="btn btn-primary">
              Apply
            </button>
          </form>

          <div className="row-between">
            <div className="chiprow">
              {activeFilters.length > 0 ? (
                <>
                  {activeFilters.map((f) => (
                    <Link key={f.key} href={withParam(f.key, null)} className="chip chip-active">
                      {f.label}
                      <span aria-hidden="true">×</span>
                      <span className="sr-only">Remove filter</span>
                    </Link>
                  ))}
                  <Link href="/roommates" className="chip">
                    Clear all
                  </Link>
                </>
              ) : null}
            </div>

            <div className="chiprow">
              <span className="faint" style={{ fontSize: '0.8125rem' }}>
                Sort
              </span>
              {(
                [
                  ['newest', 'Newest'],
                  ['contribution_asc', 'Contribution: low to high'],
                ] as const
              ).map(([value, label]) => (
                <Link
                  key={value}
                  href={withParam('sort', value)}
                  className={sort === value ? 'chip chip-active' : 'chip'}
                >
                  {label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="page" style={{ paddingBottom: '4rem' }}>
        {feed.results.length === 0 ? (
          <Empty
            title="Nothing here yet"
            action={
              <Link href="/account/roommate" className="btn btn-secondary">
                Post about a room
              </Link>
            }
          >
            {feed.emptyStateMessage ??
              'Roommate posts appear here once people on the platform publish them - and each one is reviewed by our team first.'}
          </Empty>
        ) : (
          <>
            <div className="grid-cards enter">
              {feed.results.map((post, i) => (
                <RoommateCard key={post.id} post={post} priority={i < 3} />
              ))}
            </div>

            {hasMore || offset > 0 ? (
              <nav className="pager" aria-label="Pagination">
                {offset > 0 ? (
                  <Link
                    href={`/roommates?${new URLSearchParams({
                      ...Object.fromEntries(query),
                      offset: String(Math.max(0, offset - 24)),
                    })}`}
                    className="btn btn-secondary"
                  >
                    Previous
                  </Link>
                ) : null}
                <span className="faint num">
                  {feed.offset + 1}-{shown} of {feed.totalCount}
                </span>
                {hasMore ? (
                  <Link
                    href={`/roommates?${new URLSearchParams({
                      ...Object.fromEntries(query),
                      offset: String(offset + 24),
                    })}`}
                    className="btn btn-secondary"
                  >
                    Next
                    <Icon.arrow size={16} />
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
