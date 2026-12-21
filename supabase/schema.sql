-- Run this in Supabase SQL Editor if using SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
-- (If using DATABASE_URL directly, LawnBALANCE creates this table automatically.)

CREATE TABLE IF NOT EXISTS public.query_logs (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  inputs JSONB NOT NULL,
  data_pulled JSONB NOT NULL,
  outputs JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_query_logs_created_at ON public.query_logs (created_at DESC);
