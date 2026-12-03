-- Routing adapter table (owner: Omar, Feature 1). SAD Table 8: route_quota.
-- Route-matrix elements counted against the maps plan, one row per month (ADR-004 (f)).
-- The allowance and the 90% share are settings (ROUTES_MONTHLY_ELEMENTS, ROUTES_QUOTA_SHARE).
-- The travel-time cache and the breaker state stay in memory (data view note).
CREATE TABLE routing.route_quota (
  -- UTC month, for example 2026-12.
  month           text        PRIMARY KEY CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  billed_elements integer     NOT NULL CHECK (billed_elements >= 0),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
