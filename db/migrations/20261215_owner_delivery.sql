-- Only a trusted operator may provision a grant. No bearer credentials or text are stored here.
CREATE TABLE IF NOT EXISTS public.owner_delivery_grants (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  video_id text NOT NULL CHECK (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  body_hash text NOT NULL CHECK (body_hash ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
  claimed_at timestamptz,
  published_hash text,
  CHECK (expires_at > issued_at AND expires_at <= issued_at + interval '10 minutes')
);
REVOKE ALL ON public.owner_delivery_grants FROM PUBLIC;
CREATE INDEX IF NOT EXISTS owner_delivery_video_idx ON public.owner_delivery_grants(video_id);
