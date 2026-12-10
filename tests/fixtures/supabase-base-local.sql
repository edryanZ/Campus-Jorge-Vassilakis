-- DADO FICTÍCIO PARA TESTE. Executar somente em banco localhost descartável.
-- Pré-requisitos: auth.users, auth.uid(), storage.objects, anon e authenticated.
-- Estruturas mínimas para inspecionar as seis migrations incrementais do CJV.
-- Não contém dados, RPCs históricas, gatilhos históricos nem permissões de produção.
BEGIN;

CREATE TABLE public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id),
  role text NOT NULL,
  active boolean NOT NULL DEFAULT false,
  display_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.audits (
  id text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES auth.users(id),
  environment_id text NOT NULL,
  status text NOT NULL,
  private_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  public_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_mutation_id text,
  server_revision bigint NOT NULL DEFAULT 0,
  sync_complete boolean NOT NULL DEFAULT false,
  evidence_expected_count integer NOT NULL DEFAULT 0,
  evidence_confirmed_count integer NOT NULL DEFAULT 0
);

CREATE TABLE public.audit_revisions (
  audit_id text NOT NULL REFERENCES public.audits(id)
);

CREATE TABLE public.audit_evidence (
  id text PRIMARY KEY,
  audit_id text NOT NULL REFERENCES public.audits(id),
  owner_id uuid NOT NULL REFERENCES auth.users(id),
  content_sha256 text
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profiles, public.audits, public.audit_revisions, public.audit_evidence
  FROM PUBLIC, anon, authenticated;

-- A migration 20261028 altera esta policy histórica. O fixture parte de negação total.
CREATE POLICY audit_evidence_insert_owner ON public.audit_evidence
  FOR INSERT TO authenticated WITH CHECK (false);

COMMIT;
