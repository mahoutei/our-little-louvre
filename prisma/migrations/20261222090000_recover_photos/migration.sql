BEGIN;
ALTER TABLE "DiscardedUpload" ADD COLUMN "cleanedAt" TIMESTAMP(3), ADD COLUMN "attemptedAt" TIMESTAMP(3);
CREATE TABLE "RemovedPhoto" (
  "id" TEXT PRIMARY KEY,
  "originalId" TEXT NOT NULL,
  "origin" "Origin" NOT NULL,
  "title" TEXT NOT NULL,
  "caption" TEXT NOT NULL,
  "alt" TEXT NOT NULL,
  "dateLabel" TEXT,
  "imagePath" TEXT NOT NULL,
  "thumbPath" TEXT NOT NULL,
  "width" INTEGER,
  "height" INTEGER,
  "published" BOOLEAN NOT NULL,
  "sortOrder" INTEGER NOT NULL,
  "alleyIndex" INTEGER,
  "slotIndex" INTEGER,
  "authorId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "RemovedPhoto_expiresAt_idx" ON "RemovedPhoto"("expiresAt");
ALTER TABLE "RemovedPhoto" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "RemovedPhoto" FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "RemovedPhoto" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "RemovedPhoto" FROM authenticated;
  END IF;
END;
$$;
COMMIT;
