-- Vitals ingest tables (owner: Omar). SAD Table 8: incident, vitals_entry.
-- Only this module reads or writes the ingest schema (SAD Section 3.5).

-- One row per crew member per tablet: ack_seq is the highest entry number stored
-- with no gap before it. Numbering per tablet AND per crew member means one person
-- who signs out while offline never holds back anyone else's entries (R-11).
CREATE TABLE ingest.device_stream (
  device_id  uuid        NOT NULL,
  user_id    uuid        NOT NULL,
  ack_seq    bigint      NOT NULL CHECK (ack_seq >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (device_id, user_id)
);

-- One row per case. The tablet makes the incident_id when the case opens.
CREATE TABLE ingest.incident (
  incident_id          uuid        PRIMARY KEY,
  ambulance_id         text,
  opened_by            uuid        NOT NULL,
  opened_at            timestamptz,
  -- Sanad patient ID, once the crew knows who the patient is.
  patient_ref          text,
  triage_level         smallint    CHECK (triage_level BETWEEN 1 AND 5),
  triage_at            timestamptz,
  handed_over_at       timestamptz,
  handover_hospital_id text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- Vital signs, append-only: a correction is a new entry that names the one it
-- replaces (supersedes). Nothing here is ever updated or deleted.
CREATE TABLE ingest.vitals_entry (
  entry_id     uuid        PRIMARY KEY,
  incident_id  uuid        NOT NULL REFERENCES ingest.incident (incident_id),
  device_id    uuid        NOT NULL,
  user_id      uuid        NOT NULL,
  seq          bigint      NOT NULL,
  recorded_at  timestamptz NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now(),
  heart_rate   smallint    CHECK (heart_rate BETWEEN 0 AND 300),
  systolic_bp  smallint    CHECK (systolic_bp BETWEEN 0 AND 300),
  diastolic_bp smallint    CHECK (diastolic_bp BETWEEN 0 AND 250),
  resp_rate    smallint    CHECK (resp_rate BETWEEN 0 AND 100),
  spo2         smallint    CHECK (spo2 BETWEEN 0 AND 100),
  supersedes   uuid,
  UNIQUE (device_id, user_id, seq)
);

CREATE INDEX vitals_entry_incident_idx ON ingest.vitals_entry (incident_id, recorded_at DESC);
CREATE INDEX vitals_entry_supersedes_idx ON ingest.vitals_entry (supersedes) WHERE supersedes IS NOT NULL;
