CREATE TABLE IF NOT EXISTS public.thinkbuddy_v6_rooms (
  code text PRIMARY KEY CHECK (code ~ '^[A-F0-9]{8}$'),
  expires_at bigint NOT NULL,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  state jsonb NOT NULL
);

ALTER TABLE public.thinkbuddy_v6_rooms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.thinkbuddy_v6_rooms FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.thinkbuddy_v6_rooms TO service_role;
