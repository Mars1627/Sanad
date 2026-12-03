-- API and access control (owner: Omar). SAD Section 3.5, Table 8: user_account, device.
CREATE SCHEMA IF NOT EXISTS access;

CREATE TABLE access.user_account (
  user_id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username      text NOT NULL UNIQUE CHECK (username = lower(username)),
  display_name  text NOT NULL,
  role          text NOT NULL CHECK (role IN ('paramedic', 'coordinator', 'supervisor')),
  -- A coordinator works for one hospital (ID only: hospitals belong to Reservation).
  hospital_id   text,
  -- A paramedic rides in one ambulance (ID only: ambulances belong to Fleet tracking).
  ambulance_id  text,
  password_hash text NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (role <> 'coordinator' OR hospital_id IS NOT NULL),
  CHECK (role <> 'paramedic' OR ambulance_id IS NOT NULL)
);

-- Ambulance tablets. Used by device revocation (after Milestone 3).
CREATE TABLE access.device (
  device_id       uuid PRIMARY KEY,
  ambulance_id    text NOT NULL,
  registered_at   timestamptz NOT NULL DEFAULT now(),
  keys_revoked_at timestamptz
);
