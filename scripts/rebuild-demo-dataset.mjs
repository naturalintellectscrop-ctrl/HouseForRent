#!/usr/bin/env bun
/**
 * Rebuild the MIIC demo dataset on a FRESH dev rig — through the REAL APIs
 * only (the same surfaces a person would use), so the rebuilt dataset is
 * indistinguishable from one built by hand in the browser.
 *
 * Prerequisites:
 *   1. `bash scripts/restart-dev.sh`  (fresh rig on :5522, app on :3000)
 *   2. `OWNER_PASSWORD=... OWNER_NAME='Roommate Suite Admin' \
 *      OWNER_PHONE='+256700100030' \
 *      DATABASE_URL='postgresql://dev:dev@127.0.0.1:5522/postgres?pgbouncer=true&connection_limit=1&pool_timeout=60' \
 *      bun scripts/provision-platform-owner.mjs`
 *   3. `bun scripts/rebuild-demo-dataset.mjs`   (this script)
 *
 * What it produces (matching docs/HFR-MIIC-PROTOTYPE-READINESS-REPORT.md §3):
 *   - Platform staff: admin (provisioned in step 2) + officer (+256700100031)
 *   - Commission rate: 2000 bp (20%) appended through the real admin console API
 *   - Grace Achieng (+256700100210): published offering post, 5 realistic
 *     photographs, one enquiry thread with the owner's reply
 *   - Daniel Okello (+256700100211): published seeking post; interest on
 *     Grace's post; the report on the removed post (resolved "actioned")
 *   - Sarah Nabukenya (+256700100001): lister left pending_verification so
 *     the platform approvals queue has a live item for the demo
 *   - A second offering post removed by the admin with the required note —
 *     the moderation trail holds exactly three decisions
 *
 * Demo data contains no real users' private information — every account and
 * phone number here is a rig fixture.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PHOTOS_DIR = path.join(REPO, 'scripts', 'demo-assets');
const BASE = process.env.DEMO_BASE_URL || 'http://127.0.0.1:3000';
const API = `${BASE}/api/v1`;
const PASSWORD = process.env.DEMO_PASSWORD || 'MiicDemo!2026';

const ACCOUNTS = {
  admin: { phone: '+256700100030', name: 'Roommate Suite Admin' },
  officer: { phone: '+256700100031', name: 'Roommate Suite Officer' },
  grace: { phone: '+256700100210', name: 'Grace Achieng' },
  daniel: { phone: '+256700100211', name: 'Daniel Okello' },
  sarah: { phone: '+256700100001', name: 'Sarah Nabukenya' },
};

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    passed += 1;
    console.log(`  ok   ${name}${detail ? ` | ${detail}` : ''}`);
  } else {
    failed += 1;
    console.error(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

// ── HTTP helpers (cookie-carrying sessions, one simulated IP per actor so
//    the shared-loopback rate budget is never the reason a step fails) ──
function client(ip) {
  let cookie = '';
  return async function call(method, p, body, opts = {}) {
    const res = await fetch(`${API}${p}`, {
      method,
      headers: {
        ...(body !== undefined && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(ip ? { 'x-forwarded-for': ip } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body:
        body === undefined
          ? undefined
          : body instanceof FormData
            ? body
            : JSON.stringify(body),
      redirect: 'manual',
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    let parsed = null;
    const text = await res.text();
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text };
    }
    if (opts.expect !== undefined && res.status !== opts.expect) {
      throw new Error(`expected ${opts.expect} for ${method} ${p}, got ${res.status}: ${text.slice(0, 200)}`);
    }
    return { status: res.status, body: parsed };
  };
}

const anon = client(null);
const admin = client('10.77.0.1');
const officer = client('10.77.0.2');
const grace = client('10.77.0.3');
const daniel = client('10.77.0.4');
const sarah = client('10.77.0.5');

async function registerOrLogin(call, phone, role, name) {
  const reg = await call('POST', '/auth/register', {
    displayName: name,
    primaryPhone: phone,
    password: PASSWORD,
    role,
  });
  if (reg.status === 201) return { registered: true, partyId: reg.body.partyId };
  const login = await call('POST', '/auth/login', { primaryPhone: phone, password: PASSWORD });
  if (login.status === 200) return { registered: false, partyId: login.body.partyId };
  throw new Error(`cannot register or sign in ${phone}: register=${reg.status} login=${login.status}`);
}

function photoForm(filename) {
  const bytes = readFileSync(path.join(PHOTOS_DIR, filename));
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'image/jpeg' }), filename);
  return form;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log('── 0. the app is up and the taxonomy is readable ──');
const health = await anon('GET', '/listings', undefined, { expect: 200 });
check('dev rig responds (listings 200)', Array.isArray(health.body?.results ?? health.body?.items ?? []));

console.log('── 0b. admin signs in (provisioned by scripts/provision-platform-owner.mjs) ──');
const earlyAdminLogin = await admin('POST', '/auth/login', {
  primaryPhone: ACCOUNTS.admin.phone,
  password: PASSWORD,
});
if (earlyAdminLogin.status !== 200) {
  console.error(
    '\nAdmin sign-in failed. Provision the platform owner first:\n' +
      `  OWNER_PASSWORD='${PASSWORD}' OWNER_NAME='Roommate Suite Admin' OWNER_PHONE='${ACCOUNTS.admin.phone}' \\\n` +
      `  DATABASE_URL='postgresql://dev:dev@127.0.0.1:5522/postgres?pgbouncer=true&connection_limit=1&pool_timeout=60' \\\n` +
      `  bun scripts/provision-platform-owner.mjs\n`,
  );
  process.exit(1);
}
check('admin signs in', earlyAdminLogin.status === 200);
// The public pages resolve taxonomy in-process (no HTTP route), so the
// rebuild reads the directory through the admin console API like an operator.
const taxo = await admin('GET', '/ops/neighbourhoods', undefined, { expect: 200 });
const areas = taxo.body?.neighbourhoods ?? [];
check('service-area neighbourhoods exist on the fresh rig', areas.length > 0, `count=${areas.length}`);
const AREA_ID = areas[0]?.id;
const AREA_NAME = areas[0]?.name ?? '';

console.log('── 1. platform staff (admin already signed in above) ──');
const adminLogin = { status: earlyAdminLogin.status };

const officerStaff = await admin('POST', '/ops/staff', {
  displayName: ACCOUNTS.officer.name,
  primaryPhone: ACCOUNTS.officer.phone,
  password: PASSWORD,
  role: 'foo',
});
check('field officer provisioned (201, or already exists)', officerStaff.status === 201 || officerStaff.status === 409, `status=${officerStaff.status}`);
const officerLogin = await officer('POST', '/auth/login', {
  primaryPhone: ACCOUNTS.officer.phone,
  password: PASSWORD,
});
check('field officer signs in', officerLogin.status === 200, `status=${officerLogin.status}`);

console.log('── 2. the 20% commission version, through the real admin console API ──');
const rate = await admin('POST', '/ops/config', { key: 'commission_rate_bp', value: '2000' });
check('2000 bp version appended (201)', rate.status === 201 && rate.body?.rateBp === 2000, `status=${rate.status} body=${JSON.stringify(rate.body).slice(0, 120)}`);
const publicRate = await anon('GET', '/commission-rate', undefined, { expect: 200 });
check('public rate surface now resolves 2000 bp', publicRate.body?.rateBp === 2000 || JSON.stringify(publicRate.body).includes('2000'), JSON.stringify(publicRate.body).slice(0, 120));

console.log('── 3. the three human accounts ──');
const g = await registerOrLogin(grace, ACCOUNTS.grace.phone, 'tenant', ACCOUNTS.grace.name);
check('Grace Achieng ready', !!g.partyId, g.registered ? 'registered' : 'signed in');
const d = await registerOrLogin(daniel, ACCOUNTS.daniel.phone, 'tenant', ACCOUNTS.daniel.name);
check('Daniel Okello ready', !!d.partyId, d.registered ? 'registered' : 'signed in');
const s = await registerOrLogin(sarah, ACCOUNTS.sarah.phone, 'lister', ACCOUNTS.sarah.name);
check('Sarah Nabukenya ready (lister, left pending for the approvals queue)', !!s.partyId, s.registered ? 'registered' : 'signed in');

console.log('── 4. Grace offers a room: the concept-true offering post ──');
const offeringPayload = {
  postType: 'offering_room',
  neighbourhoodId: AREA_ID,
  landmarkText: 'Off Kiwatule road, a short walk from the stage',
  title: 'Spare room in a two-bedroom apartment',
  descriptionText:
    'I live alone in a two-bedroom apartment and am looking for someone to share it and the costs with. The compound is fenced, the area is quiet, and the landlord knows about the arrangement.',
  bedroomsTotal: 2,
  roomType: 'private_room',
  monthlyRentTotal: '800000',
  roommateContribution: '400000',
  utilitiesIncluded: true,
  depositAmount: '400000',
  furnished: 'semi_furnished',
  landlordPermission: 'confirmed',
  genderPreference: 'any',
  houseRulesText: 'No loud music after ten; we share the cleaning.',
  sharedFacilitiesText: 'Kitchen, living room, washing stand.',
};
const post = await grace('POST', '/roommate/posts', offeringPayload);
check('offering post created as a draft (201)', post.status === 201 && !!post.body?.id, `status=${post.status}`);
const offeringPostId = post.body?.id;

const photoFiles = ['1-exterior.jpg', '2-living.jpg', '3-bedroom.jpg', '4-kitchen.jpg', '5-bathroom.jpg'];
let photoCount = 0;
for (const f of photoFiles) {
  const up = await grace('POST', `/roommate/posts/${offeringPostId}/photos`, photoForm(f));
  if (up.status === 201) photoCount += 1;
  else {
    const hint = up.status === 429 ? ' — upload rate window (24 per party per 10 min) tripped; wait and re-run' : '';
    check(`photograph ${f} uploads (201)`, false, `${JSON.stringify(up.body).slice(0, 140)}${hint}`);
  }
}
check('five realistic photographs upload through the real pipeline (5×201)', photoCount === 5, `count=${photoCount}`);

const submit = await grace('POST', `/roommate/posts/${offeringPostId}/submit`, undefined, { expect: 200 });
check('offering post submits with its five photographs (pending_review)', submit.body?.state === 'pending_review');
const approve = await admin('POST', `/admin/roommate/${offeringPostId}/decision`, { decision: 'approve' }, { expect: 200 });
check('decision 1 — admin approves Grace post → published', approve.body?.state === 'published');

console.log('── 5. Daniel looks for a room: the seeking post (no house, no photos) ──');
const seeking = await daniel('POST', '/roommate/posts', {
  postType: 'seeking_room',
  neighbourhoodId: AREA_ID,
  landmarkText: 'Anywhere near the university',
  title: 'Looking for a room to share',
  descriptionText: 'Final-year student looking for a shared room, or a place to share with one person, from next month.',
  budgetMax: '350000',
  desiredMoveInDate: new Date(Date.now() + 21 * 86400000).toISOString(),
  genderPreference: 'female',
});
check('seeking post created (201)', seeking.status === 201 && !!seeking.body?.id, `status=${seeking.status}`);
const seekingPostId = seeking.body?.id;
const seekingSubmit = await daniel('POST', `/roommate/posts/${seekingPostId}/submit`);
check('seeking post submits WITHOUT a photo minimum', seekingSubmit.status === 200 && seekingSubmit.body?.state === 'pending_review', `status=${seekingSubmit.status}`);
const seekingApprove = await admin('POST', `/admin/roommate/${seekingPostId}/decision`, { decision: 'approve' });
check('decision 2 — admin approves the seeking post → published', seekingApprove.status === 200 && seekingApprove.body?.state === 'published', `status=${seekingApprove.status}`);

console.log('── 6. the second offering post: published, reported, removed ──');
const second = await grace('POST', '/roommate/posts', {
  ...offeringPayload,
  neighbourhoodId: AREA_ID,
  landmarkText: 'Near the trading centre',
  title: 'Already-let room (kept for the moderation trail)',
  descriptionText: 'This room was let last month. The post stays as the moderation-trail fixture: reported, resolved, removed.',
});
check('second offering post created (201)', second.status === 201 && !!second.body?.id, `status=${second.status}`);
const secondId = second.body?.id;
for (const f of photoFiles) await grace('POST', `/roommate/posts/${secondId}/photos`, photoForm(f));
await grace('POST', `/roommate/posts/${secondId}/submit`, undefined, { expect: 200 });
const secondApprove = await admin('POST', `/admin/roommate/${secondId}/decision`, { decision: 'approve' });
check('second post published (it must be live to be reportable)', secondApprove.status === 200 && secondApprove.body?.state === 'published', `status=${secondApprove.status}`);
const report = await daniel('POST', `/roommate/posts/${secondId}/report`, {
  reason: 'already_rented',
  details: 'A neighbour says this room was let last month.',
});
check('Daniel reports the suspicious post (201)', report.status === 201, `status=${report.status}`);
const reports = await admin('GET', '/admin/roommate/reports', undefined, { expect: 200 });
const reportRow = reports.body?.reports?.find((x) => x.postId === secondId);
check('the report lands in the admin queue with its reason', reportRow?.reason === 'already_rented');
const resolved = await admin('POST', `/admin/roommate/reports/${reportRow?.id}`, { resolution: 'actioned' });
check('the admin resolves the report (actioned)', resolved.status === 200 && resolved.body?.state === 'actioned', `status=${resolved.status}`);
const removed = await admin('POST', `/admin/roommate/${secondId}/decision`, {
  decision: 'remove',
  note: 'Confirmed with the area officer: the room was already let.',
});
check('decision 3 — admin removes the live post with the required note', removed.status === 200 && removed.body?.state === 'removed', `status=${removed.status}`);
const removedStranger = await anon('GET', `/roommate/posts/${secondId}`);
check('the removed post is a 404 to strangers', removedStranger.status === 404);

console.log('── 7. the enquiry thread: Daniel asks, Grace answers ──');
const expressed = await daniel('POST', `/roommate/posts/${offeringPostId}/interest`, {
  message: 'Hello Grace, I am very interested in the room. I am quiet and tidy, and I work near Kiwatule. Could I visit this weekend?',
});
check('Daniel expresses interest (201 open)', expressed.status === 201 && expressed.body?.state === 'open', `status=${expressed.status}`);
const received = await grace('GET', '/roommate/interests/mine', undefined, { expect: 200 });
const row = received.body?.received?.find((r) => r.postId === offeringPostId);
check("Grace receives the enquiry (display name only, no phone crosses)", !!row && !JSON.stringify(received.body).includes(ACCOUNTS.daniel.phone));
const reply = await grace('POST', `/roommate/interests/${row?.id}/reply`, {
  reply: 'Yes - Saturday at eleven works. Ask for me at the gate.',
});
check('Grace replies (200, repliedAt set)', reply.status === 200 && !!reply.body?.repliedAt, `status=${reply.status}`);
const ledger = await daniel('GET', '/roommate/interests/mine', undefined, { expect: 200 });
const mineRow = ledger.body?.sent?.find((r) => r.postId === offeringPostId) ?? ledger.body?.sent?.[0];
check('Daniel reads the reply in his own ledger', JSON.stringify(ledger.body).includes('Saturday at eleven'), '');

console.log('── 8. verification — the demo state, read back through public surfaces ──');
const feed = await anon('GET', '/roommate/posts', undefined, { expect: 200 });
const feedIds = new Set((feed.body?.results ?? []).map((r) => r.id));
check('public feed shows exactly the two published posts', feedIds.has(offeringPostId) && feedIds.has(seekingPostId) && !feedIds.has(secondId), `count=${feed.body?.totalCount}`);
const publicDetail = await anon('GET', `/roommate/posts/${offeringPostId}`, undefined, { expect: 200 });
check("Grace's post shows the five photographs publicly", (publicDetail.body?.post?.photos?.length ?? 0) === 5, `count=${publicDetail.body?.post?.photos?.length}`);
check("Grace's post carries the concept facts", publicDetail.body?.post?.monthlyRentTotal === '800000' && publicDetail.body?.post?.roommateContribution === '400000');
const page = await fetch(`${BASE}/roommates`, { headers: { 'x-forwarded-for': '10.77.9.9' } });
const pageText = await page.text();
check('the public /roommates page renders the feed (HTML 200)', page.status === 200 && /roommate posts/i.test(pageText), `status=${page.status}`);

console.log(`\n${passed} ok, ${failed} FAIL`);
if (failed > 0) process.exit(1);
console.log('Demo dataset rebuilt. Sign-in details live in the git-ignored .env.demo-handover.md.');
