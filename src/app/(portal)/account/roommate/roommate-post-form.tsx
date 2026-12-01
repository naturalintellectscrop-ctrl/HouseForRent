'use client';

/**
 * The roommate post form - one form, two distinct use cases, chosen at the
 * top and never mixed: an offering post collects the accommodation's facts
 * (rent, contribution, the landlord-permission statement); a seeking post
 * collects the person's budget and timing. The preview step shows EXACTLY
 * what will be saved before anything is.
 *
 * The form submits a DRAFT. Photographs are added on the manage page; the
 * offering post's five-photo minimum is checked there, at submission for
 * review - where the product specification demands it.
 */
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJson, ClientApiError } from '@/lib/client';
import { ApiAlert } from '@/app/ui';

export interface RoommatePostFormInitial {
  id?: string;
  postType: 'offering_room' | 'seeking_room';
  neighbourhoodId?: string;
  landmarkText?: string;
  title?: string;
  descriptionText?: string;
  houseRulesText?: string | null;
  sharedFacilitiesText?: string | null;
  bedroomsTotal?: number | null;
  roomType?: string | null;
  monthlyRentTotal?: string | null;
  roommateContribution?: string | null;
  utilitiesIncluded?: boolean | null;
  depositAmount?: string | null;
  furnished?: string | null;
  billsNote?: string | null;
  landlordPermission?: string | null;
  occupantGender?: string | null;
  occupantAge?: number | null;
  genderPreference?: string;
  ageMinPreferred?: number | null;
  ageMaxPreferred?: number | null;
  availableFrom?: string | null;
  minStayMonths?: number | null;
  maxStayMonths?: number | null;
  budgetMax?: string | null;
  desiredMoveInDate?: string | null;
  smokingOk?: boolean | null;
  petsOk?: boolean | null;
  couplesOk?: boolean | null;
}

interface NeighbourhoodOption {
  id: string;
  name: string;
}

function isoDay(value: string | null | undefined): string {
  if (!value) return '';
  return value.slice(0, 10);
}

export function RoommatePostForm({
  neighbourhoods,
  mode,
  initial,
}: {
  neighbourhoods: NeighbourhoodOption[];
  mode: 'create' | 'edit';
  initial?: RoommatePostFormInitial;
}) {
  const router = useRouter();
  const [postType, setPostType] = useState<'offering_room' | 'seeking_room'>(
    initial?.postType ?? 'offering_room',
  );
  const [stage, setStage] = useState<'edit' | 'preview'>('edit');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string | null } | null>(null);
  const isOffer = postType === 'offering_room';

  // The preview snapshot: read once when the reviewer step opens, so the
  // preview is byte-identical to what the submit sends.
  const [snapshot, setSnapshot] = useState<Record<string, string> | null>(null);

  function buildPayload(form: HTMLFormElement): Record<string, unknown> {
    const data = new FormData(form);
    const str = (k: string) => {
      const v = String(data.get(k) ?? '').trim();
      return v.length > 0 ? v : undefined;
    };
    const num = (k: string) => {
      const v = str(k);
      if (v === undefined) return undefined;
      const n = parseInt(v, 10);
      return Number.isInteger(n) ? n : undefined;
    };
    const money = (k: string) => {
      const v = str(k);
      if (v === undefined) return undefined;
      const cleaned = v.replace(/[\s,]/g, '');
      return /^[0-9]+$/.test(cleaned) ? cleaned : v; // invalid shapes are the API's to refuse
    };
    const tri = (k: string) => {
      const v = data.get(k);
      if (v === null || v === '') return undefined;
      return v === 'yes' ? true : v === 'no' ? false : undefined;
    };
    const day = (k: string) => {
      const v = str(k);
      if (v === undefined) return undefined;
      const d = new Date(`${v}T00:00:00`);
      return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
    };

    return {
      postType,
      neighbourhoodId: str('neighbourhoodId'),
      landmarkText: str('landmarkText'),
      title: str('title'),
      descriptionText: str('descriptionText'),
      houseRulesText: str('houseRulesText'),
      sharedFacilitiesText: str('sharedFacilitiesText'),
      // offering-side
      bedroomsTotal: num('bedroomsTotal'),
      roomType: str('roomType'),
      monthlyRentTotal: money('monthlyRentTotal'),
      roommateContribution: money('roommateContribution'),
      utilitiesIncluded: tri('utilitiesIncluded'),
      depositAmount: money('depositAmount'),
      furnished: str('furnished'),
      billsNote: str('billsNote'),
      landlordPermission: str('landlordPermission'),
      // people & preferences
      occupantGender: str('occupantGender'),
      occupantAge: num('occupantAge'),
      genderPreference: str('genderPreference') ?? 'any',
      ageMinPreferred: num('ageMinPreferred'),
      ageMaxPreferred: num('ageMaxPreferred'),
      // timing
      availableFrom: day('availableFrom'),
      minStayMonths: num('minStayMonths'),
      maxStayMonths: num('maxStayMonths'),
      // seeking-side
      budgetMax: money('budgetMax'),
      desiredMoveInDate: day('desiredMoveInDate'),
      // lifestyle
      smokingOk: tri('smokingOk'),
      petsOk: tri('petsOk'),
      couplesOk: tri('couplesOk'),
    };
  }

  function onPreview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = e.currentTarget;
    const payload = buildPayload(form);
    // Client-side mirror of the server's cheapest checks - the API
    // re-validates everything; these only save a round trip.
    const missing: string[] = [];
    if (!payload.neighbourhoodId) missing.push('area');
    if (!payload.title || String(payload.title).length < 8) missing.push('a title of at least 8 characters');
    if (!payload.descriptionText || String(payload.descriptionText).length < 30) {
      missing.push('a description of at least 30 characters');
    }
    if (!payload.landmarkText) missing.push('a landmark or street note');
    if (isOffer) {
      if (!payload.bedroomsTotal) missing.push('bedrooms in the unit');
      if (!payload.roomType) missing.push('room type (private or shared)');
      if (!payload.monthlyRentTotal) missing.push('current total rent');
      if (!payload.roommateContribution) missing.push('asked contribution');
      if (!payload.landlordPermission) missing.push('the landlord-permission statement');
    }
    if (missing.length > 0) {
      setError({ message: `Before previewing, add ${missing.join(', ')}.` });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setSnapshot({
      area:
        neighbourhoods.find((n) => n.id === payload.neighbourhoodId)?.name ??
        String(payload.neighbourhoodId ?? ''),
      landmarkText: String(payload.landmarkText ?? ''),
      title: String(payload.title ?? ''),
      descriptionText: String(payload.descriptionText ?? ''),
      bedroomsTotal: payload.bedroomsTotal ? String(payload.bedroomsTotal) : '',
      roomType: payload.roomType === 'private_room' ? 'Private room' : payload.roomType === 'shared_room' ? 'Shared room' : '',
      monthlyRentTotal: payload.monthlyRentTotal ? `UGX ${Number(payload.monthlyRentTotal).toLocaleString('en-GB')}` : '',
      roommateContribution: payload.roommateContribution ? `UGX ${Number(payload.roommateContribution).toLocaleString('en-GB')}` : '',
      depositAmount: payload.depositAmount ? `UGX ${Number(payload.depositAmount).toLocaleString('en-GB')}` : '',
      budgetMax: payload.budgetMax ? `UGX ${Number(payload.budgetMax).toLocaleString('en-GB')}` : '',
      utilitiesIncluded: payload.utilitiesIncluded === undefined ? '' : payload.utilitiesIncluded ? 'Included' : 'Paid separately',
      furnished:
        payload.furnished === 'furnished'
          ? 'Furnished'
          : payload.furnished === 'semi_furnished'
            ? 'Part furnished'
            : payload.furnished === 'unfurnished'
              ? 'Unfurnished'
              : '',
      landlordPermission:
        payload.landlordPermission === 'confirmed'
          ? 'Confirmed (your statement)'
          : payload.landlordPermission === 'not_confirmed'
            ? 'Not confirmed yet'
            : '',
      genderPreference:
        payload.genderPreference === 'female' ? 'Female preferred' : payload.genderPreference === 'male' ? 'Male preferred' : 'Any gender welcome',
      occupantAge: payload.occupantAge ? String(payload.occupantAge) : '',
      ageRange:
        payload.ageMinPreferred && payload.ageMaxPreferred
          ? `${payload.ageMinPreferred} - ${payload.ageMaxPreferred}`
          : '',
      availableFrom: payload.availableFrom ? isoDay(payload.availableFrom as string) : '',
      desiredMoveInDate: payload.desiredMoveInDate ? isoDay(payload.desiredMoveInDate as string) : '',
      stay:
        payload.minStayMonths && payload.maxStayMonths
          ? `${payload.minStayMonths} - ${payload.maxStayMonths} months`
          : payload.minStayMonths
            ? `${payload.minStayMonths}+ months`
            : payload.maxStayMonths
              ? `up to ${payload.maxStayMonths} months`
              : '',
      lifestyle: [
        payload.smokingOk === undefined ? '' : payload.smokingOk ? 'Smoking allowed' : 'No smoking',
        payload.petsOk === undefined ? '' : payload.petsOk ? 'Pets allowed' : 'No pets',
        payload.couplesOk === undefined ? '' : payload.couplesOk ? 'Couples welcome' : 'No couples',
      ]
        .filter(Boolean)
        .join(' · '),
      houseRulesText: String(payload.houseRulesText ?? ''),
      sharedFacilitiesText: String(payload.sharedFacilitiesText ?? ''),
      billsNote: String(payload.billsNote ?? ''),
    });
    setStage('preview');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function onSave() {
    setError(null);
    setPending(true);
    try {
      // The preview's Save button sits OUTSIDE the (hidden) fields form, so
      // closest('form') cannot reach it - the form is located by id instead.
      // It is the same DOM the preview read, so the payload cannot diverge.
      const form = document.getElementById('roommate-post-form') as HTMLFormElement | null;
      if (!form) {
        setError({ message: 'The form expired - go back to editing and try again.' });
        setPending(false);
        return;
      }
      const payload = buildPayload(form);
      if (mode === 'create') {
        const created = await postJson<{ id: string }>('/roommate/posts', payload);
        router.push(`/account/roommate/${created.id}?created=1`);
      } else if (initial?.id) {
        await postJson<{ id: string; state: string }>(`/roommate/posts/${initial.id}`, payload, 'PATCH');
        router.push(`/account/roommate/${initial.id}?edited=1`);
      }
      router.refresh();
    } catch (err) {
      if (err instanceof ClientApiError) {
        setError({ message: err.message, code: err.code });
      } else {
        setError({ message: 'Could not reach House For Rent. Nothing was saved - try again in a moment.' });
      }
      setPending(false);
      setStage('edit');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  const textareaCount = useMemo(() => (snapshot?.descriptionText.length ?? 0), [snapshot]);

  if (stage === 'preview' && snapshot) {
    return (
      <div className="stack-lg">
        {error ? <ApiAlert message={error.message} code={error.code} /> : null}
        <div className="card stack">
          <h2 className="h3">Review your post</h2>
          <p className="muted">
            This is exactly what will be saved{mode === 'edit' ? ' (a published post goes back for review after an edit)' : ''}.
            Nothing is public until you send it for review and our team approves it.
          </p>
          <dl className="kv" style={{ gridTemplateColumns: '1fr' }}>
            <dt>Post type</dt>
            <dd>{isOffer ? 'I have a room to share' : 'I am looking for a room'}</dd>
            <dt>Title</dt>
            <dd>{snapshot.title}</dd>
            <dt>Where</dt>
            <dd>
              {snapshot.area} · {snapshot.landmarkText}
            </dd>
            {isOffer && snapshot.monthlyRentTotal ? (
              <>
                <dt>You pay now</dt>
                <dd>{snapshot.monthlyRentTotal}</dd>
              </>
            ) : null}
            {isOffer && snapshot.roommateContribution ? (
              <>
                <dt>The new roommate pays</dt>
                <dd>{snapshot.roommateContribution}</dd>
              </>
            ) : null}
            {isOffer && snapshot.utilitiesIncluded ? (
              <>
                <dt>Utilities</dt>
                <dd>{snapshot.utilitiesIncluded}</dd>
              </>
            ) : null}
            {isOffer && snapshot.depositAmount ? (
              <>
                <dt>Deposit / upfront</dt>
                <dd>{snapshot.depositAmount}</dd>
              </>
            ) : null}
            {!isOffer && snapshot.budgetMax ? (
              <>
                <dt>Budget</dt>
                <dd>{snapshot.budgetMax}</dd>
              </>
            ) : null}
            {snapshot.roomType ? (
              <>
                <dt>Room</dt>
                <dd>
                  {snapshot.roomType}
                  {snapshot.bedroomsTotal ? ` (${snapshot.bedroomsTotal}-bed unit)` : ''}
                </dd>
              </>
            ) : null}
            {snapshot.furnished ? (
              <>
                <dt>Furnishing</dt>
                <dd>{snapshot.furnished}</dd>
              </>
            ) : null}
            {isOffer && snapshot.landlordPermission ? (
              <>
                <dt>Landlord permission</dt>
                <dd>{snapshot.landlordPermission}</dd>
              </>
            ) : null}
            <dt>Roommate welcome</dt>
            <dd>{snapshot.genderPreference}</dd>
            {snapshot.occupantAge ? (
              <>
                <dt>Your age</dt>
                <dd>{snapshot.occupantAge}</dd>
              </>
            ) : null}
            {snapshot.ageRange ? (
              <>
                <dt>Preferred age</dt>
                <dd>{snapshot.ageRange}</dd>
              </>
            ) : null}
            {isOffer && snapshot.availableFrom ? (
              <>
                <dt>Available from</dt>
                <dd>{snapshot.availableFrom}</dd>
              </>
            ) : null}
            {!isOffer && snapshot.desiredMoveInDate ? (
              <>
                <dt>Want to move</dt>
                <dd>{snapshot.desiredMoveInDate}</dd>
              </>
            ) : null}
            {snapshot.stay ? (
              <>
                <dt>Stay</dt>
                <dd>{snapshot.stay}</dd>
              </>
            ) : null}
            {snapshot.lifestyle ? (
              <>
                <dt>Lifestyle</dt>
                <dd>{snapshot.lifestyle}</dd>
              </>
            ) : null}
          </dl>
          <div>
            <p className="label">Description ({textareaCount} characters)</p>
            <p style={{ whiteSpace: 'pre-wrap' }}>{snapshot.descriptionText}</p>
          </div>
          {snapshot.sharedFacilitiesText ? (
            <div>
              <p className="label">Shared facilities</p>
              <p style={{ whiteSpace: 'pre-wrap' }}>{snapshot.sharedFacilitiesText}</p>
            </div>
          ) : null}
          {snapshot.houseRulesText ? (
            <div>
              <p className="label">House rules</p>
              <p style={{ whiteSpace: 'pre-wrap' }}>{snapshot.houseRulesText}</p>
            </div>
          ) : null}
          {snapshot.billsNote ? (
            <div>
              <p className="label">Bills note</p>
              <p style={{ whiteSpace: 'pre-wrap' }}>{snapshot.billsNote}</p>
            </div>
          ) : null}
        </div>
        <div className="row" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary btn-lg" disabled={pending} onClick={() => onSave()}>
            {pending ? 'Saving…' : mode === 'create' ? 'Save draft' : 'Save changes'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setStage('edit')}>
            Back to editing
          </button>
        </div>
        {/* The real form stays mounted (hidden) so "Save changes" submits
            the exact fields the preview read. */}
        <RoommateFormFields
          key={postType}
          hidden
          formProps={{
            neighbourhoods,
            isOffer,
            initial,
            onPreview,
            pending,
          }}
        />
      </div>
    );
  }

  return (
    <div className="stack-lg">
      {error ? <ApiAlert message={error.message} code={error.code} /> : null}

      {mode === 'create' ? (
        <div className="card stack">
          <h2 className="h3">What are you posting?</h2>
          <div className="row" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={postType === 'offering_room' ? 'btn btn-primary' : 'btn btn-secondary'}
              onClick={() => setPostType('offering_room')}
            >
              I have a room to share
            </button>
            <button
              type="button"
              className={postType === 'seeking_room' ? 'btn btn-primary' : 'btn btn-secondary'}
              onClick={() => setPostType('seeking_room')}
            >
              I am looking for a room
            </button>
          </div>
          <p className="hint">
            {isOffer
              ? 'You live in the place and want someone to share it and the costs.'
              : 'You want to find a room - or someone to share a place with.'}
          </p>
        </div>
      ) : null}

      <RoommateFormFields
        key={postType}
        formProps={{
          neighbourhoods,
          isOffer,
          initial,
          onPreview,
          pending,
        }}
      />
    </div>
  );
}

/**
 * The fields themselves, split out so the preview step can keep the SAME
 * form mounted (hidden) and submit it - the preview never diverges from the
 * payload, because they are the same DOM.
 */
function RoommateFormFields({
  hidden,
  formProps,
}: {
  hidden?: boolean;
  formProps: {
    neighbourhoods: NeighbourhoodOption[];
    isOffer: boolean;
    initial?: RoommatePostFormInitial;
    onPreview: (e: React.FormEvent<HTMLFormElement>) => void;
    pending: boolean;
  };
}) {
  const { neighbourhoods, isOffer, initial, onPreview, pending } = formProps;
  const init: RoommatePostFormInitial = initial ?? { postType: isOffer ? 'offering_room' : 'seeking_room' };

  return (
    <form id="roommate-post-form" onSubmit={onPreview} className="card stack" style={hidden ? { display: 'none' } : undefined}>
      <h2 className="h3">{isOffer ? 'About the place' : 'About you and what you want'}</h2>

      <div className="field">
        <label className="label" htmlFor="rp-title">
          Title
        </label>
        <input
          id="rp-title"
          name="title"
          className="input"
          defaultValue={init.title ?? ''}
          placeholder={isOffer ? 'Spare room in a 2-bedroom apartment, Naalya' : 'Looking for a room in Kira, from March'}
          maxLength={80}
          required
        />
        <p className="hint">One line, 8-80 characters. Cards and search show this first.</p>
      </div>

      <div className="row" style={{ gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div className="field" style={{ flex: '1 1 12rem', margin: 0 }}>
          <label className="label" htmlFor="rp-area">
            Area
          </label>
          <select id="rp-area" name="neighbourhoodId" className="select" defaultValue={init.neighbourhoodId ?? ''} required>
            <option value="" disabled>
              Choose an area
            </option>
            {neighbourhoods.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ flex: '1 1 16rem', margin: 0 }}>
          <label className="label" htmlFor="rp-landmark">
            Landmark or street note
          </label>
          <input
            id="rp-landmark"
            name="landmarkText"
            className="input"
            defaultValue={init.landmarkText ?? ''}
            placeholder="Off Kirombe road, near the fuel station"
            maxLength={160}
            required
          />
        </div>
      </div>

      {isOffer ? (
        <>
          <div className="row" style={{ gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div className="field" style={{ flex: '1 1 9rem', margin: 0 }}>
              <label className="label" htmlFor="rp-bedrooms">
                Bedrooms in the unit
              </label>
              <input id="rp-bedrooms" name="bedroomsTotal" type="number" min={1} max={10} className="input" defaultValue={init.bedroomsTotal ?? ''} required />
            </div>
            <div className="field" style={{ flex: '1 1 12rem', margin: 0 }}>
              <label className="label" htmlFor="rp-roomtype">
                The room on offer
              </label>
              <select id="rp-roomtype" name="roomType" className="select" defaultValue={init.roomType ?? ''} required>
                <option value="" disabled>
                  Choose
                </option>
                <option value="private_room">Private room for the roommate</option>
                <option value="shared_room">Room shared with you</option>
              </select>
            </div>
            <div className="field" style={{ flex: '1 1 12rem', margin: 0 }}>
              <label className="label" htmlFor="rp-furnished">
                Furnishing
              </label>
              <select id="rp-furnished" name="furnished" className="select" defaultValue={init.furnished ?? ''}>
                <option value="">Not stated</option>
                <option value="furnished">Furnished</option>
                <option value="semi_furnished">Part furnished</option>
                <option value="unfurnished">Unfurnished</option>
              </select>
            </div>
          </div>

          <div className="row" style={{ gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div className="field" style={{ flex: '1 1 12rem', margin: 0 }}>
              <label className="label" htmlFor="rp-rent">
                Amount you pay now (UGX / month)
              </label>
              <input id="rp-rent" name="monthlyRentTotal" inputMode="numeric" className="input" defaultValue={init.monthlyRentTotal ?? ''} placeholder="800000" required />
            </div>
            <div className="field" style={{ flex: '1 1 12rem', margin: 0 }}>
              <label className="label" htmlFor="rp-contribution">
                Amount the new roommate pays (UGX / month)
              </label>
              <input id="rp-contribution" name="roommateContribution" inputMode="numeric" className="input" defaultValue={init.roommateContribution ?? ''} placeholder="400000" required />
              <p className="hint">Cannot be more than the total rent.</p>
            </div>
            <div className="field" style={{ flex: '1 1 12rem', margin: 0 }}>
              <label className="label" htmlFor="rp-deposit">
                Deposit / upfront (UGX)
              </label>
              <input id="rp-deposit" name="depositAmount" inputMode="numeric" className="input" defaultValue={init.depositAmount ?? ''} placeholder="Optional" />
            </div>
          </div>

          <div className="row" style={{ gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div className="field" style={{ flex: '1 1 14rem', margin: 0 }}>
              <label className="label" htmlFor="rp-utilities">
                Utilities
              </label>
              <select id="rp-utilities" name="utilitiesIncluded" className="select" defaultValue={init.utilitiesIncluded === true ? 'yes' : init.utilitiesIncluded === false ? 'no' : ''}>
                <option value="">Not stated</option>
                <option value="yes">Included in the contribution</option>
                <option value="no">Paid separately</option>
              </select>
            </div>
            <div className="field" style={{ flex: '1 1 20rem', margin: 0 }}>
              <label className="label" htmlFor="rp-bills">
                Bills note (optional)
              </label>
              <input id="rp-bills" name="billsNote" className="input" defaultValue={init.billsNote ?? ''} maxLength={1000} placeholder="Water included; we split UGX 30k power" />
            </div>
          </div>

          <div className="field">
            <label className="label" htmlFor="rp-permission">
              Landlord permission
            </label>
            <select id="rp-permission" name="landlordPermission" className="select" defaultValue={init.landlordPermission ?? ''} required>
              <option value="" disabled>
                Choose the honest answer
              </option>
              <option value="confirmed">Yes - the owner or manager has permitted an extra occupant</option>
              <option value="not_confirmed">Not confirmed yet</option>
            </select>
            <p className="hint">
              This is recorded as YOUR statement - we do not verify it, and the
              post will say so. If you rent, your lease may say who may join;
              asking first protects you.
            </p>
          </div>
        </>
      ) : (
        <div className="row" style={{ gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div className="field" style={{ flex: '1 1 12rem', margin: 0 }}>
            <label className="label" htmlFor="rp-budget">
              Budget (UGX / month, most you can contribute)
            </label>
            <input id="rp-budget" name="budgetMax" inputMode="numeric" className="input" defaultValue={init.budgetMax ?? ''} placeholder="300000" />
          </div>
          <div className="field" style={{ flex: '1 1 12rem', margin: 0 }}>
            <label className="label" htmlFor="rp-movein">
              Want to move
            </label>
            <input id="rp-movein" name="desiredMoveInDate" type="date" className="input" defaultValue={isoDay(init.desiredMoveInDate)} />
          </div>
        </div>
      )}

      <div className="field">
        <label className="label" htmlFor="rp-description">
          Description
        </label>
        <textarea
          id="rp-description"
          name="descriptionText"
          className="textarea"
          rows={6}
          maxLength={4000}
          defaultValue={init.descriptionText ?? ''}
          placeholder={
            isOffer
              ? 'The place, the room, who you are, how the costs work, and who would fit in.'
              : 'Who you are, what you are looking for, your routine, and what you can contribute.'
          }
          required
        />
        <p className="hint">30-4000 characters.</p>
      </div>

      {isOffer ? (
        <>
          <div className="field">
            <label className="label" htmlFor="rp-facilities">
              Shared facilities (optional)
            </label>
            <textarea
              id="rp-facilities"
              name="sharedFacilitiesText"
              className="textarea"
              rows={2}
              maxLength={1000}
              defaultValue={init.sharedFacilitiesText ?? ''}
              placeholder="Other rooms in the house: kitchen, living room, washing machine, parking stand."
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="rp-rules">
              House rules &amp; expectations (optional)
            </label>
            <textarea
              id="rp-rules"
              name="houseRulesText"
              className="textarea"
              rows={3}
              maxLength={1000}
              defaultValue={init.houseRulesText ?? ''}
              placeholder="Your comment or rules: cleaning, quiet hours, visitors, anything that matters day to day."
            />
          </div>
        </>
      ) : null}

      <h2 className="h3">People</h2>
      <div className="row" style={{ gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {isOffer ? (
          <>
            <div className="field" style={{ flex: '1 1 12rem', margin: 0 }}>
              <label className="label" htmlFor="rp-ogender">
                You are
              </label>
              <select id="rp-ogender" name="occupantGender" className="select" defaultValue={init.occupantGender ?? ''}>
                <option value="">Prefer not to say</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="prefer_not_say">Prefer not to say</option>
              </select>
            </div>
            <div className="field" style={{ flex: '1 1 10rem', margin: 0 }}>
              <label className="label" htmlFor="rp-oage">
                Your age
              </label>
              <input id="rp-oage" name="occupantAge" type="number" min={16} max={99} className="input" defaultValue={init.occupantAge ?? ''} placeholder="Optional" />
            </div>
          </>
        ) : null}
        <div className="field" style={{ flex: '1 1 12rem', margin: 0 }}>
          <label className="label" htmlFor="rp-genderpref">
            Roommate welcome
          </label>
          <select id="rp-genderpref" name="genderPreference" className="select" defaultValue={init.genderPreference ?? 'any'}>
            <option value="any">Any gender</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
          </select>
        </div>
        <div className="field" style={{ flex: '1 1 8rem', margin: 0 }}>
          <label className="label" htmlFor="rp-agemin">
            Preferred age from
          </label>
          <input id="rp-agemin" name="ageMinPreferred" type="number" min={16} max={99} className="input" defaultValue={init.ageMinPreferred ?? ''} placeholder="Optional" />
        </div>
        <div className="field" style={{ flex: '1 1 8rem', margin: 0 }}>
          <label className="label" htmlFor="rp-agemax">
            Preferred age to
          </label>
          <input id="rp-agemax" name="ageMaxPreferred" type="number" min={16} max={99} className="input" defaultValue={init.ageMaxPreferred ?? ''} placeholder="Optional" />
        </div>
      </div>

      <h2 className="h3">Timing &amp; lifestyle</h2>
      <div className="row" style={{ gap: '1rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {isOffer ? (
          <div className="field" style={{ flex: '1 1 12rem', margin: 0 }}>
            <label className="label" htmlFor="rp-available">
              Available from
            </label>
            <input id="rp-available" name="availableFrom" type="date" className="input" defaultValue={isoDay(init.availableFrom)} />
          </div>
        ) : null}
        <div className="field" style={{ flex: '1 1 8rem', margin: 0 }}>
          <label className="label" htmlFor="rp-minstay">
            Stay: at least (months)
          </label>
          <input id="rp-minstay" name="minStayMonths" type="number" min={1} max={36} className="input" defaultValue={init.minStayMonths ?? ''} placeholder="Optional" />
        </div>
        <div className="field" style={{ flex: '1 1 8rem', margin: 0 }}>
          <label className="label" htmlFor="rp-maxstay">
            Stay: up to (months)
          </label>
          <input id="rp-maxstay" name="maxStayMonths" type="number" min={1} max={36} className="input" defaultValue={init.maxStayMonths ?? ''} placeholder="Optional" />
        </div>
      </div>
      <div className="row" style={{ gap: '1rem', flexWrap: 'wrap' }}>
        {(
          [
            ['smokingOk', 'Smoking', init.smokingOk],
            ['petsOk', 'Pets', init.petsOk],
            ['couplesOk', 'Couples', init.couplesOk],
          ] as const
        ).map(([name, label, value]) => (
          <div className="field" style={{ flex: '1 1 10rem', margin: 0 }} key={name}>
            <label className="label" htmlFor={`rp-${name}`}>
              {label}
            </label>
            <select
              id={`rp-${name}`}
              name={name}
              className="select"
              defaultValue={value === true ? 'yes' : value === false ? 'no' : ''}
            >
              <option value="">Not stated</option>
              <option value="yes">Allowed</option>
              <option value="no">Not allowed</option>
            </select>
          </div>
        ))}
      </div>

      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={pending}>
        Review before saving
      </button>
      <p className="hint">
        You will see the whole post before anything is saved. Nothing becomes
        public until it passes review.
      </p>
    </form>
  );
}
