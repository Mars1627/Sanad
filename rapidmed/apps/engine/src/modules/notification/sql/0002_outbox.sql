-- Notification outbox (owner: Omar). SAD Table 8: outbox_event; Table 11: transactional outbox.
-- A module writes its event here in the same transaction as its own change, so an
-- event is never lost, and never sent for a change that was rolled back. The relay
-- sends each event to the open portal streams, oldest first, then removes it.
CREATE TABLE notify.outbox_event (
  event_id   bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type       text        NOT NULL,
  subject_id text        NOT NULL,
  -- IDs only, never patient data (C8): checked against packages/contracts before insert.
  data       jsonb       NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
