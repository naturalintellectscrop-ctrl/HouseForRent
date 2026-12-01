-- Roommate posts (Need a Roommate feature, 2026-11-12): peer-to-peer
-- shared-housing posts, enquiries, post photography and suspicious-post
-- reports.
--
-- PURELY ADDITIVE: seven new enum types + four new tables + their indexes.
-- Every FOREIGN KEY constraint below references the NEW tables or adds a
-- reference FROM a new table INTO an existing one; no existing table, column,
-- index or constraint is touched; no business data is read or rewritten.
-- Deleting an asset/post cascades only within the new tables (roommate_post_photo).
--
-- Money columns on roommate_post (monthly_rent_total, roommate_contribution,
-- deposit_amount, budget_max) are BIGINT shillings, poster-supplied
-- INFORMATION ONLY - no money rails touch these tables.
--
-- STATUS: DRAFT - NOT APPLIED TO PRODUCTION. Apply through the rails in
--   scripts/apply-migration.mjs after owner review:
--   TARGET_DATABASE_URL='…' ALLOW_PROD_MIGRATION=yes \
--   node scripts/apply-migration.mjs prisma/migrations/20261112120000_roommate_posts/migration.sql
--
-- Generated with `prisma migrate diff` from the pre-change schema (git
-- 4055771) to the current prisma/schema.prisma; verified purely additive.

-- CreateEnum
CREATE TYPE "RoommatePostType" AS ENUM ('offering_room', 'seeking_room');

-- CreateEnum
CREATE TYPE "RoommatePostState" AS ENUM ('draft', 'pending_review', 'published', 'rejected', 'closed', 'removed');

-- CreateEnum
CREATE TYPE "RoomSharingType" AS ENUM ('private_room', 'shared_room');

-- CreateEnum
CREATE TYPE "RoommateGenderPreference" AS ENUM ('any', 'female', 'male');

-- CreateEnum
CREATE TYPE "RoommateOccupantGender" AS ENUM ('male', 'female', 'prefer_not_say');

-- CreateEnum
CREATE TYPE "RoommateLandlordPermission" AS ENUM ('confirmed', 'not_confirmed');

-- CreateEnum
CREATE TYPE "RoommateInterestState" AS ENUM ('open', 'withdrawn', 'closed_by_owner');

-- CreateEnum
CREATE TYPE "RoommateReportReason" AS ENUM ('scam_or_fraud', 'offensive_content', 'inaccurate_information', 'already_rented', 'other');

-- CreateEnum
CREATE TYPE "RoommateReportState" AS ENUM ('open', 'dismissed', 'actioned');

-- CreateTable
CREATE TABLE "roommate_post" (
    "id" TEXT NOT NULL,
    "poster_party_id" TEXT NOT NULL,
    "post_type" "RoommatePostType" NOT NULL,
    "state" "RoommatePostState" NOT NULL DEFAULT 'draft',
    "neighbourhood_id" TEXT NOT NULL,
    "landmark_text" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description_text" TEXT NOT NULL,
    "house_rules_text" TEXT,
    "shared_facilities_text" TEXT,
    "bedrooms_total" INTEGER,
    "room_type" "RoomSharingType",
    "monthly_rent_total" BIGINT,
    "roommate_contribution" BIGINT,
    "utilities_included" BOOLEAN,
    "deposit_amount" BIGINT,
    "furnished" "FurnishedState",
    "bills_note" TEXT,
    "occupant_gender" "RoommateOccupantGender",
    "occupant_age" INTEGER,
    "gender_preference" "RoommateGenderPreference" NOT NULL,
    "age_min_preferred" INTEGER,
    "age_max_preferred" INTEGER,
    "available_from" TIMESTAMP(3),
    "min_stay_months" INTEGER,
    "max_stay_months" INTEGER,
    "budget_max" BIGINT,
    "desired_move_in_date" TIMESTAMP(3),
    "smokingOk" BOOLEAN,
    "petsOk" BOOLEAN,
    "couples_ok" BOOLEAN,
    "landlord_permission" "RoommateLandlordPermission",
    "submitted_at" TIMESTAMP(3),
    "published_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),
    "reviewed_by_party_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roommate_post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roommate_post_photo" (
    "id" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "media_asset_id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roommate_post_photo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roommate_interest" (
    "id" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "interested_party_id" TEXT NOT NULL,
    "state" "RoommateInterestState" NOT NULL DEFAULT 'open',
    "message" TEXT NOT NULL,
    "owner_reply" TEXT,
    "replied_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roommate_interest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roommate_post_report" (
    "id" TEXT NOT NULL,
    "post_id" TEXT NOT NULL,
    "reporter_party_id" TEXT NOT NULL,
    "reason" "RoommateReportReason" NOT NULL,
    "details" TEXT,
    "state" "RoommateReportState" NOT NULL DEFAULT 'open',
    "reviewed_by_party_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roommate_post_report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "roommate_post_state_post_type_idx" ON "roommate_post"("state", "post_type");

-- CreateIndex
CREATE INDEX "roommate_post_state_published_at_idx" ON "roommate_post"("state", "published_at");

-- CreateIndex
CREATE INDEX "roommate_post_poster_party_id_idx" ON "roommate_post"("poster_party_id");

-- CreateIndex
CREATE INDEX "roommate_post_neighbourhood_id_idx" ON "roommate_post"("neighbourhood_id");

-- CreateIndex
CREATE UNIQUE INDEX "roommate_post_photo_media_asset_id_key" ON "roommate_post_photo"("media_asset_id");

-- CreateIndex
CREATE INDEX "roommate_post_photo_post_id_sort_order_idx" ON "roommate_post_photo"("post_id", "sort_order");

-- CreateIndex
CREATE INDEX "roommate_interest_interested_party_id_idx" ON "roommate_interest"("interested_party_id");

-- CreateIndex
CREATE UNIQUE INDEX "roommate_interest_post_id_interested_party_id_key" ON "roommate_interest"("post_id", "interested_party_id");

-- CreateIndex
CREATE INDEX "roommate_post_report_state_idx" ON "roommate_post_report"("state");

-- CreateIndex
CREATE UNIQUE INDEX "roommate_post_report_post_id_reporter_party_id_key" ON "roommate_post_report"("post_id", "reporter_party_id");

-- AddForeignKey
ALTER TABLE "roommate_post" ADD CONSTRAINT "roommate_post_poster_party_id_fkey" FOREIGN KEY ("poster_party_id") REFERENCES "party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_post" ADD CONSTRAINT "roommate_post_neighbourhood_id_fkey" FOREIGN KEY ("neighbourhood_id") REFERENCES "neighbourhood"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_post" ADD CONSTRAINT "roommate_post_reviewed_by_party_id_fkey" FOREIGN KEY ("reviewed_by_party_id") REFERENCES "party"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_post_photo" ADD CONSTRAINT "roommate_post_photo_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "roommate_post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_post_photo" ADD CONSTRAINT "roommate_post_photo_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_interest" ADD CONSTRAINT "roommate_interest_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "roommate_post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_interest" ADD CONSTRAINT "roommate_interest_interested_party_id_fkey" FOREIGN KEY ("interested_party_id") REFERENCES "party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_post_report" ADD CONSTRAINT "roommate_post_report_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "roommate_post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_post_report" ADD CONSTRAINT "roommate_post_report_reporter_party_id_fkey" FOREIGN KEY ("reporter_party_id") REFERENCES "party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roommate_post_report" ADD CONSTRAINT "roommate_post_report_reviewed_by_party_id_fkey" FOREIGN KEY ("reviewed_by_party_id") REFERENCES "party"("id") ON DELETE SET NULL ON UPDATE CASCADE;

