#!/usr/bin/env node
/**
 * Roommate feature journey suite — the Need a Roommate feature exercised
 * over REAL HTTP, the same surface a browser uses, never Prisma-first.
 *
 * ── What it proves ──
 * The five demo journeys for the MIIC prototype, plus the contract around
 * them:
 *   1. A person creates a roommate post (both types, validation gates,
 *      the offering post's five-photograph minimum).
 *   2. Another person discovers and inspects it (discovery feed, filters,
 *      the public detail page's visibility rules).
 *   3. They express interest (one per person per post, self-interest and
 *      staff refusals, withdraw/re-express on the same record).
 *   4. The post owner manages the enquiry (receives it with a display
 *      name only, replies once, closes it).
 *   5. An administrator reviews and moderates (approve → published, reject
 *      with note, remove from live, reports resolved).
 * And the safety rails: ownership isolation (403 NOT_YOUR_ROOMMATE_POST),
 * role boundaries (staff cannot post or express interest), edit-to-live
 * re-review, unpublished-state invisibility (404, not a leak), media
 * visibility following publication state, the audit trail's roommate
 * events, and persistence proofs read straight from the database.
 *
 * ── Accounts ──
 * Self-bootstrapped through the REAL paths: tenant/lister accounts register
 * through /api/v1/auth/register; the platform-owner account is provisioned
 * (idempotently) through scripts/provision-platform-owner.mjs; the field
 * officer through /api/v1/ops/staff as admin. Passwords arrive ONLY via
 * QA_PASSWORD (F-009 — never a committed password, never printed).
 *
 * Usage:
 *   QA_PASSWORD=… bun scripts/roommate-journey-tests.mjs
 * (No server needed: the harness boots its own isolated PGlite database and
 *  its own real `next dev` on random ports, exactly like the authz/finance/
 *  kyc suites, so every run starts with fresh rate-limit windows.)
 */
const QA_PASSWORD = process.env.QA_PASSWORD;
if (!QA_PASSWORD) {
  console.error('Refusing to run without QA_PASSWORD (F-009).');
  process.exit(1);
}

// ── isolated rig (the established repo pattern) ──────────────────────────
// Like the authz / finance / kyc suites, this harness boots its OWN PGlite
// database and its OWN real `next dev` on random ports: fresh rate-limit
// windows every run, no interference with the interactive dev server, and
// the journeys still travel over REAL HTTP exactly as a browser does.
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { execFile, execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

const runFile = promisify(execFile);

const REPO = '/home/z/my-project';
const PORT_DB = 59000 + Math.floor(Math.random() * 2000);
const PORT_APP = 32000 + Math.floor(Math.random() * 4000);
const BASE = `http://127.0.0.1:${PORT_APP}`;
const API = `${BASE}/api/v1`;
const RIG_URL = `postgres://rig:rig@127.0.0.1:${PORT_DB}/postgres?pgbouncer=true&connection_limit=1&pool_timeout=60`;

// Kill any stray next dev from a previous aborted run, and always clean up
// our own child on exit (the .next/dev lock is single-instance).
try { execFileSync('pkill', ['-9', '-f', 'next dev'], { stdio: 'ignore' }); } catch {}
try { execFileSync('pkill', ['-9', '-f', 'next-server'], { stdio: 'ignore' }); } catch {}
rmSync(path.join(REPO, '.next/dev/lock'), { force: true });
const appRef = { proc: null };
process.on('exit', () => { try { appRef.proc?.kill('SIGKILL'); } catch {} });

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── HTTP helpers (cookie-carrying sessions, the way the browser does) ──
function client(ip) {
  let cookie = '';
  return async function call(method, path, body, opts = {}) {
    const res = await fetch(`${API}${path}`, {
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
      throw new Error(`expected ${opts.expect} for ${method} ${path}, got ${res.status}: ${text.slice(0, 200)}`);
    }
    return { status: res.status, body: parsed, headers: res.headers };
  };
}

async function registerOrLogin(call, phone, role, name) {
  const reg = await call('POST', '/auth/register', {
    displayName: name,
    primaryPhone: phone,
    password: QA_PASSWORD,
    role,
  });
  if (reg.status === 201) return { registered: true, partyId: reg.body.partyId };
  if (reg.status === 409) {
    const login = await call('POST', '/auth/login', { primaryPhone: phone, password: QA_PASSWORD });
    if (login.status !== 200) throw new Error(`login failed for ${phone}: ${JSON.stringify(login.body)}`);
    return { registered: false, partyId: login.body.partyId };
  }
  throw new Error(`register failed for ${phone}: ${JSON.stringify(reg.body)}`);
}

/** One small valid PNG (an 8x8 red square) — real decodable bytes so the
 * image pipeline accepts them exactly as it would a phone photograph. */
async function pngBytes(hue = 0) {
  const sharp = (await import('sharp')).default;
  return sharp({
    create: {
      width: 8,
      height: 8,
      channels: 3,
      background: { r: 120 + (hue % 100), g: 40, b: 60 },
    },
  })
    .png()
    .toBuffer();
}

// ── the rigs ──────────────────────────────────────────────────────────────
const poster = client('10.77.0.1'); // tenant A — offering posts
const seeker = client('10.77.0.2'); // tenant B — seeking posts + interest
const listerC = client('10.77.0.3'); // lister C — landlord-side posting
const adminC = client('10.77.0.4');
const fooC = client('10.77.0.5');
const anon = client('10.77.0.6'); // the anonymous browser

// A neighbour of every id below so the run is identifiable in the audit trail.
const RUN = `rmj-${Date.now().toString(36)}`;

console.log('── rig: isolated database + real application server ──');
{
  mkdirSync(path.join(REPO, 'backups'), { recursive: true });
  const SCHEMA_SQL = path.join(REPO, 'backups', 'roommate-rig-schema.sql');
  const DDL = execFileSync(
    'bunx',
    ['prisma', 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', 'prisma/schema.prisma', '--script'],
    { cwd: REPO, encoding: 'utf8', env: { ...process.env, DATABASE_URL: 'postgresql://x:x@127.0.0.1:9/x' } },
  );
  writeFileSync(SCHEMA_SQL, DDL);

  const db = new PGlite();
  await db.exec(readFileSync(SCHEMA_SQL, 'utf8'));
  await db.query(
    `INSERT INTO neighbourhood (id, name, parent_id, in_service_area, created_at)
     VALUES ('rig-nbhd-1', 'Rig Central', NULL, true, now()),
            ('rig-nbhd-2', 'Rig North', NULL, true, now())`,
  );
  check('rig DB ready (schema regenerated from the current model, incl. roommate tables)', true);

  const server = new PGLiteSocketServer({ db, port: PORT_DB, host: '127.0.0.1', maxConnections: 4 });
  await server.start();

  // Provision the platform owner NOW, as the socket's only client: the
  // provision script opens its own Prisma pool, and PGlite serves queries
  // serially - racing it against the app's compile-time pool produces
  // connection refusals that have nothing to do with the feature.
  const env = {
    ...process.env,
    DATABASE_URL: RIG_URL,
    OWNER_PASSWORD: QA_PASSWORD,
    OWNER_PHONE: '+256700100030',
    OWNER_NAME: 'Roommate Suite Admin',
    OWNER_EMAIL: `roommate-suite-${RUN}@example.invalid`,
  };
  // ASYNC on purpose: execFileSync would block THIS process's event loop,
  // and the socket server the child needs lives in that very loop - the
  // handshake would deadlock and the child would report a database it
  // cannot reach.
  let provOk = true;
  let provErr = '';
  try {
    await runFile('node', ['scripts/provision-platform-owner.mjs'], { env });
  } catch (err) {
    provOk = false;
    provErr = String(err?.stderr || err?.stdout || err);
  }
  check('platform owner provisioned (idempotent script)', provOk, provOk ? '' : provErr.slice(0, 160));

  try { execFileSync('fuser', ['-k', `${PORT_APP}/tcp`], { stdio: 'ignore' }); } catch {}
  const app = spawn('bunx', ['next', 'dev', '-p', String(PORT_APP)], {
    cwd: REPO,
    detached: true,
    env: {
      ...process.env,
      DATABASE_URL: RIG_URL,
      MEDIA_STORAGE: 'local',
      MEDIA_ROOT: '/tmp/hfr-roommate-test-' + Date.now(),
      NODE_ENV: 'development',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });
  appRef.proc = app;
  let appLog = '';
  app.stdout.on('data', (d) => (appLog += d));
  app.stderr.on('data', (d) => (appLog += d));

  let appReady = false;
  for (let i = 0; i < 90 && !appReady; i++) {
    try {
      const r = await fetch(`${API}/listings`, { signal: AbortSignal.timeout(2500) });
      if (r.status === 200) appReady = true;
    } catch {}
    if (!appReady) await sleep(1000);
  }
  check('real app server ready (next dev on the rig socket)', appReady);
  if (!appReady) {
    console.error(appLog.slice(-3000));
    process.exit(2);
  }
  globalThis.RIG_DB = db;
}

console.log('── 0. accounts (through the real registration / provisioning paths) ──');
{
  const phones = {
    poster: '+256700100210',
    seeker: '+256700100211',
    lister: '+256700100212',
  };
  const r1 = await registerOrLogin(poster, phones.poster, 'tenant', `Roommate Suite Poster ${RUN}`);
  check('poster account (tenant) available', true, r1.registered ? 'registered' : 'reused');
  const r2 = await registerOrLogin(seeker, phones.seeker, 'tenant', `Roommate Suite Seeker ${RUN}`);
  check('seeker account (tenant) available', true, r2.registered ? 'registered' : 'reused');
  const r3 = await registerOrLogin(listerC, phones.lister, 'lister', `Roommate Suite Lister ${RUN}`);
  check('lister account (landlord) available', true, r3.registered ? 'registered' : 'reused');

  // The platform owner was provisioned at rig boot (the ONLY admin path -
  // staff roles are never self-served). Sign in now.
  const login = await adminC('POST', '/auth/login', {
    primaryPhone: '+256700100030',
    password: QA_PASSWORD,
  });
  check('admin signs in', login.status === 200);

  // Field officer: provisioned by the admin through the ops staff route.
  const staff = await adminC('POST', '/ops/staff', {
    displayName: `Roommate Suite Officer ${RUN}`,
    primaryPhone: '+256700100031',
    password: QA_PASSWORD,
    role: 'foo',
  });
  // Idempotent: a re-run may already hold the officer; the proof is the
  // SIGN-IN, not the provisioning status code.
  const fooLogin = await fooC('POST', '/auth/login', {
    primaryPhone: '+256700100031',
    password: QA_PASSWORD,
  });
  check('field officer provisioned and signs in', fooLogin.status === 200,
    `provision=${staff.status} login=${fooLogin.status}`);

  // Taxonomy: the rows this rig seeded (read back through PGlite itself).
  const { rows } = await globalThis.RIG_DB.query(
    `SELECT id, name FROM neighbourhood WHERE in_service_area ORDER BY id LIMIT 2`,
  );
  if (rows.length === 0) throw new Error('no in-service neighbourhoods in the rig');
  globalThis.AREA_ID = rows[0].id;
  globalThis.AREA_NAME = rows[0].name;
}

function offeringPayload(overrides = {}) {
  return {
    postType: 'offering_room',
    neighbourhoodId: globalThis.AREA_ID,
    landmarkText: `Off the main road, near the market (${RUN})`,
    title: 'Spare room in a two-bedroom apartment',
    descriptionText:
      'I live alone in a two-bedroom apartment and am looking for someone to share it and the costs with. The compound is fenced and the area is quiet.',
    bedroomsTotal: 2,
    roomType: 'private_room',
    monthlyRentTotal: '800000',
    roommateContribution: '400000',
    utilitiesIncluded: true,
    depositAmount: '400000',
    furnished: 'semi_furnished',
    landlordPermission: 'confirmed',
    genderPreference: 'any',
    houseRulesText: 'No loud music after ten; we share cleaning.',
    sharedFacilitiesText: 'Kitchen, living room, washing stand.',
    ...overrides,
  };
}

let offeringPostId = '';
let rejectedPostId = '';
let seekingPostId = '';
let photoIds = [];

console.log('── 1. creation — validation first, then the draft ──');
{
  const bad = await poster('POST', '/roommate/posts', offeringPayload({ title: 'short' }));
  check('create refuses a too-short title (400 VALIDATION)', bad.status === 400 && bad.body.error?.code === 'VALIDATION');

  const badDesc = await poster('POST', '/roommate/posts', offeringPayload({ descriptionText: 'too short' }));
  check('create refuses a too-short description (400)', badDesc.status === 400);

  const badMoney = await poster('POST', '/roommate/posts', offeringPayload({ monthlyRentTotal: '8oo000' }));
  check('create refuses non-numeric money (400)', badMoney.status === 400);

  const contradiction = await poster('POST', '/roommate/posts', offeringPayload({ roommateContribution: '900000' }));
  check('create refuses contribution above the total rent (400)', contradiction.status === 400);

  const mixedType = await poster('POST', '/roommate/posts', { ...offeringPayload(), postType: 'seeking_room' });
  check('create refuses accommodation facts on a seeking post (400)', mixedType.status === 400);

  const badArea = await poster('POST', '/roommate/posts', offeringPayload({ neighbourhoodId: 'nbhd-does-not-exist' }));
  check('create refuses an unknown area (404 NEIGHBOURHOOD_NOT_FOUND)', badArea.status === 404 && badArea.body.error?.code === 'NEIGHBOURHOOD_NOT_FOUND');

  const asStaff = await fooC('POST', '/roommate/posts', offeringPayload());
  check('staff (field officer) cannot create a post (403)', asStaff.status === 403);
  const asAdmin = await adminC('POST', '/roommate/posts', offeringPayload());
  check('admin cannot create a post (403) — staff write no peer adverts', asAdmin.status === 403);
  const anonymous = await anon('POST', '/roommate/posts', offeringPayload());
  check('anonymous creation is refused (401)', anonymous.status === 401);

  const created = await poster('POST', '/roommate/posts', offeringPayload());
  check('offering draft created (201)', created.status === 201, JSON.stringify(created.body));
  offeringPostId = created.body?.id ?? '';

  const mine = await poster('GET', '/roommate/posts/mine', undefined, { expect: 200 });
  const draft = mine.body.posts?.find((p) => p.id === offeringPostId);
  check('draft is visible to its owner with state=draft', draft?.state === 'draft');

  const strangerView = await anon('GET', `/roommate/posts/${offeringPostId}`);
  check('an unpublished draft is a 404 to a stranger (no existence leak)', strangerView.status === 404);

  const inFeed = await anon('GET', '/roommate/posts?postType=offering_room', undefined, { expect: 200 });
  check('the draft is NOT in the public discovery feed', !inFeed.body.results?.some((p) => p.id === offeringPostId));
}

console.log('── 2. photographs — the five-picture minimum and its gate ──');
{
  const pngBuf = await pngBytes(3);

  const beforeSubmit = await poster('POST', `/roommate/posts/${offeringPostId}/submit`);
  check('submission without photographs is refused (422 ROOMMATE_PHOTOS_REQUIRED)',
    beforeSubmit.status === 422 && beforeSubmit.body.error?.code === 'ROOMMATE_PHOTOS_REQUIRED',
    JSON.stringify(beforeSubmit.body?.error?.code));

  for (let i = 0; i < 5; i++) {
    const bytes = await pngBytes(i * 7);
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: 'image/png' }), `photo-${i}.png`);
    const up = await poster('POST', `/roommate/posts/${offeringPostId}/photos`, form);
    if (up.status !== 201) {
      check(`photograph ${i + 1}/5 uploads (201)`, false, JSON.stringify(up.body).slice(0, 160));
      break;
    }
    photoIds.push(up.body.mediaAssetId);
    if (i === 4) check('five photographs upload through the real pipeline (201)', true);
  }

  const bogus = await poster('POST', `/roommate/posts/${offeringPostId}/photos`, (() => {
    const f = new FormData();
    f.append('file', new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: 'image/png' }), 'not.png');
    return f;
  })());
  check('a renamed non-image is refused by magic-byte sniffing (415)', bogus.status === 415);

  const otherPhotos = await seeker('POST', `/roommate/posts/${offeringPostId}/photos`, (() => {
    // Valid PNG bytes: the pipeline validates CONTENT before ownership, so
    // garbage would get a 415 and never reach the ownership check.
    const f = new FormData();
    f.append('file', new Blob([new Uint8Array(pngBuf)], { type: 'image/png' }), 'x.png');
    return f;
  })());
  check("a non-owner cannot attach photographs to someone's post (403)", otherPhotos.status === 403);

  const detail = await poster('GET', `/roommate/posts/${offeringPostId}`, undefined, { expect: 200 });
  check('the owner sees the five photographs on the draft', detail.body.post?.photos?.length === 5,
    `count=${detail.body.post?.photos?.length}`);
}

console.log('── 3. review — the approval-before-publication gate ──');
{
  const asSeeker = await seeker('POST', `/roommate/posts/${offeringPostId}/submit`);
  check("a non-owner cannot submit someone's post (403)", asSeeker.status === 403);

  const submitted = await poster('POST', `/roommate/posts/${offeringPostId}/submit`);
  check('the owner submits with the full photo set (pending_review)', submitted.status === 200 && submitted.body.state === 'pending_review');

  const decideAsFoo = await fooC('POST', `/admin/roommate/${offeringPostId}/decision`, { decision: 'approve' });
  check('a field officer cannot moderate (403)', decideAsFoo.status === 403);

  const queue = await adminC('GET', '/admin/roommate/queue', undefined, { expect: 200 });
  check('the admin queue lists the submitted post', queue.body.pending?.some((p) => p.id === offeringPostId));
  const queueAsFoo = await fooC('GET', '/admin/roommate/queue');
  check('the queue is admin-only (403 for field officers)', queueAsFoo.status === 403);

  const rejectNoNote = await adminC('POST', `/admin/roommate/${offeringPostId}/decision`, { decision: 'reject' });
  check('refusing without a note is refused (400)', rejectNoNote.status === 400);

  // Rejection path on a THROWAWAY post so the main offering post can flow
  // through to publication.
  const tmp = await poster('POST', '/roommate/posts', offeringPayload({ title: `Reject path ${RUN}` }));
  for (let i = 0; i < 5; i++) {
    const form = new FormData();
    form.append('file', new Blob([await pngBytes(i * 11)], { type: 'image/png' }), `rp${i}.png`);
    await poster('POST', `/roommate/posts/${tmp.body.id}/photos`, form);
  }
  await poster('POST', `/roommate/posts/${tmp.body.id}/submit`);
  const rejected = await adminC('POST', `/admin/roommate/${tmp.body.id}/decision`, {
    decision: 'reject',
    note: 'Photographs do not show the outside of the house.',
  });
  check('reject with a note → rejected', rejected.status === 200 && rejected.body.state === 'rejected');
  rejectedPostId = tmp.body.id;
  const ownerSees = await poster('GET', `/roommate/posts/${rejectedPostId}`, undefined, { expect: 200 });
  check('the rejected post shows its review note to the owner', ownerSees.body.post?.reviewNote?.includes('outside of the house') === true);
  const strangerSees = await anon('GET', `/roommate/posts/${rejectedPostId}`);
  check('the rejected post stays a 404 to strangers', strangerSees.status === 404);

  const approved = await adminC('POST', `/admin/roommate/${offeringPostId}/decision`, { decision: 'approve' });
  check('approve → published', approved.status === 200 && approved.body.state === 'published');

  const pub = await anon('GET', `/roommate/posts/${offeringPostId}`, undefined, { expect: 200 });
  check('the published post is publicly readable', pub.body.post?.state === 'published');

  const feed = await anon('GET', '/roommate/posts', undefined, { expect: 200 });
  check('the published post is in the discovery feed', feed.body.results?.some((p) => p.id === offeringPostId));

  const anonPhoto = await fetch(`${API}/media/${photoIds[0]}`);
  check('a photograph on a PUBLISHED post is publicly readable (media route 200)', anonPhoto.status === 200);
}

console.log('── 4. discovery — filters that only narrow ──');
{
  const byType = await anon('GET', '/roommate/posts?postType=offering_room', undefined, { expect: 200 });
  check('postType filter returns the offering post', byType.body.results?.some((p) => p.id === offeringPostId));
  const wrongType = await anon('GET', '/roommate/posts?postType=seeking_room', undefined, { expect: 200 });
  check('postType filter hides it from the other list', !wrongType.body.results?.some((p) => p.id === offeringPostId));

  const byGender = await anon('GET', '/roommate/posts?genderPreference=female', undefined, { expect: 200 });
  check("a female-preference filter still matches an 'any' post (welcome means welcome)", byGender.body.results?.some((p) => p.id === offeringPostId));

  const byBudget = await anon('GET', '/roommate/posts?maxContribution=500000', undefined, { expect: 200 });
  check('maxContribution matches at the asked contribution', byBudget.body.results?.some((p) => p.id === offeringPostId));
  const belowBudget = await anon('GET', '/roommate/posts?maxContribution=100000', undefined, { expect: 200 });
  check('maxContribution excludes above it', !belowBudget.body.results?.some((p) => p.id === offeringPostId));

  const byArea = await anon('GET', `/roommate/posts?neighbourhoodId=${globalThis.AREA_ID}`, undefined, { expect: 200 });
  check('area filter matches', byArea.body.results?.some((p) => p.id === offeringPostId));

  const search = await anon('GET', `/roommate/posts?q=${encodeURIComponent('market')}`, undefined, { expect: 200 });
  check('free text covers landmark', search.body.results?.some((p) => p.id === offeringPostId));
}

console.log('── 5. seeking posts — the second use case ──');
{
  const mixed = await seeker('POST', '/roommate/posts', {
    postType: 'seeking_room',
    neighbourhoodId: globalThis.AREA_ID,
    landmarkText: 'Anywhere near the university',
    title: 'Looking for a room to share',
    descriptionText: 'Final-year student looking for a shared room or a place to share with one person from March.',
    bedroomsTotal: 3,
    genderPreference: 'any',
  });
  check('a seeking post refuses accommodation facts (400)', mixed.status === 400);

  const created = await seeker('POST', '/roommate/posts', {
    postType: 'seeking_room',
    neighbourhoodId: globalThis.AREA_ID,
    landmarkText: 'Anywhere near the university',
    title: 'Looking for a room to share',
    descriptionText: 'Final-year student looking for a shared room or a place to share with one person from March.',
    budgetMax: '350000',
    desiredMoveInDate: new Date(Date.now() + 21 * 86400000).toISOString(),
    genderPreference: 'female',
  });
  check('seeking post created (201)', created.status === 201);
  seekingPostId = created.body?.id ?? '';

  const submitted = await seeker('POST', `/roommate/posts/${seekingPostId}/submit`);
  check('a seeking post submits WITHOUT the photo minimum (it has no house)', submitted.status === 200 && submitted.body.state === 'pending_review');

  const approved = await adminC('POST', `/admin/roommate/${seekingPostId}/decision`, { decision: 'approve' });
  check('admin approves the seeking post → published', approved.status === 200 && approved.body.state === 'published');

  const seekingFeed = await anon('GET', '/roommate/posts?postType=seeking_room', undefined, { expect: 200 });
  check('the seeking post is discoverable under its own type', seekingFeed.body.results?.some((p) => p.id === seekingPostId));
}

console.log('── 6. interest — the one-per-person enquiry ──');
{
  const anonymous = await anon('POST', `/roommate/posts/${offeringPostId}/interest`, { message: 'I would like to join this arrangement please.' });
  check('anonymous interest is refused (401)', anonymous.status === 401);

  const asFoo = await fooC('POST', `/roommate/posts/${offeringPostId}/interest`, { message: 'Staff members cannot enquire.' });
  check('staff cannot express interest (403)', asFoo.status === 403);

  const selfInterest = await poster('POST', `/roommate/posts/${offeringPostId}/interest`, { message: 'Trying to enquire on my own post.' });
  check('the owner cannot express interest in their own post (400)', selfInterest.status === 400);

  const tooShort = await seeker('POST', `/roommate/posts/${offeringPostId}/interest`, { message: 'hi' });
  check('a too-short message is refused (400)', tooShort.status === 400);

  const expressed = await seeker('POST', `/roommate/posts/${offeringPostId}/interest`, {
    message: 'I am a quiet final-year student; could I visit this weekend?',
  });
  check('interest expressed (201 open)', expressed.status === 201 && expressed.body.state === 'open');

  const duplicate = await seeker('POST', `/roommate/posts/${offeringPostId}/interest`, { message: 'Second attempt should not mint a row.' });
  check('a duplicate enquiry is a 409, not a second row', duplicate.status === 409);

  const detail = await seeker('GET', `/roommate/posts/${offeringPostId}`, undefined, { expect: 200 });
  check('the enquirer sees their own interest state on the post', detail.body.viewer?.myInterest?.state === 'open');
  check('the enquirer cannot re-express while open (canExpressInterest=false)', detail.body.viewer?.canExpressInterest === false);

  const received = await poster('GET', '/roommate/interests/mine', undefined, { expect: 200 });
  const row = received.body.received?.find((r) => r.postId === offeringPostId);
  check('the owner receives the enquiry', !!row);
  check('the owner sees the enquirer display name only', !!row?.interestedPartyName);
  check('no phone number crosses with the enquiry', !JSON.stringify(received.body).includes('+256700100211'));

  const withdraw = await seeker('DELETE', `/roommate/posts/${offeringPostId}/interest`);
  check('the enquirer withdraws', withdraw.status === 200 && withdraw.body.state === 'withdrawn');
  const again = await seeker('POST', `/roommate/posts/${offeringPostId}/interest`, {
    message: 'Sorry, withdrew by mistake - still interested if the room is free.',
  });
  check('re-expressing re-opens the SAME record (no spam rows)', again.status === 201 && again.body.state === 'open');
  const ledgerAgain = await poster('GET', '/roommate/interests/mine', undefined, { expect: 200 });
  const rowsForPost = ledgerAgain.body.received?.filter((r) => r.postId === offeringPostId) ?? [];
  check('still exactly one enquiry row for that person', rowsForPost.length === 1);

  const reply = await poster('POST', `/roommate/interests/${rowsForPost[0].id}/reply`, {
    reply: 'Yes - Saturday at eleven works. Ask for me at the gate.',
  });
  check('the owner replies to the enquiry', reply.status === 200 && !!reply.body.repliedAt);

  const seekerLedger = await seeker('GET', '/roommate/interests/mine', undefined, { expect: 200 });
  const mine = seekerLedger.body.expressed?.find((r) => r.postId === offeringPostId);
  check('the enquirer reads the reply in their own ledger', mine?.ownerReply?.includes('Saturday') === true);
  check('the owner reply carries no owner contact details either', !JSON.stringify(seekerLedger.body).includes('+256700100210'));

  const closed = await poster('POST', `/roommate/interests/${rowsForPost[0].id}/close`);
  check('the owner closes the enquiry', closed.status === 200 && closed.body.state === 'closed_by_owner');
  const closedRefusal = await poster('POST', `/roommate/interests/${rowsForPost[0].id}/reply`, { reply: 'Replying to a closed enquiry.' });
  check('replying to a closed enquiry is refused (409)', closedRefusal.status === 409);

  const someoneElses = await seeker('POST', `/roommate/interests/${rowsForPost[0].id}/close`);
  check("a non-owner cannot close someone else's enquiry (403)", someoneElses.status === 403);
}

console.log('── 7. ownership & lifecycle discipline ──');
{
  const editOthers = await seeker('PATCH', `/roommate/posts/${offeringPostId}`, offeringPayload({ title: 'Hijacked title' }));
  check("editing another user's post is refused (403 NOT_YOUR_ROOMMATE_POST)", editOthers.status === 403 && editOthers.body.error?.code === 'NOT_YOUR_ROOMMATE_POST');
  const deleteOthers = await seeker('DELETE', `/roommate/posts/${offeringPostId}`);
  check("deleting another user's post is refused (403)", deleteOthers.status === 403);
  const closeOthers = await seeker('POST', `/roommate/posts/${offeringPostId}/close`);
  check("closing another user's post is refused (403)", closeOthers.status === 403);
  const deleteOthersPhoto = await seeker('DELETE', `/roommate/posts/${offeringPostId}/photos`, { mediaAssetId: photoIds[0] });
  check("removing photographs from another user's post is refused (403)", deleteOthersPhoto.status === 403);

  const editPublished = await poster('PATCH', `/roommate/posts/${offeringPostId}`, offeringPayload({ title: 'Edited while live' }));
  check('editing a PUBLISHED post sends it back to review (never quietly swapped)', editPublished.status === 200 && editPublished.body.state === 'pending_review');

  const feedDuringReview = await anon('GET', '/roommate/posts', undefined, { expect: 200 });
  check('the edited post leaves discovery while it re-reviews', !feedDuringReview.body.results?.some((p) => p.id === offeringPostId));
  const anonPhotoDuringReview = await fetch(`${API}/media/${photoIds[0]}`);
  check('its photographs lose public readability too', anonPhotoDuringReview.status !== 200);

  const reapproved = await adminC('POST', `/admin/roommate/${offeringPostId}/decision`, { decision: 'approve' });
  check('the admin re-approves the edited post', reapproved.status === 200 && reapproved.body.state === 'published');

  const deleteRejected = await poster('DELETE', `/roommate/posts/${rejectedPostId}`);
  check('a rejected post can be deleted by its owner (photos and bytes with it)', deleteRejected.status === 200 && deleteRejected.body.removedPhotoCount === 5);

  const deletePublished = await poster('DELETE', `/roommate/posts/${offeringPostId}`);
  check('deleting a LIVE post directly is refused (close first)', deletePublished.status === 409);
  const closed = await poster('POST', `/roommate/posts/${offeringPostId}/close`);
  check('the owner closes their published post', closed.status === 200 && closed.body.state === 'closed');
  const closedStranger = await anon('GET', `/roommate/posts/${offeringPostId}`);
  check('the closed post is a 404 to strangers', closedStranger.status === 404);
  const anonPhotoClosed = await fetch(`${API}/media/${photoIds[0]}`);
  check('closed-post photographs lose public readability', anonPhotoClosed.status !== 200);
  const deleteClosed = await poster('DELETE', `/roommate/posts/${offeringPostId}`);
  check('the closed post deletes with its five photographs', deleteClosed.status === 200 && deleteClosed.body.removedPhotoCount === 5);
}

console.log('── 8. reports & the moderation tail ──');
{
  // A fresh published post to report on.
  const created = await listerC('POST', '/roommate/posts', offeringPayload({
    title: `Landlord-offered shared room ${RUN}`,
    landmarkText: 'Behind the school, blue gate',
    monthlyRentTotal: '600000',
    roommateContribution: '300000',
  }));
  const postId = created.body.id;
  for (let i = 0; i < 5; i++) {
    const form = new FormData();
    form.append('file', new Blob([await pngBytes(i * 3)], { type: 'image/png' }), `p${i}.png`);
    const up = await listerC('POST', `/roommate/posts/${postId}/photos`, form);
    if (up.status !== 201) break;
  }
  await listerC('POST', `/roommate/posts/${postId}/submit`);
  const pub = await adminC('POST', `/admin/roommate/${postId}/decision`, { decision: 'approve' });
  check('a LANDLORD (lister) creates and publishes a post — the intended landlord path', pub.status === 200 && pub.body.state === 'published');

  const selfReport = await listerC('POST', `/roommate/posts/${postId}/report`, { reason: 'other', details: 'reporting my own post' });
  check('reporting your own post is refused (400)', selfReport.status === 400);

  const reported = await seeker('POST', `/roommate/posts/${postId}/report`, {
    reason: 'already_rented',
    details: 'A neighbour says this room was let last month.',
  });
  check('a suspicious post can be reported (201)', reported.status === 201);
  const duplicateReport = await seeker('POST', `/roommate/posts/${postId}/report`, { reason: 'other' });
  check('a duplicate report is a 409', duplicateReport.status === 409);
  const badReason = await seeker('POST', `/roommate/posts/${postId}/report`, { reason: 'because' });
  check('an unknown reason is refused (400)', badReason.status === 400);

  const reports = await adminC('GET', '/admin/roommate/reports', undefined, { expect: 200 });
  const report = reports.body.reports?.find((x) => x.postId === postId);
  check('the report lands in the admin queue with its reason', report?.reason === 'already_rented');

  const resolved = await adminC('POST', `/admin/roommate/reports/${report.id}`, { resolution: 'actioned' });
  check('the admin resolves the report (actioned)', resolved.status === 200 && resolved.body.state === 'actioned');
  const reResolve = await adminC('POST', `/admin/roommate/reports/${report.id}`, { resolution: 'dismiss' });
  check('re-resolving a handled report is refused (409)', reResolve.status === 409);

  const removed = await adminC('POST', `/admin/roommate/${postId}/decision`, {
    decision: 'remove',
    note: 'Confirmed with the area officer: the room was already let.',
  });
  check('the admin removes the live post (with the note on record)', removed.status === 200 && removed.body.state === 'removed');
  const removedStranger = await anon('GET', `/roommate/posts/${postId}`);
  check('the removed post is a 404 to strangers', removedStranger.status === 404);

  const removeNoNote = await adminC('POST', `/admin/roommate/${seekingPostId}/decision`, { decision: 'remove' });
  check('removing a live post WITHOUT a note is refused (400)', removeNoNote.status === 400 && removeNoNote.body.error?.code === 'VALIDATION');
}

console.log('── 9. audit trail — the decisions are on the record ──');
{
  const audit = await adminC('GET', '/admin/audit', undefined, { expect: 200 });
  const events = audit.body.events ?? audit.body ?? [];
  const types = new Set(events.map((e) => e.eventType ?? e.type));
  for (const expected of [
    'roommate_post_created',
    'roommate_post_submitted',
    'roommate_post_published',
    'roommate_post_rejected',
    'roommate_post_closed',
    'roommate_post_removed',
    'roommate_interest_expressed',
    'roommate_interest_withdrawn',
    'roommate_interest_replied',
    'roommate_interest_closed',
    'roommate_post_reported',
    'roommate_photo_uploaded',
  ]) {
    check(`audit carries ${expected}`, types.has(expected));
  }
}

console.log('── 10. persistence — the database itself holds what the API said ──');
{
  const { PrismaClient } = await import('@prisma/client');
  const db = new PrismaClient({ datasourceUrl: RIG_URL });
  try {
    const seekingRow = await db.roommatePost.findUnique({ where: { id: seekingPostId } });
    check('the seeking post row persists with state published', seekingRow?.state === 'published');
    check('the seeking row carries its type and budget', seekingRow?.postType === 'seeking_room' && seekingRow?.budgetMax === 350000n);

    const photos = await db.roommatePostPhoto.count({ where: { postId: seekingPostId } });
    check('the photo table holds no rows for the seeking post (none were uploaded)', photos === 0);

    const deletedPhotos = await db.mediaAsset.findMany({
      where: { id: { in: photoIds } },
    });
    check('deleting the offering post deleted its media asset rows', deletedPhotos.length === 0);

    const auditRows = await db.auditEvent.count({ where: { eventType: { startsWith: 'roommate_' } } });
    check('roommate audit events are real rows in audit_event', auditRows > 15, `count=${auditRows}`);

    const interests = await db.roommateInterest.findMany({ where: { postId: seekingPostId } });
    check('the seeking post has no leftover interest rows', interests.length === 0);
  } finally {
    await db.$disconnect();
  }
}

console.log(`\n${passed}/${passed + failed} checks passed${failed === 0 ? ' — ALL PASS' : ` — ${failed} FAILED`}`);
process.exit(failed === 0 ? 0 : 1);

