-- Reservation tables (owner: Omar, Feature 1). SAD Table 8 and the data view:
-- hospital, bed_capacity, reservation. Only this module reads or writes them.

-- Hospitals a crew can be sent to. The demo hospitals are added at start when
-- SEED_DEMO_ACCOUNTS is true, never by this file, so a real deployment starts empty.
CREATE TABLE reservation.hospital (
  hospital_id text             PRIMARY KEY,
  name        text             NOT NULL,
  lat         double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon         double precision NOT NULL CHECK (lon BETWEEN -180 AND 180),
  active      boolean          NOT NULL DEFAULT true
);

-- One row per hospital and bed type: the row every hold locks (ADR-002).
-- Free beds = available - held. A coordinator may set available below held; the
-- engine then reports the hospital as over-committed instead of refusing (R-9).
CREATE TABLE reservation.bed_capacity (
  hospital_id text        NOT NULL REFERENCES reservation.hospital (hospital_id),
  bed_type    text        NOT NULL CHECK (bed_type IN ('resuscitation', 'icu', 'general')),
  available   integer     NOT NULL CHECK (available >= 0),
  held        integer     NOT NULL DEFAULT 0 CHECK (held >= 0),
  updated_at  timestamptz,
  -- The coordinator's username, shown on the portal.
  updated_by  text,
  PRIMARY KEY (hospital_id, bed_type)
);

-- One row per hold request, stored under the app's Idempotency-Key, so a retry
-- finds the first outcome instead of holding a second bed (ADR-002, QAS-4).
-- outcome 'reserved' has a status, an arrival time and an expiry; 'no_bed' has none.
CREATE TABLE reservation.reservation (
  reservation_id  text        PRIMARY KEY,
  idempotency_key uuid        NOT NULL UNIQUE,
  requested_by    uuid        NOT NULL,
  ambulance_id    text,
  incident_id     uuid        NOT NULL,
  hospital_id     text        NOT NULL,
  bed_type        text        NOT NULL,
  outcome         text        NOT NULL CHECK (outcome IN ('reserved', 'no_bed')),
  status          text        CHECK (status IN ('held', 'released', 'expired', 'moved')),
  eta             timestamptz,
  eta_estimated   boolean     NOT NULL DEFAULT true,
  expires_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (hospital_id, bed_type) REFERENCES reservation.bed_capacity (hospital_id, bed_type),
  CHECK (
    (outcome = 'reserved' AND status IS NOT NULL AND eta IS NOT NULL AND expires_at IS NOT NULL)
    OR (outcome = 'no_bed' AND status IS NULL)
  )
);

-- Who is coming to a hospital (US-07), and the expiry sweep.
CREATE INDEX reservation_held_by_hospital_idx ON reservation.reservation (hospital_id, eta) WHERE status = 'held';
CREATE INDEX reservation_held_expiry_idx ON reservation.reservation (expires_at) WHERE status = 'held';
