-- Additive storage only. Published snapshots and historical Blob objects are untouched.
CREATE TABLE IF NOT EXISTS public.subtitle_artifacts (
  path TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  body_hash TEXT NOT NULL CHECK (body_hash ~ '^[0-9a-f]{64}$'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(body::jsonb) = 'object')
);
REVOKE ALL ON public.subtitle_artifacts FROM PUBLIC;

