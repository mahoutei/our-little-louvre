CREATE TABLE "GalleryRoom" (
  "index" INTEGER PRIMARY KEY CHECK ("index" BETWEEN -5 AND 23),
  "name" TEXT NOT NULL CHECK (length(trim("name")) BETWEEN 1 AND 40),
  "theme" INTEGER NOT NULL CHECK ("theme" BETWEEN -5 AND 23)
);
ALTER TABLE "GalleryRoom" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "GalleryRoom" FROM anon, authenticated, PUBLIC;
