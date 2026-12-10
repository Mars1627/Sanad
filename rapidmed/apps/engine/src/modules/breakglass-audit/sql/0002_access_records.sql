-- Tamper-evident, append-only break-glass and consent access audit log (ADR-006, QAS-5).
-- Owner: Marwan (Feature 2).

CREATE TABLE IF NOT EXISTS audit.access_record (
  seq bigint PRIMARY KEY,
  at timestamptz NOT NULL,
  written_at timestamptz NOT NULL DEFAULT now(),
  user_id text NOT NULL,
  ambulance_id text,
  incident_id uuid NOT NULL,
  patient_ref text NOT NULL,
  access text NOT NULL CHECK (access IN ('consent', 'break_glass')),
  reason text,
  offline boolean NOT NULL DEFAULT false,
  flagged_for_review boolean NOT NULL DEFAULT false,
  prev_hash text NOT NULL,
  hash text NOT NULL UNIQUE,
  CHECK (access <> 'break_glass' OR (reason IS NOT NULL AND length(trim(reason)) > 0))
);

CREATE INDEX IF NOT EXISTS access_record_at ON audit.access_record (at DESC);

-- Triggers refuse UPDATE, DELETE, and TRUNCATE even for the database owner (M3 Section 4 design note).
CREATE OR REPLACE FUNCTION audit.refuse_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit.access_record is append-only; % is not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS access_record_no_update_delete ON audit.access_record;
CREATE TRIGGER access_record_no_update_delete
  BEFORE UPDATE OR DELETE ON audit.access_record
  FOR EACH ROW EXECUTE FUNCTION audit.refuse_change();

DROP TRIGGER IF EXISTS access_record_no_truncate ON audit.access_record;
CREATE TRIGGER access_record_no_truncate
  BEFORE TRUNCATE ON audit.access_record
  FOR EACH STATEMENT EXECUTE FUNCTION audit.refuse_change();
