BEGIN;

CREATE TYPE "AtriumFrameStyle" AS ENUM ('bronze', 'limestone');

CREATE TABLE "AtriumFrame" (
    "slotIndex" INTEGER NOT NULL,
    "style" "AtriumFrameStyle",
    CONSTRAINT "AtriumFrame_pkey" PRIMARY KEY ("slotIndex"),
    CONSTRAINT "AtriumFrame_slotIndex_check" CHECK ("slotIndex" BETWEEN 0 AND 5)
);

ALTER TABLE "AtriumFrame" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "AtriumFrame" FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE "AtriumFrame" FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE "AtriumFrame" FROM authenticated;
    END IF;
END;
$$;

COMMIT;
